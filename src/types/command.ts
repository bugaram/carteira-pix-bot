import { SlashCommandBuilder, SlashCommandOptionsOnlyBuilder } from "discord.js";

export interface CommandModule {
  data: SlashCommandBuilder | SlashCommandOptionsOnlyBuilder;
  category?: string;
  short?: string;
  details?: string;
  usage?: string;
  panel?: string;
  execute: (interaction: any) => Promise<void>;
}

export function toJSON(data: any) {
  return data.toJSON();
}
