import type { ApiKeyEntry, RateLimitSnapshot } from '../types';

export interface KeyFailureInfo {
  statusCode?: number;
  retryAfterMs?: number;
  message: string;
  noVision?: boolean;
  isTimeout?: boolean;
  rateLimit?: RateLimitSnapshot | null;
}

const DEFAULT_COOLDOWN_MS = 20_000;
const SERVER_ERROR_COOLDOWN_MS = 10_000;
const TIMEOUT_COOLDOWN_MS = 3_000;

export class ApiKeyPool {
  private entries: ApiKeyEntry[];
  private cursor = 0;
  private inFlight = new Map<string, number>();

  constructor(entries: ApiKeyEntry[]) {
    this.entries = entries.map((entry) => ({ ...entry }));
  }

  snapshot(): ApiKeyEntry[] {
    return this.entries.map((entry) => ({ ...entry }));
  }

  updateEntries(entries: ApiKeyEntry[]): void {
    const prevById = new Map(this.entries.map((e) => [e.id, e]));
    this.entries = entries.map((entry) => {
      const prev = prevById.get(entry.id);
      if (!prev) return { ...entry };
      const identityChanged = prev.apiKey !== entry.apiKey || prev.model !== entry.model;
      return {
        ...entry,
        status: identityChanged ? 'ready' : prev.status,
        cooldownUntil: identityChanged ? null : prev.cooldownUntil,
        rateLimit: identityChanged ? null : (entry.rateLimit ?? prev.rateLimit),
      };
    });
  }

  getEnabledCount(): number {
    return this.entries.filter(
      (e) => e.enabled && e.apiKey.trim().length > 0 && e.status !== 'invalid' && e.status !== 'no-vision',
    ).length;
  }

  getUsableCount(now = Date.now()): number {
    return this.entries.filter((e) => this.isUsable(e, now)).length;
  }

  getNextWaitMs(now = Date.now()): number | null {
    let minWait: number | null = null;
    for (const entry of this.entries) {
      if (
        !entry.enabled ||
        !entry.apiKey.trim() ||
        entry.status === 'invalid' ||
        entry.status === 'no-vision'
      ) {
        continue;
      }
      if (entry.cooldownUntil !== null && entry.cooldownUntil > now) {
        const wait = entry.cooldownUntil - now;
        if (minWait === null || wait < minWait) minWait = wait;
      }
    }
    return minWait;
  }

  private isUsable(entry: ApiKeyEntry, now: number): boolean {
    if (!entry.enabled || !entry.apiKey.trim()) return false;
    if (entry.status === 'invalid' || entry.status === 'no-vision') return false;
    if (entry.status === 'cooldown' && entry.cooldownUntil !== null && entry.cooldownUntil > now) {
      return false;
    }
    return true;
  }

  acquireNext(now = Date.now(), excludeIds?: Set<string>): ApiKeyEntry | null {
    const len = this.entries.length;
    if (len === 0) return null;

    // Normalize expired cooldowns before selection.
    for (const entry of this.entries) {
      if (entry.status === 'cooldown' && entry.cooldownUntil !== null && entry.cooldownUntil <= now) {
        entry.status = 'ready';
        entry.cooldownUntil = null;
      }
    }

    for (let offset = 0; offset < len; offset++) {
      const idx = (this.cursor + offset) % len;
      const entry = this.entries[idx];
      if (!this.isUsable(entry, now)) continue;
      if (excludeIds && excludeIds.has(entry.id)) continue;

      this.cursor = (idx + 1) % len;
      this.inFlight.set(entry.id, (this.inFlight.get(entry.id) ?? 0) + 1);
      return { ...entry };
    }

    return null;
  }

  release(keyId: string): void {
    const count = this.inFlight.get(keyId) ?? 0;
    if (count <= 1) {
      this.inFlight.delete(keyId);
    } else {
      this.inFlight.set(keyId, count - 1);
    }
  }

  updateRateLimit(keyId: string, snapshot: RateLimitSnapshot | null | undefined): void {
    if (!snapshot) return;
    const entry = this.entries.find((e) => e.id === keyId);
    if (!entry) return;
    entry.rateLimit = snapshot;
  }

  markSuccess(keyId: string, rateLimit?: RateLimitSnapshot | null): void {
    const entry = this.entries.find((e) => e.id === keyId);
    if (!entry) return;
    entry.status = 'ready';
    entry.cooldownUntil = null;
    entry.lastError = null;
    entry.successCount += 1;
    if (rateLimit) entry.rateLimit = rateLimit;
  }

  markFailure(keyId: string, failure: KeyFailureInfo, now = Date.now()): void {
    const entry = this.entries.find((e) => e.id === keyId);
    if (!entry) return;
    entry.errorCount += 1;
    entry.lastError = failure.message;
    if (failure.rateLimit) entry.rateLimit = failure.rateLimit;

    if (failure.noVision) {
      entry.status = 'no-vision';
      entry.cooldownUntil = null;
      return;
    }

    if (failure.statusCode === 401 || failure.statusCode === 403) {
      entry.status = 'invalid';
      entry.cooldownUntil = null;
      return;
    }

    if (failure.statusCode === 429) {
      entry.status = 'cooldown';
      entry.cooldownUntil = now + (failure.retryAfterMs ?? DEFAULT_COOLDOWN_MS);
      return;
    }

    if (failure.isTimeout) {
      entry.status = 'cooldown';
      entry.cooldownUntil = now + TIMEOUT_COOLDOWN_MS;
      return;
    }

    if (failure.statusCode && failure.statusCode >= 500) {
      entry.status = 'cooldown';
      entry.cooldownUntil = now + SERVER_ERROR_COOLDOWN_MS;
      return;
    }

    entry.status = 'error';
    entry.cooldownUntil = now + 5_000;
  }
}

export function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 180_000);
  }
  const timestamp = Date.parse(header);
  if (!Number.isNaN(timestamp)) {
    const diff = timestamp - Date.now();
    if (diff > 0) return Math.min(diff, 180_000);
  }
  return undefined;
}
