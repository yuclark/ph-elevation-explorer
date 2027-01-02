// Full navigations keep place pages available from the offline HTML cache.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Compass, Pause, Play, RotateCcw, X } from "lucide-react";
import {
  CURATED_DESTINATIONS, EXPLORE_COLLECTIONS, GUIDED_TOURS, getDestinationById,
  type ExploreCollectionId, type GuidedTour,
} from "@/lib/explore-collections";
import { loadStoredLocale, t, type Locale } from "@/lib/i18n";
import { formatElevation, type ElevationUnit, type TerrainPreset } from "@/lib/ph-presets";

interface ExploreProps {
  unit: ElevationUnit;
  onVisit: (preset: TerrainPreset) => void;
  onChoose: (preset: TerrainPreset) => void;
  onOverview?: () => void;
  onClose: () => void;
}

const control = "grid size-11 shrink-0 place-items-center rounded-md hover:enabled:bg-white/10 disabled:opacity-30";
const tab = "min-h-11 border-b-2 border-transparent px-2 text-[13px] font-semibold hover:bg-white/5 aria-pressed:border-(--ochre) aria-pressed:text-(--ochre)";

export function ExploreBrowser({ unit, onVisit, onChoose, onOverview, onClose }: ExploreProps) {
  const [locale, setLocale] = useState(loadStoredLocale);
  const [collection, setCollection] = useState<ExploreCollectionId>("all");
  const [showTours, setShowTours] = useState(false);
  const [tour, setTour] = useState<GuidedTour | null>(null);
  const toursButton = useRef<HTMLButtonElement>(null);
  const fil = locale === "fil";
  const places = CURATED_DESTINATIONS.filter(place => collection === "all" || place.collection === collection);

  return (
    <section
      role="dialog"
      id="explore-browser"
      aria-label={t(locale, "explore")}
      lang={locale}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className={`absolute inset-x-0 scroll-pt-28 overflow-y-auto overscroll-contain rounded-[10px] border border-(--ink-hairline-strong) bg-(--ink-surface) text-sm ${
        tour
          ? "top-0 max-h-[calc(100dvh-48px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:top-full sm:mt-1.5 sm:max-h-[calc(100dvh-160px)]"
          : "top-full mt-1.5 max-h-[min(34rem,calc(100dvh-160px-env(safe-area-inset-top)-env(safe-area-inset-bottom)))]"
      }`}
    >
      <div className="sticky top-0 z-10 bg-(--ink-surface)">
        <div className="flex items-center border-b border-(--ink-hairline) px-1">
          {!tour && <>
            <button autoFocus className={tab} aria-pressed={!showTours} onClick={() => setShowTours(false)}>
              {fil ? "Mga lugar" : "Places"}
            </button>
            <button ref={toursButton} className={tab} aria-pressed={showTours} onClick={() => setShowTours(true)}>
              {fil ? "Paglilibot" : "Guided tours"}
            </button>
          </>}
          {tour && <button
            className="flex min-h-11 items-center gap-1 px-1 hover:text-(--ochre)"
            onClick={() => {
              setTour(null);
              requestAnimationFrame(() => toursButton.current?.focus());
            }}
          >
            <ChevronLeft size={16} />{t(locale, "stopTour")}
          </button>}
          <div className="ml-auto flex text-xs text-(--ash)">
            {(["en", "fil"] as const).map(code => (
              <button key={code} className="min-h-11 px-1.5 font-semibold uppercase hover:text-white aria-pressed:text-(--ochre)"
                aria-pressed={locale === code} aria-label={code === "en" ? "English" : "Filipino"}
                onClick={() => setLocale(code)}>{code}</button>
            ))}
          </div>
          <button aria-label={t(locale, "close")} className={control} onClick={onClose}><X size={17} /></button>
        </div>
        {!showTours && (
          <div className="flex items-center gap-3 border-b border-(--ink-hairline) px-3 py-2">
            <select aria-label={fil ? "Koleksiyon" : "Collection"} value={collection}
              onChange={event => {
                setCollection(event.target.value as ExploreCollectionId);
                event.currentTarget.closest("section")?.scrollTo(0, 0);
              }}
              className="min-h-11 min-w-0 flex-1 rounded-md border border-(--ink-hairline-strong) bg-(--ink-surface-strong) px-2 text-base hover:border-(--ochre) focus-visible:outline-(--ochre) sm:text-sm">
              {EXPLORE_COLLECTIONS.map(group => (
                <option key={group.id} value={group.id}>{fil ? group.labelFil : group.labelEn}</option>
              ))}
            </select>
            <span role="status" className="text-xs text-(--ash)">{places.length} {fil ? "lugar" : "places"}</span>
          </div>
        )}
      </div>
      {tour ? (
        <ExplorePlayer tour={tour} locale={locale} onVisit={onVisit} />
      ) : showTours ? (
        GUIDED_TOURS.map(route => (
          <button key={route.id} className="flex w-full items-center gap-3 border-b border-(--ink-hairline) px-4 py-4 text-left last:border-none hover:bg-[#213942]"
            onClick={() => {
              setTour(route);
              onVisit(getDestinationById(route.stops[0].destinationId)!);
            }}>
            <Play size={18} className="shrink-0 text-(--ochre)" />
            <span>
              <span className="block font-semibold text-base">{fil ? route.titleFil : route.titleEn}</span>
              <span className="text-xs leading-5 text-(--ash)">{fil ? route.subtitleFil : route.subtitleEn}</span>
            </span>
          </button>
        ))
      ) : (
        <>
          {places.map(place => (
            <div key={place.id} className="flex items-center border-b border-(--ink-hairline) pr-1">
              <button className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-[#213942]" onClick={() => onChoose(place)}>
                <span>
                  <span className="block font-semibold text-base">{place.shortName}</span>
                  <span className="text-xs text-(--ash)">{place.region}</span>
                </span>
                <span className="text-[13px] text-(--ochre) tabular-nums">{formatElevation(place.elevationMeters, unit)}</span>
              </button>
              <a href={`/places/${place.id}`}
                title={`${fil ? "Basahin ang tungkol sa" : "Read about"} ${place.shortName}`}
                className={control + " text-(--ash) hover:bg-white/10 hover:text-(--ochre)"}><BookOpen size={17} /></a>
            </div>
          ))}
          {onOverview && <button onClick={onOverview} className="flex min-h-12 w-full items-center gap-2 px-3 text-(--ochre) hover:bg-[#213942]">
            <Compass size={16} /> {fil ? "Buong Pilipinas" : "Full Philippines"}
          </button>}
        </>
      )}
    </section>
  );
}

function ExplorePlayer({ tour, locale, onVisit }: { tour: GuidedTour; locale: Locale; onVisit: ExploreProps["onVisit"] }) {
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<"playing" | "paused" | "ended">("playing");
  const playing = status === "playing";
  const ended = status === "ended";
  const stop = tour.stops[index];
  const last = index === tour.stops.length - 1;
  const fil = locale === "fil";

  function visit(next: number) {
    if (ended) setStatus("paused");
    setIndex(next);
    onVisit(getDestinationById(tour.stops[next].destinationId)!);
  }

  const advance = useEffectEvent(() => {
    if (last) setStatus("ended");
    else visit(index + 1);
  });

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(advance, stop.durationMs);
    return () => window.clearTimeout(timer);
  }, [index, playing, stop.durationMs]);

  return (
    <div className="px-4 py-3">
      <div className="flex justify-between gap-2 text-xs text-(--ochre)">
        {fil ? tour.titleFil : tour.titleEn}
        <span className="shrink-0 tabular-nums">{index + 1} / {tour.stops.length}</span>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2 className="my-1 font-semibold text-xl">{getDestinationById(stop.destinationId)?.shortName}</h2>
        <p className="text-[13px] leading-5 text-(--ash)">{fil ? stop.narrationFil : stop.narrationEn}</p>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <button className={control} disabled={!index} aria-label={t(locale, "previous")} onClick={() => visit(index - 1)}><ChevronLeft size={20} /></button>
        <button autoFocus className="flex min-h-11 items-center gap-2 rounded-md bg-(--ochre) px-4 font-semibold text-(--ink-bg) hover:bg-(--bone)"
          onClick={() => {
            if (ended) visit(0);
            setStatus(playing ? "paused" : "playing");
          }}>
          {playing ? <Pause size={16} /> : ended ? <RotateCcw size={16} /> : <Play size={16} />}
          {playing ? t(locale, "pause") : ended ? (fil ? "Ulitin" : "Replay") : t(locale, "play")}
        </button>
        <button className={control} disabled={last} aria-label={t(locale, "next")} onClick={() => visit(index + 1)}><ChevronRight size={20} /></button>
      </div>
    </div>
  );
}
