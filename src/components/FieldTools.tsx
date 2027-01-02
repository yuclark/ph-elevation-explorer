"use client";

import { useEffect, useState } from "react";
import type { Map as AtlasMap } from "maplibre-gl";
import { ArrowUpRight, Download, LandPlot, Route, Waves } from "lucide-react";
import type { ResolvedPlaceBoundary } from "@/lib/place-boundaries";
import { formatElevation, type ElevationUnit } from "@/lib/ph-presets";
import { areaReport } from "@/lib/area-report";
import { exportCartographicPng } from "@/lib/map-export";
import { ATLAS_METHODOLOGIES } from "@/lib/methodology";
import { Offline } from "./Offline";
import { parseUrlLocationState } from "@/lib/url-state";
import { getDestinationById } from "@/lib/explore-collections";

export type SurveyMode = "distance" | "area" | "coast";
export interface FieldProps {
  map: AtlasMap | null;
  place: ResolvedPlaceBoundary | null;
  title: string | null;
  unit: ElevationUnit;
  start: (mode: SurveyMode) => void;
}

function LocalReport({ place, unit }: { place: ResolvedPlaceBoundary; unit: ElevationUnit }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof areaReport>>>();
  const [failed, setFailed] = useState(false);
  const [level, setLevel] = useState(5);
  useEffect(() => {
    const controller = new AbortController();
    areaReport(place, controller.signal).then(setData, () => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [place]);
  if (!data) return <p role="status">{failed ? "Terrain data unavailable" : "Sampling terrain…"}</p>;
  const { heights, area, median, population, meanSlope } = data;
  const rows = [
    ["Mapped area", area ? area.toLocaleString("en", { maximumFractionDigits: 2 }) + " km²" : null],
    ["2024 population", population?.toLocaleString("en")],
    ["People per km²", area && population ? Math.round(population / area).toLocaleString("en") : null],
    ["Median elevation", median != null && formatElevation(median, unit)],
    ["Mean slope", meanSlope != null && meanSlope.toFixed(1) + "%"],
  ];
  return <div className="space-y-3">
    <dl className="grid grid-cols-[1fr_auto] gap-y-1 tabular-nums">
      {rows.map(([label, value]) => value && <div key={String(label)} className="contents">
        <dt>{label}</dt><dd className="text-right text-(--bone)">{value}</dd>
      </div>)}
    </dl>
    {heights.length ? <>
      <label className="block">Below {formatElevation(level, unit)}
        <strong className="float-right text-(--ochre)">{heights.filter(h => h < level).length} of {heights.length} points</strong>
        <input aria-label="Elevation threshold in meters" className="block h-9 w-full accent-(--ochre)" type="range" min={1} max={Math.max(10,Math.ceil(heights.at(-1) ?? 0))} value={level} onChange={e => setLevel(e.target.valueAsNumber)} />
      </label>
      <p className="text-xs leading-5">Sampled {heights.length} land points from {data.attempted} grid locations. Water and missing data are excluded. Elevation alone cannot predict flooding.</p>
    </> : <p>No land samples available for this boundary.</p>}
  </div>;
}

export function FieldTools({ map, title, place, unit, start, close }: FieldProps & { close: () => void }) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [fil, setFil] = useState(false);
  async function save() {
    if (!map) return;
    setSaving(true);
    setMessage("");
    try {
      const target = parseUrlLocationState(window.location.search);
      const anchor = place?.center ?? (target?.kind === "preset"
        ? getDestinationById(target.presetId)?.center
        : target && [target.lng, target.lat] as [number, number]);
      const point = anchor && map.project(anchor);
      const canvas = map.getCanvas();
      const visible = point && point.x >= 0 && point.y >= 0 && point.x <= canvas.clientWidth && point.y <= canvas.clientHeight;
      await exportCartographicPng({ map, title: visible ? title : null, unit, center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
      setMessage("PNG prepared");
    } catch {
      setMessage("Couldn’t capture the map. Wait for the tiles to load and try again.");
    } finally {
      setSaving(false);
    }
  }
  return <>
    <div className="p-2">
      {([
        ["coast", Waves, "Ridge to Reef"],
        ["distance", Route, "Distance & profile"],
        ["area", LandPlot, "Area & perimeter"],
      ] as const).map(([mode, Icon, label]) =>
        <button key={mode} disabled={!map} onClick={() => { close(); start(mode); }}
          className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 text-(--bone) hover:bg-white/10 disabled:opacity-50">
          <Icon size={17} color="var(--ochre)" />{label}<ArrowUpRight className="ml-auto" size={14} />
        </button>)}
      <button disabled={!map || saving} onClick={save} className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 text-(--bone) hover:bg-white/10 disabled:opacity-50">
        <Download size={17} color="var(--ochre)" />{saving ? "Preparing map…" : "Save map as PNG"}
      </button>
      <p role="status" className="px-2">{message}</p>
    </div>
    <div className="space-y-2 p-4">
      <h3 className="font-semibold text-lg text-(--bone)">{place?.name ?? "Local statistics"}</h3>
      {place && !place.isApproximate ? <LocalReport key={place.id} place={place} unit={unit} /> :
        <p>Select a city, municipality or barangay on the map to sample its terrain.</p>}
    </div>
    <div className="p-4"><Offline /></div>
    <div className="p-4" lang={fil ? "fil" : "en"}>
      <button className="float-right min-h-8 text-(--ochre)" onClick={() => setFil(!fil)}>{fil ? "English" : "Filipino"}</button>
      <h3 className="mb-2 font-semibold text-lg leading-8 text-(--bone)">{fil ? "Mga sanggunian" : "Data & methods"}</h3>
      {ATLAS_METHODOLOGIES.map(m => <details key={m.id} className="py-1">
        <summary className="cursor-pointer py-1 text-(--bone)">{fil ? m.titleFil : m.titleEn}</summary>
        <p className="my-2 text-xs text-(--ochre)">{m.source} · {m.resolution}</p>
        <p>{fil ? m.summaryFil : m.summaryEn}</p>
        <p className="my-2">{fil ? m.limitationFil : m.limitationEn}</p>
      </details>)}
    </div>
  </>;
}
