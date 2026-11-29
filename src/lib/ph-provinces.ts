import type { Feature, FeatureCollection, Point } from "geojson";

export interface ProvincePointProperties {
  name: string;
  region: string;
  tier: "province" | "region";
  rank: number;
  searchQuery?: string;
}

export type ProvincePointCollection = FeatureCollection<Point, ProvincePointProperties>;

interface ProvinceSeed {
  name: string;
  region: string;
  center: [number, number]; // [lng, lat]
  rank: 1 | 2 | 3; // 1 = major/prominent at low zoom, 2 = medium, 3 = smaller
  tier?: "province" | "region";
  searchQuery?: string;
}

/**
 * Curated label anchors for all 82 Philippine provinces plus Metro Manila (NCR).
 * Ensures every province is consistently visible and clickable at regional zooms
 * regardless of OSM `place=province` node coverage.
 */
const PH_PROVINCE_SEEDS: ProvinceSeed[] = [
  // NCR
  {
    name: "Metro Manila",
    region: "National Capital Region",
    center: [121.0244, 14.5995],
    rank: 1,
    tier: "region",
    searchQuery: "Metro Manila",
  },

  // CAR
  { name: "Abra", region: "Cordillera Administrative Region", center: [120.79, 17.59], rank: 2 },
  { name: "Apayao", region: "Cordillera Administrative Region", center: [121.17, 18.08], rank: 2 },
  { name: "Benguet", region: "Cordillera Administrative Region", center: [120.66, 16.55], rank: 1 },
  { name: "Ifugao", region: "Cordillera Administrative Region", center: [121.17, 16.84], rank: 2 },
  { name: "Kalinga", region: "Cordillera Administrative Region", center: [121.37, 17.42], rank: 2 },
  {
    name: "Mountain Province",
    region: "Cordillera Administrative Region",
    center: [121.06, 17.08],
    rank: 2,
    searchQuery: "Mountain Province",
  },

  // Region I - Ilocos
  { name: "Ilocos Norte", region: "Ilocos Region", center: [120.72, 18.18], rank: 1 },
  { name: "Ilocos Sur", region: "Ilocos Region", center: [120.55, 17.28], rank: 2 },
  { name: "La Union", region: "Ilocos Region", center: [120.41, 16.56], rank: 2 },
  { name: "Pangasinan", region: "Ilocos Region", center: [120.28, 15.93], rank: 1 },

  // Region II - Cagayan Valley
  { name: "Batanes", region: "Cagayan Valley", center: [121.97, 20.45], rank: 2 },
  { name: "Cagayan", region: "Cagayan Valley", center: [121.74, 18.06], rank: 1 },
  { name: "Isabela", region: "Cagayan Valley", center: [121.96, 16.98], rank: 1 },
  { name: "Nueva Vizcaya", region: "Cagayan Valley", center: [121.18, 16.34], rank: 2 },
  { name: "Quirino", region: "Cagayan Valley", center: [121.56, 16.27], rank: 3 },

  // Region III - Central Luzon
  { name: "Aurora", region: "Central Luzon", center: [121.65, 15.88], rank: 2 },
  { name: "Bataan", region: "Central Luzon", center: [120.45, 14.66], rank: 2 },
  { name: "Bulacan", region: "Central Luzon", center: [121.02, 14.95], rank: 2 },
  { name: "Nueva Ecija", region: "Central Luzon", center: [121.02, 15.58], rank: 1 },
  { name: "Pampanga", region: "Central Luzon", center: [120.66, 15.08], rank: 2 },
  { name: "Tarlac", region: "Central Luzon", center: [120.48, 15.48], rank: 2 },
  { name: "Zambales", region: "Central Luzon", center: [120.13, 15.32], rank: 2 },

  // Region IV-A - CALABARZON
  { name: "Batangas", region: "CALABARZON", center: [121.06, 13.85], rank: 1 },
  { name: "Cavite", region: "CALABARZON", center: [120.87, 14.28], rank: 2 },
  { name: "Laguna", region: "CALABARZON", center: [121.35, 14.23], rank: 2 },
  { name: "Quezon", region: "CALABARZON", center: [122.02, 14.08], rank: 1 },
  { name: "Rizal", region: "CALABARZON", center: [121.25, 14.62], rank: 2 },

  // MIMAROPA
  { name: "Marinduque", region: "MIMAROPA", center: [121.97, 13.39], rank: 3 },
  { name: "Occidental Mindoro", region: "MIMAROPA", center: [120.82, 12.96], rank: 1 },
  { name: "Oriental Mindoro", region: "MIMAROPA", center: [121.35, 13.02], rank: 1 },
  { name: "Palawan", region: "MIMAROPA", center: [118.74, 9.84], rank: 1 },
  { name: "Romblon", region: "MIMAROPA", center: [122.27, 12.55], rank: 3 },

  // Region V - Bicol
  { name: "Albay", region: "Bicol Region", center: [123.63, 13.19], rank: 1 },
  { name: "Camarines Norte", region: "Bicol Region", center: [122.76, 14.13], rank: 2 },
  { name: "Camarines Sur", region: "Bicol Region", center: [123.35, 13.62], rank: 1 },
  { name: "Catanduanes", region: "Bicol Region", center: [124.22, 13.76], rank: 2 },
  { name: "Masbate", region: "Bicol Region", center: [123.62, 12.23], rank: 2 },
  { name: "Sorsogon", region: "Bicol Region", center: [124.0, 12.88], rank: 2 },

  // Region VI - Western Visayas & Negros Island Region
  { name: "Aklan", region: "Western Visayas", center: [122.36, 11.65], rank: 2 },
  { name: "Antique", region: "Western Visayas", center: [122.07, 11.12], rank: 2 },
  { name: "Capiz", region: "Western Visayas", center: [122.64, 11.42], rank: 2 },
  { name: "Guimaras", region: "Western Visayas", center: [122.6, 10.58], rank: 3 },
  { name: "Iloilo", region: "Western Visayas", center: [122.66, 10.95], rank: 1 },
  { name: "Negros Occidental", region: "Negros Island Region", center: [122.97, 10.35], rank: 1 },
  { name: "Negros Oriental", region: "Negros Island Region", center: [123.16, 9.65], rank: 1 },
  { name: "Siquijor", region: "Negros Island Region", center: [123.58, 9.19], rank: 3 },

  // Region VII - Central Visayas
  { name: "Bohol", region: "Central Visayas", center: [124.18, 9.85], rank: 1 },
  { name: "Cebu", region: "Central Visayas", center: [123.78, 10.32], rank: 1 },

  // Region VIII - Eastern Visayas
  { name: "Biliran", region: "Eastern Visayas", center: [124.47, 11.58], rank: 3 },
  { name: "Eastern Samar", region: "Eastern Visayas", center: [125.43, 11.65], rank: 2 },
  { name: "Leyte", region: "Eastern Visayas", center: [124.8, 10.88], rank: 1 },
  { name: "Northern Samar", region: "Eastern Visayas", center: [124.75, 12.44], rank: 2 },
  { name: "Samar", region: "Eastern Visayas", center: [124.98, 11.83], rank: 1 },
  { name: "Southern Leyte", region: "Eastern Visayas", center: [125.04, 10.22], rank: 2 },

  // Region IX - Zamboanga Peninsula
  { name: "Zamboanga del Norte", region: "Zamboanga Peninsula", center: [123.02, 8.15], rank: 1 },
  { name: "Zamboanga del Sur", region: "Zamboanga Peninsula", center: [123.32, 7.82], rank: 1 },
  { name: "Zamboanga Sibugay", region: "Zamboanga Peninsula", center: [122.68, 7.72], rank: 2 },

  // Region X - Northern Mindanao
  { name: "Bukidnon", region: "Northern Mindanao", center: [125.12, 8.05], rank: 1 },
  { name: "Camiguin", region: "Northern Mindanao", center: [124.72, 9.17], rank: 3 },
  { name: "Lanao del Norte", region: "Northern Mindanao", center: [124.0, 8.02], rank: 2 },
  { name: "Misamis Occidental", region: "Northern Mindanao", center: [123.72, 8.33], rank: 2 },
  { name: "Misamis Oriental", region: "Northern Mindanao", center: [124.78, 8.75], rank: 2 },

  // Region XI - Davao Region
  { name: "Davao de Oro", region: "Davao Region", center: [126.06, 7.58], rank: 2 },
  { name: "Davao del Norte", region: "Davao Region", center: [125.72, 7.58], rank: 2 },
  { name: "Davao del Sur", region: "Davao Region", center: [125.35, 6.77], rank: 1 },
  { name: "Davao Occidental", region: "Davao Region", center: [125.57, 6.13], rank: 2 },
  { name: "Davao Oriental", region: "Davao Region", center: [126.32, 7.18], rank: 1 },

  // Region XII - SOCCSKSARGEN
  { name: "Cotabato", region: "SOCCSKSARGEN", center: [124.92, 7.12], rank: 1 },
  { name: "Sarangani", region: "SOCCSKSARGEN", center: [125.29, 5.95], rank: 2 },
  { name: "South Cotabato", region: "SOCCSKSARGEN", center: [124.85, 6.32], rank: 1 },
  { name: "Sultan Kudarat", region: "SOCCSKSARGEN", center: [124.46, 6.56], rank: 2 },

  // Region XIII - Caraga
  { name: "Agusan del Norte", region: "Caraga", center: [125.56, 9.02], rank: 2 },
  { name: "Agusan del Sur", region: "Caraga", center: [125.78, 8.42], rank: 1 },
  { name: "Dinagat Islands", region: "Caraga", center: [125.6, 10.13], rank: 3 },
  { name: "Surigao del Norte", region: "Caraga", center: [125.68, 9.75], rank: 2 },
  { name: "Surigao del Sur", region: "Caraga", center: [126.13, 8.78], rank: 2 },

  // BARMM
  { name: "Basilan", region: "Bangsamoro", center: [122.02, 6.58], rank: 2 },
  { name: "Lanao del Sur", region: "Bangsamoro", center: [124.3, 7.83], rank: 1 },
  { name: "Maguindanao del Norte", region: "Bangsamoro", center: [124.24, 7.18], rank: 2 },
  { name: "Maguindanao del Sur", region: "Bangsamoro", center: [124.48, 6.86], rank: 2 },
  { name: "Sulu", region: "Bangsamoro", center: [121.08, 5.98], rank: 2 },
  { name: "Tawi-Tawi", region: "Bangsamoro", center: [120.14, 5.18], rank: 2 },
];

export const PH_PROVINCE_LABELS_GEOJSON: ProvincePointCollection = {
  type: "FeatureCollection",
  features: PH_PROVINCE_SEEDS.map(
    (seed, index): Feature<Point, ProvincePointProperties> => ({
      type: "Feature",
      id: index + 1,
      geometry: {
        type: "Point",
        coordinates: seed.center,
      },
      properties: {
        name: seed.name,
        region: seed.region,
        tier: seed.tier ?? "province",
        rank: seed.rank,
        searchQuery: seed.searchQuery,
      },
    })
  ),
};
