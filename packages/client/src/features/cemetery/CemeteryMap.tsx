import type { CemeteryLandmark, CemeteryPlotOutline, CemeteryPlotStatus } from "@hall/api-contract";
import { defaults as defaultControls } from "ol/control/defaults";
import { buffer, createEmpty, type Extent, extend, getWidth, isEmpty } from "ol/extent";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import Polygon from "ol/geom/Polygon";
import Draw from "ol/interaction/Draw";
import VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import Projection from "ol/proj/Projection";
import VectorSource from "ol/source/Vector";
import { Circle, Fill, Stroke, Style, Text } from "ol/style";
import View from "ol/View";
import { useCallback, useEffect, useRef } from "react";
import "ol/ol.css";

export interface CemeteryMapPlot {
  id: string;
  reference: string;
  status: CemeteryPlotStatus;
  outline: CemeteryPlotOutline | null;
}

export type CemeteryPlanPoint = [number, number];

/** Colours of the plot states; a cool palette, each state distinct. */
export const cemeteryStatusColors: Record<CemeteryPlotStatus, string> = {
  conceded: "#1565c0",
  expired: "#6a1b9a",
  reclaiming: "#c2185b",
  free: "#2e7d32",
  reclaimed: "#00838f",
  commonGround: "#3949ab",
  unidentified: "#607d8b",
};

const landmarkFill: Record<CemeteryLandmark["kind"], string> = { building: "#cfd8dc", wall: "#546e7a" };

/** The plan counts y downwards: the view draws it upwards with y negated. */
const planProjection = new Projection({
  code: "hall-cemetery-plan",
  units: "pixels",
  extent: [-20000, -20000, 20000, 20000],
});
const toView = ([x, y]: readonly [number, number]): number[] => [x, -y];
const fromView = ([x, y]: number[]): CemeteryPlanPoint => [
  Math.round((x ?? 0) * 10) / 10,
  Math.round(-(y ?? 0) * 10) / 10,
];

function plotStyle(feature: Feature, selected: boolean): Style {
  const color = cemeteryStatusColors[feature.get("status") as CemeteryPlotStatus] ?? "#607d8b";
  return new Style({
    stroke: new Stroke({ color: selected ? "#0d47a1" : color, width: selected ? 4 : 1.5 }),
    fill: new Fill({ color: `${color}${selected ? "99" : "40"}` }),
    text: new Text({
      text: String(feature.get("reference") ?? ""),
      font: `${selected ? 700 : 600} 11px system-ui, sans-serif`,
      fill: new Fill({ color: "#0d1b2a" }),
      stroke: new Stroke({ color: "#ffffff", width: 3 }),
      overflow: true,
    }),
    zIndex: selected ? 2 : 1,
  });
}

function landmarkStyle(feature: Feature): Style {
  const kind = feature.get("kind") as CemeteryLandmark["kind"];
  return new Style({
    stroke: new Stroke({ color: "#37474f", width: 1 }),
    fill: new Fill({ color: landmarkFill[kind] ?? "#cfd8dc" }),
    text:
      kind === "building"
        ? new Text({
            text: String(feature.get("name") ?? ""),
            font: "600 13px system-ui, sans-serif",
            fill: new Fill({ color: "#263238" }),
          })
        : undefined,
  });
}

function markerStyle(feature: Feature): Style {
  return new Style({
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
  });
}

/** The extent of a plot with its neighbours around it, so that the highlighted plot is seen in its row. */
function surroundings(extent: Extent): Extent {
  return buffer(extent, Math.max(getWidth(extent) * 4, 1));
}

function polygonOf(outline: CemeteryPlotOutline): Polygon {
  return new Polygon(outline.coordinates.map((ring) => ring.map(toView)));
}

// @implements-requirement HALL-FR-CEM-020
// @implements-requirement HALL-FR-CEM-150
// @implements-requirement HALL-FR-CEM-170
/**
 * The plan of the cemetery in the coordinates of its survey: the church and the wall, one outline per plot with its
 * printed number, coloured by its state. A highlighted plot is centred.
 */
