export type LayerEvidenceKind = "observed" | "modeled" | "official";

export interface LayerMethodology {
  id: string;
  titleEn: string;
  titleFil: string;
  kind: LayerEvidenceKind;
  source: string;
  resolution: string;
  summaryEn: string;
  summaryFil: string;
  limitationEn: string;
  limitationFil: string;
  referenceUrl?: string;
}

export const ATLAS_METHODOLOGIES: LayerMethodology[] = [
  {
    id: "terrarium-dem",
    titleEn: "3D Relief & Elevation DEM",
    titleFil: "3D Lupain at Taas (DEM)",
    kind: "observed",
    source: "AWS Open Data Terrarium (SRTM, ASTER, ALOS)",
    resolution: "~30 m horizontal · despiked",
    summaryEn:
      "Decoded from 24-bit RGB Terrarium tiles with adaptive percentile-ring despiking to remove coastal artifacts.",
    summaryFil:
      "Hango sa 24-bit RGB Terrarium DEM tiles na nilinis laban sa mga error sa baybayin.",
    limitationEn:
      "Represents surface elevation (canopy/buildings may add 5–15 m in dense urban or forested areas); not a geodetic survey.",
    limitationFil:
      "Surface elevation ito (maaaring mas mataas ng 5–15 m sa gubat o lungsod); hindi kapalit ng geodetic survey.",
  },
  {
    id: "flood-screening",
    titleEn: "Flood Depth & Terrain Susceptibility",
    titleFil: "Baha at Peligro sa Lupain",
    kind: "modeled",
    source: "Terrain screening derived from Terrarium DEM",
    resolution: "~30 m terrain grid",
    summaryEn:
      "Identifies low-lying basins, flat valley floors, and coastal inundation depths relative to sea level or local terrain.",
    summaryFil:
      "Tinutukoy ang mabababang lambak at baybayin batay sa taas ng lupa at hilig ng paligid.",
    limitationEn:
      "Static topographic screening—does not simulate drainage networks, levees, river discharge, or storm-surge dynamics. Verify with UP NOAH.",
    limitationFil:
      "Topographic screening lamang—hindi kasama ang kanal, dike, o agos ng ilog. Suriin ang UP NOAH para sa opisyal na hazard map.",
    referenceUrl: "https://noah.up.edu.ph/",
  },
  {
    id: "heat-index",
    titleEn: "Heat Index & Urban Heat",
    titleFil: "Init at PAGASA Heat Index",
    kind: "modeled",
    source: "Open-Meteo weather grid + PAGASA Rothfusz Heat Index + 6.5°C/km lapse rate",
    resolution: "~9 km weather grid downscaled to ~30 m DEM",
    summaryEn:
      "Combines live observed/forecast temperature and humidity with elevation cooling to estimate apparent heat across terrain.",
    summaryFil:
      "Pinagsasama ang live na temperatura at halumigmig sa lamig ng mataas na lugar upang tantiyahin ang init.",
    limitationEn:
      "Micro-scale shade, concrete albedo, and sea-breeze corridors can shift local street temperatures by 1–3°C.",
    limitationFil:
      "Maaaring magbago ng 1–3°C ang init sa kalye dahil sa lilim, semento, at simoy ng dagat.",
  },
  {
    id: "psgc-psa",
    titleEn: "Administrative Boundaries & Population",
    titleFil: "Hangganan at Populasyon (PSA)",
    kind: "official",
    source: "PSA PSGC Boundaries & 2024 Census of Population (POPCEN)",
    resolution: "18 Regions · 82 Provinces · 1,642 LGUs · 42,000+ Barangays",
    summaryEn:
      "Official Philippine Standard Geographic Code hierarchy paired with 2024 census counts and congressional districts.",
    summaryFil:
      "Opisyal na hangganan mula sa PSA PSGC na may datos ng 2024 Census ng Populasyon.",
    limitationEn:
      "Simplified boundary polygons are used for fast rendering; legal land-title boundaries require NAMRIA/LMB cadastral surveys.",
    limitationFil:
      "Pinasimpleng hangganan para sa mabilis na mapa; ang legal na titulo ay nangangailangan ng NAMRIA/LMB survey.",
  },
];
