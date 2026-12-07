import {
  ContainerBuilder,
  TextDisplayBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  MessageFlags,
  AttachmentBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  ModalBuilder,
  LabelBuilder,
  TextInputStyle,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder
} from "discord.js";
import { BRAND, THUMB_URL, EMOJIS, WALLET_ACTIONS, STATUS_EMOJI } from "../config/appConfig.js";
import { WalletState, CalcResult } from "../services/walletService.js";
import { centsToBRL, maskKey, formatKeyType, fmtDate } from "../utils/format.js";
import { e } from "../services/emojiSetup.js";

function emojiObj(name: string, fallback: string): any {
  const tag = e(name, fallback);
  if (tag.startsWith("<")) return { id: tag.match(/:(\d+)>/)?.[1] ?? "", name: tag.match(/:([^:]+):/)?.[1] ?? name, animated: tag.startsWith("<a:") };
  return { name: tag };
}

function parseEmoji(tag: string): any {
  if (tag.startsWith("<")) {
    const m = tag.match(/<a?:([^:]+):(\d+)>/);
    if (m) return { id: m[2], name: m[1], animated: tag.startsWith("<a:") };
  }
  return { name: tag };
}

export const FLAGS = MessageFlags.Ephemeral | MessageFlags.IsComponentsV2;

export function container(id: number = 1): ContainerBuilder {
  return new ContainerBuilder().setId(id);
}

export function txt(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function sep(): SeparatorBuilder {
  return new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true);
}

export function noWalletScreen(): { components: ContainerBuilder[]; flags: number } {
  const c = container().setAccentColor(BRAND.color);


  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(
        txt(`## ${e("aether_wallet", "💳")} Sua carteira Pix`),
        txt(`-# Receba Pix no Discord sem expor sua chave pessoal.`),
        txt(`Carteira segura • pagamentos protegidos pelo Carteira Pix Bot`)
      )
      .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Carteira Pix Bot"))
  );

  c.addSeparatorComponents(sep());

  c.addTextDisplayComponents(
    txt(`## Como funciona`),
    txt(`${e("aether_pix", "🔷")} **Sua chave fica privada** — usamos só para enviar seus saques. Ela **não aparece no chat** e **não é entregue a quem paga**.`),
    txt(`${e("aether_bank", "🏦")} **Cobrança pelo Carteira Pix Bot** — você gera um Pix, a pessoa paga e o valor cai na sua carteira.`),
    txt(`${e("aether_saque", "💸")} **Saque quando quiser** — disponível 24h para sua chave cadastrada.`)
  );

  c.addSeparatorComponents(sep());

  c.addTextDisplayComponents(
    txt(`-# Antes de começar`),
     txt(`-# Escolha o **tipo da chave** (CPF, telefone, e-mail ou aleatória), digite sua chave, marque o consentimento e se quiser ative o **saque automático**.`),
    txt(`-# Leva 30s. Você pode trocar a chave a qualquer momento em \`/carteira\` → Trocar chave.`)
  );


  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(txt(`**${e("aether_point", "🔷")} Pronto para ativar?**`))
      .setButtonAccessory((b) => {
        const tag = e("aether_wallet", "💳");
        const emoji = tag.startsWith("<") ? { id: tag.match(/:(\d+)>/)?.[1] ?? "", name: tag.match(/:([^:]+):/)?.[1] ?? "wallet", animated: tag.startsWith("<a:") } : { name: tag };
        return b.setCustomId("wallet:create").setLabel("Criar minha carteira").setStyle(ButtonStyle.Primary).setEmoji(emoji as any);
      })
  );

  return { components: [c], flags: FLAGS };
}

