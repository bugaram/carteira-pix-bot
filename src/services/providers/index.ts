

import { env } from "../../config/env.js";
import type { PaymentProvider } from "./types.js";
import { ZPayProvider } from "./zpay.js";

const instances = new Map<string, PaymentProvider>();

function build(name: string): PaymentProvider {
  switch (name.toLowerCase()) {
    case "zpay":
      return new ZPayProvider();

    default:
      throw new Error(`Provedor desconhecido: ${name}. Implemente a interface PaymentProvider e registre aqui.`);
  }
}

export function getProvider(): PaymentProvider {
  const name = (env.paymentProvider || "zpay").toLowerCase();
  let p = instances.get(name);
  if (!p) {
    p = build(name);
    instances.set(name, p);
  }
  return p;
}

export { ProviderError } from "./types.js";
export type { PaymentProvider, ProviderPayment, ProviderWithdrawal, ProviderBalance, WebhookEvent, CreatePaymentInput, CreateWithdrawalInput, PaymentStatus, WithdrawalStatus, PixKeyType } from "./types.js";
