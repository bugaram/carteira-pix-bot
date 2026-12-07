import { PendingPayment, isDBConnected } from "../database/index.js";
import { getProvider, type PaymentProvider } from "../services/providers/index.js";
import { PAYMENT_POLL_MS, PENDING_MAX_MS } from "../config/appConfig.js";
import { logger, errMsg } from "../utils/structuredLogger.js";
import { metrics } from "../services/metrics.js";
import { settlePayment } from "../services/paymentSettlement.js";

let timer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
let running = false;
let activeCycle: Promise<void> | null = null;
let lastCleanup = 0;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const EXPIRED_RECHECK_MS = 5 * 60 * 1000;
const CONCURRENCY = 4;

async function cleanupOldResolved(): Promise<void> {
  if (lastCleanup && Date.now() - lastCleanup < CLEANUP_INTERVAL_MS) return;
  const result = await PendingPayment.deleteMany({
    status: { $in: ["paid", "expired", "failed"] },
    resolvedAt: { $lt: new Date(Date.now() - RETENTION_MS) }
  });
  lastCleanup = Date.now();
  if (result.deletedCount > 0) logger.info(`Limpeza de pendentes antigos deletedCount=${result.deletedCount}`);
}

async function processPayment(provider: PaymentProvider, pending: {
  paymentId: string;
  createdAt?: Date | null;
  expiresAt?: Date | null;
}): Promise<void> {
  try {
    const payment = await provider.getPayment(pending.paymentId);
    if (!payment || payment.id !== pending.paymentId) throw new Error("Resposta do provedor nao corresponde ao pagamento");
    const status = String(payment.status).toLowerCase();
    if (["paid", "completed", "confirmed", "approved"].includes(status)) {
      await settlePayment({ paymentId: pending.paymentId, status: "paid", source: "polling", amountCents: payment.amountCents });
    } else if (["failed", "cancelled", "canceled"].includes(status)) {
      await settlePayment({ paymentId: pending.paymentId, status: "failed", source: "polling" });
    } else {
      const deadline = pending.expiresAt?.getTime() ?? ((pending.createdAt?.getTime() ?? Date.now()) + PENDING_MAX_MS);
      if (status === "expired" || (status === "pending" && Number.isFinite(deadline) && Date.now() >= deadline)) {
        await settlePayment({ paymentId: pending.paymentId, status: "expired", source: "polling" });
      }
    }
  } catch (error) {
    logger.warn(`Erro ao consultar/liquidar pagamento paymentId=${pending.paymentId} error=${errMsg(error)}`);
  } finally {
    try {
      const checkedAt = Date.now();
      await PendingPayment.updateOne(
        { paymentId: pending.paymentId, status: "pending" },
        { $set: { nextCheckAt: new Date(checkedAt + PAYMENT_POLL_MS) } }
      );
      await PendingPayment.updateOne(
        { paymentId: pending.paymentId, status: "expired", resolvedAt: { $gte: new Date(checkedAt - RETENTION_MS) } },
        { $set: { nextCheckAt: new Date(checkedAt + EXPIRED_RECHECK_MS) } }
      );
    } catch (error) {
      logger.warn(`Falha ao agendar consulta do pagamento paymentId=${pending.paymentId} error=${errMsg(error)}`);
    }
  }
}

async function poll(provider: PaymentProvider, currentGeneration: number): Promise<void> {
  if (!isDBConnected()) return;
  await cleanupOldResolved().catch((error) => logger.warn(`Falha na limpeza de pagamentos error=${errMsg(error)}`));
  metrics.setGauge("pending_payments", await PendingPayment.countDocuments({ status: "pending" }));
  const now = new Date();
  const cursor = PendingPayment.find({
    $and: [
      { $or: [{ status: "pending" }, { status: "expired", resolvedAt: { $gte: new Date(now.getTime() - RETENTION_MS) } }] },
      { $or: [{ nextCheckAt: null }, { nextCheckAt: { $lte: now } }] }
    ]
  }).select("paymentId createdAt expiresAt").sort({ nextCheckAt: 1, createdAt: 1 }).lean().cursor();
  let batch: Promise<void>[] = [];
  try {
    for await (const pending of cursor) {
      if (!running || generation !== currentGeneration) break;
      batch.push(processPayment(provider, pending));
      if (batch.length === CONCURRENCY) {
        await Promise.all(batch);
        batch = [];
      }
    }
  } finally {
    try {
      await Promise.all(batch);
    } finally {
      await cursor.close();
    }
  }
}

export function startPaymentPolling(): void {
  if (running) return;
  const provider = getProvider();
  running = true;
  const currentGeneration = ++generation;
  const tick = async () => {
    if (activeCycle) await activeCycle.catch(() => undefined);
    if (!running || generation !== currentGeneration) return;
    const cycle = poll(provider, currentGeneration);
    activeCycle = cycle;
    try {
      await cycle;
    } catch (error) {
      logger.error(`Erro geral no polling de pagamentos error=${errMsg(error)}`);
      metrics.trackError("payment_polling_error");
    } finally {
      if (activeCycle === cycle) activeCycle = null;
      if (running && generation === currentGeneration) timer = setTimeout(tick, PAYMENT_POLL_MS);
    }
  };
  timer = setTimeout(tick, PAYMENT_POLL_MS);
  logger.info(`Polling de pagamentos iniciado intervalMs=${PAYMENT_POLL_MS} concurrency=${CONCURRENCY} provider=${provider.name}`);
}

export async function stopPaymentPolling(): Promise<void> {
  running = false;
  generation++;
  if (timer) clearTimeout(timer);
  timer = null;
  if (activeCycle) await activeCycle.catch(() => undefined);
  logger.info("Polling de pagamentos parado");
}
