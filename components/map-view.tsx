"use client";

import type { StyleSpecification } from "maplibre-gl";
import { getRTLTextPluginStatus, setRTLTextPlugin, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import Map, { Layer, Marker, NavigationControl, Source, type MapRef } from "react-map-gl/maplibre";
import { kitMapStyle } from "@/lib/map-style";
import { decodeLine } from "@/lib/polyline";
import type { Area, LatLon, Route } from "@/lib/types";
import { PERSON_COLORS } from "@/lib/ui";
import { useIsDark } from "./theme";

if (typeof window !== "undefined") {
  setWorkerUrl("/maplibre-gl-worker.mjs");
  // Arabic/Hebrew map labels need shaping; loaded only when such text is on screen.
  if (getRTLTextPluginStatus() === "unavailable") setRTLTextPlugin("/mapbox-gl-rtl-text.js", true).catch(() => {});
}

export type MapPerson = { point: LatLon | null; name: string };
export type MapSpot = { id: string; point: LatLon; name: string; text: string; off?: boolean };

type Props = {
  people: MapPerson[];
  spots?: MapSpot[];
  zone?: Area | null;
  areas?: (Area | null)[];
  showAreas?: boolean;
  routes?: (Route | null)[];
  selectedId?: string | null;
  hoverId?: string | null;
  home?: LatLon | null;
  pinning?: boolean;
  onSelect?: (id: string) => void;
  onHover?: (id: string | null) => void;
  onPick?: (point: LatLon) => void;
  onMove?: (index: number, point: LatLon) => void;
};

const NO_SPOTS: MapSpot[] = [], NO_AREAS: (Area | null)[] = [], NO_ROUTES: (Route | null)[] = [];

export default function MapView({ people, spots = NO_SPOTS, zone, areas = NO_AREAS, showAreas = true, routes = NO_ROUTES, selectedId, hoverId, home, pinning, onSelect, onHover, onPick, onMove }: Props) {
  const t = useTranslations("map");
  const dark = useIsDark();
  const colours = PERSON_COLORS[dark ? "dark" : "light"];
  // Set as soon as the map object exists. Its "load" event would be too late: it waits for every tile of the first
  // view, so a shared link would load the wrong part of the world before moving to the right one.
  const [map, setMap] = useState<MapRef | null>(null);
  const [style, setStyle] = useState<StyleSpecification | null>(null);

  useEffect(() => {
    let live = true;
    void kitMapStyle(dark).then((s) => live && setStyle(s));
    return () => {
      live = false;
    };
  }, [dark]);

  const points = useMemo(() => [...people.flatMap((p) => (p.point ? [p.point] : [])), ...spots.map((v) => v.point)], [people, spots]);
  const fitKey = points.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join("|");

  const placed = useRef(false);
  useEffect(() => {
    if (!map) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (points.length === 0) {
      if (home) map.jumpTo({ center: [home.lon, home.lat], zoom: 9 });
      return;
    }
    const lats = points.map((p) => p.lat), lons = points.map((p) => p.lon);
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], {
      padding: Math.min(56, w / 6, h / 6),
      maxZoom: 14,
      // The first view is simply there; only later changes are worth following with the eye.
      duration: reduce || !placed.current ? 0 : 600,
    });
    placed.current = true;
    // points is derived from fitKey; refitting on every array identity change would fight the user's panning
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map, home]);

  // A place picked in the list may be outside what the user has panned to.
  const selected = spots.find((s) => s.id === selectedId);
  useEffect(() => {
    if (!map || !selected) return;
    const at: [number, number] = [selected.point.lon, selected.point.lat];
    if (!map.getBounds().contains(at)) map.easeTo({ center: at, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 400 });
  }, [selected, map]);

  // On a small map the credits cover much of it: fold them into the "i" button after a few seconds, as OSM allows.
  useEffect(() => {
    const box = map?.getContainer();
    if (!box || box.clientWidth > 640) return;
    const id = setTimeout(() => {
      const el = box.querySelector(".maplibregl-ctrl-attrib");
      el?.classList.remove("maplibregl-compact-show");
      el?.removeAttribute("open");
    }, 6000);
    return () => clearTimeout(id);
  }, [map]);

  const lines = useMemo(
    () => routes.map((r) => (r ? { type: "Feature" as const, properties: {}, geometry: { type: "MultiLineString" as const, coordinates: r.legs.map((l) => decodeLine(l.line)).filter((c) => c.length > 1) } } : null)),
    [routes],
  );

  if (!style) return <div className="tb-skel" style={{ height: "100%" }} aria-hidden="true" />;
  return (
    <Map
      ref={setMap}
      initialViewState={{ longitude: home?.lon ?? 15, latitude: home?.lat ?? 30, zoom: home ? 9 : 1.4 }}
      mapStyle={style}
      style={{ position: "absolute", inset: 0 }}
      attributionControl={{ compact: true }}
      cursor={pinning ? "crosshair" : undefined}
      onClick={(e) => pinning && onPick?.({ lat: e.lngLat.lat, lon: e.lngLat.wrap().lng })}
      dragRotate={false}
      locale={{ "Map.Title": t("label"), "NavigationControl.ZoomIn": t("zoomIn"), "NavigationControl.ZoomOut": t("zoomOut") }}
      pitchWithRotate={false}
      touchPitch={false}
    >
      <NavigationControl position="top-right" showCompass={false} />

      {showAreas && areas.map((a, i) =>
        a ? (
          <Source key={`area-${i}`} id={`area-${i}`} type="geojson" data={a}>
            <Layer id={`area-fill-${i}`} type="fill" paint={{ "fill-color": colours[i], "fill-opacity": 0.05 }} />
            <Layer id={`area-line-${i}`} type="line" paint={{ "line-color": colours[i], "line-width": 1.5, "line-opacity": 0.7 }} />
          </Source>
        ) : null,
      )}
      {showAreas && zone && (
        <Source id="zone" type="geojson" data={zone}>
          <Layer id="zone-fill" type="fill" paint={{ "fill-color": dark ? "#a3c99a" : "#2f6b2a", "fill-opacity": 0.2 }} />
          <Layer id="zone-line" type="line" paint={{ "line-color": dark ? "#a3c99a" : "#2f6b2a", "line-width": 2, "line-dasharray": [2, 1.5] }} />
        </Source>
      )}
      {lines.map((l, i) =>
        l ? (
          <Source key={`route-${i}`} id={`route-${i}`} type="geojson" data={l}>
            <Layer id={`route-edge-${i}`} type="line" layout={{ "line-join": "round" }} paint={{ "line-color": dark ? "#222222" : "#eeeeee", "line-width": 7 }} />
            <Layer id={`route-line-${i}`} type="line" layout={{ "line-join": "round" }} paint={{ "line-color": colours[i], "line-width": 4 }} />
          </Source>
        ) : null,
      )}

      {people.map((p, i) =>
        p.point ? (
          <Marker key={`p-${i}`} longitude={p.point.lon} latitude={p.point.lat} anchor="center" style={{ zIndex: 1 }} draggable={!!onMove}
            onDragEnd={(e) => onMove?.(i, { lat: e.lngLat.lat, lon: e.lngLat.lng })}>
            <div className={`mf-pin mf-c${i + 1}${onMove ? " drag" : ""}`} title={onMove ? t("drag", { name: p.name }) : p.name} role="img" aria-label={p.name}>{i + 1}</div>
          </Marker>
        ) : null,
      )}

      {spots.map((v) => (
        <Marker key={v.id} longitude={v.point.lon} latitude={v.point.lat} anchor="center" style={{ zIndex: v.id === selectedId ? 4 : v.id === hoverId ? 3 : 2 }}>
          {onSelect ? (
            <button type="button" className={`mf-spot${v.id === hoverId ? " hot" : ""}${v.off ? " off" : ""}`} aria-label={v.name} title={v.name} aria-pressed={v.id === selectedId}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(v.id);
              }}
              onMouseEnter={() => onHover?.(v.id)} onMouseLeave={() => onHover?.(null)}>
              {v.text}
            </button>
          ) : (
            <span className="mf-spot" style={{ background: "var(--accent-fill)", color: "var(--on-accent)", width: 34, height: 34, fontSize: 16.5 }} role="img" aria-label={v.name}>{v.text}</span>
          )}
        </Marker>
      ))}
    </Map>
  );
}
