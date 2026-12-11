import {
  type CemeteryExpiry,
  type CemeteryMapFeatureCollection,
  type CemeteryPlan,
  type CemeteryPlot,
  type CemeteryPlotRecord,
  type CemeteryPlotSummary,
  type CemeteryReclaim,
  type CemeterySearchResult,
  SIREN_MEDIA_TYPE,
  type SirenAction,
  type SirenEmbeddedEntity,
  type SirenEntity,
  type SirenLink,
} from "@hall/api-contract";
import {
  cemeteryConcessionOperations,
  cemeteryOutlineOnMap,
  cemeteryPlanTransform,
  cemeteryPlotOperations,
  cemeteryReclaimIsOpen,
} from "@hall/domain";
import type { Request } from "express";
import { canExecute } from "../security/authorization.js";
import { action } from "./sirenActionPolicy.js";

const link = (href: string, rel = "self"): SirenLink => ({ rel: [rel], href, type: SIREN_MEDIA_TYPE });
const versioned = (base: SirenAction, version: number): SirenAction => ({
  ...base,
  fields: [{ name: "expectedVersion", type: "hidden", value: version }],
});

const plotHref = (id: string) => `/api/cemetery/plots/${id}`;

function createPlotActions(request: Request): SirenAction[] {
  return canExecute(request, "cemetery.create-plot")
    ? [action("cemetery.create-plot", "POST", "/api/cemetery/plots")]
    : [];
}

// @implements-requirement HALL-FR-CEM-140
export function cemeteryRootRepresentation(request: Request): SirenEntity {
  return {
    class: ["cemetery"],
    properties: {},
    actions: createPlotActions(request),
    links: [
      link("/api/cemetery"),
      link("/api/cemetery/plots", "cemetery-plots"),
      link("/api/cemetery/expiries", "cemetery-expiries"),
      link("/api/cemetery/reclaims", "cemetery-reclaims"),
      link("/api/cemetery/plan", "cemetery-plan"),
      link("/api/cemetery/plan/map-features", "cemetery-map-features"),
      link("/api/cemetery/search", "cemetery-search"),
    ],
  };
}

// @implements-requirement HALL-FR-CEM-150
// @implements-requirement HALL-FR-CEM-160
export function cemeteryPlanRepresentation(request: Request, plan: CemeteryPlan): SirenEntity<CemeteryPlan> {
  const actions: SirenAction[] = [];
  if (canExecute(request, "cemetery.calibrate-plan"))
    actions.push(
      versioned(action("cemetery.calibrate-plan", "PUT", "/api/cemetery/plan/calibration"), plan.calibration.version),
    );
  if (canExecute(request, "cemetery.import-survey"))
    actions.push(action("cemetery.import-survey", "POST", "/api/cemetery/plan/survey"));
  return {
    class: ["cemetery-plan"],
    properties: plan,
    actions,
    links: [link("/api/cemetery/plan"), link("/api/cemetery", "up")],
  };
}

