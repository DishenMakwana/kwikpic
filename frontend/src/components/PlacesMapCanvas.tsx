"use client";

import { useEffect, useRef, type JSX } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PlacesMapCanvasProps } from "@/types/components";
import type { GeoPhotoPoint } from "@/types/face-search";

const DARK_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

function toGeoJson(points: GeoPhotoPoint[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: points.map((p) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [p.lng, p.lat],
      },
      properties: {
        photo_id: p.photo_id,
        filename: p.filename,
        taken_at: p.taken_at,
      },
    })),
  };
}

export default function PlacesMapCanvas({
  points,
  onBoundsChange,
  onSelectPhotoId,
}: PlacesMapCanvasProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const pointsRef = useRef<GeoPhotoPoint[]>(points);
  const onBoundsRef = useRef(onBoundsChange);
  const onSelectRef = useRef(onSelectPhotoId);

  useEffect(() => {
    pointsRef.current = points;
    onBoundsRef.current = onBoundsChange;
    onSelectRef.current = onSelectPhotoId;
  }, [points, onBoundsChange, onSelectPhotoId]);

  useEffect(() => {
    if (!containerRef.current) return;

    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: DARK_STYLE_URL,
      center: [72.85, 19.07],
      zoom: 5,
      fadeDuration: 0,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    mapRef.current = map;

    const emitBounds = () => {
      const b = map.getBounds();
      onBoundsRef.current({
        minLat: b.getSouth(),
        maxLat: b.getNorth(),
        minLng: b.getWest(),
        maxLng: b.getEast(),
      });
    };

    map.on("load", () => {
      loadedRef.current = true;
      map.addSource("photos", {
        type: "geojson",
        data: toGeoJson(pointsRef.current),
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 48,
      });

      map.addLayer({
        id: "clusters",
        type: "circle",
        source: "photos",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": [
            "step",
            ["get", "point_count"],
            "#10b981",
            25,
            "#059669",
            100,
            "#047857",
          ],
          "circle-radius": [
            "step",
            ["get", "point_count"],
            18,
            25,
            23,
            100,
            28,
          ],
          "circle-stroke-width": 2,
          "circle-stroke-color": "rgba(255,255,255,0.85)",
        },
      });

      map.addLayer({
        id: "cluster-count",
        type: "symbol",
        source: "photos",
        filter: ["has", "point_count"],
        layout: {
          "text-field": "{point_count_abbreviated}",
          "text-size": 12,
        },
        paint: {
          "text-color": "#ffffff",
        },
      });

      map.addLayer({
        id: "unclustered-point",
        type: "circle",
        source: "photos",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": "#34d399",
          "circle-radius": 7,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.on("mouseenter", "clusters", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "clusters", () => {
        map.getCanvas().style.cursor = "";
      });
      map.on("mouseenter", "unclustered-point", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "unclustered-point", () => {
        map.getCanvas().style.cursor = "";
      });

      map.on("click", "clusters", async (e: maplibregl.MapLayerMouseEvent) => {
        const features = map.queryRenderedFeatures(e.point, {
          layers: ["clusters"],
        });
        const first = features[0];
        if (!first) return;
        const clusterId = Number(first.properties?.cluster_id);
        const source = map.getSource("photos") as maplibregl.GeoJSONSource;
        const zoom = await source.getClusterExpansionZoom(clusterId);
        const coords = (first.geometry as GeoJSON.Point).coordinates as [
          number,
          number,
        ];
        map.easeTo({ center: coords, zoom });
      });

      map.on("click", "unclustered-point", (e: maplibregl.MapLayerMouseEvent) => {
        const first = e.features?.[0];
        const pid = Number(first?.properties?.photo_id);
        if (pid > 0) onSelectRef.current(pid);
      });

      if (pointsRef.current.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        for (const p of pointsRef.current) {
          bounds.extend([p.lng, p.lat]);
        }
        map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
      }
      emitBounds();
    });

    map.on("moveend", emitBounds);

    return () => {
      loadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const source = map.getSource("photos") as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(toGeoJson(points));
    }
    if (points.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      for (const p of points) {
        bounds.extend([p.lng, p.lat]);
      }
      map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 350 });
    }
  }, [points]);

  return (
    <div className="relative h-[420px] w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