export function mainScreen(wallet: WalletState): { components: ContainerBuilder[]; flags: number } {
  const c = container().setAccentColor(BRAND.color);


  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(
        txt(`## ${e("aether_wallet", EMOJIS.wallet)} Sua carteira Pix`),
        txt(`-#  Carteira verificada • Pix protegido`),
      )
      .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Carteira Pix Bot"))
  );
  c.addTextDisplayComponents(txt(`-# Use o menu abaixo para gerar, enviar ou sacar.`));

  c.addSeparatorComponents(sep());

  c.addTextDisplayComponents(
    txt(
      [
        `${e("aether_saldo", EMOJIS.moneyBag)} ${centsToBRL(wallet.balanceCents)} disponível ${e("aether_saldo", "💰")}`,
        `${e("aether_chave", EMOJIS.key)} Chave de saque: \`${maskKey(wallet.pixKey)}\` • ${formatKeyType(wallet.pixKeyType)} ${wallet.pixKey ? EMOJIS.verified : e("aether_alert", EMOJIS.warning)}  ${e("aether_chave", EMOJIS.key)}`,
        `-#  Saque automático:  ${wallet.autoWithdraw ? "ativado" : "desativado"} • Repassar taxa ao cobrador`,
        `-# A taxa do provedor é calculada para o valor da cobrança e exibida ao gerar o Pix.`
      ].join("\n")
    )
  );

  c.addSeparatorComponents(sep());

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId("wallet:action")
    .setPlaceholder("O que você quer fazer?")
    .addOptions(
      WALLET_ACTIONS.map((a) =>
        new StringSelectMenuOptionBuilder().setLabel(a.label).setValue(a.value).setEmoji(parseEmoji(a.emoji as string)).setDescription(a.desc)
      )
    );
  c.addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu));

  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("wallet:refresh").setEmoji(emojiObj("aether_reset", "🔄")).setStyle(ButtonStyle.Secondary)
    )
  );

  c.addTextDisplayComponents(txt(`-# ${EMOJIS.eye} Sua chave nunca aparece no Discord nem é entregue a quem paga. Use /historico para ver suas transações.`));

  return { components: [c], flags: FLAGS };
}

export function createWalletModal(): ModalBuilder {
  const modal = new ModalBuilder().setCustomId("wallet:create_modal").setTitle("Criar carteira Pix");


  const typeLabel = new LabelBuilder()
    .setLabel("Tipo da chave Pix")
    .setStringSelectMenuComponent((c) =>
      c
        .setCustomId("wallet_type")
        .setPlaceholder("Faça uma seleção")
        .setRequired(true)
        .addOptions(
          { label: "CPF", value: "cpf" },
          { label: "CNPJ", value: "cnpj" },
          { label: "E-mail", value: "email" },
          { label: "Telefone", value: "phone" },
          { label: "Chave aleatória", value: "random" }
        )
    );

  const keyLabel = new LabelBuilder()
    .setLabel("Sua chave Pix")
    .setDescription("Fica protegida e nunca é exibida no Discord.")
    .setTextInputComponent((c) =>
      c.setCustomId("wallet_key").setStyle(TextInputStyle.Short).setPlaceholder("Digite somente a sua chave").setRequired(true).setMaxLength(100)
    );

  const consentLabel = new LabelBuilder()
    .setLabel("Privacidade e consentimento")
    .setDescription("A chave será usada somente para receber seus saques.")
    .setCheckboxGroupComponent((c) =>
      c
        .setCustomId("wallet_consent")
        .setRequired(true)
        .addOptions({ label: "Li e autorizo a criação da carteira", value: "ok" } as any)
    );

  const autoLabel = new LabelBuilder()
    .setLabel("Saque automático")
    .setDescription("Você poderá mudar isso quando quiser.")
    .setCheckboxGroupComponent((c) => c.setCustomId("wallet_autowithdraw").addOptions({ label: "Ativar depois do cadastro", value: "on" } as any));

  modal.addLabelComponents(typeLabel, keyLabel, consentLabel, autoLabel);
  return modal;
}

export function pixModal(): ModalBuilder {
  const modal = new ModalBuilder().setCustomId("wallet:genpix_modal").setTitle("Gerar cobrança Pix");

  const valorLabel = new LabelBuilder()
    .setLabel("Valor em R$ (ex: 29,90)")
    .setTextInputComponent((c) => c.setCustomId("pix_valor").setStyle(TextInputStyle.Short).setPlaceholder("29,90").setRequired(true).setMaxLength(10));

  const emailLabel = new LabelBuilder()
    .setLabel("E-mail do pagador (opcional)")
    .setTextInputComponent((c) => c.setCustomId("pix_email").setStyle(TextInputStyle.Short).setPlaceholder("cliente@email.com").setRequired(false).setMaxLength(100));

  const feeLabel = new LabelBuilder()
    .setLabel("Repassar taxa ao pagador?")
    .setDescription("Desmarcado: você recebe líquido (descontado). Marcado: cliente paga a taxa.")
    .setCheckboxComponent((c) => c.setCustomId("pix_fee").setDefault(true));

  modal.addLabelComponents(valorLabel, emailLabel, feeLabel);
  return modal;
}

