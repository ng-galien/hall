import type { GeographicMapOverlay } from "@hall/api-contract";
import type { GeographicLayer, GeographicLayerId } from "@hall/domain";
import { geographicLayerOptions } from "@hall/domain";
import { type ReactNode, useState } from "react";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  AddIcon,
  DragHandleIcon,
  EditIcon,
  FilterIcon,
  FitBoundsIcon,
  HiddenIcon,
  LayersIcon,
  RulerIcon,
  UploadIcon,
  VisibleIcon,
} from "../../components/icons";
import { Button } from "../../components/ui/button";
import { useI18n } from "../../i18n/I18nProvider";
import "./geographicLayers.css";
import { useCrowdedLabels } from "./useCrowdedLabels";
import type { GeographicPanelMode, GeographicWorkspaceMode } from "./useGeographicMapRuntime";
import type { GeographicOverlayStatus } from "./useGeographicOverlays";

interface GeographicLayerControlsProps {
  workspaceMode: GeographicWorkspaceMode;
  canUpdate: boolean;
  hallLayerVisible: boolean;
  layers: readonly GeographicLayer[];
  /** Opens the mode, or returns to the plain map when the mode is already active. */
  onToggleMode(mode: GeographicPanelMode): void;
  onHallLayerVisible(visible: boolean): void;
  /** The plots of the calibrated cemetery plan, when the person can read them. */
  cemeteryLayer?: { visible: boolean; onVisible(visible: boolean): void };
  onLayerVisibility(id: GeographicLayerId, visible: boolean): void;
  onLayerOpacity(id: GeographicLayerId, opacity: number): void;
  onMoveLayer(sourceId: GeographicLayerId, targetId: GeographicLayerId): void;
  onZoom(delta: number): void;
  canFit: boolean;
  onFit(): void;
  overlays: readonly GeographicMapOverlay[];
  overlayStatuses: Readonly<Record<string, GeographicOverlayStatus>>;
  canChangeOverlays: boolean;
  onOverlayVisibility(layerId: string, visible: boolean): void;
  /** Present only when the map advertises the layer import action. */
  onAddLayer?(): void;
  /** Layers whose features can be filtered to the commune's parcels. */
  municipalFilterLayerIds: ReadonlySet<string>;
  municipalOnlyLayerIds: ReadonlySet<string>;
  onMunicipalOnly(layerId: string, enabled: boolean): void;
  /** Present only when the commune's parcel list advertises its import action. */
  onImportMunicipalProperty?(): void;
  /** Control of the host screen placed between the modes and the layers. */
  topTool?: ReactNode;
}

