import { type ModalSubmitInteraction } from "discord.js";
import { errorScreen, mainScreen, noWalletScreen, calcResultScreen, sendResultScreen, paymentResultScreen } from "../components/wallet-panel.js";
import { brlToCents } from "../utils/format.js";
import { qrDataURL } from "../utils/qr.js";
import { getWallet, generatePix, sendPix, withdrawToSavedKey, calculateFees, updateWalletKey, createWallet, updateWallet, fmtCooldown } from "../services/walletService.js";
import { normalizePixKey, validatePixKey, validateAmount, validateWebhookUrl } from "../utils/validation.js";
import { logger } from "../utils/structuredLogger.js";
import { metrics } from "../services/metrics.js";
import { allowAction, checkbox, deferPrivate, editScreen, notificationScreen, selectedType, textField } from "./wallet-shared.js";

const amountFields: Record<string, string> = {
  "wallet:genpix_modal": "pix_valor", "wallet:sendpix_modal": "send_valor",
  "wallet:withdraw_modal": "wd_valor", "wallet:deposit_modal": "dep_valor", "wallet:calc_modal": "calc_valor",
};
const knownModals = new Set([...Object.keys(amountFields), "wallet:create_modal", "wallet:changekey_modal", "wallet:webhook_modal"]);

export async function handleModal(interaction: ModalSubmitInteraction): Promise<void> {
  const id = interaction.customId;
  if (!knownModals.has(id)) return;
  if (!await allowAction(interaction)) return;
  await deferPrivate(interaction);
  const userId = interaction.user.id;
  const start = Date.now();
  const fail = (message: string) => editScreen(interaction, errorScreen(message));

  if (id === "wallet:create_modal") {
    const type = selectedType(interaction, "wallet_type");
    const key = textField(interaction, "wallet_key");
    const validation = validatePixKey(type, key);
    if (!validation.valid) return fail(validation.error || "Chave inválida.");
    if (!checkbox(interaction, "wallet_consent", "ok")) return fail("Confirme o consentimento para criar a carteira.");
    const auto = checkbox(interaction, "wallet_autowithdraw", "on");
    const wallet = await createWallet(userId, interaction.user.username, normalizePixKey(type, key), type, true, auto);
    await editScreen(interaction, mainScreen(wallet));
    metrics.trackCommand("create_wallet", Date.now() - start, true);
    logger.wallet(userId, "created_wallet", { type, autoWithdraw: auto });
    return;
  }

  const wallet = await getWallet(userId);
  if (!wallet.exists && id !== "wallet:calc_modal") return editScreen(interaction, noWalletScreen());

  if (id === "wallet:changekey_modal") {
    const type = selectedType(interaction, "ck_tipo");
    const key = textField(interaction, "ck_chave");
    const validation = validatePixKey(type, key);
    if (!validation.valid) return fail(validation.error || "Chave inválida.");
    const result = await updateWalletKey(userId, normalizePixKey(type, key), type);
    if (!result.ok) return fail(`${result.error || "Falha ao alterar chave."}${result.waitMs ? ` Aguarde ${fmtCooldown(result.waitMs)}.` : ""}`);
    await editScreen(interaction, mainScreen(await getWallet(userId, { fresh: true })));
    return;
  }

  if (id === "wallet:webhook_modal") {
    const url = textField(interaction, "webhook_url", true);
    const validation = validateWebhookUrl(url);
    if (!validation.valid) return fail(validation.error || "URL inválida.");
    const dmEnabled = wallet.notifyEnabled && wallet.webhookType !== "server";
    const result = await updateWallet(userId, {
      webhookUrl: url,
      notifyEnabled: dmEnabled || Boolean(url),
      webhookType: url ? (dmEnabled ? "both" : "server") : (dmEnabled ? "dm" : ""),
    });
    if (!result.ok) return fail(result.error || "Falha ao salvar webhook.");
    await editScreen(interaction, notificationScreen(await getWallet(userId, { fresh: true })));
    logger.wallet(userId, "updated_webhook", { hasWebhook: !!url });
    return;
  }

  const cents = brlToCents(textField(interaction, amountFields[id]));
  if (cents === null) return fail("Valor inválido. Use 29,90 ou 50.");
  const validation = validateAmount(cents);
  if (!validation.valid) return fail(validation.error || "Valor inválido.");

  if (id === "wallet:calc_modal") {
    const feeAnswer = textField(interaction, "calc_fee", true).toLowerCase();
    if (!["sim", "nao", "não", ""].includes(feeAnswer)) return fail("Informe sim ou não para o repasse de taxa.");
    await editScreen(interaction, calcResultScreen(calculateFees(cents, feeAnswer === "sim")));
    return;
  }

  if (id === "wallet:sendpix_modal" || id === "wallet:withdraw_modal") {
    let result;
    if (id === "wallet:sendpix_modal") {
      const type = selectedType(interaction, "send_tipo");
      const key = textField(interaction, "send_chave");
      const keyValidation = validatePixKey(type, key);
      if (!keyValidation.valid) return fail(keyValidation.error || "Chave inválida.");
      result = await sendPix(userId, cents, normalizePixKey(type, key), type, textField(interaction, "send_desc", true) || undefined);
    } else {
      result = await withdrawToSavedKey(userId, cents);
    }
    if (!result.ok) return fail(result.error || "Não foi possível solicitar o saque.");
    await editScreen(interaction, sendResultScreen(true, { amount: cents, fee: 0, status: "solicitado", id: result.withdrawalId }));
    metrics.trackPayment("withdrawal_requested", cents);
    return;
  }

  const email = id === "wallet:genpix_modal" ? textField(interaction, "pix_email", true) : "";
  if (email && !validatePixKey("email", email).valid) return fail("E-mail inválido.");
  const feeToCustomer = id === "wallet:genpix_modal" && checkbox(interaction, "pix_fee", "on");
  const result = await generatePix(userId, cents, feeToCustomer, email ? normalizePixKey("email", email) : undefined);
  if (result.error) return fail(result.error);
  let buffer: Buffer | null = null;
  if (result.brCode) {
    try {
      const qr = await qrDataURL(result.brCode);
      buffer = Buffer.from(qr.split(",")[1], "base64");
    } catch (error) {
      logger.warn("qr", "Falha ao renderizar QR com logo", { error: error instanceof Error ? error.message : "Erro de renderizacao" });
    }
  }
  await editScreen(interaction, paymentResultScreen(result, result.brCode, buffer));
  metrics.trackPayment("pix_generated_modal", cents);
}
