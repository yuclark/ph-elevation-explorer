import { PH_TERRAIN_PRESETS, type TerrainPreset } from "./ph-presets";

export type ExploreCollectionId =
  | "all"
  | "volcanoes"
  | "peaks"
  | "cities"
  | "landscapes"
  | "watersheds";

export interface CuratedDestination extends TerrainPreset {
  collection: Exclude<ExploreCollectionId, "all">;
  exaggeration: number;
  geographicNote: string;
}

export interface ExploreCollectionMeta {
  id: ExploreCollectionId;
  labelEn: string;
  labelFil: string;
}

export const EXPLORE_COLLECTIONS: ExploreCollectionMeta[] = [
  { id: "all", labelEn: "All", labelFil: "Lahat" },
  { id: "volcanoes", labelEn: "Volcanoes", labelFil: "Mga Bulkan" },
  { id: "peaks", labelEn: "Above the Clouds", labelFil: "Mga Tuktok" },
  { id: "cities", labelEn: "Cities & Terrain", labelFil: "Lungsod at Lupain" },
  { id: "landscapes", labelEn: "Landscapes", labelFil: "Tanawin" },
  { id: "watersheds", labelEn: "Watersheds", labelFil: "Mga Lambak" },
];

const EXTRA_DESTINATIONS: CuratedDestination[] = [
  {
    id: "mt-pinatubo",
    name: "Mt. Pinatubo Crater Lake",
    shortName: "Pinatubo",
    region: "Zambales / Tarlac / Pampanga",
    elevationMeters: 1486,
    tagline: "Caldera lake forged by the 1991 cataclysmic eruption",
    geographicNote:
      "Its 2.5 km summit caldera sits above deeply incised lahar canyons radiating toward Central Luzon plains.",
    collection: "volcanoes",
    exaggeration: 1.8,
    center: [120.3496, 15.1429],
    zoom: 12.6,
    pitch: 62,
    bearing: 34,
  },
  {
    id: "mt-kitanglad",
    name: "Mt. Kitanglad Range",
    shortName: "Mt. Kitanglad",
    region: "Bukidnon, Northern Mindanao",
    elevationMeters: 2899,
    tagline: "Headwater stronghold of central Mindanao",
    geographicNote:
      "Fourth-highest peak in the Philippines and a crucial mossy-forest watershed feeding the Cagayan de Oro and Pulangi rivers.",
    collection: "peaks",
    exaggeration: 1.7,
    center: [124.9186, 8.1333],
    zoom: 12.0,
    pitch: 64,
    bearing: -40,
  },
  {
    id: "davao-samal",
    name: "Davao City & Samal Island",
    shortName: "Davao & Samal",
    region: "Davao Region",
    elevationMeters: 42,
    tagline: "Coastal metropolis framed by Mt. Apo foothills and Davao Gulf",
    geographicNote:
      "One of the world's largest cities by land area, stretching from Samal Strait coral shelves up to volcanic uplands.",
    collection: "cities",
    exaggeration: 1.6,
    center: [125.6128, 7.0731],
    zoom: 11.6,
    pitch: 56,
    bearing: -62,
  },
  {
    id: "chocolate-hills",
    name: "Chocolate Hills",
    shortName: "Chocolate Hills",
    region: "Carmen, Bohol",
    elevationMeters: 120,
    tagline: "Over 1,200 conical limestone karst mogotes",
    geographicNote:
      "Uplifted marine limestone weathered over millennia into symmetrical dome hills across central Bohol's plateau.",
    collection: "landscapes",
    exaggeration: 2.2,
    center: [124.1672, 9.8297],
    zoom: 13.0,
    pitch: 60,
    bearing: 22,
  },
  {
    id: "batanes-iraya",
    name: "Batanes · Basco & Mt. Iraya",
    shortName: "Batanes",
    region: "Batanes, Cagayan Valley",
    elevationMeters: 1009,
    tagline: "Windswept northernmost volcanic island of the archipelago",
    geographicNote:
      "Straddling the Luzon Strait where the Pacific meets the West Philippine Sea, sculpted by typhoons and volcanic ridges.",
    collection: "landscapes",
    exaggeration: 1.8,
    center: [121.997, 20.464],
    zoom: 12.6,
    pitch: 62,
    bearing: -38,
  },
  {
    id: "banaue-ifugao",
    name: "Banaue & Cordillera Terraces",
    shortName: "Banaue",
    region: "Ifugao, Cordillera",
    elevationMeters: 1520,
    tagline: "Steep mountain amphitheaters carved into hand-built rice terraces",
    geographicNote:
      "Fed by communal muyong cloud forests above 1,500m, these stone-and-mud terraces follow natural contours of the Cordillera.",
    collection: "landscapes",
    exaggeration: 1.7,
    center: [121.058, 16.924],
    zoom: 12.9,
    pitch: 64,
    bearing: 46,
  },
  {
    id: "cagayan-valley",
    name: "Cagayan Valley Basin",
    shortName: "Cagayan Valley",
    region: "Isabela / Cagayan",
    elevationMeters: 58,
    tagline: "Broad alluvial trough cradled between Cordillera and Sierra Madre",
    geographicNote:
      "Drained by the 505 km Cagayan River—the longest river in the Philippines—between two towering parallel mountain ranges.",
    collection: "watersheds",
    exaggeration: 2.0,
    center: [121.74, 17.14],
    zoom: 9.8,
    pitch: 58,
    bearing: -12,
  },
  {
    id: "agusan-marsh",
    name: "Agusan Marsh & River Basin",
    shortName: "Agusan Basin",
    region: "Agusan del Sur, Caraga",
    elevationMeters: 28,
    tagline: "Vast peat-swamp flood sponge of northeastern Mindanao",
    geographicNote:
      "Acts as a natural flood retention basin absorbing monsoon runoff from the Diwata Range before reaching Butuan Bay.",
    collection: "watersheds",
    exaggeration: 2.1,
    center: [125.88, 8.28],
    zoom: 10.6,
    pitch: 54,
    bearing: 16,
  },
];

