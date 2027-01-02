"use client";

import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { FieldProps } from "./FieldTools";
import { Check, Ruler, ChartNoAxesCombined, ExternalLink, HelpCircle, Layers, X } from "lucide-react";
import {
  getActiveContourInterval,
  METERS_TO_FEET,
  type AnalysisMode,
  type BasemapId,
  type ElevationUnit,
  type FloodSubMode,
  type PlaceLabelsMode,
  type TemperatureUnit,
} from "@/lib/ph-presets";
import {
  FLOOD_DISCLAIMER,
  FLOOD_MAX_DEPTH_M,
  FLOOD_MIN_DEPTH_M,
  FLOOD_WATER_PRESETS,
  UP_NOAH_URL,
} from "@/lib/flood-overlay";
import { formatTemperature } from "@/lib/urban-heat";
import { MAP_PLACE_LABEL_COLORS } from "@/lib/map-style";

export type { PlaceLabelsMode };

const FieldTools = dynamic(() => import("./FieldTools").then(m => m.FieldTools), { loading: () => <p className="p-4">Loading tools…</p> });

const tools = [
  { name: "Layers", icon: Layers },
  { name: "Tools", icon: Ruler },
  { name: "Analysis", icon: ChartNoAxesCombined },
] as const;

type Tool = (typeof tools)[number]["name"];

