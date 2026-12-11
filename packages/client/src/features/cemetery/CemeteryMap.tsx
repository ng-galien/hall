import type { CemeteryPlotOutline, CemeteryPlotStatus } from "@hall/api-contract";
import { defaults as defaultControls } from "ol/control/defaults";
import { isEmpty } from "ol/extent";
import Feature from "ol/Feature";
import Polygon from "ol/geom/Polygon";
import Draw from "ol/interaction/Draw";
import VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { fromLonLat, toLonLat } from "ol/proj";
import VectorSource from "ol/source/Vector";
import { Fill, Stroke, Style, Text } from "ol/style";
import View from "ol/View";
import { useEffect, useRef } from "react";
import "ol/ol.css";
import { createGeographicTileLayers } from "../geographic/geographicOpenLayersAdapter";

export interface CemeteryMapPlot {
  id: string;
  reference: string;
  status: CemeteryPlotStatus;
  outline: CemeteryPlotOutline | null;
}

const statusColors: Record<CemeteryPlotStatus, string> = {
  free: "#2e7d32",
  conceded: "#1565c0",
  expired: "#ef6c00",
  reclaiming: "#c62828",
};

const FRANCE = { center: [2.35, 46.6] as [number, number], zoom: 6 };

function plotStyle(feature: Feature, selected: boolean): Style {
  const color = statusColors[feature.get("status") as CemeteryPlotStatus] ?? "#455a64";
  return new Style({
    stroke: new Stroke({ color, width: selected ? 4 : 2 }),
    fill: new Fill({ color: `${color}${selected ? "66" : "33"}` }),
    text: new Text({
      text: String(feature.get("reference") ?? ""),
      font: "600 12px system-ui, sans-serif",
      fill: new Fill({ color: "#111" }),
      stroke: new Stroke({ color: "#fff", width: 3 }),
      overflow: true,
    }),
  });
}

function outlineFeature(plot: CemeteryMapPlot): Feature | null {
  if (!plot.outline) return null;
  const feature = new Feature(
    new Polygon(plot.outline.coordinates.map((ring) => ring.map((position) => fromLonLat(position)))),
  );
  feature.setId(plot.id);
  feature.setProperties({ reference: plot.reference, status: plot.status });
  return feature;
}

function lonLatOutline(polygon: Polygon): CemeteryPlotOutline {
  return {
    type: "Polygon",
    coordinates: polygon.getCoordinates().map((ring) =>
      ring.map((coordinate) => {
        const [longitude, latitude] = toLonLat(coordinate);
        return [Number(longitude.toFixed(7)), Number(latitude.toFixed(7))] as [number, number];
      }),
    ),
  };
}

// @implements-requirement HALL-FR-CEM-020
/** The plan of the cemetery over the aerial view and the cadastre: one outline per plot, coloured by its state. */
export function CemeteryMap({
  plots,
  selectedId = null,
  center = null,
  drawing = false,
  onSelect,
  onOutline,
  testId = "cemetery-map",
}: {
  plots: readonly CemeteryMapPlot[];
  selectedId?: string | null;
  center?: [number, number] | null;
  drawing?: boolean;
  onSelect?(id: string): void;
  onOutline?(outline: CemeteryPlotOutline): void;
  testId?: string;
}) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<OlMap | null>(null);
  const sourceRef = useRef(new VectorSource<Feature>());
  const selectedRef = useRef(selectedId);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onOutlineRef = useRef(onOutline);
  onOutlineRef.current = onOutline;
  const framedRef = useRef(false);

  useEffect(() => {
    if (!elementRef.current) return;
    const tiles = createGeographicTileLayers([
      { id: "ORTHOIMAGERY.ORTHOPHOTOS", visible: true, opacity: 1 },
      { id: "CADASTRALPARCELS.PARCELLAIRE_EXPRESS", visible: true, opacity: 0.7 },
    ]).ordered;
    const vector = new VectorLayer({
      source: sourceRef.current,
      zIndex: 10,
      style: (feature) => plotStyle(feature as Feature, feature.getId() === selectedRef.current),
    });
    const map = new OlMap({
      target: elementRef.current,
      layers: [...tiles, vector],
      controls: defaultControls({ rotate: false }),
      view: new View({ center: fromLonLat(FRANCE.center), zoom: FRANCE.zoom, maxZoom: 22 }),
    });
    map.on("singleclick", (event) => {
      if (!onSelectRef.current) return;
      const hit = map.forEachFeatureAtPixel(event.pixel, (feature) => feature, { hitTolerance: 4 });
      const id = hit?.getId();
      if (id !== undefined) onSelectRef.current(String(id));
    });
    mapRef.current = map;
    return () => {
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const source = sourceRef.current;
    source.clear();
    source.addFeatures(plots.flatMap((plot) => outlineFeature(plot) ?? []));
    const map = mapRef.current;
    if (!map || framedRef.current) return;
    const extent = source.getExtent();
    if (extent && !isEmpty(extent)) {
      map.getView().fit(extent, { padding: [40, 40, 40, 40], maxZoom: 20 });
      framedRef.current = true;
    } else if (center) {
      map.getView().setCenter(fromLonLat(center));
      map.getView().setZoom(18);
    }
  }, [plots, center]);

  useEffect(() => {
    selectedRef.current = selectedId;
    sourceRef.current.changed();
  }, [selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !drawing) return;
    const draw = new Draw({ type: "Polygon" });
    draw.on("drawend", (event) => {
      onOutlineRef.current?.(lonLatOutline(event.feature.getGeometry() as Polygon));
    });
    map.addInteraction(draw);
    return () => {
      map.removeInteraction(draw);
    };
  }, [drawing]);

  return <div ref={elementRef} className="cemetery-map" data-testid={testId} data-drawing={drawing || undefined} />;
}
