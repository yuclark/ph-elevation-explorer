"use client";

import { useEffect, useState } from "react";
import { clearOffline, enableOffline, offlineStatus, type OfflineStatus } from "@/lib/offline-cache";

export function Offline() {
  const [status, setStatus] = useState<OfflineStatus>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        if (!navigator.locks || !window.isSecureContext) throw new Error();
        const next = await offlineStatus();
        if (live) setStatus(next);
      } catch {
        if (live) setError("Offline storage is unavailable in this browser.");
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await action();
      setStatus(await offlineStatus());
    } catch {
      setError("Could not finish. Check your connection and available storage, then retry.");
    } finally {
      setBusy("");
    }
  }

  const button = "min-h-10 px-2 text-xs font-semibold rounded border border-[var(--ink-hairline-strong)] hover:border-[var(--ochre)] disabled:opacity-50";
  return (
    <section aria-label="Offline atlas" className="grid gap-2 text-xs leading-relaxed text-[var(--bone)]">
      <p role="status" className="font-semibold text-[var(--ochre)]">
        {busy || (status?.ready ? `Saved · ${status.tiles} of 256 terrain tiles`
          : status?.enabled ? "Incomplete download" : status ? "Offline storage off" : "Offline atlas")}
      </p>
      <p>Save the atlas and local datasets on this device. Explore online to keep up to 256 recent terrain tiles (128 MiB max). Saved tiles can reveal areas you visited.</p>
      <p className="text-[var(--ash)]">Basemaps, labels, live weather and search need a connection. The browser may remove saved data.</p>
      {error && <p role="alert">{error}</p>}
      {status && !status.ready && (
        <button type="button" className={button} disabled={!!busy}
          onClick={() => run("Saving atlas…", enableOffline)}>Save for offline use</button>
      )}
      {status?.enabled && <>
        {status.ready && <button type="button" className={button} disabled={!!busy || !status.tiles}
          onClick={() => run("Clearing terrain…", () => clearOffline(false))}>Clear terrain</button>}
        <button type="button" className={button} disabled={!!busy}
          onClick={() => run("Removing atlas…", () => clearOffline(true))}>Disable and remove offline data</button>
      </>}
    </section>
  );
}
