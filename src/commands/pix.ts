import { SlashCommandBuilder } from "discord.js";
import { CommandModule } from "../types/command.js";
import { getWallet, generatePix } from "../services/walletService.js";
import { paymentResultScreen, errorScreen, noWalletScreen } from "../components/wallet-panel.js";
import { qrDataURL } from "../utils/qr.js";
import { brlToCents } from "../utils/format.js";
import { allowAction, deferPrivate, editScreen } from "../interactions/wallet-shared.js";
import { logger } from "../utils/structuredLogger.js";
import { metrics } from "../services/metrics.js";
import { validateAmount } from "../utils/validation.js";

const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("pix")
    .setDescription("Gerar cobrança Pix")
    .addNumberOption((o) => o.setName("valor").setDescription("Valor em reais").setRequired(true).setMinValue(1)),
  category: "Economia",
  short: "Pix",
  details: "Gera uma cobrança Pix para receber na sua carteira do Carteira Pix Bot.",
  usage: "/pix <valor>",
  async execute(interaction) {
    const start = Date.now();
    const userId = interaction.user.id;

    if (!await allowAction(interaction)) return;

    try {
      await deferPrivate(interaction);
      const wallet = await getWallet(userId);
      if (!wallet.exists) {
        await editScreen(interaction, noWalletScreen());
        return;
      }

      const valorBRL = interaction.options.getNumber("valor", true);
      const amountCents = brlToCents(valorBRL);

      if (!amountCents) {
        await editScreen(interaction, errorScreen("Valor inválido."));
        return;
      }


      const validation = validateAmount(amountCents);
      if (!validation.valid) {
        await editScreen(interaction, errorScreen(validation.error || "Valor inválido"));
        return;
      }
      const gen = await generatePix(userId, amountCents);
      if (gen.error) {
        await editScreen(interaction, errorScreen(gen.error));
        return;
      }

      const qr = await qrDataURL(gen.brCode).catch(() => null);
      const buffer = qr ? Buffer.from(qr.split(",")[1], "base64") : null;

      const payload = paymentResultScreen(gen, gen.brCode, buffer);
      await editScreen(interaction, payload);

      metrics.trackCommand("pix", Date.now() - start, true);
      metrics.trackPayment("pix_generated", amountCents);
      logger.wallet(userId, `generated_pix amountCents=${amountCents} paymentId=${gen.paymentId}`);
    } catch (err) {
      metrics.trackCommand("pix", Date.now() - start, false);
      logger.error(`Erro no comando /pix userId=${userId} error=${(err as Error).message}`);
      if (!interaction.deferred) throw err;
      await editScreen(interaction, errorScreen("Não foi possível gerar a cobrança. Confira o histórico antes de tentar novamente."));
    }
  }
};

export default command;
