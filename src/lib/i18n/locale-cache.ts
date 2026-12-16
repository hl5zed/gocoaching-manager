import { BoundedTtlCache } from "@/lib/cache/bounded-ttl-cache";

import type { ActiveLocale } from "./config";

export const LOCALE_CACHE_TTL_MS = 3 * 60 * 1000;

// 회원별 항목이라 로그인한 회원 수만큼 늘어날 수 있어 상한을 둔다.
const LOCALE_CACHE_MAX_ENTRIES = 1000;

const localeCache = new BoundedTtlCache<ActiveLocale | null>({
  maxEntries: LOCALE_CACHE_MAX_ENTRIES,
  ttlMs: LOCALE_CACHE_TTL_MS,
});

export function getCachedProfileLocale(authUserId: string): ActiveLocale | null | undefined {
  return localeCache.get(authUserId);
}

export function setCachedProfileLocale(
  authUserId: string,
  locale: ActiveLocale | null,
  ttlMs: number = LOCALE_CACHE_TTL_MS,
) {
  localeCache.set(authUserId, locale, ttlMs);
}
