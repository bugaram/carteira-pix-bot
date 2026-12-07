import { AttachmentBuilder, escapeMarkdown, type Client } from "discord.js";
import { renderPixReceivedCard } from "./pixCard.js";
import { Wallet } from "../database/index.js";
import { centsToBRL } from "../utils/format.js";
import { validateWebhookUrl } from "../utils/validation.js";
import { logger, errMsg } from "../utils/structuredLogger.js";
import { metrics } from "./metrics.js";

let discordClient: Client | null = null;

export function setNotifyClient(client: Client): void {
  discordClient = client;
}

export interface NotifyPixData {
  userId: string;
  valorCents: number;
  remetente: string;
  pixId?: string;
}

function discordWebhook(raw: string): URL | null {
  try {
    if (!raw || !validateWebhookUrl(raw).valid) return null;
    const url = new URL(raw);
    const threadId = url.searchParams.get("thread_id");
    if (threadId && !/^\d{17,20}$/.test(threadId)) return null;
    url.search = "";
    url.hash = "";
    if (threadId) url.searchParams.set("thread_id", threadId);
    url.searchParams.set("wait", "true");
    return url;
  } catch { return null; }
}

export async function notifyPixReceived(data: NotifyPixData): Promise<void> {
  const { userId, valorCents, pixId } = data;
  if (!Number.isSafeInteger(valorCents) || valorCents <= 0) {
    metrics.trackError("pix_notification_invalid_amount");
    return;
  }
  let wallet;
  try {
    wallet = await Wallet.findOne({ userId }).lean();
  } catch (error) {
    logger.warn("notifyPix", "Falha ao carregar preferências", { userId, error: errMsg(error) });
    metrics.trackError("pix_notification_preferences_error");
    return;
  }
  if (!wallet || !wallet.notifyEnabled) return;
  const sendDm = wallet.webhookType !== "server" && Boolean(discordClient);
  const sendWebhook = wallet.webhookType !== "dm" && Boolean(wallet.webhookUrl);
  if (!sendDm && !sendWebhook) return;

  const remetente = String(data.remetente || "Não informado").replace(/[\r\n]/g, " ").slice(0, 200);
  const valor = centsToBRL(valorCents);
  const now = new Date();
  let buffer: Buffer;
  try {
    buffer = await renderPixReceivedCard({
      valor,
      remetente,
      destinatario: wallet.discordUsername || "Usuário",
      data: now.toLocaleDateString("pt-BR"),
      hora: now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      pixId
    });
    metrics.trackNotification("pix_card_rendered");
  } catch (error) {
    logger.error("notifyPix", "Falha ao renderizar card", { userId, error: errMsg(error) });
    metrics.trackError("pix_card_render_error");
    return;
  }

  if (sendDm && discordClient) {
    try {
      const user = await discordClient.users.fetch(userId);
      await user.send({
        content: `💸 **Pix recebido!**\nValor: **${valor}**\nDe: **${escapeMarkdown(remetente)}**`,
        files: [new AttachmentBuilder(buffer, { name: "pix-recebido.png" })],
        allowedMentions: { parse: [] }
      });
      metrics.trackNotification("pix_dm_sent");
      logger.info("notifyPix", "DM enviada", { userId, valorCents });
    } catch (error) {
      logger.warn("notifyPix", "Falha ao enviar DM", { userId, error: errMsg(error) });
      metrics.trackError("pix_dm_error");
    }
  }

  if (sendWebhook) {
    const url = discordWebhook(wallet.webhookUrl);
    if (!url) {
      logger.warn("notifyPix", "Webhook Discord inválido", { userId });
      metrics.trackError("pix_webhook_invalid");
      return;
    }
    try {
      const form = new FormData();
      form.append("payload_json", JSON.stringify({
        content: `💸 Pix recebido: ${valor} de ${escapeMarkdown(remetente)}`,
        allowed_mentions: { parse: [] }
      }));
      form.append("files[0]", new Blob([new Uint8Array(buffer)], { type: "image/png" }), "pix-recebido.png");
      const response = await fetch(url, {
        method: "POST", body: form, signal: AbortSignal.timeout(10_000), redirect: "error"
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      metrics.trackNotification("pix_webhook_sent");
      logger.info("notifyPix", "Webhook enviado", { userId, valorCents });
    } catch (error) {
      logger.warn("notifyPix", "Falha ao enviar webhook", { userId, error: errMsg(error) });
      metrics.trackError("pix_webhook_error");
    }
  }
}
