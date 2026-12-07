import crypto from "node:crypto";
import { ZPay, ZPayError, type PixKeyType as ZPayPixKeyType } from "@isnouu/zpay-sdk";
import { env } from "../../config/env.js";
import { logger } from "../../utils/structuredLogger.js";
import { normalizePixKey, validatePixKey, validateAmount } from "../../utils/validation.js";
import { metrics } from "../metrics.js";
import { apiLimiter } from "../rateLimiter.js";
import type {
  PaymentProvider, CreatePaymentInput, ProviderPayment, CreateWithdrawalInput,
  ProviderWithdrawal, ProviderBalance, WebhookEvent, PaymentStatus, PixKeyType,
} from "./types.js";
import { ProviderError } from "./types.js";

const TIMEOUT_MS = 12_000;
export const ZPAY_MIN_CENTS = 500;
export const ZPAY_MAX_CENTS = 200_00;

function calcFeeCents(amountCents: number): number {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new ProviderError("zpay", "Valor inválido.", 400);
  if ((env.zpayAccountType || "white").toLowerCase() === "black") {
    return 150 + Math.ceil((amountCents * 600) / 10000);
  }
  return amountCents <= 100_00 ? 50 : 50 + Math.ceil((amountCents * 100) / 10000);
}

function mapStatus(raw: unknown): PaymentStatus {
  const status = String(raw ?? "").trim().toLowerCase();
  if (["paid", "completed", "confirmed", "approved"].includes(status)) return "paid";
  if (["expired", "timeout"].includes(status)) return "expired";
  if (["cancelled", "canceled", "voided"].includes(status)) return "cancelled";
  if (["failed", "error", "rejected"].includes(status)) return "failed";
  if (["refunded", "chargeback"].includes(status)) return "refunded";
  return "pending";
}

function mapWithdrawalStatus(raw: unknown): ProviderWithdrawal["status"] {
  const status = String(raw ?? "").trim().toLowerCase();
  if (["completed", "paid", "sent", "confirmed"].includes(status)) return "completed";
  if (["failed", "error", "rejected"].includes(status)) return "failed";
  if (["cancelled", "canceled"].includes(status)) return "cancelled";
  return "pending";
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ProviderError("zpay", "Resposta inválida do provedor.", 502);
  return value as Record<string, unknown>;
}

function identifier(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 256) throw new ProviderError("zpay", "Identificador inválido do provedor.", 502);
  return value.trim();
}

function money(value: unknown, inCents = false): number {
  if ((typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value))) {
    throw new ProviderError("zpay", "Valor monetário inválido do provedor.", 502);
  }
  const scaled = Number(value) * (inCents ? 1 : 100);
  const cents = Math.round(scaled);
  if (!Number.isSafeInteger(cents) || cents < 0 || Math.abs(scaled - cents) > 1e-6) throw new ProviderError("zpay", "Valor monetário inválido do provedor.", 502);
  return cents;
}

function amount(record: Record<string, unknown>, centsField: string, reaisField: string, fallback?: number): number {
  if (record[centsField] != null) return money(record[centsField], true);
  if (record[reaisField] != null) return money(record[reaisField]);
  if (fallback !== undefined) return fallback;
  throw new ProviderError("zpay", "Valor ausente na resposta do provedor.", 502);
}

