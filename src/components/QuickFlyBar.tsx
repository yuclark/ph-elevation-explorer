"use client";

import { Globe2, Mountain } from "lucide-react";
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
    <div className="pointer-events-auto mx-auto w-full max-w-[min(96vw,1040px)]">
      <div className="glass-panel flex items-center gap-1.5 overflow-x-auto rounded-2xl p-1.5 no-scrollbar">
        <button
          type="button"
          onClick={onResetOverview}
          title="Reset to Philippines Archipelago Overview"
          className={`flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium transition-all ${
            activePresetId === null
              ? "border border-sky-400/40 bg-sky-500/20 text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.18)]"
              : "border border-transparent text-slate-300 hover:bg-white/8 hover:text-white"
          }`}
        >
          <Globe2 className="h-3.5 w-3.5 text-sky-400" />
          <span>Archipelago</span>
        </button>

        <div className="h-6 w-px shrink-0 bg-white/10" aria-hidden="true" />

        {PH_TERRAIN_PRESETS.map((preset) => {
          const isActive = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset)}
              title={`${preset.name} (${preset.region}) — ${preset.tagline}`}
              className={`group flex shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition-all ${
                isActive
                  ? "border-sky-400/50 bg-sky-500/20 text-white shadow-[0_0_18px_rgba(56,189,248,0.22)]"
                  : "border-transparent bg-white/[0.02] text-slate-200 hover:border-white/10 hover:bg-white/8"
              }`}
            >
              <Mountain
                className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                  isActive ? "text-sky-300" : "text-slate-400 group-hover:text-sky-300"
                }`}
              />
              <div className="leading-tight">
                <div className="whitespace-nowrap text-xs font-semibold">
                  {preset.shortName}
                </div>
                <div className="flex items-center gap-1.5 whitespace-nowrap text-[10px] text-slate-400">
                  <span>{preset.region.split("/")[0].split(",")[0].trim()}</span>
                  <span className="text-sky-300/90 font-mono">
                    ▲ {formatElevation(preset.elevationMeters, unit)}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
