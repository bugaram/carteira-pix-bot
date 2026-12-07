export const BRAND = {
  name: "Carteira Pix Bot",
  color: 0x2596be,
  accent: 0x2596be,
  danger: 0xed4245,
  success: 0x2ecc71,
  warning: 0xfee75c
};

export function applyBrandColor(hex: string): void {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return;
  const value = parseInt(clean, 16);
  BRAND.color = value;
  BRAND.accent = value;
}

export const THUMB_URL =
  "https://cdn.cee.bio/uploads/ChatGPT%20Image%2029%20de%20ago.%20de%202026%2C%2020_11_47%20(1)-e3b574e2641795f67ac03751c2ff11ee.png";

export const PENDING_MAX_MS = 15 * 60 * 1000;
export const PAYMENT_POLL_MS = 30_000;
export const AUTO_WITHDRAW_POLL_MS = 60_000;

export const E = {
  pix: "💸",
  wallet: "💳",
  bank: "🏦",
  saque: "💵",
  calendar: "📅",
  clock: "⏱️",
  up: "📈",
  down: "📉",
  point: "🔷",
  info: "ℹ️",
  bell: "🔔",
  check: "✅",
  warn: "⚠️",
  x: "❌",
  moneyBag: "💰",
  key: "🔑",
  verified: "✅",
  warning: "⚠️",
  eye: "👁️",
  lock: "🔒",
  robot: "🤖",
  bolt: "⚡",
  copyPaste: "📋",
  gear: "⚙️",
  calculator: "🧮",
  history: "📜"
} as const;

export const EMOJIS = E;

export const STATUS_EMOJI = {
  pending: "⏳",
  completed: "✅",
  failed: "❌",
  cancelled: "🚫"
} as const;

export const WALLET_ACTIONS = [
  { label: "Gerar Pix", value: "generate_pix", emoji: EMOJIS.pix, desc: "Gerar cobrança Pix" },
  { label: "Enviar Pix", value: "send_pix", emoji: EMOJIS.saque, desc: "Enviar Pix para chave" },
  { label: "Sacar", value: "withdraw", emoji: EMOJIS.bank, desc: "Sacar para sua chave" },
  { label: "Trocar chave", value: "change_key", emoji: EMOJIS.pix, desc: "Alterar chave de saque" },
  { label: "Histórico", value: "history", emoji: EMOJIS.calendar, desc: "Ver transações" },
  { label: "Simular taxas", value: "calc", emoji: EMOJIS.calculator, desc: "Calcular cobrança e valor líquido" },
  { label: "Configurações", value: "settings", emoji: EMOJIS.info, desc: "Ajustes da carteira" }
] as const;