function date(value: unknown): Date | null {
  if (typeof value !== "string" && typeof value !== "number" && !(value instanceof Date)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function keyType(value: unknown): PixKeyType {
  const type = String(value ?? "").trim().toLowerCase();
  if (type === "telefone") return "phone";
  if (type === "chave_aleatoria" || type === "evp") return "random";
  return isPixKeyType(type) ? type : "random";
}

function stableKey(value: string | undefined): string {
  if (!value || !value.trim() || value.length > 120) throw new ProviderError("zpay", "Informe uma referência de idempotência estável, com até 120 caracteres.", 400);
  return value.trim();
}

export class ZPayProvider implements PaymentProvider {
  readonly name = "zpay";
  readonly minAmountCents = ZPAY_MIN_CENTS;
  readonly maxAmountCents = ZPAY_MAX_CENTS;
  private client: ZPay | null = null;

  private getClient(): ZPay {
    if (this.client) return this.client;
    if (!this.isConfigured()) throw new ProviderError("zpay", "Provedor de pagamento não configurado.", 503);
    this.client = new ZPay({
      clientId: env.zpayClientId,
      clientSecret: env.zpayClientSecret,
      baseUrl: env.zpayApiUrl || "https://zpaysolution.com/api/v1",
      timeoutMs: TIMEOUT_MS,
    });
    return this.client;
  }

  isConfigured(): boolean {
    return Boolean(env.zpayClientId?.trim() && env.zpayClientSecret?.trim());
  }

  estimateFee(amountCents: number): number {
    return calcFeeCents(amountCents);
  }

  private async request<T>(op: string, fn: () => Promise<T>, mutating = false): Promise<T> {
    const rateKey = "zpay";
    if (!apiLimiter.check(rateKey)) throw new ProviderError("zpay", `Muitas requisições. Aguarde ${Math.ceil(apiLimiter.getWaitTime(rateKey) / 1000)}s.`, 429);
    const start = Date.now();
    try {
      const result = await fn();
      metrics.trackApiResponse(`zpay_${op}`, 200, Date.now() - start);
      return result;
    } catch (error) {
      if (error instanceof ProviderError) {
        if (mutating && error.status >= 500) error.outcomeUnknown = true;
        throw error;
      }
      const status = error instanceof ZPayError ? error.status : 0;
      const outcomeUnknown = mutating && (!(error instanceof ZPayError) || error.outcomeUnknown || status >= 500 || [408, 409, 429].includes(status));
      metrics.trackApiResponse(`zpay_${op}`, status || 500, Date.now() - start);
      logger.error("zpay", "Falha na operação do provedor", { op, status, outcomeUnknown });
      const message = outcomeUnknown
        ? "Resultado da operação ainda desconhecido. Não repita; aguarde a conciliação."
        : status === 429 ? "Provedor temporariamente limitado. Aguarde antes de continuar."
        : "Não foi possível concluir a operação no provedor.";
      throw new ProviderError("zpay", message, status, undefined, outcomeUnknown);
    }
  }

  async createPayment(input: CreatePaymentInput): Promise<ProviderPayment> {
    const validation = validateAmount(input.amountCents, this.minAmountCents, this.maxAmountCents);
    if (!validation.valid) throw new ProviderError("zpay", validation.error!, 400);
    const client = this.getClient();
    const idempotencyKey = stableKey(input.externalId ?? crypto.randomUUID());
    return this.request("createPayment", async () => this.normalizePayment(await client.payments.create({
      amount: input.amountCents / 100,
      idempotencyKey,
      payerName: input.customer?.name || "Cliente Carteira Pix Bot",
      payerEmail: input.customer?.email,
      payerPhone: input.customer?.phone,
      payerDocument: input.customer?.document,
      description: input.description || "Deposito Carteira Pix Bot",
    })), true);
  }

  async getPayment(id: string): Promise<ProviderPayment> {
    const client = this.getClient();
    return this.request("getPayment", async () => this.normalizePayment(await client.payments.get(identifier(id))));
  }

  async listPayments(params: { status?: PaymentStatus; limit?: number }): Promise<ProviderPayment[]> {
    const client = this.getClient();
    const limit = params.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ProviderError("zpay", "Limite de consulta inválido.", 400);
    return this.request("listPayments", async () => {
      const page = await client.donations.list({ status: params.status, limit });
      if (!Array.isArray(page.items)) throw new ProviderError("zpay", "Lista inválida do provedor.", 502);
      return page.items.map((item) => this.normalizePayment(item));
    });
  }

  async createWithdrawal(input: CreateWithdrawalInput): Promise<ProviderWithdrawal> {
    const validation = validateAmount(input.amountCents, this.minAmountCents, Number.MAX_SAFE_INTEGER);
    if (!validation.valid) throw new ProviderError("zpay", validation.error!, 400);
    const keyValidation = validatePixKey(input.pixKeyType, input.pixKey);
    if (!keyValidation.valid) throw new ProviderError("zpay", keyValidation.error!, 400);
    const idempotencyKey = stableKey(input.idempotencyKey);
    const pixKey = normalizePixKey(input.pixKeyType, input.pixKey);
    const types: Record<PixKeyType, ZPayPixKeyType> = { cpf: "CPF", cnpj: "CNPJ", email: "EMAIL", phone: "TELEFONE", random: "CHAVE_ALEATORIA" };
    const client = this.getClient();
    return this.request("createWithdrawal", async () => {
      const raw = await client.cashouts.create({
        amount: input.amountCents / 100,
        pixKey,
        pixKeyType: types[input.pixKeyType],
        description: input.description || "Saque Carteira Pix Bot",
        idempotencyKey,
      });
      return this.normalizeWithdrawal(raw, { pixKey, pixKeyType: input.pixKeyType });
    }, true);
  }

  async getWithdrawal(id: string): Promise<ProviderWithdrawal> {
    const client = this.getClient();
    return this.request("getWithdrawal", async () => this.normalizeWithdrawal(await client.cashouts.get(identifier(id))));
  }

  async getBalance(): Promise<ProviderBalance> {
    const client = this.getClient();
    return this.request("getBalance", async () => {
      const raw = await client.account.stats();
      const availableCents = amount(raw, "availableCents", raw.available != null ? "available" : "balance");
      const pendingCents = amount(raw, "pendingCents", "pending", 0);
      const totalCents = availableCents + pendingCents;
      if (!Number.isSafeInteger(totalCents)) throw new ProviderError("zpay", "Saldo inválido do provedor.", 502);
      return { availableCents, pendingCents, totalCents, raw };
    });
  }

  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, rawBody: string | Buffer): boolean {
    const secret = env.zpayWebhookSecret;
    if (!secret) return false;
    const sig = headerStr(headers, "x-zpay-signature") || headerStr(headers, "x-signature");
    const timestamp = headerStr(headers, "x-zpay-timestamp");
    if (!timestamp || !/^\d{1,16}$/.test(timestamp)) return false;
    const seconds = Number(timestamp);
    if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
    if (!sig || !/^(?:sha256=)?[a-f0-9]{64}$/i.test(sig)) return false;
    const received = Buffer.from(sig.replace(/^sha256=/i, ""), "hex");
    const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest();
    return received.length === expected.length && crypto.timingSafeEqual(received, expected);
  }

  parseWebhookEvent(event: string, data: unknown): WebhookEvent | null {
    const e = String(event || "").trim().toLowerCase();
    try {
      const envelope = record(data);
      if (envelope.livemode === false) return null;
      const d = envelope.data === undefined ? envelope : record(envelope.data);
      if (["payment.paid", "payment.completed", "payment.confirmed"].includes(e)) {
        const amountCents = amount(d, "amountCents", "amount");
        const feeCents = amount(d, "feeCents", "fee", 0);
        if (amountCents <= 0 || feeCents > amountCents) return null;
        const payer = d.payer && typeof d.payer === "object" ? record(d.payer) : {};
        const customer = d.customer && typeof d.customer === "object" ? record(d.customer) : {};
        const payerName = d.payerName ?? payer.name ?? customer.name;
        return { kind: "payment.paid", paymentId: identifier(d.id ?? d.paymentId), amountCents, feeCents, netCents: amountCents - feeCents, payerName: typeof payerName === "string" ? payerName : undefined, raw: data };
      }
      if (["payment.expired", "payment.timeout"].includes(e)) return { kind: "payment.expired", paymentId: identifier(d.id ?? d.paymentId), raw: data };
      if (["payment.failed", "payment.cancelled", "payment.canceled"].includes(e)) return { kind: "payment.failed", paymentId: identifier(d.id ?? d.paymentId), raw: data };
      if (["withdraw.completed", "withdrawal.completed", "withdrawal.paid", "withdrawal.sent", "cashout.completed", "cashout.paid"].includes(e)) {
        const endToEnd = d.endToEnd ?? d.e2e;
        return { kind: "withdrawal.completed", withdrawalId: identifier(d.id ?? d.withdrawalId ?? d.transactionId), endToEnd: typeof endToEnd === "string" ? endToEnd : undefined, raw: data };
      }
      if (["withdraw.failed", "withdraw.cancelled", "withdrawal.failed", "withdrawal.cancelled", "cashout.failed", "cashout.cancelled"].includes(e)) return { kind: "withdrawal.failed", withdrawalId: identifier(d.id ?? d.withdrawalId ?? d.transactionId), raw: data };
    } catch {
      return null;
    }
    return null;
  }

  private normalizePayment(raw: unknown): ProviderPayment {
    const r = record(raw);
    const amountCents = amount(r, "amountCents", "amount");
    const feeCents = amount(r, "feeCents", "fee", 0);
    if (amountCents <= 0 || feeCents > amountCents) throw new ProviderError("zpay", "Valores inválidos do provedor.", 502);
    const pix = r.pix && typeof r.pix === "object" ? record(r.pix) : {};
    const brCode = r.brCode ?? r.copyPaste ?? pix.brCode ?? r.copyAndPaste ?? "";
    const qrCodeUrl = r.qrCodeUrl ?? r.qrcodeUrl ?? pix.qrCodeUrl;
    return {
      id: identifier(r.id ?? r.paymentId), status: mapStatus(r.status), amountCents, feeCents,
      netCents: amountCents - feeCents, brCode: typeof brCode === "string" ? brCode : "",
      qrCodeUrl: typeof qrCodeUrl === "string" ? qrCodeUrl : null,
      expiresAt: date(r.expiresAt), createdAt: date(r.createdAt), paidAt: date(r.paidAt), raw,
    };
  }

  private normalizeWithdrawal(raw: unknown, fallback?: { pixKey: string; pixKeyType: PixKeyType }): ProviderWithdrawal {
    const r = record(raw);
    const amountCents = amount(r, "amountCents", "amount");
    const feeCents = amount(r, "feeCents", "fee", 0);
    if (amountCents <= 0) throw new ProviderError("zpay", "Valor inválido do provedor.", 502);
    const dest = r.destination && typeof r.destination === "object" ? record(r.destination) : {};
    const endToEnd = r.endToEnd ?? r.e2e;
    return {
      id: identifier(r.id ?? r.withdrawalId ?? r.transactionId), status: mapWithdrawalStatus(r.status), amountCents, feeCents,
      pixKey: String(dest.pixKey ?? r.pixKey ?? fallback?.pixKey ?? ""),
      pixKeyType: keyType(dest.pixKeyType ?? r.pixKeyType ?? fallback?.pixKeyType),
      endToEnd: typeof endToEnd === "string" ? endToEnd : undefined,
      createdAt: date(r.createdAt), raw,
    };
  }
}

function headerStr(headers: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const entry = Object.entries(headers).find(([name]) => name.toLowerCase() === key);
  const value = entry?.[1];
  return typeof value === "string" ? value : undefined;
}

function isPixKeyType(value: string): value is PixKeyType {
  return ["cpf", "cnpj", "email", "phone", "random"].includes(value);
}
