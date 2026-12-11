import type {
  CemeteryControlPoint,
  CemeteryLandmark,
  CemeteryMapFeatureCollection,
  CemeteryPlotSummary,
} from "@hall/api-contract";
import { cemeteryOutlineOnMap, cemeteryPlanTransform } from "@hall/domain";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { HelpHint } from "../../components/HelpHint";
import { ListRow, ListRows } from "../../components/ui/list-row";
import { useI18n } from "../../i18n/I18nProvider";
import { CemeteryGroundMap, type CemeteryGroundPoint } from "./CemeteryGroundMap";
import { CemeteryMap, type CemeteryPlanPoint } from "./CemeteryMap";

function projected(
  plots: readonly CemeteryPlotSummary[],
  controlPoints: readonly CemeteryControlPoint[],
): CemeteryMapFeatureCollection | null {
  const transform = cemeteryPlanTransform(controlPoints);
  if (!transform) return null;
  return {
    type: "FeatureCollection",
    features: plots.flatMap((plot) =>
      plot.outline
        ? [
            {
              type: "Feature" as const,
              id: plot.id,
              geometry: cemeteryOutlineOnMap(plot.outline, transform),
              properties: { reference: plot.reference, handwrittenNumber: plot.handwrittenNumber, status: plot.status },
            },
          ]
        : [],
    ),
  };
}

// @implements-requirement HALL-FR-CEM-160
/** Pairs points of the plan with their place on the aerial view; the plots follow on the aerial view as they are paired. */
export function CemeteryCalibration({
  plots,
  landmarks,
  initial,
  center,
  submitting,
  onSave,
  onCancel,
}: {
  plots: readonly CemeteryPlotSummary[];
  landmarks: readonly CemeteryLandmark[];
  initial: readonly CemeteryControlPoint[];
  center: CemeteryGroundPoint | null;
  submitting: boolean;
  onSave(controlPoints: CemeteryControlPoint[]): void;
  onCancel(): void;
}) {
  const { t } = useI18n();
  const [pairs, setPairs] = useState<CemeteryControlPoint[]>([...initial]);
  const [planPoint, setPlanPoint] = useState<CemeteryPlanPoint | null>(null);
  const [groundPoint, setGroundPoint] = useState<CemeteryGroundPoint | null>(null);
  const transform = useMemo(() => cemeteryPlanTransform(pairs), [pairs]);
  const preview = useMemo(() => projected(plots, pairs), [plots, pairs]);
  const pair = (plan: CemeteryPlanPoint | null, map: CemeteryGroundPoint | null) => {
    if (plan && map) {
      setPairs((current) => [...current, { plan, map }]);
      setPlanPoint(null);
      setGroundPoint(null);
      return;
    }
    setPlanPoint(plan);
    setGroundPoint(map);
  };
  const label = (index: number) => String(index + 1);
  const pending = pairs.length;
  const residuals = pairs.length >= 3 ? transform?.residualsInMetres : undefined;
  return (
    <div className="cemetery-calibration" data-testid="cemetery-calibration">
      <div className="cemetery-calibration-head">
        <strong>{t("cemetery.calibration.title")}</strong>
        <HelpHint text={t("cemetery.calibration.help")} testId="cemetery-calibration-help" />
      </div>
      <div className="cemetery-calibration-maps">
        <CemeteryMap
          plots={plots}
          landmarks={landmarks}
          picking
          markers={[
            ...pairs.map((entry, index) => ({ label: label(index), point: entry.plan })),
            ...(planPoint ? [{ label: label(pending), point: planPoint }] : []),
          ]}
          onPick={(point) => pair(point, groundPoint)}
          testId="cemetery-calibration-plan"
        />
        <CemeteryGroundMap
          center={center}
          features={preview}
          markers={[
            ...pairs.map((entry, index) => ({ label: label(index), point: entry.map })),
            ...(groundPoint ? [{ label: label(pending), point: groundPoint }] : []),
          ]}
          onPick={(point) => pair(planPoint, point)}
          testId="cemetery-calibration-ground"
        />
      </div>
      {pairs.length > 0 ? (
        <ListRows>
          {pairs.map((entry, index) => (
            <ListRow
              key={`${entry.plan.join(",")}:${entry.map.join(",")}`}
              title={t("cemetery.calibration.point", { number: label(index) })}
              detail={
                residuals?.[index] !== undefined
                  ? t("cemetery.calibration.residual", { metres: residuals[index]?.toFixed(1) ?? "" })
                  : undefined
              }
              data-testid={`cemetery-calibration-point-${index + 1}`}
              action={
                <Button
                  type="button"
                  variant="plain"
                  onClick={() => setPairs((current) => current.filter((_, position) => position !== index))}
                  data-testid={`cemetery-calibration-remove-${index + 1}`}
                >
                  {t("cemetery.calibration.remove")}
                </Button>
              }
            />
          ))}
        </ListRows>
      ) : null}
      <div className="dialog-actions">
        <Button variant="secondary" type="button" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="primary"
          type="button"
          disabled={submitting || pairs.length === 1}
          pending={submitting}
          onClick={() => onSave(pairs)}
          data-testid="cemetery-calibration-save"
        >
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}
