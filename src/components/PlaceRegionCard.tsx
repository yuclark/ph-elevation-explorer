"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Link2, Loader2, Maximize2, RotateCw, X } from "lucide-react";
import {
  formatPlaceTierLabel,
  type ClickedPlaceTarget,
  type ParentRegionChip,
  type ResolvedPlaceBoundary,
} from "@/lib/place-boundaries";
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
}

export function PlaceRegionCard({
  selected,
  onFitRegion,
  onSelectParent,
  onRetry,
  onClose,
}: PlaceRegionCardProps) {
  const { target, status, boundary, errorMessage } = selected;
  const activeTier = boundary?.tier ?? target.tier;
  const activeName = boundary?.name ?? target.name;
  const isApprox = boundary?.isApproximate ?? false;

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
    <div className="pointer-events-auto w-full max-w-[300px]">
      <div className="atlas-panel rounded-[3px] p-3">
        {/* Header row: tier badge + close button */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.1em] uppercase">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  status === "loading"
                    ? "animate-pulse bg-[#d4955a]"
                    : isApprox
                    ? "bg-[#e5a463]"
                    : "bg-[#f26b55]"
                }`}
                aria-hidden="true"
              />
              <span className={isApprox ? "text-[#e5a463]" : "text-[#f26b55]"}>
                {formatPlaceTierLabel(activeTier)}
              </span>
              {status === "ready" && (
                <span className="text-[#7c776d]">
                  · {isApprox ? "Approx Area" : "Boundary"}
                </span>
              )}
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

        {/* Approximate fallback note */}
        {status === "ready" && isApprox && (
          <p className="mt-2 border-t border-[#ede7db]/10 pt-1.5 font-mono text-[9.5px] leading-relaxed text-[#9c968b]">
            Exact OSM polygon unavailable for this locality. Highlighting approximate area.
          </p>
        )}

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
