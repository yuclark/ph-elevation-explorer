export type OfflineStatus = { enabled: boolean; ready: boolean; tiles: number };

const terrain = "lupain-terrain-v1";
const shellPrefix = "lupain-shell-";

async function registration() {
  const current = await navigator.serviceWorker.getRegistration("/");
  const worker = current?.active ?? current?.waiting ?? current?.installing;
  if (worker && worker.scriptURL !== new URL("/sw.js", location.origin).href) {
    throw new Error("Another worker controls this site.");
  }
  return current;
}

export async function offlineStatus(): Promise<OfflineStatus> {
  const current = await registration();
  const names = await caches.keys();
  const tiles = names.includes(terrain) ? (await (await caches.open(terrain)).keys()).length : 0;
  const shell = names.find((name) => name.startsWith(shellPrefix));
  return {
    enabled: !!current || !!shell || tiles > 0,
    ready: !!current?.active && !!shell && !!(await caches.match("/", { cacheName: shell })),
    tiles,
  };
}

export async function enableOffline() {
  const existing = await registration();
  // Clearing site storage can leave an active registration without its shell.
  if (existing?.active && !(await offlineStatus()).ready) await existing.unregister();
  const current = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  const worker = current.installing ?? current.waiting ?? current.active;
  if (!worker) throw new Error("Installation did not start.");
  await new Promise<void>((resolve, reject) => {
    function check() {
      if (worker?.state === "activated") resolve();
      else if (worker?.state === "redundant") reject(new Error("Download failed."));
      else return;
      worker.removeEventListener("statechange", check);
    }
    worker.addEventListener("statechange", check);
    check();
  });
}

export async function clearOffline(disable: boolean) {
  if (disable) await (await registration())?.unregister();
  await navigator.locks.request(terrain, async () => {
    for (const name of await caches.keys()) {
      if (name === terrain || (disable && name.startsWith(shellPrefix))) await caches.delete(name);
    }
  });
}