const CORE_METADATA: Record<
  string,
  { collection: Exclude<ExploreCollectionId, "all">; exaggeration: number; geographicNote: string }
> = {
  "mt-apo": {
    collection: "peaks",
    exaggeration: 1.6,
    geographicNote:
      "Mt. Apo rises 2,954 m above sea level. Follow the ridges down from the summit toward Davao Gulf to see how much of the landscape lies on its flanks.",
  },
  "mt-pulag": {
    collection: "peaks",
    exaggeration: 1.6,
    geographicNote:
      "Luzon's highest summit transitions from Benguet pine slopes through dwarf-bamboo cloud forest to an alpine grassland ridge.",
  },
  "mayon-volcano": {
    collection: "volcanoes",
    exaggeration: 1.6,
    geographicNote:
      "Rising uninterrupted from Albay Gulf to 2,462m in under 15 km—one of Earth's steepest, most symmetrical volcanic cones.",
  },
  "taal-caldera": {
    collection: "volcanoes",
    exaggeration: 1.8,
    geographicNote:
      "A 25 km prehistoric caldera filled by Taal Lake, overlooked by the 600m fault-scarp wall of Tagaytay Ridge.",
  },
  "osmena-peak": {
    collection: "landscapes",
    exaggeration: 1.9,
    geographicNote:
      "Cebu's highest point forms a dramatic cluster of jagged Miocene limestone spires overlooking both Tanon Strait and Bohol Sea.",
  },
  "mt-kanlaon": {
    collection: "volcanoes",
    exaggeration: 1.6,
    geographicNote:
      "Dominates northern Negros Island with twin craters, lush geothermal flanks, and broad sugarcane piedmonts.",
  },
  "sierra-madre": {
    collection: "watersheds",
    exaggeration: 1.8,
    geographicNote:
      "The Sierra Madre runs along eastern Luzon. Its crest divides streams that flow toward the Philippine Sea from those that drain inland into the Cagayan Valley.",
  },
  "marikina-basin": {
    collection: "watersheds",
    exaggeration: 2.0,
    geographicNote:
      "A low-lying graben valley bounded by the West Valley Fault and Sierra Madre foothills, funneling stormwater toward Laguna de Bay.",
  },
  "metro-cebu": {
    collection: "cities",
    exaggeration: 1.7,
    geographicNote:
      "A narrow coastal shelf compressed between Mactan Channel and steep limestone ridges rising above 600m just kilometers inland.",
  },
  "baguio-city": {
    collection: "cities",
    exaggeration: 1.6,
    geographicNote:
      "Perched on a 1,470m Cordillera plateau where elevation drops average temperatures 7–9°C cooler than the Pangasinan lowlands.",
  },
};

export const CURATED_DESTINATIONS: CuratedDestination[] = [
  ...PH_TERRAIN_PRESETS.map((preset) => {
    const meta = CORE_METADATA[preset.id] ?? {
      collection: "landscapes" as const,
      exaggeration: 1.6,
      geographicNote: preset.tagline,
    };
    return {
      ...preset,
      ...meta,
    };
  }),
  ...EXTRA_DESTINATIONS,
];

export interface GuidedTourStop {
  destinationId: string;
  narrationEn: string;
  narrationFil: string;
  durationMs: number;
}

export interface GuidedTour {
  id: string;
  titleEn: string;
  titleFil: string;
  subtitleEn: string;
  subtitleFil: string;
  stops: GuidedTourStop[];
}

