"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Droplets, Flame, Footprints, Link2, Loader2, Maximize2, RotateCw, X } from "lucide-react";
import {
  formatPlaceTierLabel,
  type ClickedPlaceTarget,
  type ParentRegionChip,
  type ResolvedPlaceBoundary,
} from "@/lib/place-boundaries";
import type { AnalysisMode, TemperatureUnit } from "@/lib/ph-presets";
import {
  FLOOD_DISCLAIMER,
  type FloodExposureAssessment,
} from "@/lib/flood-overlay";
import { formatTemperature } from "@/lib/urban-heat";
import type { WalkabilityAssessment } from "@/lib/walkability";
import type { WeatherSnapshot } from "@/lib/weather-client";
import type { HudHeatSummary } from "./ElevationHud";
import { copyCurrentUrlToClipboard } from "@/lib/url-state";

export interface SelectedPlaceState {
  target: ClickedPlaceTarget;
  status: "loading" | "ready" | "error";
  boundary: ResolvedPlaceBoundary | null;
  errorMessage?: string;
}

interface PlaceRegionCardProps {
  selected: SelectedPlaceState;
  onFitRegion: (boundary: ResolvedPlaceBoundary) => void;
  onSelectParent: (chip: ParentRegionChip) => void;
  onRetry: (target: ClickedPlaceTarget) => void;
  onClose: () => void;
  analysisMode?: AnalysisMode;
  tempUnit?: TemperatureUnit;
  weather?: WeatherSnapshot | null;
  weatherLoading?: boolean;
  floodExposure?: FloodExposureAssessment | null;
  heatSummary?: HudHeatSummary | null;
  walkability?: WalkabilityAssessment | null;
}

