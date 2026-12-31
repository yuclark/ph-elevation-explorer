export interface OfflineCacheStats {
  supported: boolean;
  registered: boolean;
  cachedEntries: number;
}

const ATLAS_CACHE_PREFIX = "mga-lupain-";

/**
 * Register the Mga Lupain service worker for offline shell, dataset, and tile resilience.
 */
export async function registerAtlasServiceWorker(): Promise<boolean> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }
  // Skip SW in localhost dev mode to avoid stale hot-reload assets
  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    return false;
  }
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return true;
  } catch {
    return false;
  }
}

export async function getOfflineCacheStats(): Promise<OfflineCacheStats> {
  if (typeof window === "undefined" || !("caches" in window)) {
    return { supported: false, registered: false, cachedEntries: 0 };
  }
  try {
    const names = await caches.keys();
    let count = 0;
    for (const name of names) {
      if (!name.startsWith(ATLAS_CACHE_PREFIX)) continue;
      const cache = await caches.open(name);
      const keys = await cache.keys();
      count += keys.length;
    }
    const regs = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistrations() : [];
    return {
      supported: true,
      registered: regs.length > 0,
      cachedEntries: count,
    };
  } catch {
    return { supported: true, registered: false, cachedEntries: 0 };
  }
}

export async function clearAtlasOfflineCache(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith(ATLAS_CACHE_PREFIX))
        .map((name) => caches.delete(name))
    );
  } catch {
    // Ignore cache clear failures
  }
}
