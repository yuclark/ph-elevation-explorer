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

  // Trigger a fresh WebGL render and capture the drawing buffer immediately inside the render callback
  const mapDataUrl = await new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error("Map render timed out while capturing image"));
    }, 3000);

    map.once("render", () => {
      window.clearTimeout(timer);
      try {
        resolve(map.getCanvas().toDataURL("image/png"));
      } catch (err) {
        reject(err);
      }
    });
    map.triggerRepaint();
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode captured map frame"));
    el.src = mapDataUrl;
  });

  const width = img.naturalWidth || map.getCanvas().width;
  const height = img.naturalHeight || map.getCanvas().height;
  const scale = Math.max(1, Math.min(2, width / 1280));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable for export");

  // 1. Base map frame
  ctx.drawImage(img, 0, 0, width, height);

  // 2. Subtle dark editorial border frame
  ctx.strokeStyle = "rgba(70, 96, 105, 0.7)";
  ctx.lineWidth = Math.round(2 * scale);
  ctx.strokeRect(
    Math.round(12 * scale),
    Math.round(12 * scale),
    width - Math.round(24 * scale),
    height - Math.round(24 * scale)
  );

  // 3. Top-left cartouche
  const pad = Math.round(24 * scale);
  const displayTitle = title?.trim() || "Philippine Archipelago";
  const subtitle = "MGA LUPAIN · PHILIPPINE 3D RELIEF ATLAS";

  ctx.font = `600 ${Math.round(11 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const subWidth = ctx.measureText(subtitle).width;
  ctx.font = `600 ${Math.round(22 * scale)}px Georgia, "Times New Roman", serif`;
  const titleWidth = ctx.measureText(displayTitle).width;

  const boxW = Math.min(width - pad * 2, Math.max(subWidth, titleWidth) + Math.round(32 * scale));
  const boxH = Math.round(64 * scale);

  ctx.fillStyle = "rgba(16, 35, 43, 0.92)";
  ctx.fillRect(pad, pad, boxW, boxH);
  ctx.strokeStyle = "rgba(70, 96, 105, 0.9)";
  ctx.lineWidth = Math.max(1, Math.round(1 * scale));
  ctx.strokeRect(pad, pad, boxW, boxH);

  ctx.fillStyle = "#d4955a";
  ctx.font = `600 ${Math.round(10.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(subtitle, pad + Math.round(14 * scale), pad + Math.round(22 * scale));

  ctx.fillStyle = "#f4efdf";
  ctx.font = `600 ${Math.round(21 * scale)}px Georgia, "Times New Roman", serif`;
  ctx.fillText(displayTitle, pad + Math.round(14 * scale), pad + Math.round(48 * scale));

  // 4. Bottom-left technical telemetry bar
  const latStr = `${Math.abs(center.lat).toFixed(4)}°${center.lat >= 0 ? "N" : "S"}`;
  const lngStr = `${Math.abs(center.lng).toFixed(4)}°${center.lng >= 0 ? "E" : "W"}`;
  const elevStr =
    elevationMeters !== null && elevationMeters !== undefined
      ? ` · ELEV ${formatElevation(Math.max(0, elevationMeters), unit)}`
      : "";
  const camStr = `Z${zoom.toFixed(1)} · P${Math.round(pitch)}° · B${Math.round(((bearing % 360) + 360) % 360)}°`;
  const telemetryText = `${latStr}, ${lngStr}${elevStr} · ${camStr}`;

  ctx.font = `500 ${Math.round(11.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const teleW = ctx.measureText(telemetryText).width + Math.round(22 * scale);
  const teleH = Math.round(28 * scale);
  const teleY = height - pad - teleH;

  ctx.fillStyle = "rgba(16, 35, 43, 0.9)";
  ctx.fillRect(pad, teleY, Math.min(teleW, width - pad * 2), teleH);
  ctx.strokeStyle = "rgba(70, 96, 105, 0.85)";
  ctx.strokeRect(pad, teleY, Math.min(teleW, width - pad * 2), teleH);
  ctx.fillStyle = "#f4efdf";
  ctx.fillText(telemetryText, pad + Math.round(11 * scale), teleY + Math.round(18 * scale));

  // 5. Bottom-right attribution
  const attrib = "mgalupain.pages.dev · OpenFreeMap · OSM · AWS Terrarium · PSA PSGC";
  ctx.font = `500 ${Math.round(10.5 * scale)}px system-ui, -apple-system, sans-serif`;
  const attrW = ctx.measureText(attrib).width + Math.round(18 * scale);
  const attrH = Math.round(24 * scale);
  const attrX = width - pad - attrW;
  const attrY = height - pad - attrH;

  if (attrX > pad + teleW + Math.round(12 * scale)) {
    ctx.fillStyle = "rgba(16, 35, 43, 0.86)";
    ctx.fillRect(attrX, attrY, attrW, attrH);
    ctx.fillStyle = "#b7c7cc";
    ctx.fillText(attrib, attrX + Math.round(9 * scale), attrY + Math.round(16 * scale));
  }

  const finalUrl = canvas.toDataURL("image/png");
  const filename = `mga-lupain-${slugifyFilename(displayTitle)}.png`;

  const link = document.createElement("a");
  link.href = finalUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return filename;
}
