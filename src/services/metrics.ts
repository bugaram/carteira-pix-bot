import { logger } from "../utils/structuredLogger.js";

interface MetricData {
  count: number;
  total: number;
  min: number;
  max: number;
  lastValue: number;
  buckets: Map<number, number>;
}

class MetricsCollector {
  private readonly metrics = new Map<string, MetricData>();
  private readonly maxMetrics = 1000;

  record(name: string, value: number): void {
    if (!Number.isFinite(value) || !name || name.length > 200) return;
    let data = this.metrics.get(name);
    if (!data) {
      if (this.metrics.size >= this.maxMetrics) return;
      data = { count: 0, total: 0, min: Infinity, max: -Infinity, lastValue: 0, buckets: new Map() };
      this.metrics.set(name, data);
    }
    data.count++;
    data.total += value;
    data.min = Math.min(data.min, value);
    data.max = Math.max(data.max, value);
    data.lastValue = value;
    const second = Math.floor(Date.now() / 1000);
    for (const timestamp of data.buckets.keys()) {
      if (timestamp <= second - 60 || timestamp > second) data.buckets.delete(timestamp);
    }
    data.buckets.set(second, (data.buckets.get(second) ?? 0) + 1);
  }

  getSummary(): Record<string, unknown> {
    const summary: Record<string, unknown> = Object.create(null);
    const second = Math.floor(Date.now() / 1000);
    for (const [name, data] of this.metrics) {
      let recent = 0;
      for (const [timestamp, count] of data.buckets) {
        if (timestamp > second - 60 && timestamp <= second) recent += count;
        else data.buckets.delete(timestamp);
      }
      summary[name] = {
        count: data.count,
        average: data.total / data.count,
        min: data.min,
        max: data.max,
        lastValue: data.lastValue,
        ratePerSec: recent / 60,
        ratePerMin: recent
      };
    }
    return summary;
  }

  trackCacheHit(cacheName: string): void {
    this.record(`cache.${cacheName}.hit`, 1);
  }

  trackCacheMiss(cacheName: string): void {
    this.record(`cache.${cacheName}.miss`, 1);
  }

  trackDbQuery(queryName: string, durationMs: number): void {
    this.record(`db.${queryName}.duration`, durationMs);
    this.record(`db.${queryName}.count`, 1);
  }

  trackApiResponse(endpoint: string, status: number, durationMs: number): void {
    this.record(`api.${endpoint}.duration`, durationMs);
    this.record(`api.${endpoint}.status_${status}`, 1);
  }

  trackCommand(commandName: string, durationMs: number, success: boolean): void {
    this.record(`command.${commandName}.duration`, durationMs);
    this.record(`command.${commandName}.${success ? "success" : "error"}`, 1);
  }

  trackPayment(action: string, amountCents: number): void {
    this.record(`payment.${action}.count`, 1);
    if (amountCents > 0) this.record(`payment.${action}.amount`, amountCents);
  }

  trackError(errorType: string): void {
    this.record(`error.${errorType}`, 1);
  }

  trackInteraction(name: string, durationMs: number): void {
    this.record(`interaction.${name}.duration`, durationMs);
    this.record(`interaction.${name}.count`, 1);
  }

  trackNotification(type: string): void {
    this.record(`notification.${type}`, 1);
  }

  setGauge(name: string, value: number): void {
    if (!Number.isFinite(value) || !name || name.length > 194) return;
    const key = `gauge.${name}`;
    if (!this.metrics.has(key) && this.metrics.size >= this.maxMetrics) return;
    this.metrics.set(key, { count: 1, total: value, min: value, max: value, lastValue: value, buckets: new Map() });
  }
}

export const metrics = new MetricsCollector();

setInterval(() => {
  const summary = metrics.getSummary();
  if (Object.keys(summary).length > 0) logger.info("metrics", "snapshot", summary);
}, 5 * 60_000).unref();
