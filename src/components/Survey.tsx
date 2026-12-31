"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map, MapMouseEvent } from "maplibre-gl";
import { Undo2, X } from "lucide-react";
import {
  loadPhilippineCoastlineIndex,
  queryNearestCoastDistance,
  type CoastDistanceResult,
} from "@/lib/coast-distance";
import {
  buildMeasurementGeoJson,
  formatArea,
  formatDistance,
  summarizeMeasurement,
} from "@/lib/measure-math";
import { formatElevation, type ElevationUnit } from "@/lib/ph-presets";
import { loadPsgcIndex } from "@/lib/psgc-boundaries";
import { computeRidgeToReefProfile, type RidgeToReefProfile } from "@/lib/ridge-to-reef";
import styles from "./Survey.module.css";

type Point = [number, number];
type SurveyProps = {
  map: Map;
  unit: ElevationUnit;
  mode: "distance" | "area" | "coast";
  onClose: () => void;
};

const source = "survey";
const titles = { distance: "Distance", area: "Area", coast: "Ridge to Reef" };

function useDrawing(map: Map, points: Point[], area: boolean) {
  useEffect(() => {
    map.addSource(source, { type: "geojson", data: buildMeasurementGeoJson([], "distance") });
    map.addLayer({
      id: "survey-fill",
      type: "fill",
      source,
      filter: ["==", "kind", "measure-fill"],
      paint: { "fill-color": "#efb574", "fill-opacity": 0.24 },
    });
    for (const [id, color, width] of [
      ["survey-outline", "#10232b", 5],
      ["survey-line", "#efb574", 2.5],
    ] as const) {
      map.addLayer({
        id,
        type: "line",
        source,
        filter: ["==", "kind", "measure-line"],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": color, "line-width": width },
      });
    }
    map.addLayer({
      id: "survey-points",
      type: "circle",
      source,
      filter: ["==", "kind", "measure-vertex"],
      paint: {
        "circle-radius": 4,
        "circle-color": "#f4efdf",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#10232b",
      },
    });
    return () => {
      if (!map.getStyle()) return;
      for (const id of ["survey-points", "survey-line", "survey-outline", "survey-fill"]) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      if (map.getSource(source)) map.removeSource(source);
    };
  }, [map]);

  useEffect(() => {
    map
      .getSource<GeoJSONSource>(source)
      ?.setData(buildMeasurementGeoJson(points, area ? "area" : "distance"));
  }, [map, points, area]);
}

function Section({
  map,
  unit,
  profile,
}: Pick<SurveyProps, "map" | "unit"> & { profile: RidgeToReefProfile }) {
  const { samples, minElevationMeters: low, maxElevationMeters: high, crossedMunicipalities } = profile;
  const [index, setIndex] = useState(0);
  const sample = samples[index];
  const elevation = (value: number) => formatElevation(value, unit);
  const x = (i: number) => (360 * i) / (samples.length - 1);
  const y = (height: number) => 86 - (78 * (height - low)) / Math.max(1, high - low);
  const line = samples.map((s, i) => x(i) + "," + y(s.elevationMeters)).join(" ");
  const reading =
    formatDistance(sample.distanceMeters, unit) +
    " · " +
    elevation(sample.elevationMeters) +
    " elevation";

  useEffect(() => {
    const marker = document.createElement("span");
    marker.className = styles.marker;
    map.getCanvasContainer().append(marker);
    function position() {
      const { x, y } = map.project([sample.lng, sample.lat]);
      marker.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
    position();
    map.on("move", position);
    return () => {
      map.off("move", position);
      marker.remove();
    };
  }, [map, sample]);

  return (
    <div className={styles.section}>
      <div className={styles.row}>
        <strong>Terrain profile</strong>
        <output>{reading}</output>
      </div>
      <div className={styles.plot}>
        <svg viewBox="0 0 360 94" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 8H360 M0 47H360 M0 86H360" stroke="#40565c" strokeDasharray="3 4" />
          <polygon points={`0,94 ${line} 360,94`} fill="#efb574" fillOpacity=".16" />
          <polyline points={line} stroke="#efb574" strokeWidth="2" fill="none" />
          <path d={`M${x(index)} 0V94`} stroke="#f4efdf" />
          <circle cx={x(index)} cy={y(sample.elevationMeters)} r="4" fill="#f4efdf" stroke="#10232b" />
        </svg>
        <input
          type="range"
          min={0}
          max={samples.length - 1}
          value={index}
          aria-label="Explore terrain along the path"
          aria-valuetext={reading}
          onChange={(event) => setIndex(event.target.valueAsNumber)}
          onPointerMove={(event) => {
            if (event.pointerType !== "mouse" || event.buttons) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
            setIndex(Math.round(ratio * (samples.length - 1)));
          }}
        />
      </div>
      <div className={styles.row}>
        <span>Start {elevation(profile.startElevationMeters)}</span>
        <span>End {elevation(profile.endElevationMeters)}</span>
      </div>
      <dl>
        <div>
          <dt>Low / high</dt>
          <dd>
            {elevation(low)} / {elevation(high)}
          </dd>
        </div>
        <div>
          <dt>Gain / loss</dt>
          <dd>
            {elevation(profile.elevationGainMeters)} / {elevation(profile.elevationLossMeters)}
          </dd>
        </div>
        <div>
          <dt>Mean grade</dt>
          <dd>{profile.avgSlopePercent.toFixed(1)}%</dd>
        </div>
        <div>
          <dt>Steepest grade</dt>
          <dd>{profile.maxSlopePercent.toFixed(1)}%</dd>
        </div>
      </dl>
      {crossedMunicipalities.length > 0 && (
        <p>
          Nearby cities and municipalities (bounding-box estimates) ·{" "}
          {crossedMunicipalities.map((m) => m.name).join(" → ")}
        </p>
      )}
    </div>
  );
}

function Terrain({ map, unit, points, mode }: Omit<SurveyProps, "onClose"> & { points: Point[] }) {
  const [result, setResult] = useState<{ points: Point[]; profile: RidgeToReefProfile | null }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const profile = await computeRidgeToReefProfile({
          kind: mode === "coast" ? "ridge-to-reef" : "custom-path",
          title: titles[mode],
          waypoints: points,
          sampleCount: 96,
          signal,
          psgcIndex: await loadPsgcIndex().catch(() => null),
        });
        if (!signal.aborted) setResult({ points, profile });
      } catch {
        if (!signal.aborted) setResult({ points, profile: null });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [points, mode, retry]);

  if (result?.points !== points) return <p role="status">Sampling terrain…</p>;
  if (!result.profile)
    return (
      <p role="status">
        Terrain unavailable.{" "}
        <button
          onClick={() => {
            setResult(undefined);
            setRetry((n) => n + 1);
          }}
        >
          Retry
        </button>
      </p>
    );
  return <Section map={map} unit={unit} profile={result.profile} />;
}

