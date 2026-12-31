import type * as MapLibreGL from "maplibre-gl";
import { formatElevation, type ElevationUnit } from "./ph-presets";

export interface CartographicExportOptions {
  map: MapLibreGL.Map;
  title?: string | null;
  elevationMeters?: number | null;
  unit: ElevationUnit;
  center: { lng: number; lat: number };
  zoom: number;
  pitch: number;
  bearing: number;
}

export function slugifyFilename(raw: string): string {
  const clean = raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean || "philippines";
}

/**
 * Capture the live WebGL MapLibre frame and composite a clean cartographic cartouche
 * (title, coordinates, elevation, camera telemetry, and attribution) into a downloadable PNG.
 */
export async function exportCartographicPng(options: CartographicExportOptions): Promise<string> {
  const { map, title, elevationMeters, unit, center, zoom, pitch, bearing } = options;

  const frame = map.getCanvas();
  const width = frame.width;
  const height = frame.height;
  const scale = Math.max(1, Math.min(3, width / Math.min(1080, frame.clientWidth)));
  const narrow = width / scale < 700;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height + Math.ceil((narrow ? 148 : 106) * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  // Copy before WebGL discards the frame. No persistent drawing buffer or base64 round trip.
  await new Promise<void>((resolve, reject) => {
    function capture() {
      window.clearTimeout(timer);
      try {
        ctx!.drawImage(frame, 0, 0, width, height);
        resolve();
      } catch (error) {
        reject(error);
      }
    }
    const timer = window.setTimeout(() => {
      map.off("render", capture);
      reject(new Error("Render timed out"));
    }, 5000);
    map.once("render", capture);
    map.triggerRepaint();
  });

  ctx.translate(0, height);
  ctx.scale(scale, scale);
  const w = width / scale;
  const pad = narrow ? 16 : 24;
  const available = w - pad * 2;
  ctx.fillStyle = "#10232b";
  ctx.fillRect(0, 0, w, 150);
  ctx.fillStyle = "#efb574";
  ctx.font = "bold 11px monospace";
  ctx.fillText("MGA LUPAIN   /   PHILIPPINE ATLAS", pad, 24, available);
  const heading = title?.trim() || "Philippine Archipelago";
  ctx.fillStyle = "#f4efdf";
  ctx.font = "24px Georgia, serif";
  ctx.fillText(heading, pad, 56, available);
  ctx.font = "12px monospace";
  const elevation = elevationMeters == null ? "" : "   " + formatElevation(elevationMeters, unit);
  const location = `${center.lat.toFixed(4)}° N   ${center.lng.toFixed(4)}° E${elevation}`;
  if (!narrow) ctx.textAlign = "right";
  ctx.fillText(location, narrow ? pad : w-pad, narrow ? 82 : 24, narrow ? available : available/2);
  ctx.fillStyle = "#b4c4c5";
  ctx.font = "11px sans-serif";
  ctx.fillText(`Zoom ${zoom.toFixed(1)}   /   Tilt ${Math.round(pitch)}°   /   Bearing ${Math.round((bearing+360)%360)}°`,
    narrow ? pad : w-pad, narrow ? 100 : 55, narrow ? available : available/2);
  ctx.textAlign = "left";
  const credit = map.getContainer().querySelector(".maplibregl-ctrl-attrib-inner")?.textContent?.trim();
  ctx.fillText(credit || "OpenFreeMap · OpenMapTiles · © OpenStreetMap contributors", pad, narrow ? 120 : 83, available);
  ctx.fillText("Elevation: AWS Terrarium   ·   Boundaries: PSA PSGC", pad, narrow ? 137 : 98, available);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => value ? resolve(value) : reject(new Error("PNG encoding failed")), "image/png"));
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `mga-lupain-${slugifyFilename(heading)}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  return link.download;
}
