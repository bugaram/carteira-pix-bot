

export type PaymentStatus = "pending" | "paid" | "expired" | "cancelled" | "failed" | "refunded";
export type WithdrawalStatus = "pending" | "completed" | "failed" | "cancelled";
export type PixKeyType = "cpf" | "cnpj" | "email" | "phone" | "random";

export interface CreatePaymentInput {

  amountCents: number;

  description?: string;

  externalId?: string;

  expiresInSec?: number;

  customer?: { name?: string; email?: string; phone?: string; document?: string };
}

export interface ProviderPayment {
  id: string;
  status: PaymentStatus;
  amountCents: number;
  feeCents: number;
  netCents: number;
  brCode: string;
  qrCodeUrl: string | null;
  expiresAt: Date | null;
  createdAt: Date | null;
  paidAt: Date | null;

  raw: unknown;
}

export interface CreateWithdrawalInput {
  amountCents: number;
  pixKey: string;
  pixKeyType: PixKeyType;
  description?: string;

  idempotencyKey: string;
}

export interface ProviderWithdrawal {
  id: string;
  status: WithdrawalStatus;
  amountCents: number;
  feeCents: number;
  pixKey: string;
  pixKeyType: PixKeyType;
  endToEnd?: string;
  createdAt: Date | null;
  raw: unknown;
}

export interface ProviderBalance {
  availableCents: number;
  pendingCents: number;
  totalCents: number;
  raw: unknown;
}

export interface PaymentProvider {

  readonly name: string;


  isConfigured(): boolean;


  createPayment(input: CreatePaymentInput): Promise<ProviderPayment>;


  getPayment(id: string): Promise<ProviderPayment>;


  listPayments?(params: { status?: PaymentStatus; limit?: number }): Promise<ProviderPayment[]>;


  createWithdrawal(input: CreateWithdrawalInput): Promise<ProviderWithdrawal>;


  getWithdrawal(id: string): Promise<ProviderWithdrawal>;


  getBalance(): Promise<ProviderBalance>;


  verifyWebhookSignature(headers: Record<string, string | string[] | undefined>, rawBody: string | Buffer): boolean;


  parseWebhookEvent(event: string, data: unknown): WebhookEvent | null;


  estimateFee(amountCents: number): number;


  readonly minAmountCents: number;


  readonly maxAmountCents: number;
}

export interface WebhookEvent {
  kind: "payment.paid" | "payment.expired" | "payment.failed" | "withdrawal.completed" | "withdrawal.failed";
  paymentId?: string;
  withdrawalId?: string;
  amountCents?: number;
  netCents?: number;
  feeCents?: number;
  payerName?: string;
  endToEnd?: string;
  raw: unknown;
}

export class ProviderError extends Error {
  status: number;
  provider: string;
  fields?: Record<string, string>;
  outcomeUnknown: boolean;
  constructor(provider: string, msg: string, status: number, fields?: Record<string, string>, outcomeUnknown = false) {
    super(msg);
    this.name = "ProviderError";
    this.provider = provider;
    this.status = status;
    this.fields = fields;
    this.outcomeUnknown = outcomeUnknown;
  }
}
