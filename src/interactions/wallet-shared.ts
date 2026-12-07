import { MessageFlags, type ButtonInteraction, type ChatInputCommandInteraction, type ModalSubmitInteraction, type StringSelectMenuInteraction } from "discord.js";
import { calcModal, changeKeyModal, createWalletModal, depositModal, noWalletScreen, notifyScreen, pixModal, sendPixModal, webhookModal, withdrawModal } from "../components/wallet-panel.js";
import { commandLimiter } from "../services/rateLimiter.js";
import type { WalletState } from "../services/walletService.js";

type Repliable = ButtonInteraction | ChatInputCommandInteraction | ModalSubmitInteraction | StringSelectMenuInteraction;

export async function allowAction(interaction: Repliable): Promise<boolean> {
  if (commandLimiter.check(interaction.user.id)) return true;
  await interaction.reply({ content: "Muitas ações seguidas. Aguarde alguns segundos.", flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  return false;
}

export async function deferPrivate(interaction: Repliable): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
}

export async function editScreen(interaction: Repliable, screen: { components: unknown[]; flags: number; files?: unknown[] }): Promise<void> {
  await interaction.editReply({ ...screen, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } } as any);
}

export function notificationScreen(wallet: WalletState) {
  if (!wallet.exists) return noWalletScreen();
  return notifyScreen({ ...wallet, notifyDm: wallet.notifyEnabled && wallet.webhookType !== "server", webhookUrl: wallet.webhookUrl ? "Configurado" : "" });
}

const modalFactories = {
  create: createWalletModal,
  genpix: pixModal,
  generate_pix: pixModal,
  sendpix: sendPixModal,
  send_pix: sendPixModal,
  withdraw: withdrawModal,
  deposit: depositModal,
  changekey: changeKeyModal,
  change_key: changeKeyModal,
  calc: calcModal,
  webhook_edit: webhookModal,
  notify_webhook: webhookModal,
};

export async function showActionModal(interaction: ButtonInteraction | StringSelectMenuInteraction, action: string): Promise<boolean> {
  if (!Object.prototype.hasOwnProperty.call(modalFactories, action)) return false;
  const factory = modalFactories[action as keyof typeof modalFactories];
  await interaction.showModal(factory() as any);
  return true;
}

export function textField(interaction: ModalSubmitInteraction, id: string, optional = false): string {
  try {
    return interaction.fields.getTextInputValue(id).trim();
  } catch (error) {
    if (!optional) throw error;
    return "";
  }
}

export function selectedType(interaction: ModalSubmitInteraction, id: string): string {
  try {
    return interaction.fields.getStringSelectValues(id)[0]?.trim().toLowerCase() ?? "";
  } catch {
    return textField(interaction, id, true).toLowerCase();
  }
}

export function checkbox(interaction: ModalSubmitInteraction, id: string, option: string): boolean {
  try {
    return interaction.fields.getCheckbox(id);
  } catch {
    try {
      return interaction.fields.getCheckboxGroup(id).includes(option);
    } catch {
      return textField(interaction, id, true).toUpperCase() === "SIM";
    }
  }
}
