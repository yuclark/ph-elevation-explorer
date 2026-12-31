import type { ResolvedPlaceBoundary } from "./place-boundaries";
import { isPointInGeometry } from "./psgc-boundaries";
import { computeGeoJsonAreaSqKm } from "./measure-math";
import { sampleDemMetricsAtLngLat } from "./smooth-terrarium";
import { loadPopulationSummary, loadRegionBarangayPopulations, lookupBarangayPopulation, lookupSummaryPopulation } from "./ph-population";

async function populationFor({ tier, psgcCode }: ResolvedPlaceBoundary) {
  if (!psgcCode) return null;
  if (tier === "barangay") {
    const region = psgcCode.padStart(10, "0").slice(0, 2) + "00000000";
    return lookupBarangayPopulation(await loadRegionBarangayPopulations(region), psgcCode);
  }
  if (tier === "city" || tier === "municipality" || tier === "province" || tier === "region") {
    return lookupSummaryPopulation(await loadPopulationSummary(), tier, psgcCode);
  }
  return null;
}

// Sample cell centres, excluding holes and offshore gaps between islands.
export function interiorGrid({ bounds, geometry }: Pick<ResolvedPlaceBoundary, "bounds" | "geometry">) {
  const [[west, south], [east, north]] = bounds;
  const points: [number, number][] = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const lng = west + (east - west) * (x + 0.5) / 8;
      const lat = south + (north - south) * (y + 0.5) / 8;
      if (isPointInGeometry(lng, lat, geometry)) points.push([lng, lat]);
    }
  }
  return points;
}

export async function areaReport(place: ResolvedPlaceBoundary, signal: AbortSignal) {
  const points = interiorGrid(place);
  const population = populationFor(place).catch(() => null);
  const [[w,s],[e,n]] = place.bounds;
  const zoom = Math.max(6, Math.min(12, Math.floor(Math.log2(720 / Math.max(e-w,n-s)))));
  const samples = [];
  for (let i = 0; i < points.length; i += 4) {
    signal.throwIfAborted();
    const batch = await Promise.all(points.slice(i, i+4).map(([lng,lat]) =>
      sampleDemMetricsAtLngLat(lng, lat, zoom, signal)));
    for (const point of batch) if (point && !point.isWater) samples.push(point);
  }
  const heights = samples.map(p => p.elevationMeters).sort((a,b) => a-b);
  const middle = Math.floor(heights.length / 2);
  return {
    area: computeGeoJsonAreaSqKm(place.geometry),
    population: await population,
    heights,
    median: heights.length ? (heights[middle] + heights[Math.floor((heights.length-1)/2)]) / 2 : null,
    meanSlope: samples.length ? samples.reduce((sum,p) => sum+p.slopePercent,0)/samples.length : null,
    attempted: points.length,
  };
}
