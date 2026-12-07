import { Collection } from "discord.js";
import { CommandModule, toJSON } from "../types/command.js";
import wallet from "./wallet.js";
import pix from "./pix.js";
import history from "./history.js";

export const registry = new Collection<string, CommandModule>();

export function registerAll(): void {
  for (const mod of [wallet, pix, history]) {
    registry.set((mod.data as any).name, mod);
  }
}

export function commandsJSON() {
  return [...registry.values()].map((c) => toJSON(c.data));
}
