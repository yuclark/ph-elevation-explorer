export type PlaceTier =
  | "region"
  | "province"
  | "city"
  | "municipality"
  | "barangay"
  | "island"
  | "place";

export function formatPlaceTierLabel(tier: PlaceTier): string {
  switch (tier) {
    case "region":
      return "Region";
    case "province":
      return "Province";
    case "city":
      return "City";
    case "municipality":
      return "Municipality";
    case "barangay":
      return "Barangay";
    case "island":
      return "Island";
    default:
      return "Place";
  }
}

export function mapOsmClassToTier(osmClass: string): PlaceTier {
  const c = osmClass.toLowerCase();
  if (c === "region") return "region";
  if (c === "province" || c === "state") return "province";
  if (c === "city") return "city";
  if (c === "town" || c === "municipality") return "municipality";
  if (c === "island" || c === "archipelago") return "island";
  if (
    c === "suburb" ||
    c === "quarter" ||
    c === "neighbourhood" ||
    c === "village" ||
    c === "hamlet" ||
    c === "isolated_dwelling" ||
    c === "borough" ||
    c === "city_district"
  ) {
    return "barangay";
  }
  return "place";
}
