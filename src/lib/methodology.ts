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
    kind: "modeled",
    source: "AWS Open Data · Terrarium",
    resolution: "DEM · zoom 6–12",
    summaryEn:
      "Decoded from 24-bit RGB Terrarium tiles with adaptive percentile-ring despiking to remove coastal artifacts.",
    summaryFil:
      "Hango sa 24-bit RGB Terrarium DEM tiles na nilinis laban sa mga error sa baybayin.",
    limitationEn:
      "Trees and buildings can raise the measured surface. Use a survey for exact heights.",
    limitationFil:
      "Maaaring kasama ang taas ng mga puno at gusali. Kailangan ang pagsukat sa lugar para sa eksaktong taas.",
  },
  {
    id: "flood-screening",
    titleEn: "Flood Depth & Terrain Susceptibility",
    titleFil: "Baha at Peligro sa Lupain",
    kind: "modeled",
    source: "Terrain screening derived from Terrarium DEM",
    resolution: "DEM · zoom ≤ 12",
    summaryEn:
      "Identifies low-lying basins, flat valley floors, and coastal inundation depths relative to sea level or local terrain.",
    summaryFil:
      "Tinutukoy ang mabababang lambak at baybayin batay sa taas ng lupa at hilig ng paligid.",
    limitationEn:
      "This terrain estimate omits drainage, levees, river flow and storm surge. Consult official advisories for current hazards.",
    limitationFil:
      "Topographic screening lamang—hindi kasama ang kanal, dike, o agos ng ilog. Suriin ang UP NOAH para sa opisyal na hazard map.",
    referenceUrl: "https://noah.up.edu.ph/",
  },
  {
    id: "heat-index",
    titleEn: "Heat Index & Urban Heat",
    titleFil: "Init at PAGASA Heat Index",
    kind: "modeled",
    source: "Open-Meteo · Terrarium",
    resolution: "6.5°C/km",
    summaryEn:
      "The map estimates air temperature from elevation. The point readout uses humidity to estimate how hot it feels.",
    summaryFil:
      "Pinagsasama ang live na temperatura at halumigmig sa lamig ng mataas na lugar upang tantiyahin ang init.",
    limitationEn:
      "The model cannot resolve local shade, pavement or sea breezes.",
    limitationFil:
      "Hindi saklaw ng modelo ang lilim, semento, at simoy ng dagat.",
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
