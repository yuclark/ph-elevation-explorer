import type { Metadata } from "next";
// Full navigations keep place pages available from the offline HTML cache.
import { notFound } from "next/navigation";
import { ArrowLeft, Compass } from "lucide-react";
import { CURATED_DESTINATIONS, EXPLORE_COLLECTIONS, getDestinationById } from "@/lib/explore-collections";
import { formatElevation } from "@/lib/ph-presets";
import { rings, scale } from "../../../../public/data/ph-coastline.json";

export function generateStaticParams() {
  return CURATED_DESTINATIONS.map(({ id }) => ({ slug: id }));
}

type PlaceProps = { params: Promise<{ slug: string }> };

async function resolvePlace({ params }: PlaceProps) {
  return getDestinationById((await params).slug) ?? notFound();
}

export async function generateMetadata(props: PlaceProps): Promise<Metadata> {
  const place = await resolvePlace(props);
  return { title: `${place.name} | Mga Lupain`, description: place.geographicNote };
}

// Small equirectangular locator, with longitude scaled at 13° N.
// Decode the atlas's delta-encoded coastline once at build time.
const x = (lng: number) => Math.round((lng - 114) * 19.5);
const y = (lat: number) => Math.round((22 - lat) * 20);
const coastline = rings.map(ring => {
  let lng = 0, lat = 0;
  const points: string[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    lng += ring[i];
    lat += ring[i + 1];
    const point = `${x(lng / scale)},${y(lat / scale)}`;
    if (point !== points.at(-1)) points.push(point);
  }
  return points.length > 2 ? `M${points.join(" ")}Z` : "";
}).join("");

export default async function PlacePage(props: PlaceProps) {
  const place = await resolvePlace(props);
  const [lng, lat] = place.center;
  const collection = EXPLORE_COLLECTIONS.find(group => group.id === place.collection);
  const related = CURATED_DESTINATIONS.filter(other => other.collection === place.collection && other.id !== place.id);

  return (
    <main className="h-dvh overflow-y-auto px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-5xl">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- The offline worker serves HTML navigations, not RSC requests. */}
        <a href="/" className="inline-flex min-h-12 items-center gap-3 font-serif text-xl hover:text-(--ochre)">
          <ArrowLeft size={18} /> Mga Lupain
        </a>
        <article className="mt-3 grid items-center gap-6 border-y border-(--ink-hairline) py-8 sm:grid-cols-[3fr_2fr] sm:gap-10 sm:py-16">
          <div>
            <p className="text-sm font-medium text-(--ochre)">{place.region}</p>
            <h1 className="mt-3 font-serif text-4xl leading-tight text-balance sm:text-5xl lg:text-6xl">{place.name}</h1>
            <p className="mt-5 max-w-prose leading-7 text-(--ash)">{place.geographicNote}</p>
            <dl className="my-7 flex flex-wrap gap-x-8 gap-y-3">
              {[
                ["Reference elevation", formatElevation(place.elevationMeters, "m")],
                ["Map center", `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-(--ash)">{label}</dt>
                  <dd className="mt-1 text-sm tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <a href={`/?preset=${place.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-md bg-(--ochre) px-5 text-sm font-bold text-(--ink-bg) hover:bg-(--bone)">
              <Compass size={18} /> Explore in 3D
            </a>
          </div>
          <svg viewBox="0 0 300 380" role="img" aria-label={`Location of ${place.shortName} in the Philippines`} className="mx-auto max-h-72 w-full sm:max-h-[30rem]">
            <g stroke="var(--ink-hairline)" strokeWidth=".6">
              {[116, 120, 124, 128].map(lon => <path key={lon} d={`M${x(lon)} 0v360`} />)}
              {[5, 10, 15, 20].map(parallel => <path key={parallel} d={`M0 ${y(parallel)}h300`} />)}
            </g>
            <path fill="var(--ash)" d={coastline} />
            <g transform={`translate(${x(lng)} ${y(lat)})`}>
              <circle r="10" fill="none" stroke="var(--ochre)" strokeWidth="2" />
              <circle r="5" fill="var(--ochre)" stroke="var(--ink-bg)" strokeWidth="2" />
            </g>
            <g fill="var(--ash)" fontSize="10" textAnchor="middle">
              {[116, 120, 124, 128].map(lon => <text key={lon} x={x(lon)} y="375">{lon}° E</text>)}
            </g>
          </svg>
        </article>
        <nav aria-label="Related places" className="mt-6">
          <h2 className="font-serif text-xl">More from {collection?.labelEn}</h2>
          <div className="mt-1 flex flex-wrap gap-x-6">
            {related.map(other => <a key={other.id} href={`/places/${other.id}`} className="py-3 text-sm text-(--ochre) hover:underline">{other.shortName}</a>)}
          </div>
        </nav>
      </div>
    </main>
  );
}
