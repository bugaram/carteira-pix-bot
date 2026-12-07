import { Wallet, isDBConnected } from "../database/index.js";
import { getProvider } from "../services/providers/index.js";
import { sendPix } from "../services/walletService.js";
import { env } from "../config/env.js";
import { AUTO_WITHDRAW_POLL_MS } from "../config/appConfig.js";
import { logger, errMsg } from "../utils/structuredLogger.js";
import { metrics } from "../services/metrics.js";

let interval: ReturnType<typeof setInterval> | null = null;
let running: Promise<void> | null = null;

async function runAutoWithdraw(): Promise<void> {
  if (!isDBConnected()) return;
  const provider = getProvider();
  if (!provider.isConfigured()) return;
  const minimum = Math.max(env.autoWithdrawThreshold, env.withdrawMinCents, provider.minAmountCents);
  const balance = await provider.getBalance();
  let realBalance = balance.availableCents;
  if (!Number.isSafeInteger(realBalance) || realBalance < minimum) return;

  const candidates = Wallet.find({
    autoWithdraw: true,
    consentGiven: true,
    pixKey: { $ne: "" },
    balanceCents: { $gte: minimum }
  }).select("userId balanceCents pixKey pixKeyType").sort({ updatedAt: 1 }).cursor();
  let count = 0;
  try {
    for await (const wallet of candidates) {
      if (!interval || !isDBConnected() || realBalance < minimum) break;
      const amountCents = Math.min(wallet.balanceCents, realBalance);
      if (!Number.isSafeInteger(amountCents) || amountCents < minimum) continue;
      const result = await sendPix(wallet.userId, amountCents, wallet.pixKey, wallet.pixKeyType, "Saque automatico Carteira Pix Bot", { automatic: true });
      count++;
      if (result.ok) {
        realBalance -= amountCents;
        metrics.trackPayment("auto_withdraw", amountCents);
        logger.info(`Saque automatico criado userId=${wallet.userId} withdrawalId=${result.withdrawalId}`);
      } else {
        logger.warn(`Saque automatico nao concluido userId=${wallet.userId} error=${result.error}`);
        metrics.trackError("auto_withdraw_error");
        if (result.error?.includes("reservado")) break;
      }
    }
  } finally {
    await candidates.close();
    metrics.setGauge("auto_withdraw_candidates", count);
  }
}

export function startAutoWithdraw(): void {
  if (interval) return;
  interval = setInterval(() => {
    if (running) return;
    running = runAutoWithdraw().catch((error) => {
      logger.error(`Erro no saque automatico error=${errMsg(error)}`);
      metrics.trackError("auto_withdraw_loop_error");
    }).finally(() => { running = null; });
  }, AUTO_WITHDRAW_POLL_MS);
  interval.unref();
  logger.info(`Saques automaticos iniciados intervalMs=${AUTO_WITHDRAW_POLL_MS}`);
}

export async function stopAutoWithdraw(): Promise<void> {
  if (interval) clearInterval(interval);
  interval = null;
  await running;
}
