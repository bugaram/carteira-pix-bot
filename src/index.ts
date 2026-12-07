import { Client, Events, GatewayIntentBits, ActivityType } from "discord.js";
import { env } from "./config/env.js";
import { applyBrandColor } from "./config/appConfig.js";
import { registerAll, commandsJSON } from "./commands/index.js";
import { registerInteractions, stopInteractions } from "./events/interactions.js";
import { connectDB, disconnectDB, isDBConnected } from "./database/index.js";
import { setupWebhook, stopWebhook } from "./webhooks/index.js";
import { startPaymentPolling, stopPaymentPolling } from "./rotines/paymentManager.js";
import { startAutoWithdraw, stopAutoWithdraw } from "./rotines/autoWithdraw.js";
import { setupCustomEmojis } from "./services/emojiSetup.js";
import { setNotifyClient } from "./services/notifyPix.js";
import { logger, errMsg } from "./utils/structuredLogger.js";

applyBrandColor(env.brandColor);
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
let shuttingDown: Promise<void> | null = null;
let initialization: Promise<void> | null = null;
let startup: Promise<void> | null = null;
const initializationController = new AbortController();

async function initialize(): Promise<void> {
  if (shuttingDown || !client.isReady()) return;
  logger.info(`Carteira Pix Bot online tag=${client.user.tag} guilds=${client.guilds.cache.size}`);
  client.user.setPresence({
    activities: [{ name: "Carteira Pix | /carteira", type: ActivityType.Watching }],
    status: "online"
  });
  setNotifyClient(client);
  await setupWebhook();
  if (shuttingDown) return;
  if (isDBConnected()) {
    startPaymentPolling();
    startAutoWithdraw();
  }

  try {
    const body = commandsJSON();
    if (env.guildId) {
      const guild = await client.guilds.fetch(env.guildId);
      await guild.commands.set(body);
      logger.info(`Comandos registrados na guild guildId=${env.guildId} count=${body.length}`);
    } else {
      await client.application.commands.set(body);
      logger.info(`Comandos registrados globalmente count=${body.length}`);
    }
  } catch (error) {
    logger.error(`Falha ao registrar comandos error=${errMsg(error)}`);
  }
  if (!shuttingDown) await setupCustomEmojis(client, initializationController.signal);
}

async function shutdown(exitCode = 0): Promise<void> {
  if (shuttingDown) return shuttingDown;
  initializationController.abort();
  process.exitCode = exitCode;
  const deadline = setTimeout(() => {
    logger.error("Tempo limite ao encerrar o bot");
    process.exit(1);
  }, 30_000);
  deadline.unref();
  shuttingDown = Promise.resolve().then(async () => {
    const stopped = await Promise.allSettled([stopInteractions(client), stopAutoWithdraw(), stopPaymentPolling(), stopWebhook()]);
    if (startup) await startup.catch(() => undefined);
    if (initialization) await initialization.catch(() => undefined);
    await client.destroy();
    await disconnectDB();
    if (stopped.some(result => result.status === "rejected")) throw new Error("Falha ao drenar uma rotina durante encerramento");
    logger.info("Carteira Pix Bot encerrado");
  }).catch((error) => {
    logger.error(`Falha ao encerrar error=${errMsg(error)}`);
    process.exitCode = 1;
  }).finally(() => { clearTimeout(deadline); });
  return shuttingDown;
}

client.once(Events.ClientReady, () => {
  initialization = initialize();
  void initialization.catch((error) => {
    logger.error(`Falha na inicializacao error=${errMsg(error)}`);
    void shutdown(1);
  });
});
client.on(Events.Error, (error) => logger.error(`Erro do Discord error=${errMsg(error)}`));
process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });

async function main(): Promise<void> {
  logger.info("Iniciando Carteira Pix Bot version=1.0.0");
  registerAll();
  registerInteractions(client);
  await connectDB();
  if (!shuttingDown) await client.login(env.token);
}

startup = main();
void startup.catch((error) => {
  logger.error(`Erro fatal na inicializacao error=${errMsg(error)}`);
  void shutdown(1);
});
