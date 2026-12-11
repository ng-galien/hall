import type { CemeteryMapFeatureCollection, CemeteryPlotStatus } from "@hall/api-contract";
import { defaults as defaultControls } from "ol/control/defaults";
import { isEmpty } from "ol/extent";
import Feature from "ol/Feature";
import GeoJSON from "ol/format/GeoJSON";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { fromLonLat, toLonLat } from "ol/proj";
import VectorSource from "ol/source/Vector";
import { Circle, Fill, Stroke, Style, Text } from "ol/style";
import View from "ol/View";
import { useEffect, useRef } from "react";
import "ol/ol.css";
import { createGeographicTileLayers } from "../geographic/geographicOpenLayersAdapter";
import { cemeteryStatusColors } from "./CemeteryMap";

export type CemeteryGroundPoint = [number, number];

const geoJson = new GeoJSON({ dataProjection: "EPSG:4326", featureProjection: "EPSG:3857" });

/** The plots of a calibrated plan as an OpenLayers layer of the Hall maps. */
export function cemeteryPlotsLayer(collection: CemeteryMapFeatureCollection | null) {
  const source = new VectorSource<Feature>({
    features: collection ? (geoJson.readFeatures(collection) as Feature[]) : [],
  });
  return new VectorLayer({
    source,
    zIndex: 15,
    properties: { hallCemetery: true },
    style: (feature) => {
      const color = cemeteryStatusColors[feature.get("status") as CemeteryPlotStatus] ?? "#607d8b";
      return new Style({
        stroke: new Stroke({ color, width: 1.5 }),
        fill: new Fill({ color: `${color}40` }),
        text: new Text({
          text: String(feature.get("reference") ?? ""),
          font: "600 11px system-ui, sans-serif",
          fill: new Fill({ color: "#0d1b2a" }),
          stroke: new Stroke({ color: "#ffffff", width: 3 }),
        }),
      });
    },
  });
}

// @implements-requirement HALL-FR-CEM-160
/** The aerial view where the control points of the plan are placed; it shows the calibrated plots when there are some. */
export function CemeteryGroundMap({
  center,
  features,
  markers,
  onPick,
  testId = "cemetery-ground-map",
}: {
  center: CemeteryGroundPoint | null;
  features: CemeteryMapFeatureCollection | null;
  markers: readonly { label: string; point: CemeteryGroundPoint }[];
  onPick(point: CemeteryGroundPoint): void;
  testId?: string;
}) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<OlMap | null>(null);
  const markerSourceRef = useRef(new VectorSource<Feature>());
  const plotsLayerRef = useRef<VectorLayer<VectorSource<Feature>> | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const framedRef = useRef(false);

  useEffect(() => {
    if (!elementRef.current) return;
    const tiles = createGeographicTileLayers([
      { id: "ORTHOIMAGERY.ORTHOPHOTOS", visible: true, opacity: 1 },
      { id: "CADASTRALPARCELS.PARCELLAIRE_EXPRESS", visible: true, opacity: 0.6 },
    ]).ordered;
    const markersLayer = new VectorLayer({
      source: markerSourceRef.current,
      zIndex: 30,
      style: (feature) =>
        new Style({
          image: new Circle({
            radius: 9,
            fill: new Fill({ color: "#0d47a1" }),
            stroke: new Stroke({ color: "#ffffff", width: 2 }),
          }),
          text: new Text({
            text: String(feature.get("label") ?? ""),
            font: "700 11px system-ui",
            fill: new Fill({ color: "#fff" }),
          }),
        }),
    });
    const map = new OlMap({
      target: elementRef.current,
      layers: [...tiles, markersLayer],
      controls: defaultControls({ rotate: false }),
      view: new View({ center: fromLonLat([2.35, 46.6]), zoom: 6, maxZoom: 22 }),
    });
    map.on("singleclick", (event) => {
      const [longitude, latitude] = toLonLat(event.coordinate);
      onPickRef.current([Number((longitude ?? 0).toFixed(7)), Number((latitude ?? 0).toFixed(7))]);
    });
    mapRef.current = map;
    return () => {
      map.setTarget(undefined);
      mapRef.current = null;
      plotsLayerRef.current = null;
      framedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (plotsLayerRef.current) map.removeLayer(plotsLayerRef.current);
    const layer = cemeteryPlotsLayer(features);
    plotsLayerRef.current = layer;
    map.addLayer(layer);
    if (framedRef.current) return;
    const extent = layer.getSource()?.getExtent();
    if (extent && !isEmpty(extent)) {
      map.getView().fit(extent, { padding: [40, 40, 40, 40], maxZoom: 21 });
      framedRef.current = true;
    } else if (center) {
      map.getView().setCenter(fromLonLat(center));
      map.getView().setZoom(18);
      framedRef.current = true;
    }
  }, [features, center]);

  useEffect(() => {
    const source = markerSourceRef.current;
    source.clear();
    source.addFeatures(
      markers.map((marker) => {
        const feature = new Feature(new Point(fromLonLat(marker.point)));
        feature.set("label", marker.label);
        return feature;
      }),
    );
  }, [markers]);

  return <div ref={elementRef} className="cemetery-map" data-testid={testId} data-drawing />;
}
