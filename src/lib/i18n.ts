export type Locale = "en" | "fil";

const LOCALE_STORAGE_KEY = "mga-lupain-locale";

export const TRANSLATIONS = {
  en: {
    explore: "Explore",
    layers: "Layers",
    analysis: "Analysis",
    measure: "Measure",
    ridgeToReef: "Ridge to Reef",
    exportMap: "Export PNG",
    guidedTours: "Guided Tours",
    distance: "Distance",
    area: "Area",
    undo: "Undo",
    clear: "Clear",
    close: "Close",
    profilePath: "Profile Path",
    pickPointHint: "Click any point on land to trace its elevation profile to the nearest Philippine coast.",
    measureDistanceHint: "Click or tap on the map to measure geodesic distance.",
    measureAreaHint: "Click 3+ points on the map to enclose an area.",
    summit: "Peak",
    toCoast: "To Coast",
    avgSlope: "Avg Slope",
    maxSlope: "Max Slope",
    gain: "Gain",
    loss: "Loss",
    crossedPlaces: "Municipalities crossed",
    scrubHint: "Hover or drag along profile to inspect 3D terrain",
    computingProfile: "Sampling terrain transect…",
    dataMethods: "Data & Methods",
    observed: "Observed",
    modeled: "Modeled",
    official: "Official",
    offlineReady: "Offline Cache",
    offlineBanner: "Offline mode — showing cached Philippine atlas data",
    clearCache: "Clear cached tiles",
    previous: "Prev",
    next: "Next",
    pause: "Pause",
    play: "Play",
    stopTour: "End Tour",
    landArea: "Land Area",
    elevation: "Elevation",
    coastDistance: "Nearest Coast",
    traceToCoast: "Ridge to Reef",
    exporting: "Exporting…",
  },
  fil: {
    explore: "Tuklasin",
    layers: "Mga Layer",
    analysis: "Pagsusuri",
    measure: "Sukatin",
    ridgeToReef: "Bundok sa Dagat",
    exportMap: "I-save PNG",
    guidedTours: "Mga Paglilibot",
    distance: "Distansya",
    area: "Sukat ng Lupa",
    undo: "Ibalik",
    clear: "Burahin",
    close: "Isara",
    profilePath: "Profile ng Ruta",
    pickPointHint: "Pumindot ng kahit anong lugar sa lupa upang makita ang taas nito hanggang pinakamalapit na baybayin.",
    measureDistanceHint: "Pumindot sa mapa upang sukatin ang distansya.",
    measureAreaHint: "Pumindot ng 3 o higit pang punto upang sukatin ang lawak.",
    summit: "Pinakamataas",
    toCoast: "Layo sa Dagat",
    avgSlope: "Karaniwang Hilig",
    maxSlope: "Pinakamatirik",
    gain: "Akyat",
    loss: "Bawas",
    crossedPlaces: "Mga bayang dinaanan",
    scrubHint: "Igalaw sa profile upang makita ang punto sa 3D mapa",
    computingProfile: "Sinusuri ang taas ng lupain…",
    dataMethods: "Datos at Pamamaraan",
    observed: "Naitala",
    modeled: "Modelo",
    official: "Opisyal",
    offlineReady: "Offline Cache",
    offlineBanner: "Offline — ipinapakita ang naka-cache na datos ng atlas",
    clearCache: "Burahin ang cache",
    previous: "Nakaraan",
    next: "Susunod",
    pause: "Ihinto",
    play: "Ituloy",
    stopTour: "Tapusin",
    landArea: "Lawak",
    elevation: "Taas",
    coastDistance: "Pinakamalapit na Dagat",
    traceToCoast: "Bundok sa Dagat",
    exporting: "Sine-save…",
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.en;

export function t(locale: Locale, key: TranslationKey): string {
  return TRANSLATIONS[locale][key] ?? TRANSLATIONS.en[key];
}

export function loadStoredLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return raw === "fil" ? "fil" : "en";
  } catch {
    return "en";
  }
}

export function saveStoredLocale(locale: Locale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage quota or private mode errors
  }
}
