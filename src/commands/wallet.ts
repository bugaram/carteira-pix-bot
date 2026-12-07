import { SlashCommandBuilder } from "discord.js";
import { CommandModule } from "../types/command.js";
import { getWallet } from "../services/walletService.js";
import { errorScreen, mainScreen, noWalletScreen } from "../components/wallet-panel.js";
import { allowAction, deferPrivate, editScreen } from "../interactions/wallet-shared.js";
import { logger } from "../utils/structuredLogger.js";
import { metrics } from "../services/metrics.js";

const command: CommandModule = {
  data: new SlashCommandBuilder().setName("carteira").setDescription("Abre sua carteira no Carteira Pix Bot"),
  category: "Economia",
  short: "Carteira",
  details: "Abre o painel da carteira para depositar, sacar, enviar Pix e ver historico.",
  usage: "/carteira",
  async execute(interaction) {
    const start = Date.now();
    const userId = interaction.user.id;

    if (!await allowAction(interaction)) return;

    try {
      await deferPrivate(interaction);
      const wallet = await getWallet(userId);
      await editScreen(interaction, wallet.exists ? mainScreen(wallet) : noWalletScreen());
      metrics.trackCommand("carteira", Date.now() - start, true);
      logger.wallet(userId, "opened_wallet");
    } catch (err) {
      metrics.trackCommand("carteira", Date.now() - start, false);
      logger.error(`Erro no comando /carteira userId=${userId} error=${(err as Error).message}`);
      if (!interaction.deferred) throw err;
      await editScreen(interaction, errorScreen("Não foi possível abrir a carteira. Tente novamente mais tarde."));
    }
  }
};

export default command;
