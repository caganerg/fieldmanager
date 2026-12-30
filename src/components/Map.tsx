"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { MapContainer, Polygon, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet-draw";

import "@/components/map.css";
import { formatDecares } from "@/lib/format";
import { getPolygonArea } from "@/lib/geo";
import { DEFAULT_CENTER, FIELD_COLOR_DEFAULT, harvestColor } from "@/lib/map-constants";
import { todayIso } from "@/lib/records";
import { t } from "@/lib/translations";
import type { FieldPolygon } from "@/lib/workspace";

// The hints that follow the cursor while a parcel is drawn are Leaflet Draw's own.
L.drawLocal.draw.handlers.polygon.tooltip = {
  start: t.drawTooltips.start,
  cont: t.drawTooltips.next,
  end: t.drawTooltips.finish,
};

const START_ZOOM = 13;
// Below this the labels only sit on top of each other.
const LABEL_MIN_ZOOM = 13;
// Past this a small parcel fills the screen and loses what is around it.
const FRAME_MAX_ZOOM = 16;

const DRAWING_OPTIONS: L.DrawOptions.PolygonOptions = {
  allowIntersection: false,
  drawError: { color: "#e1e100", message: `<strong>${t.mapIntersectError}</strong>` },
  shapeOptions: { color: FIELD_COLOR_DEFAULT },
};

interface MapProps {
  fields: FieldPolygon[];
  isDrawingMode: boolean;
  onPolygonCreated: (coordinates: [number, number][]) => void;
  /** Drawing ended on the map: a parcel was closed, or Escape was pressed. */
  onDrawingEnd: () => void;
  selectedFieldId: string | null;
  onFieldClick: (id: string) => void;
  /** Changing this frames the map on `fields` again: a group was picked or left. */
  viewKey: string;
}

export default function Map({
  fields,
  isDrawingMode,
  onPolygonCreated,
  onDrawingEnd,
  selectedFieldId,
  onFieldClick,
  viewKey,
}: MapProps) {
  // Whether, not how far: a number here would draw every parcel again at each
  // step of the zoom.
  const [showLabels, setShowLabels] = useState(START_ZOOM >= LABEL_MIN_ZOOM);
  const today = todayIso();

  return (
    <MapContainer
      center={DEFAULT_CENTER}
      zoom={START_ZOOM}
      scrollWheelZoom
      className="w-full h-full min-h-[400px] z-0"
    >
      <MapFraming
        fields={fields}
        selectedFieldId={selectedFieldId}
        viewKey={viewKey}
        onZoom={(zoom) => setShowLabels(zoom >= LABEL_MIN_ZOOM)}
      />

      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {fields.map((field) => (
        <FieldShape
          key={field.id}
          field={field}
          color={harvestColor(field.harvestDate, today)}
          isSelected={selectedFieldId === field.id}
          showLabel={showLabels}
          onClick={onFieldClick}
        />
      ))}

      {isDrawingMode && <ParcelDrawing onDrawn={onPolygonCreated} onEnd={onDrawingEnd} />}
    </MapContainer>
  );
}

/**
 * One parcel and its label. A component of its own so that what Leaflet is
 * handed stays the same object while the parcel does: a new style or handler is
 * applied to the drawing again, and selecting one parcel used to do that to all
 * of them, and work out every area.
 */
function FieldShape({
  field,
  color,
  isSelected,
  showLabel,
  onClick,
}: {
  field: FieldPolygon;
  color: string;
  isSelected: boolean;
  showLabel: boolean;
  onClick: (id: string) => void;
}) {
  return (
    <Polygon
      positions={field.coordinates}
      pathOptions={{
        color,
        weight: isSelected ? 3 : 1.5,
        fillColor: color,
        fillOpacity: isSelected ? 0.4 : 0.25,
      }}
      eventHandlers={{ click: () => onClick(field.id) }}
    >
      {showLabel && (
        <Tooltip permanent direction="center" className="field-label">
          {field.name}
          <span>{formatDecares(getPolygonArea(field.coordinates))}</span>
        </Tooltip>
      )}
    </Polygon>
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
  const latest = useRef({ fields, selectedFieldId });
  useEffect(() => {
    latest.current = { fields, selectedFieldId };
  }, [fields, selectedFieldId]);

  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  const hasFields = fields.length > 0;
  useEffect(() => {
    // Picking a parcel leaves its group, and the map goes to the parcel: framing
    // the whole farm first would throw the view out and back in.
    if (!hasFields || latest.current.selectedFieldId !== null) return;
    const corners = latest.current.fields.flatMap((field) => field.coordinates);
    map.fitBounds(L.latLngBounds(corners), { padding: [48, 48], maxZoom: FRAME_MAX_ZOOM });
  }, [map, hasFields, viewKey]);

  useEffect(() => {
    const field = latest.current.fields.find((candidate) => candidate.id === selectedFieldId);
    if (!field) return;
    map.flyToBounds(L.latLngBounds(field.coordinates), {
      padding: [64, 64],
      maxZoom: FRAME_MAX_ZOOM,
      duration: 0.5,
    });
  }, [map, selectedFieldId]);

  return null;
}

/**
 * Drawing a parcel, for as long as this is mounted.
 *
 * Leaflet Draw's polygon tool, without the toolbar that comes with it. It used
 * to be started by pressing that toolbar's button from code, and stopped by an
 * Escape sent to the whole document as the map arrived too, which closed the
 * welcome dialog before anybody had read it.
 *
 * What it calls is not among what the effect depends on: drawing would start
 * over, and lose the corners set so far, whenever the farm changed under it.
 */
function ParcelDrawing({
  onDrawn,
  onEnd,
}: {
  onDrawn: MapProps["onPolygonCreated"];
  onEnd: () => void;
}) {
  const map = useMap();
  const drawn = useEffectEvent(onDrawn);
  const ended = useEffectEvent(onEnd);

  useEffect(() => {
    const tool = new L.Draw.Polygon(map as L.DrawMap, DRAWING_OPTIONS);
    const handleCreated = (event: L.LeafletEvent) => {
      const corners = (event.layer as L.Polygon).getLatLngs()[0] as L.LatLng[];
      drawn(corners.map((corner) => [corner.lat, corner.lng]));
    };
    const handleStop = () => ended();

    map.on(L.Draw.Event.CREATED, handleCreated);
    map.on(L.Draw.Event.DRAWSTOP, handleStop);
    tool.enable();
    return () => {
      map.off(L.Draw.Event.CREATED, handleCreated);
      map.off(L.Draw.Event.DRAWSTOP, handleStop);
      tool.disable();
    };
  }, [map]);

  return null;
}
