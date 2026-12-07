import { REST, Routes } from "discord.js";
import { env } from "../config/env.js";
import { registerAll, commandsJSON } from "../commands/index.js";

registerAll();
const rest = new REST({ version: "10" }).setToken(env.token);

async function main(): Promise<void> {
  const body = commandsJSON();
  if (body.length === 0) {
    console.log("Nenhum comando para registrar.");
    return;
  }

  if (env.guildId) {
    const data: any = await rest.put(Routes.applicationGuildCommands(env.clientId, env.guildId), { body });
    console.log(`✅ ${Array.isArray(data) ? data.length : body.length} comandos registrados na guild ${env.guildId}.`);
  } else {
    const data: any = await rest.put(Routes.applicationCommands(env.clientId), { body });
    console.log(`✅ ${Array.isArray(data) ? data.length : body.length} comandos globais registrados (pode levar até 1h para propagar).`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
