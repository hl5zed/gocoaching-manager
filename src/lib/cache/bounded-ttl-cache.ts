/**
 * 서버 메모리용 작은 캐시: 항목마다 만료 시간을 두고, 최대 항목 수를 넘으면
 * 가장 오래 쓰지 않은 항목부터 지운다(LRU). 만료된 항목은 읽을 때 지우고,
 * 저장할 때 한 번 더 훑어 정리한다.
 *
 * Map은 넣은 순서를 유지하므로, 읽을 때 지웠다가 다시 넣으면 "최근 사용" 순서가 된다.
 */
type BoundedTtlCacheEntry<TValue> = {
  expiresAt: number;
  value: TValue;
};

type BoundedTtlCacheOptions = {
  maxEntries: number;
  ttlMs: number;
};

export class BoundedTtlCache<TValue> {
  private readonly entries = new Map<string, BoundedTtlCacheEntry<TValue>>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(options: BoundedTtlCacheOptions) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
    this.ttlMs = options.ttlMs;
  }

  get size() {
    return this.entries.size;
  }

  /** 없거나 만료됐으면 undefined. 만료 항목은 이때 지운다. */
  get(key: string): TValue | undefined {
    const entry = this.entries.get(key);

    if (!entry) return undefined;

    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }

    // 최근 사용 순서로 옮긴다.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: TValue, ttlMs: number = this.ttlMs) {
    const now = Date.now();

    this.entries.delete(key);
    this.removeExpired(now);

    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }

    this.entries.set(key, { expiresAt: now + ttlMs, value });
  }

  delete(key: string) {
    this.entries.delete(key);
  }

  private removeExpired(now: number) {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }
}