export function paymentResultScreen(
  payment: { paymentId: string; amountCents: number; feeCents: number; netCents: number },
  copyPaste: string,
  qrBuffer: Buffer | null
): { components: ContainerBuilder[]; files?: AttachmentBuilder[]; flags: number } {
  const c = container().setAccentColor(BRAND.color);

  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(
        txt(`## ${e("aether_aprovado", "✅")} Cobrança Pix criada!`),
        txt(`Escaneie o QR ou copie o código abaixo.`)
      )
      .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Pix gerado"))
  );

  c.addTextDisplayComponents(
    txt(
      [
        `${e("aether_gerar", "💰")} **Valor:** ${centsToBRL(payment.amountCents)} • ${e("aether_taxa", "💸")} **Taxa:** ${centsToBRL(payment.feeCents)} • ${e("aether_saldo", "💎")} **Você recebe:** **${centsToBRL(payment.netCents)}**`,
        `-# Referência: ${payment.paymentId}`
      ].join("\n")
    )
  );

  if (qrBuffer) {
    const gallery = new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL("attachment://pix-qr.png").setDescription("QR Code Pix"));
    c.addMediaGalleryComponents(gallery as any);
  }

  if (copyPaste && copyPaste.trim().length > 10) {
    c.addTextDisplayComponents(
      txt(`**Código copia e cola**`),
      txt(`\`\`\`${copyPaste}\`\`\``)
    );
  } else {
    c.addTextDisplayComponents(txt(`${e("aether_copiar", "📋")} **Código copia e cola indisponível**`));
  }

  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("wallet:refresh").setEmoji(emojiObj("aether_reset", "🔄")).setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("wallet:copy").setLabel("Copiar código").setStyle(ButtonStyle.Primary).setEmoji({ name: "📋" })
    )
  );

  const result: { components: ContainerBuilder[]; files?: AttachmentBuilder[]; flags: number } = { components: [c], flags: FLAGS };
  if (qrBuffer) {
    const attach = new AttachmentBuilder(qrBuffer, { name: "pix-qr.png" });
    result.files = [attach];
  }
  return result;
}

export function sendPixModal(): ModalBuilder {
  const modal = new ModalBuilder().setCustomId("wallet:sendpix_modal").setTitle("Enviar Pix");

  const valorLabel = new LabelBuilder()
    .setLabel("Valor em R$")
    .setTextInputComponent((c) => c.setCustomId("send_valor").setStyle(TextInputStyle.Short).setPlaceholder("25,00").setRequired(true).setMaxLength(10));

  const tipoLabel = new LabelBuilder()
    .setLabel("Tipo da chave Pix de destino")
    .setStringSelectMenuComponent((c) =>
      c
        .setCustomId("send_tipo")
        .setPlaceholder("Faça uma seleção")
        .setRequired(true)
        .addOptions(
          { label: "CPF", value: "cpf" },
          { label: "CNPJ", value: "cnpj" },
          { label: "E-mail", value: "email" },
          { label: "Telefone", value: "phone" },
          { label: "Chave aleatória", value: "random" }
        )
    );

  const chaveLabel = new LabelBuilder()
    .setLabel("Chave Pix de destino")
    .setDescription("Fica protegida e não é compartilhada")
    .setTextInputComponent((c) =>
      c.setCustomId("send_chave").setStyle(TextInputStyle.Short).setPlaceholder("Digite somente a chave de destino").setRequired(true).setMaxLength(100)
    );

  modal.addLabelComponents(valorLabel, tipoLabel, chaveLabel);
  return modal;
}

export function sendResultScreen(success: boolean, data: any): { components: ContainerBuilder[]; flags: number } {
  const c = container().setAccentColor(success ? BRAND.success : BRAND.danger);
  if (success) {
    c.addSectionComponents((s) =>
      s
        .addTextDisplayComponents(
          txt(`## ${e("aether_verified", EMOJIS.check)} Saque solicitado`),
          txt(`**Valor:** ${centsToBRL(data.amount)} • **Taxa:** ${centsToBRL(data.fee ?? 0)} • **Status:** \`${data.status}\``),
          txt(`**ID:** \`${data.id?.slice(0, 8)}…\``)
        )
        .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Enviado"))
    );
    c.addTextDisplayComponents(txt(`-# ${EMOJIS.info} O valor foi reservado no saldo. Consulte o histórico para acompanhar o envio.`));
  } else {
    c.addTextDisplayComponents(txt(`## ${e("aether_alert", EMOJIS.warning)} Não foi possível enviar\n${data}`), txt(`-# ${EMOJIS.info} Verifique saldo, chave e tipo e tente novamente.`));
  }
  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("wallet:refresh").setEmoji(emojiObj("aether_reset", "🔄")).setStyle(ButtonStyle.Secondary))
  );
  return { components: [c], flags: FLAGS };
}

