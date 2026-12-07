import { type StringSelectMenuInteraction } from "discord.js";
import { errorScreen, historyScreen, mainScreen, noWalletScreen } from "../components/wallet-panel.js";
import { getWallet, getHistory } from "../services/walletService.js";
import { allowAction, deferPrivate, editScreen, notificationScreen, showActionModal } from "./wallet-shared.js";

export async function handleSelect(interaction: StringSelectMenuInteraction): Promise<void> {
  const id = interaction.customId;
  if (!id.startsWith("wallet:")) return;
  if (!await allowAction(interaction)) return;
  const userId = interaction.user.id;
  const choice = interaction.values[0];
  if ((id === "wallet:action" || id === "wallet:action_menu") && await showActionModal(interaction, choice)) return;
  await deferPrivate(interaction);
  const wallet = await getWallet(userId);
  if (!wallet.exists) return editScreen(interaction, noWalletScreen());
  if (id === "wallet:action" || id === "wallet:action_menu") {
    if (choice === "notify" || choice === "settings") return editScreen(interaction, notificationScreen(wallet));
    if (choice === "history") return editScreen(interaction, historyScreen(await getHistory(userId, 15)));
    if (choice === "refresh") return editScreen(interaction, mainScreen(await getWallet(userId, { fresh: true })));
  }
  if (id === "wallet:notify_menu" && choice === "view") return editScreen(interaction, notificationScreen(wallet));
  await editScreen(interaction, errorScreen("Opção expirada ou indisponível. Abra /carteira novamente."));
}
