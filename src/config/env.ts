import "dotenv/config";

function req(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value || !value.trim()) {
    throw new Error(`Variavel de ambiente obrigatoria ausente: ${name}`);
  }
  return value.trim();
}

function opt(name: string, fallback = ""): string {
  return (process.env[name] ?? fallback).trim();
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Variavel ${name} deve ser um inteiro positivo.`);
  return n;
}

function bool(name: string, fallback = false): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(value)) return true;
  if (["0", "false", "no", "off"].includes(value)) return false;
  throw new Error(`Variavel ${name} deve ser true ou false.`);
}

const port = num("PORT", 3452);
if (port > 65535) throw new Error("PORT deve estar entre 1 e 65535.");
const webhookPath = opt("WEBHOOK_PATH", "/webhook/zpay");
if (!/^\/[a-zA-Z0-9/_-]+$/.test(webhookPath) || webhookPath.startsWith("//")) {
  throw new Error("WEBHOOK_PATH deve ser um caminho HTTP absoluto sem parametros.");
}
const zpayAccountType = opt("ZPAY_ACCOUNT_TYPE", "white").toLowerCase() || "white";
if (zpayAccountType !== "white" && zpayAccountType !== "black") throw new Error("ZPAY_ACCOUNT_TYPE deve ser white ou black.");

export const env = {

  token: req("DISCORD_TOKEN"),
  clientId: req("CLIENT_ID"),
  guildId: opt("GUILD_ID"),


  paymentProvider: opt("PAYMENT_PROVIDER", "zpay"),


  zpayClientId: opt("ZPAY_CLIENT_ID", ""),
  zpayClientSecret: opt("ZPAY_CLIENT_SECRET", ""),
  zpayApiUrl: opt("ZPAY_API_URL", "https://zpaysolution.com/api/v1"),
  zpayAccountType,
  zpayWebhookSecret: opt("ZPAY_WEBHOOK_SECRET", ""),


  mongoUri: opt("MONGODB_URI", "mongodb://127.0.0.1:27017/aetherpay"),
  mongoOffline: bool("MONGODB_OFFLINE", false),


  port,
  webhookPath,


  withdrawMinCents: Math.max(100, num("WITHDRAW_MIN_CENTS", 1000)),
  autoWithdrawThreshold: Math.max(100, num("AUTO_WITHDRAW_THRESHOLD_CENTS", 2000)),

  emojiColor: opt("EMOJI_COLOR", "#FFFFFF"),
  brandColor: opt("BRAND_COLOR", "#2596be")
} as const;
