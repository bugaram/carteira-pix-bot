import { randomUUID } from "node:crypto";
import { Wallet, Transaction, PendingPayment, isDBConnected, withDBTransaction } from "../database/index.js";
import type { WalletDoc } from "../database/models/Wallet.js";
import type { TransactionDoc } from "../database/models/Transaction.js";
import { env } from "../config/env.js";
import { AdvancedCache } from "./advancedCache.js";
import { getProvider, ProviderError, type PixKeyType } from "./providers/index.js";
import { logger, errMsg } from "../utils/structuredLogger.js";
import { validatePixKey, validateAmount, validateWebhookUrl, normalizePixKey } from "../utils/validation.js";
import { metrics } from "./metrics.js";

export interface WalletState {
  exists: boolean;
  userId: string;
  pixKey: string;
  pixKeyType: string;
  consentGiven: boolean;
  autoWithdraw: boolean;
  balanceCents: number;
  pendingCents: number;
  totalReceivedCents: number;
  totalSentCents: number;
  notifyEnabled: boolean;
  webhookUrl: string;
  webhookType: string;
}

const empty = (userId: string): WalletState => ({
  exists: false,
  userId,
  pixKey: "",
  pixKeyType: "",
  consentGiven: false,
  autoWithdraw: false,
  balanceCents: 0,
  pendingCents: 0,
  totalReceivedCents: 0,
  totalSentCents: 0,
  notifyEnabled: false,
  webhookUrl: "",
  webhookType: ""
});

const walletCache = new AdvancedCache<WalletState>(15_000, 1000);
const inflight = new Map<string, { promise: Promise<WalletState>; invalidated: boolean }>();

function toState(userId: string, doc: WalletDoc | null): WalletState {
  if (!doc) return empty(userId);
  return {
    exists: true,
    userId: doc.userId,
    pixKey: doc.pixKey ?? "",
    pixKeyType: doc.pixKeyType ?? "",
    consentGiven: !!doc.consentGiven,
    autoWithdraw: !!doc.autoWithdraw,
    balanceCents: Number(doc.balanceCents ?? 0),
    pendingCents: Number(doc.pendingCents ?? 0),
    totalReceivedCents: Number(doc.totalReceivedCents ?? 0),
    totalSentCents: Number(doc.totalSentCents ?? 0),
    notifyEnabled: !!doc.notifyEnabled,
    webhookUrl: doc.webhookUrl ?? "",
    webhookType: doc.webhookType ?? ""
  };
}

function cacheKey(userId: string) {
  return `wallet:${userId}`;
}

function setCache(state: WalletState) {
  invalidateWalletCache(state.userId);
  walletCache.set(cacheKey(state.userId), state);
}

export function invalidateWalletCache(userId: string) {
  walletCache.invalidate(cacheKey(userId));
  const pending = inflight.get(userId);
  if (pending) pending.invalidated = true;
}

export async function getWallet(userId: string, opts?: { fresh?: boolean }): Promise<WalletState> {
  const key = cacheKey(userId);
  if (!isDBConnected()) return empty(userId);
  if (!opts?.fresh) {
    const cached = walletCache.get(key);
    if (cached) {
      metrics.trackCacheHit("wallet");
      return { ...cached };
    }
    metrics.trackCacheMiss("wallet");
  }
  const existing = inflight.get(userId);
  if (existing && !existing.invalidated) return existing.promise;

  const entry = { promise: null as unknown as Promise<WalletState>, invalidated: false };
  const p = (async () => {
    const start = Date.now();
    try {
      const doc = await Wallet.findOne({ userId }).lean();
      const state = toState(userId, doc);
      if (!entry.invalidated) walletCache.set(key, state);
      metrics.trackDbQuery("wallet_read", Date.now() - start);
      return state;
    } catch (err) {
      logger.error(`Erro ao buscar wallet userId=${userId} error=${errMsg(err)}`);
      throw err;
    }
  })().finally(() => {
    if (inflight.get(userId) === entry) inflight.delete(userId);
  });

  entry.promise = p;
  inflight.set(userId, entry);
  return p;
}

