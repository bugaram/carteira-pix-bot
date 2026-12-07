import type { Request } from "express";
import { env } from "../config/env.js";
import { getProvider } from "../services/providers/index.js";

export type WebhookRequest = Request & { rawBody?: Buffer };

export function verifySignature(req: WebhookRequest): boolean {
  if (!env.zpayWebhookSecret.trim() || !Buffer.isBuffer(req.rawBody)) return false;
  return getProvider().verifyWebhookSignature(req.headers, req.rawBody);
}
