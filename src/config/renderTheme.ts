import type { SKRSContext2D } from "@napi-rs/canvas";

export type QrStyle = "rounded" | "dots" | "square";

export interface RenderTheme {
  receiptGradient: string[];
  background: string;
  qrGradient: string[];
  qrStyle: QrStyle;
  qrLogoPath: string;
  qrLogoScale: number;
}

function color(value: string, variable: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${variable}: use uma cor no formato #RRGGBB`);
  return value.toLowerCase();
}

function gradient(variable: string, fallback: string[]): string[] {
  const raw = process.env[variable];
  if (raw === undefined) return [...fallback];
  const colors = raw.split(",").map(value => color(value.trim(), variable));
  if (colors.length < 2 || colors.length > 5) throw new Error(`${variable}: informe de 2 a 5 cores separadas por virgulas`);
  return colors;
}

function contrastAgainstWhite(hex: string): number {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  return 1.05 / (luminance + 0.05);
}

export function validateQrGradient(colors: string[]): void {
  if (colors.length < 2 || colors.length > 5) throw new Error("QR_GRADIENT: informe de 2 a 5 cores");
  if (colors.some(value => contrastAgainstWhite(color(value, "QR_GRADIENT")) < 4.5)) {
    throw new Error("QR_GRADIENT: todas as cores devem ter contraste minimo de 4.5:1 sobre branco; escolha cores mais escuras");
  }
}

export function getRenderTheme(): RenderTheme {
  const receiptGradient = gradient("RENDER_GRADIENT", ["#ffffff", "#c8cdd4", "#757d88"]);
  const background = color(process.env.RENDER_BACKGROUND?.trim() ?? "#08090c", "RENDER_BACKGROUND");
  const qrGradient = gradient("QR_GRADIENT", ["#111318", "#555c66", "#15171b"]);
  validateQrGradient(qrGradient);
  const qrStyle = process.env.QR_STYLE?.trim() ?? "rounded";
  if (qrStyle !== "rounded" && qrStyle !== "dots" && qrStyle !== "square") {
    throw new Error("QR_STYLE: use rounded, dots ou square");
  }
  const qrLogoPath = process.env.QR_LOGO_PATH?.trim() ?? "public/logo.png";
  if (!qrLogoPath || /[\0\r\n]/.test(qrLogoPath)) throw new Error("QR_LOGO_PATH: informe um caminho de imagem valido");
  const qrLogoScale = Number(process.env.QR_LOGO_SCALE ?? "0.14");
  if (!Number.isFinite(qrLogoScale) || qrLogoScale < 0.06 || qrLogoScale > 0.2) {
    throw new Error("QR_LOGO_SCALE: use um numero entre 0.06 e 0.2");
  }
  return { receiptGradient, background, qrGradient, qrStyle, qrLogoPath, qrLogoScale };
}

export function createColorGradient(ctx: SKRSContext2D, x0: number, y0: number, x1: number, y1: number, colors: string[]) {
  const result = ctx.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((value, index) => result.addColorStop(index / (colors.length - 1), value));
  return result;
}
