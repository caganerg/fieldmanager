"use client";

import { useState, useEffect, useRef } from "react";
import { MapContainer, TileLayer, Marker, Polygon, Tooltip, FeatureGroup, useMapEvents } from "react-leaflet";
import { EditControl } from "react-leaflet-draw";
import type { LatLng, LatLngTuple } from "leaflet";
import L from "leaflet";

import "@/components/map.css";

// Fix default Leaflet icon paths in Next.js
const defaultIcon = L.icon({
  iconUrl: "/leaflet/marker-icon.png",
  iconRetinaUrl: "/leaflet/marker-icon-2x.png",
  shadowUrl: "/leaflet/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  tooltipAnchor: [16, -28],
  shadowSize: [41, 41]
});

L.Marker.prototype.options.icon = defaultIcon;

import { getPolygonArea } from "@/lib/geo";
import { formatDecares } from "@/lib/irrigation";
import { t } from "@/lib/translations";
import { DEFAULT_CENTER, FIELD_COLOR_DEFAULT } from "@/lib/map-constants";

export interface FieldPolygon {
  id: string;
  name: string;
  coordinates: LatLngTuple[];
  cropType?: string;
  plantDate?: Date;
  harvestDate?: Date;
  groupId?: string;
  color?: string;
}

// The hints that follow the cursor while a parcel is drawn are Leaflet Draw's own.
L.drawLocal.draw.handlers.polygon.tooltip = {
  start: t.drawTooltips.start,
  cont: t.drawTooltips.next,
  end: t.drawTooltips.finish,
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

// Midnight of the current day, in epoch milliseconds
function startOfTodayMs(): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

// A colour somebody chose wins. Otherwise a parcel is the house green until its
// harvest is close, which is the one thing worth seeing from across the map.
// `todayMs` is passed in so it is computed once per render instead of once per field.
function getFieldColor(field: FieldPolygon, todayMs: number): string {
  if (field.color) return field.color;
  if (!field.harvestDate) return FIELD_COLOR_DEFAULT;

  const harvest = new Date(field.harvestDate);
  harvest.setHours(0, 0, 0, 0);

  const diffDays = Math.ceil((harvest.getTime() - todayMs) / MS_PER_DAY);

  if (diffDays <= 0) return '#b4532a';    // Brick — harvest day passed or today
  if (diffDays <= 15) return '#b08d2e';   // Ochre — 1-15 days left
  return FIELD_COLOR_DEFAULT;             // Still plenty of time
}

interface MapProps {
  fields: FieldPolygon[];
  isDrawingMode: boolean;
  onPolygonCreated: (coordinates: LatLngTuple[]) => void;
  selectedFieldId: string | null;
  onFieldClick: (id: string) => void;
  initialLocation?: LatLng | null;
  /** Changing this frames the map on `fields` again: a group was picked or left. */
  viewKey: string;
}

// Below this the labels only sit on top of each other.
const LABEL_MIN_ZOOM = 13;
// Past this a small parcel fills the screen and loses what is around it.
const FRAME_MAX_ZOOM = 16;

export default function Map({
  fields = [],
  isDrawingMode = false,
  onPolygonCreated,
  selectedFieldId = null,
  onFieldClick,
  initialLocation = null,
  viewKey,
}: MapProps) {
  const [position] = useState<LatLng | null>(initialLocation);
  const [zoom, setZoom] = useState(13);
  const todayMs = startOfTodayMs();

  const center = DEFAULT_CENTER;

  // Callback when a shape is drawn correctly. Only polygons are offered by the
  // control, but the event covers every shape leaflet-draw can make, so the
  // narrowing below is what picks out the one this map deals in.
  const handleCreated = (event: L.DrawEvents.Created) => {
    const layer = event.layer;
    if (layer instanceof L.Polygon) {
      const latlngs = layer.getLatLngs()[0] as L.LatLng[];
      const coords: LatLngTuple[] = latlngs.map((ll) => [ll.lat, ll.lng]);

      // Remove the visually drawn layer from the FeatureGroup immediately
      // because we will render it natively as a <Polygon> from our state 'fields'.
      layer.remove();

      onPolygonCreated(coords);
    }
  };

  return (
    <MapContainer
      center={position ? [position.lat, position.lng] : center}
      zoom={13}
      scrollWheelZoom={true}
      className="w-full h-full min-h-[400px] z-0"
    >
      <MapFraming
        fields={fields}
        selectedFieldId={selectedFieldId}
        viewKey={viewKey}
        onZoom={setZoom}
      />

      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {/* Existing Fields */}
      {fields.map((field) => {
        const color = getFieldColor(field, todayMs);
        const isSelected = selectedFieldId === field.id;
        return (
          <Polygon
            key={field.id}
            positions={field.coordinates}
            pathOptions={{
              color,
              weight: isSelected ? 3 : 1.5,
              fillColor: color,
              fillOpacity: isSelected ? 0.4 : 0.25,
            }}
            eventHandlers={{
              click: () => onFieldClick(field.id)
            }}
          >
            {zoom >= LABEL_MIN_ZOOM && (
              <Tooltip permanent direction="center" className="field-label">
                {field.name}
                <span>{formatDecares(getPolygonArea(field.coordinates))}</span>
              </Tooltip>
            )}
          </Polygon>
        )
      })}

      {/* Drawing Mode Editing Group */}
      <FeatureGroup>
        <EditControl
          position="topright"
          onCreated={handleCreated}
          draw={{
            rectangle: false,
            circle: false,
            circlemarker: false,
            marker: false,
            polyline: false,
            polygon: isDrawingMode ? {
              allowIntersection: false,
              drawError: {
                color: '#e1e100', // Color the shape will turn when intersects
                message: `<strong>${t.mapIntersectError}</strong>` // Message that will show when intersect
              },
              shapeOptions: {
                color: FIELD_COLOR_DEFAULT
              }
            } : false
          }}
          edit={{
            edit: false, // For now, let's keep it simple: draw only.
            remove: false
          }}
        />
      </FeatureGroup>

      {/* Hook to programmatically enable drawing tool */}
      <DrawControlHandler isDrawingMode={isDrawingMode} />

      {position && <Marker position={position} />}
    </MapContainer>
  );
}

/**
 * Keeps the map on the land.
 *
 * The map used to open on a fixed city and stay wherever it had been left: the
 * fields arrive after it mounts, and nothing ever moved it to them. It frames
 * them on arrival and when a group is picked, and goes to a parcel when one is
 * selected. The side panel narrows the map without the window changing, which
 * Leaflet cannot see by itself, hence the observer.
 */
function MapFraming({
  fields,
  selectedFieldId,
  viewKey,
  onZoom,
}: Pick<MapProps, "fields" | "selectedFieldId" | "viewKey"> & { onZoom: (zoom: number) => void }) {
  const map = useMapEvents({
    zoomend: (event) => onZoom(event.target.getZoom()),
  });
  const latest = useRef(fields);
  useEffect(() => {
    latest.current = fields;
  }, [fields]);

  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  const hasFields = fields.length > 0;
  useEffect(() => {
    if (!hasFields) return;
    const corners = latest.current.flatMap((field) => field.coordinates);
    map.fitBounds(L.latLngBounds(corners), { padding: [48, 48], maxZoom: FRAME_MAX_ZOOM });
  }, [map, hasFields, viewKey]);

  useEffect(() => {
    const field = latest.current.find((candidate) => candidate.id === selectedFieldId);
    if (!field) return;
    map.flyToBounds(L.latLngBounds(field.coordinates), {
      padding: [64, 64],
      maxZoom: FRAME_MAX_ZOOM,
      duration: 0.5,
    });
  }, [map, selectedFieldId]);

  return null;
}

// Internal component to handle programmatic drawing enablement
function DrawControlHandler({ isDrawingMode }: { isDrawingMode: boolean }) {
  const map = useMapEvents({});
  useEffect(() => {
    if (isDrawingMode && map) {
      // Find the polygon draw button and click it programmatically to activate Drawing mode immediately
      const drawPolygonBtn = document.querySelector('.leaflet-draw-draw-polygon') as HTMLElement;
      if (drawPolygonBtn) {
        drawPolygonBtn.click();
      }
    } else if (!isDrawingMode && map) {
      // Find and click the cancel button if present in the DOM
      const cancelBtns = document.querySelectorAll('.leaflet-draw-actions a');
      cancelBtns.forEach((btn) => {
        const title = btn.getAttribute('title')?.toLowerCase() || '';
        const text = btn.textContent?.toLowerCase() || '';
        if (title.includes('cancel') || text.includes('cancel') || text.includes('iptal') || title.includes('iptal')) {
          (btn as HTMLElement).click();
        }
      });

      // Dispatch Escape key event to ensure Leaflet.Draw polygon handler cleans up any active drawing guides
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
    }
  }, [isDrawingMode, map]);

  return null;
}
