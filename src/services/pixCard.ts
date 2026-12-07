import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { ensureRenderAssets, FONT_FAMILY } from "../utils/renderAssets.js";
import { createColorGradient, getRenderTheme } from "../config/renderTheme.js";

export interface PixCardData {
  valor: string;
  remetente: string;
  destinatario: string;
  data: string;
  hora: string;
  pixId?: string;
  accentColor?: string;
}

const CARD_W = 1200;
const CARD_H = 675;
const RADIUS = 36;
const GRAY_LABEL = "#989DA5";
const WHITE = "#FFFFFF";

function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx: SKRSContext2D, text: string, maxW: number, font: string): string {
  ctx.font = font;
  text = String(text).replace(/[\r\n]/g, " ").slice(0, 500);
  if (ctx.measureText(text).width <= maxW) return text;
  const characters = Array.from(text);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(characters.slice(0, mid).join("") + "…").width <= maxW) low = mid;
    else high = mid - 1;
  }
  return characters.slice(0, low).join("") + "…";
}

export async function renderPixReceivedCard(data: PixCardData): Promise<Buffer> {
  const theme = getRenderTheme();
  const accent = data.accentColor;
  if (accent !== undefined && !/^#[0-9a-f]{6}$/i.test(accent)) throw new Error("Cor do recibo invalida");
  const { logo } = await ensureRenderAssets(theme.qrLogoPath);

  const canvas = createCanvas(CARD_W, CARD_H);
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, CARD_W, CARD_H);

  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;

  roundRect(ctx, 0, 0, CARD_W, CARD_H, RADIUS);
  ctx.fillStyle = theme.background;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.strokeStyle = "rgba(172,178,188,0.18)";
  ctx.lineWidth = 1.5;
  roundRect(ctx, 0.75, 0.75, CARD_W - 1.5, CARD_H - 1.5, RADIUS);
  ctx.stroke();

  ctx.save();
  roundRect(ctx, 0, 0, CARD_W, CARD_H, RADIUS);
  ctx.clip();

  ctx.strokeStyle = "rgba(172,178,188,0.14)";
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";

  ctx.beginPath();
  ctx.moveTo(-40, CARD_H - 40);
  ctx.bezierCurveTo(280, CARD_H - 180, 520, CARD_H - 60, 860, CARD_H * 0.42);
  ctx.bezierCurveTo(980, 280, 1080, 220, CARD_W + 40, 180);
  ctx.stroke();

  ctx.strokeStyle = "rgba(172,178,188,0.07)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-20, CARD_H - 10);
  ctx.bezierCurveTo(320, CARD_H - 140, 600, CARD_H - 20, CARD_W + 20, 260);
  ctx.stroke();

  const gradLine = ctx.createLinearGradient(0, CARD_H - 100, CARD_W, 200);
  gradLine.addColorStop(0, "rgba(172,178,188,0)");
  gradLine.addColorStop(0.5, "rgba(172,178,188,0.18)");
  gradLine.addColorStop(1, "rgba(172,178,188,0)");
  ctx.strokeStyle = gradLine;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(120, CARD_H - 90);
  ctx.bezierCurveTo(400, CARD_H - 170, 650, CARD_H - 40, 980, 300);
  ctx.stroke();

  ctx.restore();

  {
    const logoSize = 92;
    const logoX = 44;
    const logoY = 38;

    const scale = Math.min(logoSize / logo.width, logoSize / logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    ctx.drawImage(logo, logoX + (logoSize - w) / 2, logoY + (logoSize - h) / 2, w, h);
  }

  ctx.fillStyle = WHITE;
  ctx.font = `600 36px "${FONT_FAMILY}"`;
  const title = "Pagamento recebido";
  const titleX = 168;
  const titleY = 88;
  ctx.fillText(title, titleX, titleY);

  const titleMetrics = ctx.measureText(title);
  const checkX = titleX + titleMetrics.width + 18;
  const checkR = 18;
  const cx = checkX + checkR;
  const cy = titleY + (titleMetrics.actualBoundingBoxDescent - titleMetrics.actualBoundingBoxAscent) / 2;
  ctx.strokeStyle = accent ?? createColorGradient(ctx, cx, cy - checkR, cx, cy + checkR, theme.receiptGradient);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy, checkR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3.0;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy);
  ctx.lineTo(cx - 2, cy + 6);
  ctx.lineTo(cx + 8, cy - 6);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(44, 142);
  ctx.lineTo(CARD_W - 44, 142);
  ctx.stroke();

  const valorRaw = data.valor.replace(/^R\$\s*/i, "").trim().slice(0, 100);
  const rLabel = "R$";
  ctx.fillStyle = WHITE;
  ctx.font = `700 52px "${FONT_FAMILY}"`;
  const rW = ctx.measureText(rLabel).width;
  const rX = 48;
  const valY = 272;
  ctx.fillText(rLabel, rX, valY);

  ctx.fillStyle = accent ?? createColorGradient(ctx, 0, valY - 84, 0, valY, theme.receiptGradient);
  ctx.font = `800 84px "${FONT_FAMILY}"`;

  let valorText = valorRaw;
  let valorFont = 84;
  while (ctx.measureText(valorText).width > 560 && valorFont > 56) {
    valorFont -= 4;
    ctx.font = `800 ${valorFont}px "${FONT_FAMILY}"`;
  }
  ctx.fillText(valorText, rX + rW + 18, valY, 560);

  const labelY1 = 358;
  const nameY1 = 398;
  ctx.fillStyle = GRAY_LABEL;
  ctx.font = `500 22px "${FONT_FAMILY}"`;
  ctx.fillText("Enviado por", 48, labelY1);
  ctx.fillText("Recebido por", 420, labelY1);

  const maxNameW = 300;
  const remetente = fitText(ctx, data.remetente, maxNameW, `500 28px "${FONT_FAMILY}"`);
  const destinatario = fitText(ctx, data.destinatario, maxNameW, `500 28px "${FONT_FAMILY}"`);
  ctx.fillStyle = WHITE;
  ctx.font = `500 28px "${FONT_FAMILY}"`;
  ctx.fillText(remetente, 48, nameY1);
  ctx.fillText(destinatario, 420, nameY1);

  const arrowX = 340;
  const arrowY = 385;
  ctx.strokeStyle = accent ?? createColorGradient(ctx, arrowX, arrowY - 7, arrowX, arrowY + 7, theme.receiptGradient);
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(arrowX, arrowY);
  ctx.lineTo(arrowX + 22, arrowY);
  ctx.moveTo(arrowX + 14, arrowY - 7);
  ctx.lineTo(arrowX + 22, arrowY);
  ctx.lineTo(arrowX + 14, arrowY + 7);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(44, 452);
  ctx.lineTo(CARD_W - 44, 452);
  ctx.stroke();

  ctx.fillStyle = GRAY_LABEL;
  ctx.font = `500 24px "${FONT_FAMILY}"`;
  const dateText = `${data.data}  •  ${data.hora}`;
  ctx.fillText(dateText, 48, 588);
  if (data.pixId) {
    ctx.font = `500 18px "${FONT_FAMILY}"`;
    ctx.fillStyle = "rgba(152,157,165,0.75)";
    const pixLabel = `ID: ${data.pixId.length > 28 ? data.pixId.slice(0, 28) + "…" : data.pixId}`;
    ctx.fillText(pixLabel, 48, 618);
  }

  const pixX = CARD_W - 120;
  const pixY = 578;
  ctx.drawImage(logo, pixX - 5, pixY - 17, 32, 32);
  ctx.fillStyle = GRAY_LABEL;
  ctx.font = `600 24px "${FONT_FAMILY}"`;
  ctx.fillText("PIX", pixX + 32, pixY + 14);

  return canvas.encode("png");
}
