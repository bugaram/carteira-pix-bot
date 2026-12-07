import { type ChatInputCommandInteraction, type Client, Events, type Interaction, MessageFlags } from "discord.js";
import { registry } from "../commands/index.js";
import { handleButton } from "../interactions/wallet-buttons.js";
import { handleSelect } from "../interactions/wallet-menus.js";
import { handleModal } from "../interactions/wallet-modals.js";
import { errorScreen } from "../components/wallet-panel.js";
import { logger, errMsg } from "../utils/structuredLogger.js";
import { metrics } from "../services/metrics.js";

interface InteractionState {
  listener: (interaction: Interaction) => void;
  jobs: Set<Promise<void>>;
  stopping?: Promise<void>;
}

const states = new WeakMap<Client, InteractionState>();

export function registerInteractions(client: Client): void {
  if (states.has(client)) return;
  const state: InteractionState = { listener: () => {}, jobs: new Set() };
  state.listener = (interaction) => {
    const job = processInteraction(interaction);
    state.jobs.add(job);
    void job.then(() => state.jobs.delete(job), () => state.jobs.delete(job));
  };
  states.set(client, state);
  client.on(Events.InteractionCreate, state.listener);
}

export async function stopInteractions(client: Client): Promise<void> {
  const state = states.get(client);
  if (!state) return;
  if (!state.stopping) {
    client.off(Events.InteractionCreate, state.listener);
    state.stopping = (async () => {
      await Promise.allSettled([...state.jobs]);
      states.delete(client);
    })();
  }
  await state.stopping;
}

async function processInteraction(interaction: Interaction): Promise<void> {
  const start = Date.now();
  try {
    if (interaction.isChatInputCommand()) await handleCommand(interaction);
    else if (interaction.isButton()) await handleButton(interaction);
    else if (interaction.isStringSelectMenu()) await handleSelect(interaction);
    else if (interaction.isModalSubmit()) await handleModal(interaction);
    metrics.trackInteraction(interaction.type.toString(), Date.now() - start);
  } catch (error) {
    logger.error("interactions", "Erro em interação", { error: errMsg(error) });
    metrics.trackInteraction("error", Date.now() - start);
    if (!interaction.isRepliable()) return;
    const content = "Não foi possível concluir a ação. Confira o histórico antes de repetir operações financeiras.";
    try {
      if (interaction.deferred) {
        await interaction.editReply({ ...errorScreen(content), flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } } as any);
      } else if (interaction.replied) {
        await interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      } else {
        await interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      }
    } catch {}
  }
}

async function handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const command = registry.get(interaction.commandName);
  const start = Date.now();
  if (!command) {
    await interaction.reply({ content: "Comando não encontrado.", flags: MessageFlags.Ephemeral });
    return;
  }
  try {
    await command.execute(interaction);
    metrics.trackInteraction("command_success", Date.now() - start);
  } catch (error) {
    metrics.trackInteraction("command_error", Date.now() - start);
    throw error;
  }
}
