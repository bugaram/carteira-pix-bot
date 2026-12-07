interface RateLimitEntry {
  count: number;
  resetAt: number;
}

class RateLimiter {
  private readonly store = new Map<string, RateLimitEntry>();
  private nextCleanupAt = 0;

  constructor(
    private readonly maxRequests: number = 60,
    private readonly windowMs: number = 60_000,
    private readonly maxKeys: number = 10_000
  ) {
    if (!Number.isSafeInteger(maxRequests) || maxRequests <= 0) throw new RangeError("Limite inválido");
    if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError("Janela inválida");
    if (!Number.isSafeInteger(maxKeys) || maxKeys <= 0) throw new RangeError("Capacidade inválida");
  }

  check(key: string): boolean {
    if (!key || key.length > 256) return false;
    const now = Date.now();
    if (now >= this.nextCleanupAt) {
      this.cleanup();
      this.nextCleanupAt = now + this.windowMs;
    }
    const entry = this.store.get(key);

    if (!entry || entry.resetAt <= now) {
      if (!entry && this.store.size >= this.maxKeys) {
        this.cleanup();
        if (this.store.size >= this.maxKeys) return false;
      }
      this.store.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }

    if (entry.count >= this.maxRequests) {
      return false;
    }

    entry.count++;
    return true;
  }

  getWaitTime(key: string): number {
    const entry = this.store.get(key);
    if (!entry || entry.resetAt <= Date.now()) return this.store.size >= this.maxKeys ? this.windowMs : 0;
    return Math.max(0, entry.resetAt - Date.now());
  }

  cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (entry.resetAt <= now) this.store.delete(key);
    }
  }
}

export const apiLimiter = new RateLimiter(30, 60_000); 
export const commandLimiter = new RateLimiter(10, 10_000); 
export const webhookLimiter = new RateLimiter(100, 60_000); 

setInterval(() => {
  apiLimiter.cleanup();
  commandLimiter.cleanup();
  webhookLimiter.cleanup();
}, 60_000).unref();

export { RateLimiter };