// @implements-requirement HALL-FR-CEM-160
/** The calibrated plots in WGS84 for the Hall maps; nothing before calibration. */
export function cemeteryMapFeatures(
  plan: CemeteryPlan,
  plots: readonly CemeteryPlotSummary[],
): CemeteryMapFeatureCollection {
  const transform = cemeteryPlanTransform(plan.calibration.controlPoints);
  if (!transform) return { type: "FeatureCollection", features: [] };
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

// @implements-requirement HALL-FR-CEM-170
export function cemeterySearchRepresentation(query: string, results: readonly CemeterySearchResult[]): SirenEntity {
  return {
    class: ["cemetery-search-collection"],
    properties: { query, count: results.length },
    entities: results.map((result) => ({
      class: ["cemetery-plot"],
      rel: ["item"],
      properties: result,
      links: [link(plotHref(result.id))],
    })),
    links: [link("/api/cemetery/search"), link("/api/cemetery", "up")],
  };
}

export function cemeteryPlotCollectionRepresentation(
  request: Request,
  plots: readonly CemeteryPlotSummary[],
): SirenEntity {
  return {
    class: ["cemetery-plot-collection"],
    properties: { count: plots.length },
    entities: plots.map((plot) => ({
      class: ["cemetery-plot"],
      rel: ["item"],
      properties: plot,
      links: [link(plotHref(plot.id))],
    })),
    actions: createPlotActions(request),
    links: [link("/api/cemetery/plots"), link("/api/cemetery", "up")],
  };
}

function reclaimEntity(reclaim: CemeteryReclaim, canManage: boolean): SirenEmbeddedEntity {
  const href = `/api/cemetery/reclaims/${reclaim.id}`;
  const actions =
    canManage && cemeteryReclaimIsOpen(reclaim)
      ? [
          versioned(action("cemetery.record-reclaim-step", "POST", `${href}/steps`), reclaim.version),
          versioned(action("cemetery.cancel-reclaim", "POST", `${href}/cancel`), reclaim.version),
        ]
      : [];
  return { class: ["cemetery-reclaim"], rel: ["reclaim"], properties: { id: reclaim.id }, actions, links: [] };
}

// @implements-requirement HALL-FR-CEM-130
// @implements-requirement HALL-FR-CEM-140
export function cemeteryPlotRepresentation(record: CemeteryPlotRecord): SirenEntity<CemeteryPlot> {
  const { canManage, ...properties } = record;
  const href = plotHref(record.id);
  const plotOperations = cemeteryPlotOperations(record);
  const actions: SirenAction[] = [];
  if (canManage) {
    if (plotOperations.update) actions.push(versioned(action("cemetery.update-plot", "PUT", href), record.version));
    if (plotOperations.archive)
      actions.push(versioned(action("cemetery.archive-plot", "POST", `${href}/archive`), record.version));
    if (plotOperations.grantConcession)
      actions.push(action("cemetery.grant-concession", "POST", `${href}/concessions`));
    if (plotOperations.recordBurial) actions.push(action("cemetery.record-burial", "POST", `${href}/burials`));
    if (plotOperations.reclaimCommonGround)
      actions.push(
        versioned(action("cemetery.reclaim-common-ground", "POST", `${href}/common-ground-reclaim`), record.version),
      );
    if (plotOperations.attachDocument) {
      actions.push({ ...action("cemetery.attach-document", "POST", `${href}/documents`), type: "multipart/form-data" });
      actions.push(action("cemetery.link-document", "POST", `${href}/document-links`));
    }
  }
  const concessions: SirenEmbeddedEntity[] = record.concessions.map((concession) => {
    const concessionHref = `/api/cemetery/concessions/${concession.id}`;
    const operations = cemeteryConcessionOperations(concession, record.reclaims);
    const concessionActions: SirenAction[] = [];
    if (canManage) {
      if (operations.update)
        concessionActions.push(
          versioned(action("cemetery.update-concession", "PUT", concessionHref), concession.version),
        );
      if (operations.renew)
        concessionActions.push(
          versioned(action("cemetery.renew-concession", "POST", `${concessionHref}/renew`), concession.version),
        );
      if (operations.relinquish)
        concessionActions.push(
          versioned(
            action("cemetery.relinquish-concession", "POST", `${concessionHref}/relinquish`),
            concession.version,
          ),
        );
      if (operations.reclaimAfterExpiry)
        concessionActions.push(
          versioned(
            action("cemetery.reclaim-after-expiry", "POST", `${concessionHref}/reclaim-after-expiry`),
            concession.version,
          ),
        );
      if (operations.openAbandonmentReclaim)
        concessionActions.push(
          versioned(
            action("cemetery.open-abandonment-reclaim", "POST", `${concessionHref}/abandonment-reclaim`),
            concession.version,
          ),
        );
    }
    return {
      class: ["cemetery-concession"],
      rel: ["concession"],
      properties: { id: concession.id },
      actions: concessionActions,
      links: [],
    };
  });
  const burials: SirenEmbeddedEntity[] = record.burials.map((burial) => ({
    class: ["cemetery-burial"],
    rel: ["burial"],
    properties: { id: burial.id },
    actions: canManage
      ? [versioned(action("cemetery.update-burial", "PUT", `/api/cemetery/burials/${burial.id}`), burial.version)]
      : [],
    links: [],
  }));
  const documents: SirenEmbeddedEntity[] = record.documents.map((document) => ({
    class: ["cemetery-plot-document"],
    rel: ["document"],
    properties: { resourceId: document.resourceId },
    actions: canManage
      ? [action("cemetery.detach-document", "DELETE", `${href}/documents/${document.resourceId}`)]
      : [],
    links: [],
  }));
  return {
    class: ["cemetery-plot"],
    properties,
    entities: [
      ...concessions,
      ...burials,
      ...record.reclaims.map((reclaim) => reclaimEntity(reclaim, canManage)),
      ...documents,
    ],
    actions,
    links: [link(href), link("/api/cemetery/plots", "collection")],
  };
}

// @implements-requirement HALL-FR-CEM-090
export function cemeteryExpiryCollectionRepresentation(expiries: readonly CemeteryExpiry[]): SirenEntity {
  return {
    class: ["cemetery-expiry-collection"],
    properties: { count: expiries.length },
    entities: expiries.map((expiry) => ({
      class: ["cemetery-expiry"],
      rel: ["item"],
      properties: expiry,
      links: [link(plotHref(expiry.plot.id), "cemetery-plot")],
    })),
    links: [link("/api/cemetery/expiries"), link("/api/cemetery", "up")],
  };
}

export function cemeteryReclaimCollectionRepresentation(reclaims: readonly CemeteryReclaim[]): SirenEntity {
  return {
    class: ["cemetery-reclaim-collection"],
    properties: { count: reclaims.length },
    entities: reclaims.map((reclaim) => ({
      class: ["cemetery-reclaim"],
      rel: ["item"],
      properties: reclaim,
      links: reclaim.plot ? [link(plotHref(reclaim.plot.id), "cemetery-plot")] : [],
    })),
    links: [link("/api/cemetery/reclaims"), link("/api/cemetery", "up")],
  };
}
