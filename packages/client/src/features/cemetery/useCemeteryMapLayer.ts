import type { CemeteryMapFeatureCollection } from "@hall/api-contract";
import type OlMap from "ol/Map";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { loadCemeteryMapFeatures } from "../../services/cemeteryApi";
import { cemeteryPlotsLayer } from "./CemeteryGroundMap";

// @implements-requirement HALL-FR-CEM-160
/**
 * The plots of the calibrated cemetery plan as a layer of a Hall map; a click on a plot opens its record. The layer is
 * absent when the person cannot read the cemetery or when the plan is not calibrated.
 */
export function useCemeteryMapLayer(map: OlMap | null, enabled: boolean, visible: boolean) {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [features, setFeatures] = useState<CemeteryMapFeatureCollection | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadCemeteryMapFeatures()
      .then((collection) => {
        if (active) setFeatures(collection.features.length > 0 ? collection : null);
      })
      .catch(() => {
        if (active) setFeatures(null);
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!map || !features || !visible) return;
    const layer = cemeteryPlotsLayer(features);
    map.addLayer(layer);
    const open = (event: { pixel: number[] }) => {
      const hit = map.forEachFeatureAtPixel(event.pixel, (feature) => feature, {
        hitTolerance: 2,
        layerFilter: (candidate) => candidate === layer,
      });
      const id = hit?.getId();
      if (id !== undefined) navigateRef.current(`/cemetery/plots/${id}`);
    };
    map.on("singleclick", open);
    return () => {
      map.un("singleclick", open);
      map.removeLayer(layer);
    };
  }, [map, features, visible]);

  return { available: features !== null };
}
