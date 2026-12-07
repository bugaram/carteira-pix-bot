import { type Client } from "discord.js";
import { readFile, readdir } from "node:fs/promises";
import { resolve, join, extname, basename } from "node:path";
import sharp from "sharp";
import { env } from "../config/env.js";
import { logger, errMsg } from "../utils/structuredLogger.js";

const customEmojiMap = new Map<string, string>();
const FILE_TO_EMOJI: Record<string, string> = {
  wallet: "aether_wallet", pix: "aether_pix", bank: "aether_bank", saque: "aether_saque",
  point: "aether_point", info: "aether_card", robot: "aether_reset", bell: "aether_alert",
  warning: "aether_alert", warn: "aether_alert", moneyBag: "aether_saldo", key: "aether_chave",
  eye: "aether_gerar", lock: "aether_enviar", bolt: "aether_depositar", up: "aether_enviar",
  down: "aether_sacar", verified: "aether_aprovado", check: "aether_aprovado",
  copyPaste: "aether_copiar", gear: "aether_auto", calculator: "aether_taxa",
  history: "aether_card", clock: "aether_taxa", x: "aether_reset"
};

async function svgToPng(svgPath: string, colorHex: string): Promise<Buffer> {
  let svg = await readFile(svgPath, "utf-8");
  const clean = colorHex.trim().replace(/^#/, "");
  const hex = /^[0-9a-fA-F]{6}$/.test(clean) ? clean.toUpperCase() : "FFFFFF";
  const gradient = `<linearGradient id="ink" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#${hex}"/><stop offset="0.58" stop-color="#F4F7FC"/><stop offset="1" stop-color="#C9D3E1"/></linearGradient>`;
  svg = svg.replace(/<linearGradient id="ink"[^>]*>[\s\S]*?<\/linearGradient>/, gradient);
  return sharp(Buffer.from(svg), { density: 96 })
    .resize(128, 128, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png().toBuffer();
}

export function e(name: string, fallback: string): string {
  return customEmojiMap.get(name) ?? fallback;
}

export async function setupCustomEmojis(client: Client, signal?: AbortSignal): Promise<void> {
  customEmojiMap.clear();
  if (!client.application) return;
  const emojiDir = resolve(__dirname, "../../public/emojis");
  try {
    const files = (await readdir(emojiDir)).filter(file => /\.(svg|png|jpg|jpeg|gif)$/i.test(file)).sort();
    if (!files.length) return;
    const manager = client.application.emojis;
    const existing = await manager.fetch();
    let uploaded = 0;
    for (const file of files) {
      if (signal?.aborted) break;
      const stem = basename(file, extname(file));
      const emojiName = FILE_TO_EMOJI[stem] ?? `aether_${stem}`;
      if (customEmojiMap.has(emojiName) || !/^\w{2,32}$/.test(emojiName)) continue;
      try {
        let emoji = existing.find(item => item.name === emojiName);
        if (!emoji) {
          const filePath = join(emojiDir, file);
          const attachment = file.toLowerCase().endsWith(".svg")
            ? await svgToPng(filePath, env.emojiColor)
            : await readFile(filePath);
          if (signal?.aborted) break;
          emoji = await manager.create({ attachment, name: emojiName });
          uploaded++;
        }
        customEmojiMap.set(emojiName, `<${emoji.animated ? "a" : ""}:${emojiName}:${emoji.id}>`);
      } catch (error) {
        logger.warn("emoji", "Falha ao processar emoji", { file, error: errMsg(error) });
      }
    }
    logger.info("emoji", "Emojis prontos", { total: customEmojiMap.size, uploaded });
  } catch (error) {
    logger.warn("emoji", "Usando fallback unicode", { error: errMsg(error) });
  }
}
