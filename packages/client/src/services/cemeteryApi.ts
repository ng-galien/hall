import type {
  ApiActionName,
  CemeteryControlPoint,
  CemeteryExpiry,
  CemeteryMapFeatureCollection,
  CemeteryPlan,
  CemeteryPlot,
  CemeteryPlotSummary,
  CemeteryReclaim,
  CemeterySearchResult,
  CemeterySurveyImportResult,
  SirenEntity,
} from "@hall/api-contract";
import { findSirenAction } from "@hall/api-contract";
import { apiSirenRequest, submitSirenAction } from "./apiClient";

export interface CemeteryPlotView {
  plot: CemeteryPlot;
  representation: SirenEntity | null;
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export const loadCemeteryRoot = () => apiSirenRequest<Record<string, never>>("/cemetery");

// @implements-requirement HALL-FR-CEM-140
export const listCemeteryPlots = () =>
  apiSirenRequest<CemeteryPlotSummary[]>(`/cemetery/plots?today=${today()}`).then((result) => result.data);
export const listCemeteryExpiries = () =>
  apiSirenRequest<CemeteryExpiry[]>(`/cemetery/expiries?today=${today()}`).then((result) => result.data);
export const listCemeteryReclaims = () =>
  apiSirenRequest<CemeteryReclaim[]>("/cemetery/reclaims").then((result) => result.data);

export interface CemeteryPlanView {
  plan: CemeteryPlan;
  representation: SirenEntity | null;
}

// @implements-requirement HALL-FR-CEM-150
// @implements-requirement HALL-FR-CEM-160
export async function loadCemeteryPlan(): Promise<CemeteryPlanView> {
  const result = await apiSirenRequest<CemeteryPlan>("/cemetery/plan");
  return { plan: result.data, representation: result.representation };
}

export async function calibrateCemeteryPlan(
  representation: SirenEntity | null,
  controlPoints: readonly CemeteryControlPoint[],
): Promise<CemeteryPlanView> {
  if (!representation) throw new Error("Missing cemetery plan");
  const expectedVersion = findSirenAction(representation, "cemetery.calibrate-plan")?.fields?.find(
    (field) => field.name === "expectedVersion",
  )?.value;
  const result = await submitSirenAction<CemeteryPlan>(representation, "cemetery.calibrate-plan", {
    expectedVersion,
    controlPoints,
  });
  return { plan: result.data, representation: result.representation };
}

/** Sends the survey file as it was read; the server refuses the whole file on any issue. */
export async function importCemeterySurvey(
  representation: SirenEntity | null,
  survey: unknown,
): Promise<CemeterySurveyImportResult> {
  if (!representation) throw new Error("Missing cemetery plan");
  return (await submitSirenAction<CemeterySurveyImportResult>(representation, "cemetery.import-survey", survey)).data;
}

// @implements-requirement HALL-FR-CEM-170
export const searchCemetery = (query: string) =>
  apiSirenRequest<CemeterySearchResult[]>(`/cemetery/search?q=${encodeURIComponent(query)}&today=${today()}`).then(
    (result) => result.data,
  );

// @implements-requirement HALL-FR-CEM-160
export const loadCemeteryMapFeatures = () =>
  apiSirenRequest<CemeteryMapFeatureCollection>("/cemetery/plan/map-features").then((result) => result.data);

// @implements-requirement HALL-FR-CEM-180
export async function attachCemeteryDocument(representation: SirenEntity | null, file: File) {
  const form = new FormData();
  form.append("file", file, file.name);
  return runCemeteryForm(representation, "cemetery.attach-document", form);
}

async function runCemeteryForm(
  entity: SirenEntity | null,
  name: ApiActionName,
  form: FormData,
): Promise<CemeteryPlotView> {
  if (!entity) throw new Error(`Missing Siren entity for ${name}`);
  const result = await submitSirenAction<CemeteryPlot>(entity, name, form);
  return { plot: result.data, representation: result.representation };
}

export async function openCemeteryPlot(id: string): Promise<CemeteryPlotView> {
  const result = await apiSirenRequest<CemeteryPlot>(`/cemetery/plots/${id}?today=${today()}`);
  return { plot: result.data, representation: result.representation };
}

/** The entity of the plot that carries the actions of one concession, deceased person or reclaim. */
export function cemeteryEntity(
  representation: SirenEntity | null,
  rel: "concession" | "burial" | "reclaim" | "document",
  id: string,
): SirenEntity | null {
  const entity = representation?.entities?.find((candidate) => {
    if (!("properties" in candidate) || !candidate.rel.includes(rel)) return false;
    const properties = candidate.properties as { id?: unknown; resourceId?: unknown } | undefined;
    return (properties?.id ?? properties?.resourceId) === id;
  });
  return entity && "properties" in entity ? entity : null;
}

export function cemeteryCan(entity: SirenEntity | null, name: ApiActionName): boolean {
  return entity !== null && findSirenAction(entity, name) !== undefined;
}

/** Submits an action of the plot or of one of its parts, with the version that its hidden field carries. */
export async function runCemeteryAction(
  entity: SirenEntity | null,
  name: ApiActionName,
  input: Record<string, unknown> = {},
): Promise<CemeteryPlotView> {
  if (!entity) throw new Error(`Missing Siren entity for ${name}`);
  const hidden = Object.fromEntries(
    (findSirenAction(entity, name)?.fields ?? [])
      .filter((field) => field.value !== undefined)
      .map((field) => [field.name, field.value]),
  );
  const result = await submitSirenAction<CemeteryPlot>(entity, name, { ...hidden, ...input });
  return { plot: result.data, representation: result.representation };
}

export const cemeteryToday = today;
