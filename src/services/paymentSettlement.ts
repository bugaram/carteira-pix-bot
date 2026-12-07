import { PendingPayment, Wallet, Transaction, withDBTransaction } from "../database/index.js";
import { logger, errMsg } from "../utils/structuredLogger.js";
import { metrics } from "./metrics.js";

export type SettlementStatus = "paid" | "expired" | "failed";

export class PaymentNotFoundError extends Error {
  constructor() {
    super("Pagamento ainda nao registrado");
    this.name = "PaymentNotFoundError";
  }
}

export interface SettlementInput {
  paymentId: string;
  status: SettlementStatus;
  source: "webhook" | "polling";
  payerName?: string;
  amountCents?: number;
}

export async function settlePayment(input: SettlementInput): Promise<boolean> {
  if (typeof input.paymentId !== "string" || !input.paymentId.trim() || input.paymentId.length > 256) {
    throw new Error("Identificador de pagamento invalido");
  }
  if (!["paid", "expired", "failed"].includes(input.status)) throw new Error("Status de pagamento invalido");

  const settled = await withDBTransaction(async (session) => {
    const pending = await PendingPayment.findOne({ paymentId: input.paymentId }).session(session).lean();
    if (!pending) throw new PaymentNotFoundError();
    if (pending.status === "paid") return null;
    if (input.status !== "paid" && pending.status !== "pending") return null;
    if (!["pending", "expired", "failed"].includes(pending.status)) return null;

    const { amountCents, netCents, feeCents } = pending;
    if (![amountCents, netCents, feeCents].every((value) => Number.isSafeInteger(value) && value >= 0)
      || amountCents <= 0 || netCents + feeCents !== amountCents) {
      throw new Error("Valores persistidos do pagamento invalidos");
    }
    if (input.amountCents !== undefined && input.amountCents !== amountCents) {
      throw new Error("Valor confirmado diverge da cobranca");
    }

    const claim = await PendingPayment.updateOne(
      { _id: pending._id, status: pending.status },
      { $set: { status: input.status, resolvedAt: new Date() } },
      { session }
    );
    if (claim.matchedCount !== 1) throw new Error("Pagamento alterado durante a liquidacao");

    const reservedCents = pending.status === "pending" ? amountCents : 0;
    const creditedCents = input.status === "paid" ? netCents : 0;
    const wallet = await Wallet.updateOne(
      { userId: pending.userId, pendingCents: { $gte: reservedCents } },
      { $inc: { pendingCents: -reservedCents, balanceCents: creditedCents, totalReceivedCents: creditedCents } },
      { session }
    );
    if (wallet.matchedCount !== 1) throw new Error("Carteira ou reserva do pagamento inconsistente");

    await Transaction.updateOne(
      { userId: pending.userId, kind: "payment", refId: pending.paymentId },
      {
        $set: { status: input.status, amountCents, netCents, feeCents },
        $setOnInsert: {
          userId: pending.userId,
          kind: "payment",
          refId: pending.paymentId,
          description: "Deposito Pix"
        }
      },
      { upsert: true, session }
    );
    return { userId: pending.userId, paymentId: pending.paymentId, netCents };
  });

  if (!settled) return false;
  const { userId, paymentId, netCents } = settled;
  try {
    const { invalidateWalletCache } = await import("./walletService.js");
    invalidateWalletCache(userId);
  } catch (error) {
    logger.error(`Falha ao invalidar cache da carteira userId=${userId} error=${errMsg(error)}`);
  }
  logger.info(`Pagamento liquidado source=${input.source} status=${input.status} paymentId=${paymentId} userId=${userId}`);
  metrics.trackPayment(`payment_${input.status === "paid" ? "confirmed" : input.status}`, input.status === "paid" ? netCents : 0);

  if (input.status === "paid") {
    try {
      const { notifyPixReceived } = await import("./notifyPix.js");
      await notifyPixReceived({ userId, valorCents: netCents, remetente: input.payerName || "Pagador Pix", pixId: paymentId });
    } catch (error) {
      logger.warn(`Falha ao notificar pagamento userId=${userId} error=${errMsg(error)}`);
    }
  }
  return true;
}