/** Owns the base-layer controls, the linked data-layer rows and their transient drag/drop state. */
// @implements-requirement HALL-FR-DOC-290
// @implements-requirement HALL-FR-DOC-340
// @implements-requirement HALL-FR-DOC-490
export function GeographicLayerControls({
  workspaceMode,
  canUpdate,
  hallLayerVisible,
  layers,
  onToggleMode,
  onHallLayerVisible,
  cemeteryLayer,
  onLayerVisibility,
  onLayerOpacity,
  onMoveLayer,
  onZoom,
  canFit,
  onFit,
  overlays,
  overlayStatuses,
  canChangeOverlays,
  onOverlayVisibility,
  onAddLayer,
  municipalFilterLayerIds,
  municipalOnlyLayerIds,
  onMunicipalOnly,
  onImportMunicipalProperty,
  topTool,
}: GeographicLayerControlsProps) {
  const { t, formatNumber } = useI18n();
  const [layersOpen, setLayersOpen] = useState(false);
  const [draggedLayerId, setDraggedLayerId] = useState<GeographicLayerId | null>(null);
  const [dropTargetLayerId, setDropTargetLayerId] = useState<GeographicLayerId | null>(null);
  const [topTools, setTopTools] = useState<HTMLDivElement | null>(null);
  const drawLabel = t("geographic.modeDraw");
  const measureLabel = t("geographic.modeMap");
  const layersLabel = t("geographic.layers");
  const iconOnly = useCrowdedLabels(topTools, [drawLabel, measureLabel, layersLabel].join("\n"));

  return (
    <>
      <div
        ref={setTopTools}
        className="geographic-top-tools"
        data-layout-flow
        data-icon-only={iconOnly ? "true" : undefined}
      >
        <fieldset className="geographic-mode-switch">
          <legend className="sr-only">{t("geographic.mode")}</legend>
          <Button
            variant="plain"
            type="button"
            data-testid="geographic-mode-draw"
            size={iconOnly ? "icon" : "default"}
            aria-pressed={workspaceMode === "draw"}
            aria-label={iconOnly ? drawLabel : undefined}
            title={iconOnly ? drawLabel : undefined}
            onClick={() => onToggleMode("draw")}
          >
            <EditIcon />
            {iconOnly ? null : <span>{drawLabel}</span>}
          </Button>
          <Button
            variant="plain"
            type="button"
            data-testid="geographic-mode-map"
            size={iconOnly ? "icon" : "default"}
            aria-pressed={workspaceMode === "measure"}
            aria-label={iconOnly ? measureLabel : undefined}
            title={iconOnly ? measureLabel : undefined}
            onClick={() => onToggleMode("measure")}
          >
            <RulerIcon />
            {iconOnly ? null : <span>{measureLabel}</span>}
          </Button>
        </fieldset>
        {topTool}
        <div className="geographic-layers">
          <Button
            variant="plain"
            type="button"
            data-testid="geographic-layers-trigger"
            size={iconOnly ? "icon" : "default"}
            aria-expanded={layersOpen}
            aria-label={t("geographic.layersOpen")}
            title={iconOnly ? layersLabel : undefined}
            onClick={() => setLayersOpen((open) => !open)}
          >
            <LayersIcon />
            {iconOnly ? null : <span>{layersLabel}</span>}
          </Button>
          {layersOpen ? (
            <section className="geographic-layers-panel" aria-label={t("geographic.layers")}>
              <ul className="geographic-layers-group" aria-label={t("geographic.drawingLayer")}>
                <li
                  className={`geographic-layer-row geographic-layer-fixed${hallLayerVisible ? " geographic-layer-enabled" : ""}`}
                  data-testid="geographic-layer-drawing"
                >
                  <Button
                    variant="plain"
                    size="icon"
                    type="button"
                    aria-pressed={workspaceMode === "draw"}
                    aria-label={t("geographic.drawingLayerEdit")}
                    title={t("geographic.drawingLayerEdit")}
                    disabled={!canUpdate}
                    onClick={() => onToggleMode("draw")}
                  >
                    <EditIcon />
                  </Button>
                  <Button
                    variant="plain"
                    size="icon"
                    type="button"
                    aria-pressed={hallLayerVisible}
                    aria-label={t("geographic.layerVisible", { name: t("geographic.drawingLayer") })}
                    title={t("geographic.layerVisible", { name: t("geographic.drawingLayer") })}
                    onClick={() => onHallLayerVisible(!hallLayerVisible)}
                  >
                    {hallLayerVisible ? <VisibleIcon /> : <HiddenIcon />}
                  </Button>
                  <span className="geographic-layer-name">{t("geographic.drawingLayer")}</span>
                  <span />
                </li>
                {cemeteryLayer ? (
                  <li
                    className={`geographic-layer-row geographic-layer-fixed${cemeteryLayer.visible ? " geographic-layer-enabled" : ""}`}
                    data-testid="geographic-layer-cemetery"
                  >
                    <span />
                    <Button
                      variant="plain"
                      size="icon"
                      type="button"
                      aria-pressed={cemeteryLayer.visible}
                      aria-label={t("geographic.layerVisible", { name: t("cemetery.title") })}
                      title={t("geographic.layerVisible", { name: t("cemetery.title") })}
                      onClick={() => cemeteryLayer.onVisible(!cemeteryLayer.visible)}
                    >
                      {cemeteryLayer.visible ? <VisibleIcon /> : <HiddenIcon />}
                    </Button>
                    <span className="geographic-layer-name">{t("cemetery.title")}</span>
                    <span />
                  </li>
                ) : null}
              </ul>
              <section className="geographic-layers-section">
                <h3 className="geographic-layers-section-title">{t("geographic.baseLayers")}</h3>
                <ul className="geographic-layers-group">
                  {[...layers].reverse().map((layer) => {
                    const name = geographicLayerOptions.find(({ id }) => id === layer.id)?.title ?? layer.id;
                    return (
                      <li
                        className={`geographic-layer-row${layer.visible ? " geographic-layer-enabled" : ""}${draggedLayerId === layer.id ? " geographic-layer-dragging" : ""}${dropTargetLayerId === layer.id ? " geographic-layer-drop-target" : ""}`}
                        key={layer.id}
                        data-testid={`geographic-layer-${layer.id}`}
                        onDragOver={(event) => {
                          if (!canUpdate || !draggedLayerId) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setDropTargetLayerId(layer.id);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (draggedLayerId) onMoveLayer(draggedLayerId, layer.id);
                          setDraggedLayerId(null);
                          setDropTargetLayerId(null);
                        }}
                      >
                        <Button
                          variant="plain"
                          size="icon"
                          type="button"
                          className="geographic-layer-drag-handle"
                          draggable={canUpdate}
                          disabled={!canUpdate}
                          data-testid={`geographic-layer-drag-${layer.id}`}
                          aria-label={t("geographic.layerDrag", { name: name })}
                          title={t("geographic.layerDrag", { name: name })}
                          onDragStart={(event) => {
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", layer.id);
                            setDraggedLayerId(layer.id);
                          }}
                          onDragEnd={() => {
                            setDraggedLayerId(null);
                            setDropTargetLayerId(null);
                          }}
                        >
                          <DragHandleIcon />
                        </Button>
                        <Button
                          variant="plain"
                          size="icon"
                          type="button"
                          disabled={!canUpdate}
                          aria-pressed={layer.visible}
                          aria-label={t("geographic.layerVisible", { name: name })}
                          title={t("geographic.layerVisible", { name: name })}
                          onClick={() => onLayerVisibility(layer.id, !layer.visible)}
                        >
                          {layer.visible ? <VisibleIcon /> : <HiddenIcon />}
                        </Button>
                        <span className="geographic-layer-name">{name}</span>
                        <input
                          className="geographic-layer-opacity"
                          type="range"
                          min="0.1"
                          max="1"
                          step="0.05"
                          value={layer.opacity}
                          disabled={!canUpdate || !layer.visible}
                          aria-label={t("geographic.layerOpacity", { name: name })}
                          onChange={(event) => onLayerOpacity(layer.id, Number(event.currentTarget.value))}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
              {overlays.length || onAddLayer || onImportMunicipalProperty ? (
                <section className="geographic-layers-section">
                  <h3 className="geographic-layers-section-title">{t("geographic.dataLayers")}</h3>
                  {overlays.length ? (
                    <ul className="geographic-layers-group">
                      {[...overlays]
                        .sort((left, right) => right.position - left.position)
                        .map((overlay) => {
                          const status = overlayStatuses[overlay.layerId] ?? "loading";
                          const label = t("geographic.layerVisible", { name: overlay.name });
                          return (
                            <li
                              className={`geographic-layer-row geographic-overlay-row${overlay.visible ? " geographic-layer-enabled" : ""}`}
                              key={overlay.layerId}
                              data-testid={`geographic-overlay-${overlay.layerId}`}
                              data-overlay-status={status}
                            >
                              {municipalFilterLayerIds.has(overlay.layerId) ? (
                                <Button
                                  variant="plain"
                                  size="icon"
                                  type="button"
                                  aria-pressed={municipalOnlyLayerIds.has(overlay.layerId)}
                                  aria-label={t("geographic.municipalOnlyOf", { name: overlay.name })}
                                  title={t("geographic.municipalOnlyOf", { name: overlay.name })}
                                  data-testid={`geographic-overlay-municipal-only-${overlay.layerId}`}
                                  onClick={() =>
                                    onMunicipalOnly(overlay.layerId, !municipalOnlyLayerIds.has(overlay.layerId))
                                  }
                                >
                                  <FilterIcon />
                                </Button>
                              ) : (
                                <span className="geographic-layer-placeholder" />
                              )}
                              <Button
                                variant="plain"
                                size="icon"
                                type="button"
                                disabled={!canChangeOverlays}
                                aria-pressed={overlay.visible}
                                aria-label={label}
                                title={label}
                                data-testid={`geographic-overlay-visible-${overlay.layerId}`}
                                onClick={() => onOverlayVisibility(overlay.layerId, !overlay.visible)}
                              >
                                {overlay.visible ? <VisibleIcon /> : <HiddenIcon />}
                              </Button>
                              <span className="geographic-layer-name" title={overlay.name}>
                                {overlay.name}
                              </span>
                              <span
                                className="geographic-overlay-meta"
                                data-testid={`geographic-overlay-meta-${overlay.layerId}`}
                              >
                                {status === "ready" ? (
                                  t("geographic.overlayFeatureCount", { count: formatNumber(overlay.featureCount) })
                                ) : status === "loading" ? (
                                  <LoadingIndicator label={t("geographic.overlayLoading")} />
                                ) : (
                                  t("geographic.overlayUnavailable")
                                )}
                              </span>
                            </li>
                          );
                        })}
                    </ul>
                  ) : null}
                  {onAddLayer ? (
                    <div className="geographic-layer-add">
                      <Button variant="plain" type="button" data-testid="geographic-add-layer" onClick={onAddLayer}>
                        <AddIcon />
                        {t("geographic.addLayer")}
                      </Button>
                    </div>
                  ) : null}
                  {onImportMunicipalProperty ? (
                    <div className="geographic-layer-add">
                      <Button
                        variant="plain"
                        type="button"
                        data-testid="geographic-import-municipal-property"
                        onClick={onImportMunicipalProperty}
                      >
                        <UploadIcon />
                        {t("geographic.importMunicipalProperty")}
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
      <fieldset className="geographic-zoom-tools">
        <legend className="sr-only">{t("geographic.zoomControls")}</legend>
        <Button
          variant="plain"
          size="icon"
          type="button"
          data-testid="geographic-zoom-in"
          aria-label={t("geographic.zoomIn")}
          title={t("geographic.zoomIn")}
          onClick={() => onZoom(1)}
        >
          +
        </Button>
        <Button
          variant="plain"
          size="icon"
          type="button"
          data-testid="geographic-zoom-out"
          aria-label={t("geographic.zoomOut")}
          title={t("geographic.zoomOut")}
          onClick={() => onZoom(-1)}
        >
          −
        </Button>
        <Button
          variant="plain"
          size="icon"
          type="button"
          data-testid="geographic-fit-drawings"
          aria-label={t("geographic.fitComposition")}
          title={t("geographic.fitComposition")}
          disabled={!canFit}
          onClick={onFit}
        >
          <FitBoundsIcon />
        </Button>
      </fieldset>
    </>
  );
}
