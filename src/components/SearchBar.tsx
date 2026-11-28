"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { searchPhilippinesLocations, type NominatimResult } from "@/lib/geocoder";

interface SearchBarProps {
  onSelectLocation: (result: NominatimResult) => void;
  activeLabel?: string | null;
}

export function SearchBar({ onSelectLocation, activeLabel }: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
      setResults([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    const timeout = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setError(null);

      try {
        const items = await searchPhilippinesLocations(trimmed, controller.signal);
        setResults(items);
        setIsOpen(true);
        setHighlightedIndex(items.length > 0 ? 0 : -1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Geocoder unavailable. Try again.");
          setResults([]);
          setIsOpen(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 320);

    return () => window.clearTimeout(timeout);
  }, [query]);

  const handleSelect = (item: NominatimResult) => {
    setQuery(item.primaryName);
    setIsOpen(false);
    setHighlightedIndex(-1);
    onSelectLocation(item);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === "Enter" && highlightedIndex >= 0) {
      e.preventDefault();
      handleSelect(results[highlightedIndex]);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  const formatType = (item: NominatimResult) => item.type.replace(/_/g, " ");

  return (
    <div ref={containerRef} className="pointer-events-auto relative w-full max-w-[320px]">
      {/* Editorial atlas masthead */}
      <div className="mb-2 flex items-baseline gap-2.5 px-0.5">
        <h1 className="font-serif text-[22px] leading-none font-normal tracking-[-0.01em] text-[#f3ede1]">
          Pilipinas
        </h1>
        <span className="h-3 w-px bg-[#ede7db]/20" aria-hidden="true" />
        <p className="truncate font-mono text-[10px] tracking-[0.06em] text-[#9b9589] uppercase">
          {activeLabel ? activeLabel : "Topographic Relief · 4°–21°N"}
        </p>
      </div>

      {/* Hairline search field */}
      <div className="atlas-panel flex items-center gap-2 rounded-[3px] px-3 py-2 transition-colors focus-within:border-[#d4955a]/70">
        {isLoading ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#d4955a]" />
        ) : (
          <Search className="h-3.5 w-3.5 shrink-0 text-[#8c877c]" />
        )}
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length >= 2) setIsOpen(true);
          }}
          onFocus={() => {
            if (results.length > 0 || error) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Find city, barangay, peak, island…"
          aria-label="Search Philippine locations"
          className="w-full bg-transparent text-[13px] text-[#ede7db] placeholder:text-[#7c776d] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setError(null);
              setIsOpen(false);
            }}
            aria-label="Clear search"
            className="p-0.5 text-[#8c877c] transition-colors hover:text-[#ede7db]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Results list */}
      {isOpen && (query.trim().length >= 2 || error) && (
        <div className="atlas-panel mt-1 overflow-hidden rounded-[3px]">
          {error ? (
            <div className="px-3 py-2.5 text-xs text-[#e08a7a]">{error}</div>
          ) : results.length === 0 && !isLoading ? (
            <div className="px-3 py-2.5 text-xs text-[#8c877c]">
              No matches in the Philippines for &ldquo;{query.trim()}&rdquo;
            </div>
          ) : (
            <ul className="max-h-64 divide-y divide-[#ede7db]/8 overflow-y-auto">
              {results.map((item, idx) => {
                const isHighlighted = idx === highlightedIndex;
                return (
                  <li key={item.placeId}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left transition-colors ${
                        isHighlighted ? "bg-[#ede7db]/10" : "hover:bg-[#ede7db]/5"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-[#f3ede1]">
                          {item.primaryName}
                        </span>
                        <span className="block truncate text-[11px] text-[#938d82]">
                          {item.secondaryName}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[#d4955a]/90">
                        {formatType(item)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex items-center justify-between border-t border-[#ede7db]/8 bg-[#0c0c0b]/70 px-3 py-1 font-mono text-[9.5px] text-[#7c776d]">
            <span>PH BOUNDS ONLY</span>
            <span>OSM NOMINATIM</span>
          </div>
        </div>
      )}
    </div>
  );
}