export async function createWallet(userId: string, username: string, pixKey: string, pixKeyType: string, consent: boolean, autoWithdraw: boolean = false): Promise<WalletState> {
  if (!isDBConnected()) throw new Error("Banco de dados indisponivel.");
  if (!consent) throw new Error("Confirme o consentimento para criar a carteira.");
  const keyValidation = validatePixKey(pixKeyType, pixKey);
  if (!keyValidation.valid) {
    throw new Error(keyValidation.error || "Chave PIX inválida");
  }

  pixKeyType = pixKeyType.trim().toLowerCase();
  const normalized = normalizePixKey(pixKeyType, pixKey);
  const start = Date.now();
  try {
    const doc = await Wallet.findOneAndUpdate(
      { userId },
      {
        $set: {
          discordUsername: username,
          pixKey: normalized,
          pixKeyType,
          consentGiven: consent,
          consentAt: consent ? new Date() : null,
          autoWithdraw
        },
        $setOnInsert: { userId, createdAt: new Date() }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    const state = toState(userId, doc);
    setCache(state);
    metrics.trackDbQuery("wallet_create", Date.now() - start);
    logger.info(`Wallet criada/atualizada userId=${userId} pixKeyType=${pixKeyType}`);
    return state;
  } catch (err) {
    logger.error(`Erro ao criar wallet userId=${userId} error=${errMsg(err)}`);
    throw err;
  }
}

export async function updateWallet(userId: string, patch: Partial<{ pixKey: string; pixKeyType: string; autoWithdraw: boolean; notifyEnabled: boolean; webhookUrl: string; webhookType: string }>): Promise<{ ok: boolean; error?: string }> {
  if (!isDBConnected()) return { ok: false, error: "Banco indisponivel" };
  if (patch.webhookUrl !== undefined) {
    const validation = validateWebhookUrl(patch.webhookUrl);
    if (!validation.valid) return { ok: false, error: validation.error };
  }
  if (patch.pixKey !== undefined || patch.pixKeyType !== undefined) {
    const wallet = await getWallet(userId, { fresh: true });
    const type = (patch.pixKeyType || wallet.pixKeyType).trim().toLowerCase();
    const key = patch.pixKey ?? wallet.pixKey;
    const keyValidation = validatePixKey(type, key);
    if (!keyValidation.valid) {
      return { ok: false, error: keyValidation.error || "Chave PIX inválida" };
    }
    patch = { ...patch, pixKey: normalizePixKey(type, key), pixKeyType: type };
  }

  const start = Date.now();
  try {
    const next = { ...patch };
    if (patch.pixKey !== undefined) {
      next.pixKey = patch.pixKey.trim();
    }
    const result = await Wallet.updateOne({ userId }, { $set: next }, { runValidators: true });
    if (!result.matchedCount) return { ok: false, error: "Carteira nao encontrada" };
    invalidateWalletCache(userId);
    metrics.trackDbQuery("wallet_update", Date.now() - start);
    return { ok: true };
  } catch (err) {
    logger.error(`Erro ao atualizar wallet userId=${userId} error=${errMsg(err)}`);
    return { ok: false, error: errMsg(err) };
  }
}

export async function getHistory(userId: string, limit = 20): Promise<TransactionDoc[]> {
  if (!isDBConnected()) return [];
  const start = Date.now();
  try {
    const safeLimit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(limit, 100)) : 20;
    const txs = await Transaction.find({ userId }).sort({ createdAt: -1 }).limit(safeLimit).select("-raw").lean();
    metrics.trackDbQuery("wallet_history", Date.now() - start);
    return txs;
  } catch (err) {
    logger.error(`Erro ao buscar histórico userId=${userId} error=${errMsg(err)}`);
    return [];
  }
}

export async function generatePix(userId: string, amountCents: number, feeToCustomer = false, customerEmail?: string, description = "Deposito Carteira Pix Bot"): Promise<{ paymentId: string; brCode: string; qrCodeUrl: string | null; amountCents: number; feeCents: number; netCents: number; expiresAt: Date; error?: string }> {
  if (!isDBConnected()) return { paymentId: "", brCode: "", qrCodeUrl: null, amountCents, feeCents: 0, netCents: 0, expiresAt: new Date(), error: "Banco indisponivel" };

  const provider = getProvider();
  const start = Date.now();
  try {
    if (!provider.isConfigured()) throw new Error("Provedor Pix nao configurado");
    const wallet = await getWallet(userId, { fresh: true });
    if (!wallet.exists) throw new Error("Crie sua carteira antes de gerar um Pix");
    const validation = validateAmount(amountCents, provider.minAmountCents, provider.maxAmountCents || Number.MAX_SAFE_INTEGER);
    if (!validation.valid) throw new Error(validation.error);
    const { amountCents: grossCents, feeCents, netCents } = calculateFees(amountCents, feeToCustomer);
    if (provider.maxAmountCents > 0 && grossCents > provider.maxAmountCents) {
      throw new Error(`O total com a taxa excede o limite de R$ ${(provider.maxAmountCents / 100).toFixed(2)}`);
    }
    const payment = await provider.createPayment({
      amountCents: grossCents,
      description,
      externalId: `${userId}_${randomUUID()}`,
      expiresInSec: 15 * 60,
      customer: customerEmail ? { email: customerEmail } : undefined
    });

    if (!payment.id || !payment.brCode || payment.amountCents !== grossCents) {
      throw new Error("Resposta de cobranca invalida do provedor");
    }
    const expiresAt = payment.expiresAt || new Date(Date.now() + 15 * 60 * 1000);
    await withDBTransaction(async (session) => {
      await PendingPayment.create([{
        userId,
        paymentId: payment.id,
        amountCents: grossCents,
        netCents,
        feeCents,
        brCode: payment.brCode,
        status: "pending",
        expiresAt
      }], { session });
      const result = await Wallet.updateOne({ userId }, { $inc: { pendingCents: grossCents } }, { session });
      if (!result.matchedCount) throw new Error("Carteira nao encontrada");
    });
    invalidateWalletCache(userId);
    metrics.trackPayment("deposit_created", grossCents);
    metrics.trackDbQuery("deposit_create", Date.now() - start);

    return {
      paymentId: payment.id,
      brCode: payment.brCode,
      qrCodeUrl: payment.qrCodeUrl || null,
      amountCents: grossCents,
      feeCents,
      netCents,
      expiresAt
    };
  } catch (err) {
    logger.error(`Erro ao gerar Pix userId=${userId} amountCents=${amountCents} error=${errMsg(err)}`);
    const msg = err instanceof Error ? err.message : "Falha ao gerar cobrança Pix";
    return { paymentId: "", brCode: "", qrCodeUrl: null, amountCents, feeCents: 0, netCents: 0, expiresAt: new Date(), error: msg };
  }
}

export async function sendPix(userId: string, amountCents: number, pixKey: string, pixKeyType: string, description?: string, options?: { automatic?: boolean }): Promise<{ ok: boolean; withdrawalId?: string; error?: string; waitMs?: number }> {
  if (!isDBConnected()) return { ok: false, error: "Banco indisponivel" };
  const validation = validateAmount(amountCents, env.withdrawMinCents, Number.MAX_SAFE_INTEGER);
  if (!validation.valid) return { ok: false, error: validation.error };
  const keyValidation = validatePixKey(pixKeyType, pixKey);
  if (!keyValidation.valid) {
    return { ok: false, error: keyValidation.error || "Chave PIX invalida" };
  }
  pixKeyType = pixKeyType.trim().toLowerCase();
  pixKey = normalizePixKey(pixKeyType, pixKey);

  const provider = getProvider();
  if (!provider.isConfigured()) return { ok: false, error: "Provedor Pix nao configurado" };
  if (amountCents < provider.minAmountCents) return { ok: false, error: "Valor abaixo do minimo do provedor" };
  const operationId = randomUUID();
  const withdrawalDescription = description || "Saque Carteira Pix Bot";
  const start = Date.now();
  try {
    await withDBTransaction(async (session) => {
      const result = await Wallet.updateOne(
        {
          userId,
          balanceCents: { $gte: amountCents },
          ...(options?.automatic ? { autoWithdraw: true, consentGiven: true, pixKey, pixKeyType } : {})
        },
        { $inc: { balanceCents: -amountCents, totalSentCents: amountCents } },
        { session }
      );
      if (!result.modifiedCount) throw new Error(options?.automatic ? "Saldo ou configuracao do saque automatico alterados" : "Saldo insuficiente ou carteira nao encontrada");
      await Transaction.create([{
        userId,
        kind: "withdrawal",
        operationId,
        refId: operationId,
        status: "processing",
        amountCents,
        netCents: amountCents,
        feeCents: 0,
        pixKey,
        pixKeyType,
        description: withdrawalDescription
      }], { session });
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Falha ao reservar saldo" };
  }
  invalidateWalletCache(userId);

  try {
    const withdrawal = await provider.createWithdrawal({
      amountCents,
      pixKey,
      pixKeyType: pixKeyType as PixKeyType,
      description: withdrawalDescription,
      idempotencyKey: operationId
    });
    if (!withdrawal.id) throw new Error("Provedor nao retornou identificador do saque");
    if (withdrawal.status === "failed" || withdrawal.status === "cancelled") {
      await releaseWithdrawal(operationId, withdrawal.status, withdrawal.id);
      return { ok: false, error: "Saque recusado pelo provedor; saldo devolvido" };
    }
    const result = await Transaction.updateOne(
      { operationId, status: "processing" },
      { $set: { refId: withdrawal.id, status: withdrawal.status } }
    );
    if (!result.matchedCount) throw new Error("Falha ao registrar resposta do saque");
    metrics.trackPayment("withdrawal_created", amountCents);
    metrics.trackDbQuery("withdrawal_create", Date.now() - start);
    logger.info(`Saque criado userId=${userId} amountCents=${amountCents} withdrawalId=${withdrawal.id}`);
    return { ok: true, withdrawalId: withdrawal.id };
  } catch (err) {
    logger.error(`Erro no saque userId=${userId} operationId=${operationId} error=${errMsg(err)}`);
    if (err instanceof ProviderError && !err.outcomeUnknown && [400, 401, 403, 404, 422, 429].includes(err.status)) {
      try {
        await releaseWithdrawal(operationId, "failed");
        return { ok: false, error: err.message };
      } catch (releaseError) {
        logger.error(`Falha ao devolver reserva operationId=${operationId} error=${errMsg(releaseError)}`);
      }
    }
    await Transaction.updateOne({ operationId, status: "processing" }, { $set: { status: "unknown" } }).catch((updateError) => {
      logger.error(`Falha ao registrar saque incerto operationId=${operationId} error=${errMsg(updateError)}`);
    });
    return { ok: false, error: `Saque em verificacao. O saldo permanece reservado para evitar envio duplicado. Referencia: ${operationId}` };
  } finally {
    invalidateWalletCache(userId);
  }
}

async function releaseWithdrawal(operationId: string, status: string, refId?: string): Promise<void> {
  await withDBTransaction(async (session) => {
    const transaction = await Transaction.findOneAndUpdate(
      { operationId, status: { $in: ["processing", "unknown"] } },
      { $set: { status, ...(refId ? { refId } : {}) } },
      { session, new: true }
    ).lean();
    if (!transaction) return;
    const result = await Wallet.updateOne(
      { userId: transaction.userId },
      { $inc: { balanceCents: transaction.amountCents, totalSentCents: -transaction.amountCents } },
      { session }
    );
    if (!result.matchedCount) throw new Error("Carteira nao encontrada ao devolver reserva");
  });
}

export function calculateFees(amountCents: number, feeToCustomer = false): CalcResult {
  const provider = getProvider();
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("Valor invalido");
  let grossCents = amountCents;
  if (feeToCustomer) {
    for (let i = 0; i < 100; i++) {
      const next = amountCents + provider.estimateFee(grossCents);
      if (next === grossCents) break;
      if (!Number.isSafeInteger(next) || next < grossCents || i === 99) throw new Error("Nao foi possivel calcular a taxa");
      grossCents = next;
    }
  }
  const feeCents = provider.estimateFee(grossCents);
  if (!Number.isSafeInteger(feeCents) || feeCents < 0 || feeCents >= grossCents) throw new Error("Taxa invalida para este valor");
  const requestedCents = amountCents;
  const feePercent = requestedCents > 0 ? (feeCents / requestedCents) * 100 : 0;
  return {
    amountCents: grossCents,
    requestedCents,
    feeCents,
    netCents: grossCents - feeCents,
    feePercent,
    feeToCustomer
  };
}

export async function toggleAutoWithdraw(userId: string, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
  return updateWallet(userId, { autoWithdraw: enabled });
}

export async function withdrawToSavedKey(userId: string, amountCents: number): ReturnType<typeof sendPix> {
  const wallet = await getWallet(userId, { fresh: true });
  if (!wallet.exists || !wallet.pixKey) {
    throw new Error("Chave PIX nao configurada");
  }
  return sendPix(userId, amountCents, wallet.pixKey, wallet.pixKeyType);
}

export async function updateWalletKey(userId: string, pixKey: string, pixKeyType: string): Promise<{ ok: boolean; error?: string; waitMs?: number }> {
  return updateWallet(userId, { pixKey, pixKeyType });
}

export function fmtCooldown(ms: number): string {
  if (ms <= 0) return "agora";
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return rs ? `${m}m ${rs}s` : `${m}m`;
}

export interface CalcResult {
  amountCents: number;
  requestedCents: number;
  feeCents: number;
  netCents: number;
  feePercent: number;
  feeToCustomer?: boolean;
}