export const GUIDED_TOURS: GuidedTour[] = [
  {
    id: "ring-of-fire",
    titleEn: "Philippine Ring of Fire",
    titleFil: "Singsing ng Apoy ng Pilipinas",
    subtitleEn: "4 iconic volcanoes from Luzon to the Visayas",
    subtitleFil: "4 tanyag na bulkan mula Luzon hanggang Visayas",
    stops: [
      {
        destinationId: "mt-pinatubo",
        narrationEn: "Trace the rim of Pinatubo’s lake. The summit collapsed during the 1991 eruption, leaving a basin that filled with water.",
        narrationFil: "Sundan ang gilid ng lawa sa Pinatubo. Gumuho ang tuktok noong pumutok ang bulkan noong 1991 at napuno ng tubig ang naiwan nitong hukay.",
        durationMs: 7500,
      },
      {
        destinationId: "taal-caldera",
        narrationEn: "Fly south to Taal Caldera—a volcanic island inside a lake framed by the steep Tagaytay escarpment.",
        narrationFil: "Lumipad patimog sa Taal Caldera—isang bulkang isla sa loob ng lawa sa paanan ng matarik na Tagaytay Ridge.",
        durationMs: 7500,
      },
      {
        destinationId: "mayon-volcano",
        narrationEn: "Glide east to Mayon in Albay, rising from sea level to 2,462 m in a near-perfect volcanic cone.",
        narrationFil: "Tumungo sa silangan sa Bulkang Mayon sa Albay, umaangat mula baybayin hanggang 2,462 m sa halos perpektong hugis.",
        durationMs: 8000,
      },
      {
        destinationId: "mt-kanlaon",
        narrationEn: "Finish over Mt. Kanlaon, the highest active stratovolcano in the Visayas towering over Negros Island.",
        narrationFil: "Magtapos sa Mt. Kanlaon, ang pinakamataas na aktibong bulkan sa Visayas na nakatanaw sa Isla ng Negros.",
        durationMs: 7500,
      },
    ],
  },
  {
    id: "roof-of-archipelago",
    titleEn: "Roof of the Archipelago",
    titleFil: "Bubong ng Kapuluan",
    subtitleEn: "The highest ridges and mountain strongholds",
    subtitleFil: "Mga pinakamataas na tuktok at kabundukan",
    stops: [
      {
        destinationId: "mt-pulag",
        narrationEn: "Start above the sea of clouds at Mt. Pulag (2,928 m), crowning the Cordillera Central of Luzon.",
        narrationFil: "Magsimula sa ibabaw ng dagat ng ulap sa Mt. Pulag (2,928 m), ang korona ng Cordillera Central.",
        durationMs: 7500,
      },
      {
        destinationId: "banaue-ifugao",
        narrationEn: "Cross into Ifugao, where ancient stone rice terraces trace the steep mountain contours below cloud forests.",
        narrationFil: "Tumawid sa Ifugao, kung saan sinusundan ng mga sinaunang hagdan-hagdang palayan ang matatarik na bundok.",
        durationMs: 7500,
      },
      {
        destinationId: "mt-kitanglad",
        narrationEn: "Jump south to the Mt. Kitanglad Range in Bukidnon—a vital watershed feeding central Mindanao.",
        narrationFil: "Lumipad patimog sa kabundukan ng Mt. Kitanglad sa Bukidnon—pangunahing pinagmumulan ng tubig sa Mindanao.",
        durationMs: 7500,
      },
      {
        destinationId: "mt-apo",
        narrationEn: "Arrive at Mt. Apo (2,954 m), the highest summit in the Philippines overlooking Davao Gulf.",
        narrationFil: "Dumating sa Mt. Apo (2,954 m), ang pinakamataas na tuktok sa Pilipinas na nakatanaw sa Gulpo ng Davao.",
        durationMs: 8000,
      },
    ],
  },
  {
    id: "archipelago-contrasts",
    titleEn: "Islands, Karst & Basins",
    titleFil: "Mga Isla, Karst at Lambak",
    subtitleEn: "From northern volcanic islands to southern basins",
    subtitleFil: "Mula Batanes hanggang mga lambak ng Mindanao",
    stops: [
      {
        destinationId: "batanes-iraya",
        narrationEn: "Open at Batanes in the far north, where Mt. Iraya anchors windswept cliffs between two seas.",
        narrationFil: "Magbukas sa Batanes sa dulong hilaga, kung saan nakatayo ang Mt. Iraya sa pagitan ng dalawang dagat.",
        durationMs: 7500,
      },
      {
        destinationId: "sierra-madre",
        narrationEn: "Follow the Sierra Madre along eastern Luzon. Look for the divide between streams flowing inland and those running out to sea.",
        narrationFil: "Sundan ang Sierra Madre sa silangang Luzon. Hanapin ang gulod na naghihiwalay sa mga ilog na patungo sa lambak at sa dagat.",
        durationMs: 7500,
      },
      {
        destinationId: "chocolate-hills",
        narrationEn: "Inspect Bohol's Chocolate Hills, over a thousand conical limestone domes shaped by ancient seas.",
        narrationFil: "Suriin ang Chocolate Hills ng Bohol, higit sa isang libong burol na apog na hinubog ng sinaunang dagat.",
        durationMs: 7500,
      },
      {
        destinationId: "agusan-marsh",
        narrationEn: "End over Agusan Marsh, a vast floodplain basin buffering monsoon waters across eastern Mindanao.",
        narrationFil: "Magtapos sa Agusan Marsh, malawak na lambak na sumasalo sa tubig-baha sa silangang Mindanao.",
        durationMs: 7500,
      },
    ],
  },
];

export function getDestinationById(id: string): CuratedDestination | undefined {
  return CURATED_DESTINATIONS.find((d) => d.id === id);
}
