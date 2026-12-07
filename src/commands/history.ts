import { SlashCommandBuilder } from "discord.js";
import { CommandModule } from "../types/command.js";
import { getWallet, getHistory } from "../services/walletService.js";
import { historyScreen, errorScreen } from "../components/wallet-panel.js";
import { allowAction, deferPrivate, editScreen } from "../interactions/wallet-shared.js";
import { logger } from "../utils/structuredLogger.js";
import { metrics } from "../services/metrics.js";

const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("historico")
    .setDescription("Ver histórico de transações"),
  category: "Economia",
  short: "Histórico",
  details: "Mostra as últimas 15 transações da sua carteira.",
  usage: "/historico",
  async execute(interaction) {
    const start = Date.now();
    const userId = interaction.user.id;

    if (!await allowAction(interaction)) return;

    try {
      await deferPrivate(interaction);
      const wallet = await getWallet(userId);
      if (!wallet.exists) {
        await editScreen(interaction, errorScreen("Crie sua carteira primeiro com /carteira."));
        return;
      }

      const history = await getHistory(userId, 15);
      await editScreen(interaction, historyScreen(history));

      metrics.trackCommand("historico", Date.now() - start, true);
      logger.wallet(userId, "viewed_history");
    } catch (err) {
      metrics.trackCommand("historico", Date.now() - start, false);
      logger.error(`Erro no comando /historico userId=${userId} error=${(err as Error).message}`);
      if (!interaction.deferred) throw err;
      await editScreen(interaction, errorScreen("Não foi possível buscar o histórico. Tente novamente mais tarde."));
    }
  }
};

export default command;
