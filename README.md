# Lupain — Philippine 3D Relief & Boundary Atlas

Interactive 3D elevation, coastline, and official PSA administrative boundary atlas of the Philippine archipelago, built with Next.js (App Router), TypeScript, Tailwind CSS, MapLibre GL JS, and `maplibre-contour`.

**Live Deployment:** https://ph-elevation-explorer.yuclark-kino.workers.dev

## Features

- **3D Relief & Despiked Terrarium DEM**: AWS open Terrarium DEM tiles decoded via pure-JS PNG processing with percentile-ring despiking, adjustable `1.0×`–`3.0×` vertical exaggeration, directional hillshading, and 3D OSM buildings.
- **Official PSA PSGC Boundaries**: Clickable regions, provinces, cities, municipalities, and official barangays with drill-down subdivision sidebar and dedicated `All`, `Provinces`, `Cities`, `Barangays`, and `Off` place label modes.
- **Basemap Switcher**: Keyless dark topographic relief (Esri World Dark Gray Base + Reference) and Esri World Imagery satellite tiles.
- **Zoom-Adaptive Contours (`maplibre-contour`)**:
  - Zoom 9–10: `250m` minor / `500m` major
  - Zoom 11: `100m` minor / `500m` major
  - Zoom 12: `50m` minor / `250m` major
  - Zoom 13: `20m` minor / `100m` major
  - Zoom 14+: `10m` minor / `50m` major
- **Live Elevation, Coast Distance & GPS Tracker**: Real-time elevation above sea level, distance & bearing to the nearest Philippine shoreline, double-click elevation hold, live GPS tracking with accuracy ring and automatic barangay detection, plus `m` ↔ `ft` unit switching.
- **Philippine Navigation & Street View**: OpenStreetMap Nominatim search restricted to the Philippines with Quick Jump iconic terrain presets (Mt. Apo, Mt. Pulag, Mayon, Taal & Tagaytay, Osmeña Peak, Mt. Kanlaon, Sierra Madre) and 3D Street Level / Google Street View pin drop.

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
