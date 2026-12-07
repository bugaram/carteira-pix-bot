export function centsToBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function brlToCents(input: string | number): number | null {
  if (typeof input === "number") {
    const cents = Math.round(input * 100);
    if (!Number.isFinite(input) || !Number.isSafeInteger(cents) || cents <= 0) return null;
    return Math.abs(input * 100 - cents) <= 1e-7 ? cents : null;
  }
  const value = input.trim().replace(/^R\$\s*/, "");
  let normalized: string;
  if (/^\d+(?:,\d{1,2})?$/.test(value)) normalized = value.replace(",", ".");
  else if (/^\d+\.\d{1,2}$/.test(value)) normalized = value;
  else if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value)) normalized = value.replace(/\./g, "").replace(",", ".");
  else return null;
  const [whole, fraction = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function formatKeyType(type: string): string {
  const map: Record<string, string> = {
    cpf: "CPF",
    cnpj: "CNPJ",
    email: "EMAIL",
    phone: "TELEFONE",
    random: "ALEATÓRIA"
  };
  return map[type] ?? type.toUpperCase();
}

export function maskKey(key: string): string {
  if (!key) return "não cadastrada";
  if (key.length <= 4) return "•".repeat(key.length);
  return key.slice(0, 2) + "•".repeat(Math.max(2, key.length - 5)) + key.slice(-3);
}

export function fmtDate(d: Date | string | null): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}
