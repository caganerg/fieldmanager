import type { LatLngTuple } from "leaflet";

// Default map center: Ankara, Turkey.
//
// This lives outside Map.tsx on purpose. Map.tsx pulls in Leaflet, which needs
// `window`, so it is only ever loaded through a dynamic import with ssr:false.
// Importing a value from it on the server breaks the build; importing this
// module does not, since the Leaflet reference here is type-only and erased.
export const DEFAULT_CENTER: LatLngTuple = [39.925533, 32.866287];

// The house green, for a parcel nobody has given a colour to. A literal because
// Leaflet draws to SVG attributes, which do not read CSS variables.
export const FIELD_COLOR_DEFAULT = "#2f6b4f";

// Earth tones: a field's colour separates it from its neighbours and should not
// be the loudest thing on the map. Keyed into `t.colorNames`.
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