export function CemeteryMap({
  plots,
  landmarks = [],
  selectedId = null,
  focusId = null,
  drawing = false,
  picking = false,
  markers = [],
  onSelect,
  onOutline,
  onPick,
  testId = "cemetery-map",
}: {
  plots: readonly CemeteryMapPlot[];
  landmarks?: readonly CemeteryLandmark[];
  selectedId?: string | null;
  /** The plot to centre and highlight, for instance the result of a search. */
  focusId?: string | null;
  drawing?: boolean;
  picking?: boolean;
  markers?: readonly { label: string; point: CemeteryPlanPoint }[];
  onSelect?(id: string): void;
  onOutline?(outline: CemeteryPlotOutline): void;
  onPick?(point: CemeteryPlanPoint): void;
  testId?: string;
}) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<OlMap | null>(null);
  const plotSourceRef = useRef(new VectorSource<Feature>());
  const landmarkSourceRef = useRef(new VectorSource<Feature>());
  const markerSourceRef = useRef(new VectorSource<Feature>());
  const highlightRef = useRef<string | null>(focusId ?? selectedId);
  const callbacks = useRef({ onSelect, onOutline, onPick, picking });
  callbacks.current = { onSelect, onOutline, onPick, picking };
  const framedRef = useRef(false);
  /** The extent last framed; it is framed again when the map changes size, until the person moves the plan. */
  const frameRef = useRef<Extent | null>(null);
  const movedRef = useRef(false);
  const frame = useCallback((extent: Extent, duration?: number) => {
    frameRef.current = extent;
    framedRef.current = true;
    const map = mapRef.current;
    map?.getView().fit(extent, { padding: [24, 24, 24, 24], duration, size: map.getSize() });
  }, []);

  useEffect(() => {
    if (!elementRef.current) return;
    const map = new OlMap({
      target: elementRef.current,
      layers: [
        new VectorLayer({ source: landmarkSourceRef.current, style: (feature) => landmarkStyle(feature as Feature) }),
        new VectorLayer({
          source: plotSourceRef.current,
          zIndex: 10,
          declutter: true,
          style: (feature) => plotStyle(feature as Feature, feature.getId() === highlightRef.current),
        }),
        new VectorLayer({
          source: markerSourceRef.current,
          zIndex: 20,
          style: (feature) => markerStyle(feature as Feature),
        }),
      ],
      controls: defaultControls({ rotate: false, attribution: false }),
      view: new View({ projection: planProjection, center: [2000, -1800], zoom: 2, maxZoom: 8, minZoom: -4 }),
    });
    map.on("singleclick", (event) => {
      const { onSelect: select, onPick: pick, picking: isPicking } = callbacks.current;
      if (isPicking && pick) {
        pick(fromView(event.coordinate));
        return;
      }
      if (!select) return;
      const hit = map.forEachFeatureAtPixel(event.pixel, (feature) => feature, {
        hitTolerance: 3,
        layerFilter: (layer) => layer.getSource() === plotSourceRef.current,
      });
      const id = hit?.getId();
      if (id !== undefined) select(String(id));
    });
    map.on("change:size", () => {
      if (frameRef.current && !movedRef.current)
        map.getView().fit(frameRef.current, { padding: [24, 24, 24, 24], size: map.getSize() });
    });
    map.getViewport().addEventListener("pointerdown", () => {
      movedRef.current = true;
    });
    map.getViewport().addEventListener("wheel", () => {
      movedRef.current = true;
    });
    mapRef.current = map;
    return () => {
      map.setTarget(undefined);
      mapRef.current = null;
      framedRef.current = false;
      frameRef.current = null;
      movedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const landmarkSource = landmarkSourceRef.current;
    landmarkSource.clear();
    landmarkSource.addFeatures(
      landmarks.map((landmark) => {
        const feature = new Feature(polygonOf(landmark.outline));
        feature.setProperties({ kind: landmark.kind, name: landmark.name });
        return feature;
      }),
    );
    const plotSource = plotSourceRef.current;
    plotSource.clear();
    plotSource.addFeatures(
      plots.flatMap((plot) => {
        if (!plot.outline) return [];
        const feature = new Feature(polygonOf(plot.outline));
        feature.setId(plot.id);
        feature.setProperties({ reference: plot.reference, status: plot.status });
        return [feature];
      }),
    );
    const map = mapRef.current;
    if (!map || framedRef.current) return;
    const extent: Extent = [...(plotSource.getExtent() ?? createEmpty())];
    const landmarkExtent = landmarkSource.getExtent();
    if (landmarkExtent && !isEmpty(landmarkExtent)) extend(extent, landmarkExtent);
    const focused = highlightRef.current ? plotSource.getFeatureById(highlightRef.current) : null;
    const focusExtent = focused?.getGeometry()?.getExtent();
    if (focusExtent && !isEmpty(focusExtent)) frame(surroundings(focusExtent));
    else if (!isEmpty(extent)) frame(extent);
  }, [plots, landmarks, frame]);

  useEffect(() => {
    highlightRef.current = focusId ?? selectedId;
    plotSourceRef.current.changed();
    const map = mapRef.current;
    const feature = focusId ? plotSourceRef.current.getFeatureById(focusId) : null;
    const extent = feature?.getGeometry()?.getExtent();
    if (map && extent && !isEmpty(extent)) {
      movedRef.current = false;
      frame(surroundings(extent), 250);
    }
  }, [focusId, selectedId, frame]);

  useEffect(() => {
    const source = markerSourceRef.current;
    source.clear();
    source.addFeatures(
      markers.map((marker) => {
        const feature = new Feature(new Point(toView(marker.point)));
        feature.set("label", marker.label);
        return feature;
      }),
    );
  }, [markers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !drawing) return;
    const draw = new Draw({ type: "Polygon" });
    draw.on("drawend", (event) => {
      const polygon = event.feature.getGeometry() as Polygon;
      callbacks.current.onOutline?.({
        type: "Polygon",
        coordinates: polygon.getCoordinates().map((ring) => ring.map(fromView)),
      });
    });
    map.addInteraction(draw);
    return () => {
      map.removeInteraction(draw);
    };
  }, [drawing]);

  return (
    <div
      ref={elementRef}
      className="cemetery-map"
      data-testid={testId}
      data-drawing={drawing || picking || undefined}
      data-focus={focusId ?? undefined}
    />
  );
}
