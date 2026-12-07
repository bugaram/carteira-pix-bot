import QRCode from "qrcode";
import { createCanvas, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import jsQR from "jsqr";
import sharp from "sharp";
import { loadBrandLogo } from "./renderAssets.js";
import { getRenderTheme, validateQrGradient, type QrStyle } from "../config/renderTheme.js";

const DEFAULT_SIZE = 1024;
const QUIET_ZONE = 4;
const preparedLogos = new WeakMap<Image, Promise<Image>>();

function prepareLogo(logo: Image): Promise<Image> {
  const cached = preparedLogos.get(logo);
  if (cached) return cached;
  const prepared = (async () => {
    const source = createCanvas(logo.width, logo.height);
    source.getContext("2d").drawImage(logo, 0, 0);
    const png = await sharp(await source.encode("png")).trim({ threshold: 5 }).png().toBuffer();
    return loadImage(png);
  })().catch(error => {
    preparedLogos.delete(logo);
    throw error;
  });
  preparedLogos.set(logo, prepared);
  return prepared;
}

function isFinder(row: number, col: number, size: number): boolean {
  return (row < 7 && col < 7) || (row < 7 && col >= size - 7) || (row >= size - 7 && col < 7);
}

function roundedRect(ctx: SKRSContext2D, x: number, y: number, size: number, radius: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, radius);
  ctx.fill();
}

export interface GenerateStyledPixQrOptions {
  payload: string;
  logo?: string;
  output?: string;
  size?: number;
  color?: string;
  style?: QrStyle;
}

export async function generateStyledPixQr(opts: GenerateStyledPixQrOptions): Promise<Buffer> {
  const payload = opts.payload?.trim();
  if (!payload) throw new Error("Payload QR vazio");
  if (Buffer.byteLength(payload, "utf8") > 4096) throw new Error("Payload QR muito grande");
  const size = opts.size ?? DEFAULT_SIZE;
  const theme = getRenderTheme();
  const colors = opts.color ? [opts.color, opts.color] : theme.qrGradient;
  validateQrGradient(colors);
  const style = opts.style ?? theme.qrStyle;
  if (!["rounded", "dots", "square"].includes(style)) throw new Error("Estilo QR invalido");
  if (!Number.isSafeInteger(size) || size < 256 || size > 2048) throw new RangeError("Tamanho QR inválido");
  if (opts.logo && /^https?:\/\//i.test(opts.logo)) throw new Error("O logo deve ser um arquivo local");
  const logo = await loadBrandLogo(opts.logo ?? theme.qrLogoPath);
  const qr = QRCode.create(payload, { errorCorrectionLevel: "H" });
  const qrSize = qr.modules.size;
  const totalModules = qrSize + QUIET_ZONE * 2;
  const moduleSize = Math.floor(size / totalModules);
  if (moduleSize < 4) throw new RangeError("Tamanho QR insuficiente para o payload");
  const offset = Math.floor((size - moduleSize * totalModules) / 2);
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  colors.forEach((color, index) => gradient.addColorStop(index / (colors.length - 1), color));
  const logoImage = await prepareLogo(logo);

  function draw(selectedStyle: QrStyle, logoRatio: number): void {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = gradient;
    for (let row = 0; row < qrSize; row++) {
      for (let col = 0; col < qrSize; col++) {
        if (!qr.modules.data[row * qrSize + col]) continue;
        if (isFinder(row, col, qrSize)) continue;
        const x = offset + (QUIET_ZONE + col) * moduleSize;
        const y = offset + (QUIET_ZONE + row) * moduleSize;
        if (selectedStyle === "square" || qr.modules.isReserved(row, col)) {
          ctx.fillRect(x, y, moduleSize, moduleSize);
        } else if (selectedStyle === "dots") {
          ctx.beginPath();
          ctx.arc(x + moduleSize / 2, y + moduleSize / 2, moduleSize * 0.48, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const dark = (r: number, c: number) => r >= 0 && c >= 0 && r < qrSize && c < qrSize && qr.modules.get(r, c);
          const radius = moduleSize * 0.42;
          const radii = [
            dark(row - 1, col) || dark(row, col - 1) ? 0 : radius,
            dark(row - 1, col) || dark(row, col + 1) ? 0 : radius,
            dark(row + 1, col) || dark(row, col + 1) ? 0 : radius,
            dark(row + 1, col) || dark(row, col - 1) ? 0 : radius
          ];
          ctx.beginPath();
          ctx.roundRect(x, y, moduleSize, moduleSize, radii);
          ctx.fill();
        }
      }
    }

    {
      for (const [row, col] of [[0, 0], [qrSize - 7, 0], [0, qrSize - 7]]) {
        const x = offset + (QUIET_ZONE + col) * moduleSize;
        const y = offset + (QUIET_ZONE + row) * moduleSize;
        ctx.fillStyle = gradient;
        roundedRect(ctx, x, y, moduleSize * 7, selectedStyle === "square" ? 0 : moduleSize * 1.8);
        ctx.fillStyle = "#ffffff";
        roundedRect(ctx, x + moduleSize, y + moduleSize, moduleSize * 5, selectedStyle === "square" ? 0 : moduleSize * 1.15);
        ctx.fillStyle = gradient;
        roundedRect(ctx, x + moduleSize * 2, y + moduleSize * 2, moduleSize * 3, selectedStyle === "square" ? 0 : moduleSize * 0.8);
      }
    }

    const logoSize = Math.floor(size * logoRatio);
    const glyph = createCanvas(size, size);
    const glyphCtx = glyph.getContext("2d");
    const scale = Math.min(logoSize / logoImage.width, logoSize / logoImage.height);
    const width = logoImage.width * scale;
    const height = logoImage.height * scale;
    glyphCtx.drawImage(logoImage, (size - width) / 2, (size - height) / 2, width, height);
    glyphCtx.globalCompositeOperation = "source-in";
    glyphCtx.fillStyle = "#ffffff";
    glyphCtx.fillRect(0, 0, size, size);
    const clearance = Math.max(1, Math.round(moduleSize * 0.15));
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      ctx.drawImage(glyph, dx * clearance, dy * clearance);
    }
    glyphCtx.fillStyle = gradient;
    glyphCtx.fillRect(0, 0, size, size);
    ctx.drawImage(glyph, 0, 0);
  }

  let readable = false;
  const scales = [...new Set([theme.qrLogoScale, Math.min(theme.qrLogoScale, 0.12), Math.min(theme.qrLogoScale, 0.1), Math.min(theme.qrLogoScale, 0.08)])];
  for (const ratio of scales) {
    draw(style, ratio);
    const image = ctx.getImageData(0, 0, size, size);
    if (jsQR(image.data, size, size, { inversionAttempts: "dontInvert" })?.data === payload) {
      readable = true;
      break;
    }
  }
  if (!readable) throw new Error("Falha ao validar leitura do QR com logo");
  const buffer = await canvas.encode("png");
  if (opts.output) {
    await mkdir(path.dirname(opts.output), { recursive: true });
    await writeFile(opts.output, buffer);
  }
  return buffer;
}
