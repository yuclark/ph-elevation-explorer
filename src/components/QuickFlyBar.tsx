"use client";

import {
  formatElevation,
  PH_TERRAIN_PRESETS,
  type ElevationUnit,
  type TerrainPreset,
} from "@/lib/ph-presets";

interface QuickFlyBarProps {
  activePresetId: string | null;
  unit: ElevationUnit;
  onSelectPreset: (preset: TerrainPreset) => void;
  onResetOverview: () => void;
}

export function QuickFlyBar({
  activePresetId,
  unit,
  onSelectPreset,
  onResetOverview,
}: QuickFlyBarProps) {
  return (
    <nav
      aria-label="Philippine terrain presets"
      className="pointer-events-auto mx-auto w-full sm:w-fit sm:max-w-[calc(100vw-2rem)]"
    >
      <div className="atlas-panel flex snap-x snap-mandatory items-stretch divide-x divide-[#ede7db]/10 overflow-x-auto rounded-[3px] no-scrollbar">
        <button
          type="button"
          onClick={onResetOverview}
          title="Reset to Philippines Archipelago Overview"
          className={`relative flex min-h-[46px] shrink-0 snap-start flex-col justify-center px-3 py-2 text-left transition-colors active:bg-[#ede7db]/12 sm:min-h-0 ${
            activePresetId === null
              ? "bg-[#ede7db]/[0.08] text-[#f3ede1]"
              : "text-[#9c968b] hover:bg-[#ede7db]/[0.04] hover:text-[#ede7db]"
          }`}
        >
          {activePresetId === null && (
            <span
              className="absolute inset-x-0 top-0 h-[2px] bg-[#d4955a]"
              aria-hidden="true"
            />
          )}
          <span className="whitespace-nowrap text-[12px] font-medium">Archipelago</span>
          <span className="font-mono text-[10px] text-[#7c776d]">Overview</span>
        </button>

        {PH_TERRAIN_PRESETS.map((preset) => {
          const isActive = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset)}
              title={`${preset.name} (${preset.region}) — ${preset.tagline}`}
              className={`relative flex min-h-[46px] shrink-0 snap-start flex-col justify-center px-3 py-2 text-left transition-colors active:bg-[#ede7db]/12 sm:min-h-0 ${
                isActive
                  ? "bg-[#ede7db]/[0.08] text-[#f3ede1]"
                  : "text-[#bfb9ad] hover:bg-[#ede7db]/[0.04] hover:text-[#f3ede1]"
              }`}
            >
              {isActive && (
                <span
                  className="absolute inset-x-0 top-0 h-[2px] bg-[#d4955a]"
                  aria-hidden="true"
                />
              )}
              <span className="whitespace-nowrap text-[12px] font-medium leading-snug">
                {preset.shortName}
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap font-mono text-[10px] tabular-nums text-[#8c877c]">
                <span>{preset.region.split("/")[0].split(",")[0].trim()}</span>
                <span className="text-[#d4955a]">
                  {formatElevation(preset.elevationMeters, unit)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