interface ControlsPanelProps {
  field: FieldProps;
  basemap: BasemapId;
  onChangeBasemap: (basemap: BasemapId) => void;
  unit: ElevationUnit;
  onChangeUnit: (unit: ElevationUnit) => void;
  exaggeration: number;
  onChangeExaggeration: (value: number) => void;
  showContours: boolean;
  onToggleContours: () => void;
  showSpotBadges: boolean;
  onToggleSpotBadges: () => void;
  showTerrain: boolean;
  onToggleTerrain: () => void;
  showBuildings: boolean;
  onToggleBuildings: () => void;
  showSubdivisionMap: boolean;
  onToggleSubdivisionMap: () => void;
  placeLabelsMode: PlaceLabelsMode;
  onChangePlaceLabelsMode: (mode: PlaceLabelsMode) => void;
  onFitAllProvinces: () => void;
  onZoomToBarangays: () => void;
  showCoastDistance: boolean;
  coastIndexReady: boolean;
  onToggleCoastDistance: () => void;
  zoom: number;
  spotBadgeCount: number;
  officialCityCount: number;
  officialCitiesLoading: boolean;
  officialBarangayCount: number;
  officialBarangaysLoading: boolean;
  analysisMode: AnalysisMode;
  onChangeAnalysisMode: (mode: AnalysisMode) => void;
  floodSubMode: FloodSubMode;
  onChangeFloodSubMode: (subMode: FloodSubMode) => void;
  floodDepthMeters: number;
  onChangeFloodDepthMeters: (depth: number) => void;
  overlayOpacity: number;
  onChangeOverlayOpacity: (opacity: number) => void;
  tempUnit: TemperatureUnit;
  onChangeTempUnit: (unit: TemperatureUnit) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const ControlsPanel = memo(function ControlsPanel({
  field,
  basemap,
  onChangeBasemap,
  unit,
  onChangeUnit,
  exaggeration,
  onChangeExaggeration,
  showContours,
  onToggleContours,
  showSpotBadges,
  onToggleSpotBadges,
  showTerrain,
  onToggleTerrain,
  showBuildings,
  onToggleBuildings,
  showSubdivisionMap,
  onToggleSubdivisionMap,
  placeLabelsMode,
  onChangePlaceLabelsMode,
  onFitAllProvinces,
  onZoomToBarangays,
  showCoastDistance,
  coastIndexReady,
  onToggleCoastDistance,
  zoom,
  spotBadgeCount,
  officialCityCount,
  officialCitiesLoading,
  officialBarangayCount,
  officialBarangaysLoading,
  analysisMode,
  onChangeAnalysisMode,
  floodSubMode,
  onChangeFloodSubMode,
  floodDepthMeters,
  onChangeFloodDepthMeters,
  overlayOpacity,
  onChangeOverlayOpacity,
  tempUnit,
  onChangeTempUnit,
  mobileOpen,
  onCloseMobile,
}: ControlsPanelProps) {
  const [active, setActive] = useState<Tool | null>(null);
  const [showTips, setShowTips] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const firstButton = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ start: number; y: number; time: number; velocity: number } | null>(null);
  const panelId = useId();
  const panel = mobileOpen ? (active ?? "Layers") : active;
  const contourInterval = getActiveContourInterval(zoom, unit);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 40rem)");
    function resetPanel() {
      setActive(null);
      setShowTips(false);
      if (desktop.matches) onCloseMobile();
    }
    desktop.addEventListener("change", resetPanel);
    return () => desktop.removeEventListener("change", resetPanel);
  }, [onCloseMobile]);

  useEffect(() => {
    if (!mobileOpen) return;
    const opener = document.activeElement;
    const sheet = firstButton.current?.closest("aside");
    firstButton.current?.focus();
    return () => {
      setActive(null);
      setShowTips(false);
      if (
        opener instanceof HTMLElement &&
        (document.activeElement === document.body || sheet?.contains(document.activeElement))
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [mobileOpen]);

  const close = useCallback(() => {
    if (mobileOpen) {
      onCloseMobile();
    } else {
      setActive(null);
      setShowTips(false);
      trigger.current?.focus({ preventScroll: true });
    }
  }, [mobileOpen, onCloseMobile]);

  useEffect(() => {
    if (!panel) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        event.target instanceof Element &&
        event.target.closest('input:not([type="range"], [type="radio"]), textarea')
      )
        return;
      event.stopPropagation();
      close();
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [panel, close]);

  return (
    <aside
      key={mobileOpen ? "sheet" : "toolbar"}
      aria-label="Map controls"
      className={`map-instrument pointer-events-none w-full rounded-t-xl sm:rounded-md transition-transform duration-200 ease-out sm:w-[285px] md:w-[320px] ${mobileOpen ? "block" : "hidden sm:block"}`}
    >
      {mobileOpen && (
        <div
          aria-hidden="true"
          className="pointer-events-auto grid h-7 touch-none place-items-center rounded-t-2xl bg-(--ink-surface) sm:hidden"
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            const sheet = event.currentTarget.parentElement!;
            const offset = new DOMMatrix(getComputedStyle(sheet).transform).m42;
            sheet.style.transition = "none";
            sheet.style.transform = `translateY(${offset}px)`;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { start: event.clientY - offset, y: event.clientY, time: event.timeStamp, velocity: 0 };
          }}
          onPointerMove={event => {
            const state = drag.current;
            if (!state || !event.isPrimary) return;
            state.velocity = (event.clientY - state.y) / Math.max(1, event.timeStamp - state.time);
            state.y = event.clientY;
            state.time = event.timeStamp;
            event.currentTarget.parentElement!.style.transform = `translateY(${Math.max(0, state.y - state.start)}px)`;
          }}
          onPointerUp={event => {
            const state = drag.current;
            if (!state || !event.isPrimary) return;
            const velocity = event.timeStamp - state.time < 50 ? state.velocity : 0;
            const distance = event.clientY - state.start;
            if (velocity > 0.6 || (velocity > -0.6 && distance > event.currentTarget.parentElement!.offsetHeight * 0.4)) close();
          }}
          onLostPointerCapture={event => {
            drag.current = null;
            const sheet = event.currentTarget.parentElement!;
            sheet.style.transition = "";
            sheet.style.transform = "";
          }}
        >
          <span className="h-1 w-12 rounded-full bg-(--ash)" />
        </div>
      )}
      <div className="pointer-events-auto flex items-center gap-1 bg-(--ink-surface) px-2 text-sm font-medium text-(--bone) sm:rounded-md">
        {tools.map(({ name, icon: Icon }, index) => (
          <button
            key={name}
            ref={index === 0 ? firstButton : undefined}
            type="button"
            aria-expanded={panel === name}
            aria-controls={panel === name ? panelId : undefined}
            onClick={(event) => {
              if (!mobileOpen && panel === name) return close();
              trigger.current = event.currentTarget;
              setActive(name);
              setShowTips(false);
            }}
            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 border-b-2 border-transparent text-[13px] hover:bg-white/10 aria-expanded:border-(--ochre) aria-expanded:text-(--ochre) sm:min-h-11"
          >
            <Icon className="hidden min-[380px]:block" size={16} aria-hidden="true" />
            {name}
          </button>
        ))}
        <button
          type="button"
          aria-label="Close map controls"
          onClick={close}
          className="grid size-11 place-items-center rounded-md sm:hidden"
        >
          <X size={19} />
        </button>
      </div>
      {panel && (
        <section
          key={panel}
          id={panelId}
          aria-label={panel}
          className="pointer-events-auto flex max-h-[min(58dvh,calc(100dvh-128px))] flex-col border-t border-(--ink-hairline) pb-[env(safe-area-inset-bottom)] text-[13px] leading-5 text-(--ash) sm:max-h-[calc(100dvh-100px)] sm:pb-0"
        >
          <div className="flex shrink-0 items-center gap-1 border-b border-(--ink-hairline) px-2">
            <h2 className="ml-1.5 flex-1 text-base font-bold text-(--bone)">{panel}</h2>
            <button
              type="button"
              aria-expanded={showTips}
              onClick={() => setShowTips(!showTips)}
              className="flex min-h-11 items-center gap-1 rounded-md px-2 hover:text-(--bone) aria-expanded:text-(--ochre) sm:min-h-10"
            >
              <HelpCircle size={15} /> Guide
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="Close map controls"
              className="hidden size-9 place-items-center rounded-md hover:text-(--bone) sm:grid"
            >
              <X size={17} />
            </button>
          </div>
          <div
            key={String(showTips)}
            className="divide-y divide-(--ink-hairline) overflow-y-auto overscroll-contain"
          >
            {showTips && (
              <div className="px-3.5 py-3">
                <ul className="space-y-1.5 text-(--ash)">
                  <li>
                    <span className="font-medium text-(--bone)">Select a province or place</span>{" "}
                    to see its boundary. Choose Color map to distinguish cities, districts, or barangays.
                  </li>
                  <li>
                    <span className="font-medium text-(--bone)">Barangays mode</span> shows only
                    official PSA barangays (no subdivisions or puroks).
                  </li>
                  <li>
                    <span className="font-medium text-(--bone)">Double-click or double-tap</span> to
                    hold its elevation &amp; sea distance, then select Street to open Street View
                    directly.
                  </li>
                  <li>
                    <span className="font-medium text-(--bone)">Live GPS</span> tracks your
                    position and detects your current barangay.
                  </li>
                </ul>
              </div>
            )}
            {panel === "Tools" ? <FieldTools {...field} close={close} /> : panel === "Layers" ? (
              <>
                <div className="grid grid-cols-2 gap-2 px-3 py-3 text-xs md:text-[13px]">
                  <Choices
                    label="Map style"
                    value={basemap}
                    onChange={onChangeBasemap}
                    options={[
                      ["dark-topo", "Relief"],
                      ["satellite", "Satellite"],
                    ]}
                  />
                  <Choices
                    label="Units"
                    value={unit}
                    onChange={onChangeUnit}
                    options={[
                      ["m", "Meters"],
                      ["ft", "Feet"],
                    ]}
                  />
                </div>
                {/* Layer checklist */}
                <div className="px-2 py-2">
                  <div className="space-y-0.5">
                    <LayerRow
                      label="3D terrain"
                      meta={showTerrain ? "On" : "Flat 2D"}
                      title="Toggle 3D elevation relief"
                      checked={showTerrain}
                      onToggle={onToggleTerrain}
                    />
                    <LayerRow
                      label="Contour lines"
                      meta={!showContours ? "Off" : contourInterval ?? "Zoom 9+"}
                      title="Elevation contour lines (visible from zoom 9+)"
                      checked={showContours}
                      onToggle={onToggleContours}
                    />
                    <LayerRow
                      label="Peak heights"
                      meta={
                        !showSpotBadges ? "Off" : zoom >= 11
                          ? showTerrain
                            ? `${spotBadgeCount} sampled`
                            : "Needs 3D"
                          : "Zoom 11+"
                      }
                      title="Local high-point elevation badges (visible from zoom 11+)"
                      checked={showSpotBadges}
                      onToggle={onToggleSpotBadges}
                    />
                    <LayerRow
                      label="3D buildings"
                      meta={!showBuildings ? "Off" : zoom >= 13.5 ? "On" : "Zoom 13.5+"}
                      title="3D extruded building footprints (visible from zoom 13.5+)"
                      checked={showBuildings}
                      onToggle={onToggleBuildings}
                    />
                    <LayerRow
                      label="Subdivision map"
                      meta={showSubdivisionMap ? "Colored" : "Off"}
                      title="Show color-coded cities, municipalities, districts, or barangays when a place is selected"
                      checked={showSubdivisionMap}
                      onToggle={onToggleSubdivisionMap}
                    />
                    <LayerRow
                      label="Distance to coast"
                      meta={!showCoastDistance ? "Off" : coastIndexReady ? "Live" : "Loading…"}
                      title="Show live distance to the nearest Philippine shoreline"
                      checked={showCoastDistance}
                      onToggle={onToggleCoastDistance}
                    />
                  </div>
                </div>
                {/* Vertical Exaggeration */}
                <div className="px-3.5 py-3">
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="font-medium text-(--ash)">Terrain height</span>
                    <span className="font-semibold tabular-nums text-(--ochre)">
                      {exaggeration.toFixed(1)}×
                    </span>
                  </div>
                  <div className="py-1 sm:py-0">
                    <input
                      type="range"
                      min={1.0}
                      max={3.0}
                      step={0.1}
                      value={exaggeration}
                      disabled={!showTerrain}
                      onChange={(e) => onChangeExaggeration(Number.parseFloat(e.target.value))}
                      aria-label="3D vertical exaggeration"
                      className="h-11 accent-(--ochre) sm:h-7 w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between tabular-nums text-(--ash)">
                    <span>1.0× True</span>
                    <span>1.5×</span>
                    <span>2.0×</span>
                    <span>3.0× Steep</span>
                  </div>
                </div>

                {/* Place Labels balanced 2x2 selector (All / Provinces / Cities / Barangays) */}
                <div className="px-3.5 py-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-medium text-(--ash)">Place labels</span>
                    <span className="font-medium text-(--ochre)">
                      {placeLabelsMode === "provinces"
                        ? "83 provinces"
                        : placeLabelsMode === "cities"
                          ? `${officialCityCount || 149} cities`
                          : placeLabelsMode === "barangays"
                            ? "PSA official"
                            : "All places"}
                    </span>
                  </div>
                  <Choices
                    label="Place labels mode"
                    hideLabel
                    value={placeLabelsMode}
                    onChange={onChangePlaceLabelsMode}
                    options={[
                      ["all", "All"],
                      ["provinces", "Provinces"],
                      ["cities", "Cities"],
                      ["barangays", "Barangays"],
                    ]}
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-2 leading-snug text-(--ash)">
                    {placeLabelsMode === "provinces" ? (
                      <>
                        <span>All provinces shown at full zoom out</span>
                        <button
                          type="button"
                          onClick={onFitAllProvinces}
                          className="min-h-11 shrink-0 font-medium text-(--ochre) underline-offset-2 hover:underline"
                        >
                          Fit all
                        </button>
                      </>
                    ) : placeLabelsMode === "cities" ? (
                      officialCitiesLoading ? (
                        <span>Loading official PSA cities…</span>
                      ) : (
                        <span>Official Philippine cities only</span>
                      )
                    ) : placeLabelsMode === "barangays" ? (
                      zoom < 10.5 ? (
                        <>
                          <span>Zoom in to view official barangays</span>
                          <button
                            type="button"
                            onClick={onZoomToBarangays}
                            className="min-h-11 shrink-0 font-medium text-(--ochre) underline-offset-2 hover:underline"
                          >
                            Zoom in
                          </button>
                        </>
                      ) : officialBarangaysLoading ? (
                        <span>Loading official PSA barangays…</span>
                      ) : (
                        <span>{officialBarangayCount} official barangays in view</span>
                      )
                    ) : (
                      <span>Select a place to see its boundary</span>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-(--bone)/8 pt-2 text-(--ash)">
                    {(
                      [
                        { label: "Province", color: MAP_PLACE_LABEL_COLORS.province },
                        { label: "City", color: MAP_PLACE_LABEL_COLORS.city },
                        { label: "Town", color: MAP_PLACE_LABEL_COLORS.municipality },
                        { label: "Barangay", color: MAP_PLACE_LABEL_COLORS.barangay },
                        { label: "Landmarks", color: MAP_PLACE_LABEL_COLORS.landmark },
                      ] as const
                    ).map((entry) => (
                      <span key={entry.label} className="inline-flex items-center gap-1">
                        <span
                          className="size-2 shrink-0 rounded-full ring-1 ring-slate-500"
                          style={{ backgroundColor: entry.color }}
                          aria-hidden="true"
                        />
                        <span>{entry.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="px-3.5 py-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-medium text-(--ash)">Overlay</span>
                  <span className="font-medium text-(--ochre)">
                    {analysisMode === "flood"
                      ? floodSubMode === "rise"
                        ? "Inundation sim"
                        : "Basin pooling"
                      : analysisMode === "heat"
                        ? "Temp / Heat Index"
                        : "Off"}
                  </span>
                </div>

                <Choices
                  label="Environmental analysis overlay"
                  hideLabel
                  value={analysisMode}
                  onChange={onChangeAnalysisMode}
                  options={[
                    ["off", "Off"],
                    ["flood", "Flood"],
                    ["heat", "Temp"],
                  ]}
                />

                {/* Contextual Flood-Aware sub-controls */}
                {analysisMode === "flood" && (
                  <div className="mt-2.5 space-y-2.5 border-t border-(--bone)/8 pt-2.5">
                    <Choices
                      label="Flood mode"
                      hideLabel
                      value={floodSubMode}
                      onChange={onChangeFloodSubMode}
                      options={[
                        ["rise", "Water Rise"],
                        ["susceptibility", "Basin Index"],
                      ]}
                    />

                    {floodSubMode === "rise" ? (
                      <div className="space-y-2">
                        <div className="flex items-baseline justify-between">
                          <span className="text-(--ash)">Water level</span>
                          <span className="font-semibold tabular-nums text-(--ochre)">
                            +{floodDepthMeters.toFixed(1)} m
                            {unit === "ft" && (
                              <span className="ml-1 font-normal text-(--ash)">
                                ({(floodDepthMeters * METERS_TO_FEET).toFixed(1)} ft)
                              </span>
                            )}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={FLOOD_MIN_DEPTH_M}
                          max={FLOOD_MAX_DEPTH_M}
                          step={0.1}
                          value={floodDepthMeters}
                          onChange={(e) => {
                            onChangeFloodDepthMeters(Number.parseFloat(e.target.value));
                          }}
                          aria-label="Simulated flood water level in meters"
                          className="h-11 accent-(--ochre) sm:h-7 w-full cursor-pointer"
                        />
                        <div className="grid grid-cols-2 gap-0.5 rounded-md border border-(--ink-hairline) p-0.5">
                          {FLOOD_WATER_PRESETS.map((preset) => {
                            const isSelected =
                              Math.abs(floodDepthMeters - preset.depthMeters) < 0.05;
                            return (
                              <button
                                key={preset.label}
                                aria-pressed={isSelected}
                                type="button"
                                onClick={() => onChangeFloodDepthMeters(preset.depthMeters)}
                                title={`${preset.label} — ${preset.caption}`}
                                className={`min-h-11 rounded-md py-1 text-center transition-colors ${
                                  isSelected
                                    ? "bg-(--bone) text-(--ink-surface)"
                                    : "text-(--ash) hover:text-(--bone)"
                                }`}
                              >
                                <span className="block font-semibold tabular-nums">
                                  {preset.label}
                                </span>
                                <span
                                  className={`block ${
                                    isSelected ? "text-(--ink-surface)/70" : "text-(--ash)"
                                  }`}
                                >
                                  {preset.caption.split("/")[0]}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <div>
                          <div
                            className="h-1 w-full rounded-[1px]"
                            style={{
                              background:
                                "linear-gradient(90deg, rgba(76,214,236,0.75) 0%, rgba(36,152,232,0.88) 45%, rgba(30,84,206,0.92) 78%, rgba(26,38,136,0.95) 100%)",
                            }}
                          />
                          <div className="mt-1 flex justify-between tabular-nums text-(--ash)">
                            <span>Shallow</span>
                            <span>Moderate</span>
                            <span>Deep</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="grid h-1 w-full grid-cols-3 gap-px overflow-hidden rounded-[1px]">
                          <span className="bg-[#d9a02e]/80" />
                          <span className="bg-[#ea6824]/85" />
                          <span className="bg-[#dc3030]/90" />
                        </div>
                        <div className="grid grid-cols-3 text-center text-(--ash)">
                          <span className="text-left">Low</span>
                          <span>Medium</span>
                          <span className="text-right">High</span>
                        </div>
                        <p className="leading-snug text-(--ash)">
                          Multi-scale valley confinement &amp; ≤3.5 m tidal flats (30 m DEM)
                        </p>
                      </div>
                    )}

                    <OverlayOpacitySlider
                      value={overlayOpacity}
                      onChange={onChangeOverlayOpacity}
                    />

                    <div className="space-y-1">
                      <p className="leading-snug text-(--ash)">{FLOOD_DISCLAIMER}</p>
                      <a
                        href={UP_NOAH_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1 font-medium text-(--ochre) underline-offset-2 hover:underline"
                      >
                        <span>Check official UP NOAH</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Contextual Temp / Heat Index (Elevation Model) sub-controls */}
                {analysisMode === "heat" && (
                  <div className="mt-2.5 space-y-2.5 border-t border-(--bone)/8 pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-(--ash)">Elevation Model</span>
                      <Choices
                        label="Temperature unit"
                        hideLabel
                        value={tempUnit}
                        onChange={onChangeTempUnit}
                        options={[
                          ["c", "°C"],
                          ["f", "°F"],
                        ]}
                      />
                    </div>

                    <div>
                      <div
                        className="h-1 w-full rounded-[1px]"
                        style={{
                          background:
                            "linear-gradient(90deg, #3670b0 0%, #4aa29e 22%, #7eb272 42%, #deb854 60%, #e8843a 76%, #dc4c36 90%, #b22244 100%)",
                        }}
                      />
                      <div className="mt-1 flex justify-between tabular-nums text-(--ash)">
                        <span>{formatTemperature(16, tempUnit, 0)}</span>
                        <span>{formatTemperature(26, tempUnit, 0)}</span>
                        <span>{formatTemperature(34, tempUnit, 0)}</span>
                        <span>{formatTemperature(42, tempUnit, 0)}+</span>
                      </div>
                    </div>

                    <OverlayOpacitySlider
                      value={overlayOpacity}
                      onChange={onChangeOverlayOpacity}
                    />

                    <p className="leading-snug text-(--ash)">
                      Live Open-Meteo point air temp + PAGASA Heat Index with −6.5°C/km elevation
                      cooling (not satellite surface heat).
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </aside>
  );
});

function Choices<T extends string>({
  label,
  hideLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLabel ? "sr-only" : "mb-1.5 font-medium"}>{label}</legend>
      <div
        className={`grid gap-0.5 rounded-md bg-(--recess) p-0.5 ${options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
      >
        {options.map(([id, text]) => (
          <label key={id} className="cursor-pointer">
            <input
              type="radio"
              name={name}
              className="peer sr-only"
              checked={id === value}
              onChange={() => onChange(id)}
            />
            <span className="flex min-h-11 min-w-11 items-center justify-center rounded-md px-0.5 font-medium hover:bg-white/10 peer-checked:bg-(--ink-hairline) peer-checked:text-(--ochre) peer-checked:font-bold peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-(--ochre) sm:min-h-8">
              {text}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function OverlayOpacitySlider({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-(--ash)">Overlay opacity</span>
        <span className="font-medium tabular-nums text-(--ash)">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={0.2}
        max={1.0}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        aria-label="Analysis overlay opacity"
        className="h-11 accent-(--ochre) sm:h-7 w-full cursor-pointer"
      />
    </div>
  );
}

interface LayerRowProps {
  label: string;
  meta: string;
  title?: string;
  checked: boolean;
  onToggle: () => void;
}

function LayerRow({ label, meta, title, checked, onToggle }: LayerRowProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      title={title}
      onClick={onToggle}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-(--bone)/[0.05] active:bg-(--bone)/[0.09] sm:min-h-9"
    >
      <span aria-hidden="true" className={`grid size-4 place-items-center rounded-[3px] border ${checked ? "border-(--ochre) bg-(--ochre) text-(--ink-surface)" : "border-(--ink-hairline-strong)"}`}>
        {checked && <Check size={13} strokeWidth={3} />}
      </span>
      <span className="flex-1 font-medium text-(--bone)">{label}</span>
      {meta !== "On" && meta !== "Off" && <span className="text-xs tabular-nums text-(--ash)">{meta}</span>}
    </button>
  );
}
