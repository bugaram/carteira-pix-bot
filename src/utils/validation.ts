export class ValidationError extends Error {
  constructor(message: string, public field?: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function normalizePixKey(type: string, key: string): string {
  const value = key.trim();
  switch (type.trim().toLowerCase()) {
    case 'cpf':
    case 'cnpj':
      return value.replace(/\D/g, '');
    case 'phone': {
      const digits = value.replace(/[+()\s-]/g, '');
      return value.startsWith('+') || digits.length > 11 ? `+${digits}` : `+55${digits}`;
    }
    case 'email':
    case 'random':
      return value.toLowerCase();
    default:
      return value;
  }
}

export function validatePixKey(type: string, key: string): { valid: boolean; error?: string } {
  const normalized = key.trim();

  if (!normalized) {
    return { valid: false, error: 'Chave não pode estar vazia' };
  }

  switch (type.trim().toLowerCase()) {
    case 'cpf':
      if (!/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(normalized)) return { valid: false, error: 'Formato de CPF inválido' };
      const cpfDigits = normalizePixKey('cpf', normalized);
      if (cpfDigits.length !== 11) {
        return { valid: false, error: 'CPF deve ter 11 dígitos' };
      }
      if (!validateCPF(cpfDigits)) {
        return { valid: false, error: 'CPF inválido' };
      }
      return { valid: true };

    case 'cnpj':
      if (!/^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/.test(normalized)) return { valid: false, error: 'Formato de CNPJ inválido' };
      const cnpjDigits = normalizePixKey('cnpj', normalized);
      if (cnpjDigits.length !== 14) {
        return { valid: false, error: 'CNPJ deve ter 14 dígitos' };
      }
      if (!validateCNPJ(cnpjDigits)) {
        return { valid: false, error: 'CNPJ inválido' };
      }
      return { valid: true };

    case 'email':
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(normalized)) {
        return { valid: false, error: 'Email inválido' };
      }
      if (normalized.length > 254) {
        return { valid: false, error: 'Email muito longo' };
      }
      return { valid: true };

    case 'phone':
      if (!/^\+?[\d()\s-]+$/.test(normalized) || !/^\+[1-9]\d{9,14}$/.test(normalizePixKey('phone', normalized))) {
        return { valid: false, error: 'Telefone inválido. Informe DDD ou código internacional com +' };
      }
      return { valid: true };

    case 'random':
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(normalized)) {
        return { valid: false, error: 'Chave aleatória deve ser um UUID válido' };
      }
      return { valid: true };

    default:
      return { valid: false, error: 'Tipo de chave inválido' };
  }
}

function validateCPF(cpf: string): boolean {
  if (/^(\d)\1{10}$/.test(cpf)) return false; 

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(cpf.charAt(i)) * (10 - i);
  }
  let digit = 11 - (sum % 11);
  if (digit === 10 || digit === 11) digit = 0;
  if (digit !== parseInt(cpf.charAt(9))) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += parseInt(cpf.charAt(i)) * (11 - i);
  }
  digit = 11 - (sum % 11);
  if (digit === 10 || digit === 11) digit = 0;
  if (digit !== parseInt(cpf.charAt(10))) return false;

  return true;
}

function validateCNPJ(cnpj: string): boolean {
  if (/^(\d)\1{13}$/.test(cnpj)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += parseInt(cnpj.charAt(i)) * weights1[i];
  }
  let digit = sum % 11;
  digit = digit < 2 ? 0 : 11 - digit;
  if (digit !== parseInt(cnpj.charAt(12))) return false;

  sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += parseInt(cnpj.charAt(i)) * weights2[i];
  }
  digit = sum % 11;
  digit = digit < 2 ? 0 : 11 - digit;
  if (digit !== parseInt(cnpj.charAt(13))) return false;

  return true;
}

export function validateAmount(amountCents: number, min: number = 100, max: number = 1_000_00): { valid: boolean; error?: string } {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    return { valid: false, error: 'Valor deve ser um número inteiro' };
  }
  if (amountCents < min) {
    return { valid: false, error: `Valor mínimo: R$ ${(min / 100).toFixed(2)}` };
  }
  if (amountCents > max) {
    return { valid: false, error: `Valor máximo: R$ ${(max / 100).toFixed(2)}` };
  }
  return { valid: true };
}

export function validateWebhookUrl(url: string): { valid: boolean; error?: string } {
  if (!url) return { valid: true }; 

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash || (parsed.port && parsed.port !== '443')) {
      return { valid: false, error: 'Use HTTPS sem credenciais, fragmentos ou portas alternativas' };
    }
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!host.includes('.') || host.includes(':') || /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid)$/.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      return { valid: false, error: 'Use um domínio público para o webhook' };
    }
    if (!['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'].includes(host) || !/^\/api(?:\/v\d+)?\/webhooks\/\d{17,20}\/[\w-]+\/?$/.test(parsed.pathname)) {
      return { valid: false, error: 'Use uma URL de webhook oficial do Discord' };
    }
    if (url.length > 500) {
      return { valid: false, error: 'URL muito longa (máx 500 caracteres)' };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: 'URL inválida' };
  }
}