export function calcResultScreen(calc: CalcResult): { components: ContainerBuilder[]; flags: number } {
  const c = container().setAccentColor(BRAND.color);
  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(
        txt(`## ${e("aether_taxa", EMOJIS.calculator)} Simulador de taxas`),
        txt(`-# Veja quanto você recebe líquido antes de cobrar.`)
      )
      .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Simulador"))
  );
  c.addTextDisplayComponents(
    txt(
      [
        `${e("aether_gerar", "💰")} **Cobrança total:** ${centsToBRL(calc.amountCents)}  •  ${e("aether_taxa", "💸")} **Taxa:** ${centsToBRL(calc.feeCents)}`,
        `${e("aether_saldo", "💎")} **Você recebe:** **${centsToBRL(calc.netCents)}**  •  ${e("aether_bank", "🏦")} **Solicitado:** ${centsToBRL(calc.requestedCents)}`,
        `-# ${calc.feeToCustomer ? `${e("aether_verified", "☑️")} Taxa repassada ao cliente` : `${e("aether_alert", "⚠️")} Taxa descontada de você`} • Valor exato confirmado na cobrança`
      ].join("\n")
    )
  );
  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("wallet:refresh").setEmoji(emojiObj("aether_reset", "🔄")).setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("wallet:calc").setLabel("Nova simulação").setStyle(ButtonStyle.Primary).setEmoji(emojiObj("aether_taxa", "🧮"))
    )
  );
  return { components: [c], flags: FLAGS };
}

export function calcModal(): { customId: string; title: string; components: any[] } {
  return {
    customId: "wallet:calc_modal",
    title: "Simular taxas e líquido",
    components: [
      {
        type: 1,
        components: [{ type: 4, customId: "calc_valor", label: "Valor base em R$ (ex: 100,00)", style: 1, required: true, placeholder: "100,00", maxLength: 10 }]
      },
      {
        type: 1,
        components: [{ type: 4, customId: "calc_fee", label: "Repassar taxa ao pagador? (sim/nao)", style: 1, required: true, placeholder: "sim", maxLength: 3 }]
      }
    ]
  };
}

export function withdrawModal(): { customId: string; title: string; components: any[] } {
  return {
    customId: "wallet:withdraw_modal",
    title: "Sacar para sua chave",
    components: [
      { type: 1, components: [{ type: 4, customId: "wd_valor", label: "Valor em R$ para sacar", style: 1, required: true, placeholder: "50,00", maxLength: 10 }] }
    ]
  };
}

export function depositModal(): { customId: string; title: string; components: any[] } {
  return {
    customId: "wallet:deposit_modal",
    title: "Depositar na carteira",
    components: [
      { type: 1, components: [{ type: 4, customId: "dep_valor", label: "Valor em R$ para depositar", style: 1, required: true, placeholder: "50,00", maxLength: 10 }] }
    ]
  };
}

export function changeKeyModal(): ModalBuilder {
  const modal = new ModalBuilder().setCustomId("wallet:changekey_modal").setTitle("Trocar chave Pix de saque");

  const typeLabel = new LabelBuilder()
    .setLabel("Tipo da nova chave Pix")
    .setStringSelectMenuComponent((c) =>
      c
        .setCustomId("ck_tipo")
        .setPlaceholder("Faça uma seleção")
        .setRequired(true)
        .addOptions(
          { label: "CPF", value: "cpf" },
          { label: "CNPJ", value: "cnpj" },
          { label: "E-mail", value: "email" },
          { label: "Telefone", value: "phone" },
          { label: "Chave aleatória", value: "random" }
        )
    );

  const keyLabel = new LabelBuilder()
    .setLabel("Nova chave Pix")
    .setDescription("Fica protegida e nunca é exibida no Discord.")
    .setTextInputComponent((c) =>
      c.setCustomId("ck_chave").setStyle(TextInputStyle.Short).setPlaceholder("Digite somente a sua chave").setRequired(true).setMaxLength(100)
    );

  modal.addLabelComponents(typeLabel, keyLabel);
  return modal;
}

export function errorScreen(msg: string): { components: ContainerBuilder[]; flags: number } {
  const c = container().setAccentColor(BRAND.danger);
  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(txt(`## ${e("aether_alert", EMOJIS.warning)} Ops!`), txt(msg), txt(`-# ${EMOJIS.info} Consulte o histórico para conferir o resultado da operação.`))
      .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Erro"))
  );
  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("wallet:refresh").setEmoji(emojiObj("aether_reset", "🔄")).setStyle(ButtonStyle.Secondary))
  );
  return { components: [c], flags: FLAGS };
}

