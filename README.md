# Pilipinas — Topographic Relief Explorer

Interactive 3D elevation explorer focused exclusively on the Philippine archipelago, built with Next.js (App Router), TypeScript, Tailwind CSS, MapLibre GL JS, and `maplibre-contour`.

**Live Deployment:** https://ph-elevation-explorer.yuclark-kino.workers.dev

## Features

- **Philippine Archipelago Bounds**: Centered on `[122.5, 12.8]` (`zoom: 5.5`, `pitch: 45°`), constrained to `[[115.5, 4.2], [127.5, 21.5]]` (`minZoom: 5`).
- **3D Relief Terrain**: AWS open Terrarium DEM tiles (`encoding: "terrarium"`, `tileSize: 256`) with adjustable `1.0×`–`3.0×` vertical exaggeration (default `1.5×`) and directional hillshading.
- **Basemap Switcher**: Keyless dark topographic relief (Esri World Dark Gray Base + Reference) and Esri World Imagery satellite tiles.
- **Zoom-Adaptive Contours (`maplibre-contour`)**:
  - Zoom 9–10: `250m` minor / `500m` major
  - Zoom 11: `100m` minor / `500m` major
  - Zoom 12: `50m` minor / `250m` major
  - Zoom 13: `20m` minor / `100m` major
  - Zoom 14+: `10m` minor / `50m` major
- **Spot-Height Detection**: Debounced `moveend` 6×6 screen-space grid elevation sampling at `zoom >= 11`, filtering ocean/0m points and detecting local peaks for high-contrast survey tags.
- **Live Telemetry & Units**: Real-time cursor elevation (`mousemove`), coordinates, zoom/pitch/bearing, and instant `m` ↔ `ft` unit switching across HUD, contour labels, spot heights, and presets.
- **Philippine Navigation**: OpenStreetMap Nominatim search restricted to `countrycodes=ph`, plus Quick Fly presets for Mt. Apo, Mt. Pulag, Mayon Volcano, Taal Caldera & Tagaytay Ridge, Osmeña Peak, Mt. Kanlaon, and the Sierra Madre Range.

## Local Development

```bash
npm install
npm run dev
```

## Build & Cloudflare Deployment

The app exports as a static Next.js site (`out/`) and deploys to Cloudflare Workers Static Assets:

```bash
npm run build
```

Configured via `wrangler.jsonc` / Cloudflare Workers Static Assets pointing to `./out`.
