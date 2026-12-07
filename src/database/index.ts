import mongoose, { type ClientSession } from "mongoose";
import { env } from "../config/env.js";
import { logger } from "../utils/structuredLogger.js";
import { Wallet } from "./models/Wallet.js";
import { Transaction } from "./models/Transaction.js";
import { PendingPayment } from "./models/PendingPayment.js";

export { Wallet, Transaction, PendingPayment };

let transactionsReady = false;
let connectPromise: Promise<boolean> | null = null;

export async function connectDB(): Promise<boolean> {
  if (env.mongoOffline) {
    logger.warn("db", "Modo offline: operacoes financeiras indisponiveis");
    return false;
  }

  if (isDBConnected()) return true;
  if (connectPromise) return connectPromise;

  connectPromise = (async () => {
    try {
      await mongoose.connect(env.mongoUri, {
        serverSelectionTimeoutMS: 15_000,
        connectTimeoutMS: 15_000,
        family: 4
      });
      const topology = await mongoose.connection.db!.admin().command({ hello: 1 });
      if (!topology.setName && topology.msg !== "isdbgrid") {
        await mongoose.disconnect();
        throw new Error("Operacoes financeiras exigem MongoDB replica set ou Atlas para transacoes atomicas.");
      }
      await Promise.all([Wallet.init(), Transaction.init(), PendingPayment.init()]);
      transactionsReady = true;
      logger.info("db", "MongoDB conectado");
      return true;
    } catch (err) {
      transactionsReady = false;
      logger.error("db", "Falha ao conectar MongoDB", { error: "Verifique disponibilidade e suporte a transacoes." });
      await mongoose.disconnect().catch(() => undefined);
      throw new Error("Falha ao preparar MongoDB. Verifique a conexao e o replica set.");
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export function isDBConnected(): boolean {
  return transactionsReady && mongoose.connection.readyState === 1;
}

export async function withDBTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  if (!isDBConnected()) throw new Error("Banco de dados indisponivel.");
  return mongoose.connection.transaction(work, {
    readPreference: "primary",
    readConcern: { level: "snapshot" },
    writeConcern: { w: "majority" },
    maxCommitTimeMS: 15_000
  });
}

export async function disconnectDB(): Promise<void> {
  transactionsReady = false;
  await mongoose.disconnect();
}

mongoose.connection.on("disconnected", () => logger.warn("db", "MongoDB desconectado"));