export function PlaceRegionCard({
  selected,
  onFitRegion,
  onSelectParent,
  onRetry,
  onClose,
  analysisMode = "off",
  tempUnit = "c",
  weather = null,
  weatherLoading = false,
  floodExposure = null,
  heatSummary = null,
  walkability = null,
}: PlaceRegionCardProps) {
  const { target, status, boundary, errorMessage } = selected;
  const activeTier = boundary?.tier ?? target.tier;
  const activeName = boundary?.name ?? target.name;

  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopied(false);
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, [activeName, activeTier]);

  const handleCopyLink = async () => {
    const ok = await copyCurrentUrlToClipboard();
    if (!ok) return;
    setCopied(true);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copiedTimerRef.current = null;
    }, 1800);
  };

  return (
    <div className="pointer-events-auto w-full sm:w-[320px]">
      <div className="atlas-panel rounded-[3px] p-3">
        {/* Header row: place type label + close button */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  status === "loading" ? "animate-pulse bg-[#d4955a]" : "bg-[#f26b55]"
                }`}
                aria-hidden="true"
              />
              <span className="text-[#d4955a]">{formatPlaceTierLabel(activeTier)}</span>
            </div>

            <div className="mt-1 truncate text-[14px] leading-snug font-medium text-[#f3ede1]">
              {activeName}
            </div>

            {status === "loading" && (
              <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-[#9c968b]">
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#d4955a]" />
                <span>Fetching region boundary…</span>
              </div>
            )}

            {status === "ready" && boundary && (
              <div className="mt-0.5 truncate text-[11.5px] text-[#9c968b]">
                {boundary.subtitle}
              </div>
            )}

            {status === "error" && (
              <div className="mt-1 text-[11px] text-[#e08a7a]">
                {errorMessage ?? "Could not load boundary from OSM."}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Clear highlighted place"
            className="flex h-7 w-7 shrink-0 items-center justify-center text-[#8c877c] transition-colors hover:text-[#ede7db]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Drill-up parent region chips (e.g. Barangay -> City -> Province -> Region) */}
        {status === "ready" && boundary && boundary.parents.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-[#ede7db]/10 pt-2">
            {boundary.parents.map((chip) => (
              <button
                key={`${chip.tier}-${chip.name}`}
                type="button"
                onClick={() => onSelectParent(chip)}
                title={`Highlight ${chip.name} (${formatPlaceTierLabel(chip.tier)})`}
                className="rounded-[2px] border border-[#ede7db]/15 bg-[#ede7db]/[0.04] px-1.5 py-0.5 font-mono text-[9.5px] text-[#cfc8ba] transition-colors hover:border-[#f26b55]/70 hover:bg-[#f26b55]/12 hover:text-[#f3ede1]"
              >
                {chip.name}
              </button>
            ))}
          </div>
        )}

        {/* Contextual Environmental Analysis Breakdown for selected barangay/city/province */}
        {status === "ready" && boundary && analysisMode === "flood" && floodExposure && (
          <div className="mt-2.5 space-y-1.5 border-t border-[#ede7db]/10 pt-2 text-[11px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-[#ede7db]">
                <Droplets className="h-3 w-3 shrink-0 text-[#6ad4ea]" />
                <span>Flood exposure</span>
              </span>
              <span
                className="rounded-[3px] px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: `${floodExposure.overallColor}26`,
                  color: floodExposure.overallColor,
                }}
              >
                {floodExposure.overallTier}
              </span>
            </div>
            <p className="text-[10.5px] leading-snug text-[#b4aea2]">
              {floodExposure.summary}
            </p>
            {weather ? (
              <div className="grid grid-cols-3 gap-1 rounded-[3px] border border-[#ede7db]/8 bg-[#0c0c0b]/60 px-2 py-1.5 text-[10px]">
                <div>
                  <span className="block text-[#7c776d]">Now</span>
                  <span className="font-medium text-[#ede7db]">
                    {weather.precipitationMmHr.toFixed(1)} mm/h
                  </span>
                </div>
                <div>
                  <span className="block text-[#7c776d]">Past 24h</span>
                  <span className="font-medium text-[#ede7db]">
                    {weather.rainfallPast24hMm.toFixed(1)} mm
                  </span>
                </div>
                <div>
                  <span className="block text-[#7c776d]">Next 24h</span>
                  <span className="font-medium text-[#ede7db]">
                    {weather.rainfallNext24hMm.toFixed(1)} mm
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-[#8c877c]">
                {weatherLoading ? "Loading Open-Meteo rainfall…" : "Live rainfall unavailable (DEM estimate)"}
              </div>
            )}
            <p className="text-[9.5px] leading-snug text-[#7c776d]">{FLOOD_DISCLAIMER}</p>
          </div>
        )}

        {status === "ready" && boundary && analysisMode === "heat" && heatSummary && (
          <div className="mt-2.5 space-y-1.5 border-t border-[#ede7db]/10 pt-2 text-[11px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-[#ede7db]">
                <Flame className="h-3 w-3 shrink-0 text-[#e5823c]" />
                <span>PAGASA Heat Index</span>
              </span>
              <span
                className="rounded-[3px] px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: `${heatSummary.category.color}26`,
                  color: heatSummary.category.color,
                }}
              >
                {heatSummary.category.label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-[3px] border border-[#ede7db]/8 bg-[#0c0c0b]/60 px-2 py-1.5 text-[10px]">
              <div>
                <span className="block text-[#7c776d]">Heat Index</span>
                <span className="font-semibold text-[#ede7db]">
                  {formatTemperature(heatSummary.heatIndexC, tempUnit, 1)}
                </span>
              </div>
              <div>
                <span className="block text-[#7c776d]">Air / RH</span>
                <span className="font-medium text-[#ede7db]">
                  {formatTemperature(heatSummary.adjustedTempC, tempUnit, 0)} ·{" "}
                  {Math.round(heatSummary.relativeHumidity)}%
                </span>
              </div>
              <div>
                <span className="block text-[#7c776d]">Wind / UV</span>
                <span className="font-medium text-[#ede7db]">
                  {Math.round(heatSummary.windSpeedKmh)}k · {heatSummary.uvIndex.toFixed(0)}
                </span>
              </div>
            </div>
            <p className="text-[10px] leading-snug text-[#8c877c]">
              {heatSummary.category.advisory}
            </p>
          </div>
        )}

        {status === "ready" && boundary && analysisMode === "walk" && walkability && (
          <div className="mt-2.5 space-y-2 border-t border-[#ede7db]/10 pt-2 text-[11px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-[#ede7db]">
                <Footprints className="h-3 w-3 shrink-0 text-[#58b688]" />
                <span>Walkability &amp; Comfort</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="text-[12.5px] font-semibold text-[#f3ede1]">
                  {walkability.overallScore}
                  <span className="text-[10px] font-normal text-[#8c877c]">/100</span>
                </span>
                <span
                  className="rounded-[3px] px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: `${walkability.ratingColor}26`,
                    color: walkability.ratingColor,
                  }}
                >
                  {walkability.ratingLabel}
                </span>
              </span>
            </div>

            <div className="space-y-1.5">
              <ScoreBarRow
                label="Thermal comfort"
                detail={
                  walkability.heatIndexC !== null && walkability.heatCategory
                    ? `${formatTemperature(walkability.heatIndexC, tempUnit, 0)} · ${walkability.heatCategory.label}`
                    : "Baseline"
                }
                score={walkability.thermalScore}
                color={walkability.heatCategory?.color ?? "#d4955a"}
              />
              <ScoreBarRow
                label="Terrain grade"
                detail={`${walkability.slopePercent.toFixed(1)}% · ${walkability.slopeLabel}`}
                score={walkability.gradeScore}
                color="#58b688"
              />
              {walkability.urbanFormScore !== null ? (
                <ScoreBarRow
                  label="Street & shade"
                  detail="Streets, parks & buildings"
                  score={walkability.urbanFormScore}
                  color="#6ad4ea"
                />
              ) : (
                <div className="flex items-center justify-between text-[10px] text-[#8c877c]">
                  <span>Street &amp; shade</span>
                  <span className="text-[#d4955a]">Zoom in (z13.5+) for street &amp; shade score</span>
                </div>
              )}
            </div>

            <div className="space-y-0.5 rounded-[3px] border border-[#ede7db]/8 bg-[#0c0c0b]/60 px-2 py-1.5 text-[10px] leading-snug">
              <div className="text-[#a5d4b6]">+ {walkability.bestNote}</div>
              <div className="text-[#d49e84]">− {walkability.worstNote}</div>
            </div>
          </div>
        )}

        {/* Footer actions */}
        {status === "ready" && boundary && (
          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onFitRegion(boundary)}
              className="flex min-h-[32px] flex-1 items-center justify-center gap-1.5 rounded-[2px] border border-[#ede7db]/18 bg-[#ede7db]/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-[#ede7db] transition-colors hover:bg-[#ede7db]/14 active:bg-[#ede7db]/20"
            >
              <Maximize2 className="h-3 w-3 shrink-0 text-[#f26b55]" />
              <span>Fit Region</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              title="Copy shareable link to this region"
              className={`flex min-h-[32px] items-center justify-center gap-1 rounded-[2px] border px-2.5 py-1 font-mono text-[10.5px] transition-colors ${
                copied
                  ? "border-[#d4955a] bg-[#d4955a]/15 text-[#f3ede1]"
                  : "border-[#ede7db]/16 text-[#cfc8ba] hover:border-[#d4955a]/60 hover:text-[#f3ede1]"
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 shrink-0 text-[#d4955a]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3 w-3 shrink-0 text-[#9c968b]" />
                  <span>Share</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[32px] items-center justify-center rounded-[2px] border border-[#ede7db]/14 px-2 py-1 font-mono text-[10.5px] text-[#9c968b] transition-colors hover:border-[#ede7db]/30 hover:text-[#ede7db]"
            >
              Clear
            </button>
          </div>
        )}

        {status === "error" && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => onRetry(target)}
              className="flex min-h-[32px] w-full items-center justify-center gap-1.5 rounded-[2px] border border-[#ede7db]/18 bg-[#ede7db]/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-[#ede7db] transition-colors hover:bg-[#ede7db]/14"
            >
              <RotateCw className="h-3 w-3 shrink-0 text-[#d4955a]" />
              <span>Retry Boundary</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ScoreBarRow({
  label,
  detail,
  score,
  color,
}: {
  label: string;
  detail: string;
  score: number;
  color: string;
}) {
  return (
    <div>
      <div className="mb-0.5 flex items-baseline justify-between gap-2 text-[10px]">
        <span className="font-medium text-[#cfc8ba]">{label}</span>
        <span className="truncate text-[#8c877c]">
          {detail} · <span className="font-semibold text-[#ede7db]">{score}</span>
        </span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-[#ede7db]/12">
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{ width: `${Math.max(4, Math.min(100, score))}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}
