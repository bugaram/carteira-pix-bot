interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface CacheStats {
  hits: number;
  misses: number;
  evictions: number;
  size: number;
}

export class AdvancedCache<T = unknown> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(
    private readonly defaultTtlMs = 5 * 60_000,
    private readonly maxSize = 1000
  ) {
    if (!Number.isFinite(defaultTtlMs) || defaultTtlMs <= 0) throw new RangeError("TTL inválido");
    if (!Number.isSafeInteger(maxSize) || maxSize <= 0) throw new RangeError("Capacidade inválida");
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry || entry.expiresAt <= Date.now()) {
      if (entry) {
        this.store.delete(key);
        this.evictions++;
      }
      this.misses++;
      return undefined;
    }
    this.hits++;
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (!Number.isFinite(ttlMs)) throw new RangeError("TTL inválido");
    if (ttlMs <= 0) {
      this.invalidate(key);
      return;
    }
    if (!this.store.has(key) && this.store.size >= this.maxSize) {
      this.cleanup();
      if (this.store.size >= this.maxSize) {
        const oldest = this.store.keys().next();
        if (!oldest.done) {
          this.store.delete(oldest.value);
          this.evictions++;
        }
      }
    }
    this.store.delete(key);
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  invalidate(key: string): boolean {
    return this.store.delete(key);
  }

  getStats(): CacheStats {
    this.cleanup();
    return { hits: this.hits, misses: this.misses, evictions: this.evictions, size: this.store.size };
  }

  cleanup(): number {
    const now = Date.now();
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (entry.expiresAt <= now) {
        this.store.delete(key);
        removed++;
      }
    }
    this.evictions += removed;
    return removed;
  }
}
