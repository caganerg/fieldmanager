import type { LatLngTuple } from "leaflet";

import { daysBetween } from "@/lib/irrigation";

// Default map center: Ankara, Turkey.
//
// This lives outside Map.tsx on purpose. Map.tsx pulls in Leaflet, which needs
// `window`, so it is only ever loaded through a dynamic import with ssr:false.
// Importing a value from it on the server breaks the build; importing this
// module does not, since the Leaflet reference here is type-only and erased.
export const DEFAULT_CENTER: LatLngTuple = [39.925533, 32.866287];

// The house green, for a parcel whose harvest is not close. A literal because
// Leaflet draws to SVG attributes, which do not read CSS variables.
export const FIELD_COLOR_DEFAULT = "#2f6b4f";

const FIELD_COLOR_HARVEST_SOON = "#b08d2e"; // Ochre
const FIELD_COLOR_HARVEST_DUE = "#b4532a"; // Brick
const HARVEST_SOON_DAYS = 15;

// A parcel on the map is coloured by how close its harvest is, which is the one
// thing worth seeing from across the map, and by nothing else: the colour chosen
// in the form belongs to the side panel. `today` is the local day, passed in so
// it is computed once per render instead of once per field. The harvest date is
// a day kept as UTC midnight, so it is read as the UTC day: west of Greenwich
// the local day of that moment is the one before.
export function harvestColor(harvestDate: Date | undefined, today: string): string {
  if (!harvestDate || Number.isNaN(harvestDate.getTime())) return FIELD_COLOR_DEFAULT;

  const diffDays = daysBetween(today, harvestDate.toISOString().slice(0, 10));
  if (diffDays === null) return FIELD_COLOR_DEFAULT;

  if (diffDays <= 0) return FIELD_COLOR_HARVEST_DUE;
  if (diffDays <= HARVEST_SOON_DAYS) return FIELD_COLOR_HARVEST_SOON;
  return FIELD_COLOR_DEFAULT;
}

// Earth tones, for the marker beside a field's name in the side panel. They do
// not reach the map. Keyed into `t.colorNames`.
export const FIELD_COLORS = [
  { color: FIELD_COLOR_DEFAULT, name: "forest" },
  { color: "#7a8b3c", name: "olive" },
  { color: "#b08d2e", name: "ochre" },
  { color: "#b4532a", name: "brick" },
  { color: "#7c5a3c", name: "soil" },
  { color: "#3f6f7d", name: "petrol" },
  { color: "#6b5b7b", name: "plum" },
  { color: "#5f6368", name: "slate" },
] as const;
