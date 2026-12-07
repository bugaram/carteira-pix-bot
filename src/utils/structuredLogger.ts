import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

type LogLevel = "INFO" | "WARN" | "ERROR";

const SENSITIVE_KEY = /token|secret|password|passwd|authorization|cookie|api.?key|webhook.?url|pix.?key|br.?code|payload|private.?key|client.?key/i;

function redactText(value: string): string {
  return value
    .slice(0, 32_000)
    .replace(/(?:https?|mongodb(?:\+srv)?|rediss?|postgres(?:ql)?):\/\/[^\s"'<>]+/gi, raw => {
      try {
        const url = new URL(raw);
        if (/\/webhooks?\//i.test(url.pathname)) return "[REDACTED_WEBHOOK]";
        if (url.username || url.password) return `${url.protocol}//${url.host}/[REDACTED]`;
        for (const key of [...url.searchParams.keys()]) {
          if (SENSITIVE_KEY.test(key)) url.searchParams.set(key, "[REDACTED]");
        }
        return url.toString();
      } catch { return "[INVALID_URL]"; }
    })
    .replace(/\b(Bearer|Bot|Basic)\s+[A-Za-z0-9._~+\/-]+=*/gi, "$1 [REDACTED]")
    .replace(/\b(?:mfa\.[\w-]{20,}|[\w-]{23,28}\.[\w-]{6}\.[\w-]{27,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g, "[REDACTED_TOKEN]")
    .replace(/\b((?:[\w-]*(?:token|secret|password|authorization|cookie|api_?key|pix_?key|payload|brcode)[\w-]*)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, "$1[REDACTED]")
    .replace(/[\r\n\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .slice(0, 16_000);
}

function sanitize(value: unknown, state = { seen: new WeakSet<object>(), remaining: 1000 }, depth = 0): unknown {
  if (--state.remaining < 0) return "[MAX_ITEMS]";
  if (typeof value === "string") return redactText(value);
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (depth >= 6) return "[MAX_DEPTH]";
  if (state.seen.has(value)) return "[CIRCULAR]";
  state.seen.add(value);
  if (value instanceof Error) return { name: value.name, message: redactText(value.message) };
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return "[BINARY]";
  if (Array.isArray(value)) return value.slice(0, Math.max(0, Math.min(100, state.remaining))).map(item => sanitize(item, state, depth + 1));
  const result: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value).slice(0, 100)) {
    if (state.remaining <= 0) break;
    if (SENSITIVE_KEY.test(key)) result[key] = "[REDACTED]";
    else {
      try { result[key] = sanitize((value as Record<string, unknown>)[key], state, depth + 1); }
      catch { result[key] = "[UNREADABLE]"; }
    }
  }
  return result;
}

export function errMsg(err: unknown): string {
  try {
    if (err instanceof Error) return redactText(err.message);
    if (typeof err === "string") return redactText(err);
    return redactText(JSON.stringify(sanitize(err)) ?? String(err));
  } catch { return "Erro não serializável"; }
}

class StructuredLogger {
  private readonly logDir = path.resolve(__dirname, "../../logs");
  private readonly queue: Array<{ day: string; line: string }> = [];
  private flushing = false;
  private directoryReady = false;

  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    try {
      if (!this.directoryReady) {
        await mkdir(this.logDir, { recursive: true });
        this.directoryReady = true;
      }
      while (this.queue.length) {
        const batch = this.queue.splice(0, 100);
        const files = new Map<string, string[]>();
        for (const item of batch) {
          const lines = files.get(item.day) ?? [];
          lines.push(item.line);
          files.set(item.day, lines);
        }
        for (const [day, lines] of files) {
          await appendFile(path.join(this.logDir, `app-${day}.log`), lines.join("\n") + "\n");
        }
      }
    } catch {
      this.directoryReady = false;
      this.queue.length = 0;
      console.error("[logger] Falha ao gravar logs");
    } finally {
      this.flushing = false;
    }
  }

  private log(level: LogLevel, module: string, message: string, data?: unknown): void {
    const timestamp = new Date().toISOString();
    let details = "";
    try {
      if (data !== undefined) details = " | " + JSON.stringify(sanitize(data));
    } catch { details = " | [UNSERIALIZABLE]"; }
    const line = `[${timestamp}] [${level}] [${redactText(module)}] ${redactText(message)}${details}`.slice(0, 32_000);
    if (this.queue.length < 1000) this.queue.push({ day: timestamp.slice(0, 10), line });
    void this.flush();
    switch (level) {
      case "INFO": console.log(line); break;
      case "WARN": console.warn(line); break;
      case "ERROR": console.error(line); break;
    }
  }

  private pick(a: string, b?: unknown, c?: unknown): { module: string; message: string; data?: unknown } {
    if (typeof b === "string") return { module: a, message: b, data: c };
    return { module: "app", message: a, data: b };
  }

  info(a: string, b?: unknown, c?: unknown): void { const p = this.pick(a, b, c); this.log("INFO", p.module, p.message, p.data); }
  warn(a: string, b?: unknown, c?: unknown): void { const p = this.pick(a, b, c); this.log("WARN", p.module, p.message, p.data); }
  error(a: string, b?: unknown, c?: unknown): void { const p = this.pick(a, b, c); this.log("ERROR", p.module, p.message, p.data); }

  wallet(userId: string, action: string, data?: unknown): void {
    this.log("INFO", "wallet", `user=${userId} action=${action}`, data);
  }
}

export const logger = new StructuredLogger();