export function historyScreen(history: Array<Record<string, unknown>>): { components: ContainerBuilder[]; flags: number } {
  const c = container().setAccentColor(BRAND.color);
  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(txt(`## ${e("aether_card", EMOJIS.history)} Histórico`), txt(`Suas últimas movimentações na carteira.`))
      .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Histórico"))
  );
  c.addSeparatorComponents(sep());
  if (history.length === 0) {
    c.addTextDisplayComponents(txt(`${EMOJIS.info} Nenhuma transação ainda. Gere seu primeiro Pix no menu da carteira!`));
  } else {
    for (const h of history) {
      const statusKey = h.status as keyof typeof STATUS_EMOJI;
      const emoji = STATUS_EMOJI[statusKey] ?? "🔷";
      const kindLabel = h.kind === "payment" ? "Gerado" : h.kind === "withdrawal" ? "Enviado" : "Depósito";
      const date = h.createdAt ? fmtDate(h.createdAt as Date) : "—";
      c.addTextDisplayComponents(txt(`${emoji} **${kindLabel}** • ${centsToBRL(Math.abs(h.amountCents as number))} • \`${h.status}\` • ${date}`));
    }
  }
  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("wallet:refresh").setEmoji(emojiObj("aether_reset", "🔄")).setStyle(ButtonStyle.Secondary))
  );
  return { components: [c], flags: FLAGS };
}

export function notifyScreen(wallet: WalletState & { notifyDm?: boolean }): { components: ContainerBuilder[]; flags: number } {
  const c = container().setAccentColor(BRAND.color);
  c.addSectionComponents((s) =>
    s
      .addTextDisplayComponents(
        txt(`## ${e("aether_auto", "⚙️")} Configurações da carteira`),
        txt(`Gerencie o saque automático e as notificações de pagamentos.`),
        txt(`-# Atual: **${wallet.notifyDm !== false ? "DM" : "DM desativada"}** ${wallet.webhookUrl ? "• Webhook configurado" : "• Sem webhook"}`)
      )
      .setThumbnailAccessory((t) => t.setURL(THUMB_URL).setDescription("Configurações"))
  );
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(
    txt(`**Saque automático: ${wallet.autoWithdraw ? "ativado" : "desativado"}**`),
    txt(`Quando ativado, envia o saldo disponível para sua chave cadastrada ao atingir o mínimo de saque.`)
  );
  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("wallet:toggle_auto").setLabel(wallet.autoWithdraw ? "Desativar saque automático" : "Ativar saque automático").setStyle(wallet.autoWithdraw ? ButtonStyle.Success : ButtonStyle.Secondary).setEmoji(emojiObj("aether_auto", "⚡"))
    )
  );
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(txt(`**DM no Discord:** recebe \`${e("aether_auto", "⚡")} Você recebeu um pagamento de **R$ X**!\` + card na sua DM.`), txt(`**Webhook do Discord:** envia o card para o canal associado ao webhook configurado.`));
  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("wallet:notify_dm").setLabel(wallet.notifyDm !== false ? "DM ligado" : "DM desligado").setStyle(wallet.notifyDm !== false ? ButtonStyle.Success : ButtonStyle.Secondary).setEmoji(emojiObj("aether_auto", "🔔")),
      new ButtonBuilder().setCustomId("wallet:notify_webhook").setLabel(wallet.webhookUrl ? "Trocar webhook" : "Definir webhook").setStyle(ButtonStyle.Primary).setEmoji(emojiObj("aether_bank", "🔗")),
      new ButtonBuilder().setCustomId("wallet:notify_test").setLabel("Testar").setStyle(ButtonStyle.Secondary).setEmoji({ name: "🧪" })
    )
  );
  c.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("wallet:refresh").setEmoji(emojiObj("aether_reset", "🔄")).setStyle(ButtonStyle.Secondary))
  );
  return { components: [c], flags: FLAGS };
}

export function webhookModal(current?: string): ModalBuilder {
  const modal = new ModalBuilder().setCustomId("wallet:webhook_modal").setTitle("Webhook de notificações");
  const label = new LabelBuilder()
    .setLabel("URL do webhook")
    .setDescription("Use um webhook oficial do Discord. Deixe vazio para remover.")
    .setTextInputComponent((c) => c.setCustomId("webhook_url").setStyle(TextInputStyle.Short).setPlaceholder("https://discord.com/api/webhooks/...").setRequired(false).setMaxLength(300).setValue(current ?? ""));
  modal.addLabelComponents(label);
  return modal;
}