export function Survey({ map, unit, mode, onClose }: SurveyProps) {
  const panel = useRef<HTMLElement>(null);
  const [vertices, setVertices] = useState<Point[]>([]);
  const [shore, setShore] = useState<{ start: Point; result: CoastDistanceResult | null }>();
  const area = mode === "area";
  const coast = mode === "coast";
  const start = vertices[0];
  const nearest = shore?.start === start ? shore?.result : undefined;
  const points = useMemo(
    () => (nearest ? [start, nearest.nearestPoint] : vertices),
    [nearest, start, vertices],
  );
  useDrawing(map, points, area);

  useEffect(() => {
    function add({ lngLat: { lng, lat } }: MapMouseEvent) {
      const point: Point = [lng, lat];
      setVertices((previous) => {
        const last = previous.at(-1);
        if (coast) return [point];
        if (last && last[0] === lng && last[1] === lat) return previous;
        return [...previous, point];
      });
    }
    map.on("click", add);
    return () => {
      map.off("click", add);
    };
  }, [map, coast]);

  useEffect(() => {
    if (!coast || !start) return;
    let active = true;
    loadPhilippineCoastlineIndex()
      .then((index) => queryNearestCoastDistance(index, ...start))
      .catch(() => null)
      .then((result) => {
        if (active) setShore({ start, result });
      });
    return () => {
      active = false;
    };
  }, [coast, start]);

  const summary = summarizeMeasurement(points, area ? "area" : "distance");
  const distance = (meters: number) => formatDistance(meters, unit);
  const complete = points.length >= (area ? 3 : 2);
  function frameSurvey() {
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const narrow = width < 800;
    const bounds = panel.current?.getBoundingClientRect();
    const occupied = bounds ? height - bounds.top : height / 2;
    const top = Math.min(180, Math.floor(height * 0.24));
    panel.current?.scrollTo(0, 0);
    const xs = points.map(([lng]) => lng);
    const ys = points.map(([,lat]) => lat);
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], {
      padding: {
        top,
        bottom: narrow ? Math.min(height - top - 64, Math.ceil(occupied + 30)) : 64,
        left: narrow ? 24 : 462,
        right: 80,
      },
      maxZoom: 16,
      bearing: 0,
      pitch: 0,
      duration: 650,
    });
  }
  const last = summary.segmentDistancesMeters.at(-1);
  return (
    <aside ref={panel} className={styles.panel} aria-label={titles[mode]}>
      <header className={styles.row}>
        <h2>{titles[mode]}</h2>
        <button aria-label="Close survey" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {!complete && (
        <p role="status">
          {coast
            ? !start
              ? "Choose a point to trace the terrain to the nearest Philippine coast."
              : nearest === null
                ? "Coastline unavailable. Select a point to retry."
                : "Finding the nearest coast…"
            : area
              ? "Mark at least three corners in order. The outline closes automatically."
              : "Choose two or more points to measure a path and explore its elevation."}
        </p>
      )}
      {last !== undefined && (
        <div className={styles.row} aria-live="polite">
          <strong className={styles.value}>
            {area && complete
              ? formatArea(summary.areaSqMeters, unit)
              : distance(summary.totalDistanceMeters)}
          </strong>
          <span>
            {nearest
              ? `${nearest.onLand ? "Land" : "Water"} · ${Math.round(nearest.bearingDeg) % 360}° ${nearest.cardinal}`
              : area && complete
                ? "Perimeter " + distance(summary.perimeterMeters)
                : points.length > 2
                  ? "Last leg " + distance(last)
                  : "Path length"}
          </span>
        </div>
      )}
      {!area && complete && (summary.totalDistanceMeters < 80
        ? <p>Extend the path to 80 m for a terrain profile. Shorter grades fall below the terrain grid’s resolution.</p>
        : <Terrain {...{ map, unit, mode, points }} />)}
      <footer className={styles.row}>
        <span>
          {complete ? <button onClick={frameSurvey}>Fit on map</button> :
            coast ? "Nearest coast" : vertices.length + (vertices.length === 1 ? " point" : " points")}
        </span>
        {!coast && (
          <button disabled={!start} onClick={() => setVertices((v) => v.slice(0, -1))}>
            <Undo2 size={14} /> Undo
          </button>
        )}
        <button disabled={!start} onClick={() => setVertices([])}>
          Clear
        </button>
      </footer>
    </aside>
  );
}
