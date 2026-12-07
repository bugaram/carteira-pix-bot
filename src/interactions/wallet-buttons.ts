import { MessageFlags, type ButtonInteraction } from "discord.js";
import { errorScreen, mainScreen, noWalletScreen } from "../components/wallet-panel.js";
import { getWallet, toggleAutoWithdraw, updateWallet } from "../services/walletService.js";
import { notifyPixReceived } from "../services/notifyPix.js";
import { RateLimiter } from "../services/rateLimiter.js";
import { allowAction, deferPrivate, editScreen, notificationScreen, showActionModal } from "./wallet-shared.js";

const notificationTests = new RateLimiter(1, 30_000);

export async function handleButton(interaction: ButtonInteraction): Promise<void> {
  const id = interaction.customId;
  if (!id.startsWith("wallet:")) return;
  if (!await allowAction(interaction)) return;
  const action = id.slice("wallet:".length);
  if (await showActionModal(interaction, action)) return;
  if (action === "copy") {
    await interaction.reply({ content: "O código copia e cola está na mensagem da cobrança. Selecione o texto para copiar.", flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return;
  }
  await deferPrivate(interaction);
  const userId = interaction.user.id;
  const wallet = await getWallet(userId, { fresh: true });
  if (!wallet.exists) return editScreen(interaction, noWalletScreen());
  if (action === "open" || action === "refresh") {
    await editScreen(interaction, mainScreen(wallet));
    return;
  }
  if (action === "notify") return editScreen(interaction, notificationScreen(wallet));
  if (action === "notify_dm") {
    const enableDm = !wallet.notifyEnabled || wallet.webhookType === "server";
    const hasWebhook = Boolean(wallet.webhookUrl);
    const result = await updateWallet(userId, {
      notifyEnabled: enableDm || hasWebhook,
      webhookType: enableDm ? (hasWebhook ? "both" : "dm") : (hasWebhook ? "server" : ""),
    });
    if (!result.ok) return editScreen(interaction, errorScreen(result.error || "Falha ao alterar notificações."));
    return editScreen(interaction, notificationScreen(await getWallet(userId, { fresh: true })));
  }
  if (action === "test_notify" || action === "notify_test") {
    if (!notificationTests.check(userId)) return editScreen(interaction, errorScreen("Aguarde 30 segundos antes de testar notificações novamente."));
    await notifyPixReceived({ userId, valorCents: 10000, remetente: "Teste Manual", pixId: `test_${interaction.id}` });
    await editScreen(interaction, notificationScreen(wallet));
    return;
  }
  if (action === "toggle_auto") {
    const result = await toggleAutoWithdraw(userId, !wallet.autoWithdraw);
    if (!result.ok) return editScreen(interaction, errorScreen(result.error || "Falha ao alterar saque automático."));
    return editScreen(interaction, notificationScreen(await getWallet(userId, { fresh: true })));
  }
  await editScreen(interaction, errorScreen("Ação expirada ou indisponível. Abra /carteira novamente."));
}
