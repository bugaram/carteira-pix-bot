import express from "express";
import type { Server } from "node:http";
import { env } from "../config/env.js";
import { verifySignature, type WebhookRequest } from "./verify.js";
import { Transaction, Wallet, withDBTransaction } from "../database/index.js";
import { logger, errMsg } from "../utils/structuredLogger.js";
import { webhookLimiter } from "../services/rateLimiter.js";
import { metrics } from "../services/metrics.js";
import { getProvider } from "../services/providers/index.js";
import type { WebhookEvent } from "../services/providers/types.js";
import { PaymentNotFoundError, settlePayment } from "../services/paymentSettlement.js";

let server: Server | null = null;
let starting: Promise<Server> | null = null;
let stopping: Promise<void> | null = null;

function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}

function validEvent(event: WebhookEvent): boolean {
  if (["payment.paid", "payment.expired", "payment.failed"].includes(event.kind)) {
    if (!validId(event.paymentId)) return false;
  } else if (["withdrawal.completed", "withdrawal.failed"].includes(event.kind)) {
    if (!validId(event.withdrawalId)) return false;
  } else return false;
  return (event.payerName === undefined || (typeof event.payerName === "string" && event.payerName.length <= 256))
    && [event.amountCents, event.feeCents, event.netCents].every((value) => value === undefined || (Number.isSafeInteger(value) && value >= 0));
}

export function setupWebhook(): Promise<Server> {
  if (stopping) return stopping.then(() => setupWebhook());
  if (starting) return starting;
  starting = startWebhookServer();
  void starting.catch(() => { starting = null; });
  return starting;
}

async function startWebhookServer(): Promise<Server> {
  const app = express();
  const provider = getProvider();
  app.use(express.json({
    limit: "1mb",
    verify: (req, _res, buffer) => { (req as WebhookRequest).rawBody = Buffer.from(buffer); }
  }));

  app.get("/", (_req, res) => {
    res.json({ status: "ok", name: "Carteira Pix Bot", provider: provider.name });
  });

  app.post(env.webhookPath, async (req: WebhookRequest, res) => {
    const start = Date.now();
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    if (!webhookLimiter.check(clientIp)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    if (!env.zpayWebhookSecret.trim()) {
      logger.error("Webhook indisponivel: segredo de assinatura ausente");
      res.status(503).json({ error: "Webhook unavailable" });
      return;
    }

    try {
      if (!verifySignature(req)) {
        res.status(401).json({ error: "Invalid signature" });
        return;
      }
      const body: unknown = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)
        || typeof (body as Record<string, unknown>).event !== "string"
        || !(body as Record<string, unknown>).event || String((body as Record<string, unknown>).event).length > 128) {
        res.status(400).json({ error: "Invalid payload" });
        return;
      }
      const webhookEvent = provider.parseWebhookEvent((body as { event: string }).event, body);
      if (!webhookEvent) {
        res.status(200).json({ received: true });
        return;
      }
      if (!validEvent(webhookEvent)) {
        res.status(400).json({ error: "Invalid event" });
        return;
      }

      if (webhookEvent.paymentId) {
        const status = webhookEvent.kind === "payment.paid" ? "paid" : webhookEvent.kind === "payment.expired" ? "expired" : "failed";
        await settlePayment({
          paymentId: webhookEvent.paymentId,
          status,
          source: "webhook",
          payerName: webhookEvent.payerName,
          amountCents: webhookEvent.amountCents
        });
      } else if (webhookEvent.withdrawalId) {
        const status = webhookEvent.kind === "withdrawal.completed" ? "completed" : "failed";
        const result = await withDBTransaction(async (session) => {
          const withdrawal = await Transaction.findOne({ kind: "withdrawal", refId: webhookEvent.withdrawalId }).session(session).lean();
          if (!withdrawal) return { found: false, changed: false, userId: "" };
          if (!["pending", "processing", "unknown"].includes(withdrawal.status)) {
            return { found: true, changed: false, userId: withdrawal.userId };
          }
          const claim = await Transaction.updateOne(
            { _id: withdrawal._id, status: { $in: ["pending", "processing", "unknown"] } },
            { $set: { status } },
            { session }
          );
          if (claim.matchedCount !== 1) throw new Error("Saque alterado durante a liquidacao");
          if (status === "failed") {
            if (!Number.isSafeInteger(withdrawal.amountCents) || withdrawal.amountCents <= 0) throw new Error("Valor do saque invalido");
            const refund = await Wallet.updateOne(
              { userId: withdrawal.userId, totalSentCents: { $gte: withdrawal.amountCents } },
              { $inc: { balanceCents: withdrawal.amountCents, totalSentCents: -withdrawal.amountCents } },
              { session }
            );
            if (refund.matchedCount !== 1) throw new Error("Reserva do saque inconsistente");
          }
          return { found: true, changed: true, userId: withdrawal.userId };
        });
        if (!result.found) {
          res.status(503).json({ error: "Withdrawal not recorded yet" });
          return;
        }
        if (result.changed) {
          const { invalidateWalletCache } = await import("../services/walletService.js");
          invalidateWalletCache(result.userId);
          metrics.trackPayment(`webhook_withdrawal_${status}`, 0);
        }
      }
      metrics.trackApiResponse("webhook", 200, Date.now() - start);
      res.status(200).json({ received: true });
    } catch (error) {
      if (error instanceof PaymentNotFoundError) {
        metrics.trackApiResponse("webhook", 503, Date.now() - start);
        res.status(503).json({ error: "Payment not recorded yet" });
        return;
      }
      logger.error(`Erro ao processar webhook error=${errMsg(error)}`);
      metrics.trackApiResponse("webhook", 500, Date.now() - start);
      res.status(500).json({ error: "Processing failed" });
    }
  });

  app.use((error: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = error.status === 413 ? 413 : 400;
    res.status(status).json({ error: status === 413 ? "Payload too large" : "Invalid JSON" });
  });
  const listener = app.listen(env.port);
  server = listener;
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      listener.removeListener("listening", onListening);
      if (server === listener) server = null;
      reject(error);
    };
    const onListening = () => {
      listener.removeListener("error", onError);
      resolve();
    };
    listener.once("error", onError);
    listener.once("listening", onListening);
  });
  logger.info(`Webhook iniciado port=${env.port} path=${env.webhookPath} provider=${provider.name}`);
  return listener;
}

export function stopWebhook(): Promise<void> {
  if (stopping) return stopping;
  stopping = (async () => {
    if (starting) await starting.catch(() => undefined);
    const listener = server;
    if (!listener) return;
    await new Promise<void>((resolve, reject) => {
      listener.close((error) => error ? reject(error) : resolve());
      listener.closeIdleConnections();
    });
    if (server === listener) server = null;
    starting = null;
    logger.info("Webhook parado");
  })().finally(() => { stopping = null; });
  return stopping;
}
