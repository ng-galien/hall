import type {
  ApiActionName,
  CemeteryExpiry,
  CemeteryPlot,
  CemeteryPlotSummary,
  CemeteryReclaim,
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

export async function openCemeteryPlot(id: string): Promise<CemeteryPlotView> {
  const result = await apiSirenRequest<CemeteryPlot>(`/cemetery/plots/${id}?today=${today()}`);
  return { plot: result.data, representation: result.representation };
}

/** The entity of the plot that carries the actions of one concession, deceased person or reclaim. */
export function cemeteryEntity(
  representation: SirenEntity | null,
  rel: "concession" | "burial" | "reclaim",
  id: string,
): SirenEntity | null {
  const entity = representation?.entities?.find(
    (candidate) =>
      "properties" in candidate &&
      candidate.rel.includes(rel) &&
      (candidate.properties as { id?: unknown } | undefined)?.id === id,
  );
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
