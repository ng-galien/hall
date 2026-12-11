import {
  type CalibrateCemeteryPlanInput,
  type CemeteryExpiry,
  type CemeteryPlan,
  type CemeteryPlotRecord,
  type CemeteryPlotSummary,
  type CemeteryReadingFilter,
  type CemeteryReclaim,
  type CemeterySearchResult,
  type CemeterySurvey,
  type CemeterySurveyImportResult,
  cemeteryExpirySchema,
  cemeteryPlanSchema,
  cemeteryPlotRecordSchema,
  cemeteryPlotSummarySchema,
  cemeteryReclaimSchema,
  cemeterySearchResultSchema,
  cemeterySurveyImportResultSchema,
  type GrantCemeteryConcessionInput,
  type OpenAbandonmentReclaimInput,
  type ReclaimCommonGroundInput,
  type RecordCemeteryBurialInput,
  type RecordCemeteryReclaimStepInput,
  type RenewCemeteryConcessionInput,
  type SaveCemeteryPlotInput,
} from "@hall/contracts";
import type { Pool } from "pg";
import { z } from "zod";
import { recordAuditEvent } from "./audit.js";
import type { PostgresRequest } from "./callContext.js";
import { callJson } from "./jsonCall.js";
import { PostgresTransactionManager } from "./transaction.js";

type ConcessionTerms = Omit<RenewCemeteryConcessionInput, "expectedVersion">;
type GrantTerms = Omit<GrantCemeteryConcessionInput, "expectedVersion">;
type CemeteryAuditTarget = "cemetery-plot" | "cemetery-concession" | "cemetery-burial" | "cemetery-reclaim";
export type CemeteryDocumentUpload = Readonly<{ name: string; mediaType: string; content: Buffer }>;
type ReclaimStep = Omit<RecordCemeteryReclaimStepInput, "expectedVersion">;

// @implements-requirement HALL-FR-CEM-010
// @implements-requirement HALL-FR-CEM-030
// @implements-requirement HALL-FR-CEM-080
// @implements-requirement HALL-FR-CEM-090
// @implements-requirement HALL-FR-CEM-110
export class PostgresCemetery {
  private readonly transactions: PostgresTransactionManager;

  constructor(pool: Pool) {
    this.transactions = new PostgresTransactionManager(pool);
  }

  private call<T>(
    request: PostgresRequest,
    action: string,
    sql: string,
    values: readonly unknown[],
    schema: z.ZodType<T>,
  ) {
    return this.transactions.run({ role: request.role, context: { ...request.context, action } }, (client) =>
      callJson(client, { text: sql, values, schema }),
    );
  }

  private plot(
    request: PostgresRequest,
    action: string,
    sql: string,
    values: readonly unknown[],
    target?: Readonly<{ type: CemeteryAuditTarget; id: string }>,
  ) {
    return this.transactions.run({ role: request.role, context: { ...request.context, action } }, async (client) => {
      const plot = await callJson(client, { text: sql, values, schema: cemeteryPlotRecordSchema });
      await recordAuditEvent(client, {
        targetType: target?.type ?? "cemetery-plot",
        targetId: target?.id ?? plot.id,
        outcome: "succeeded",
      });
      return plot;
    });
  }

  listPlots(request: PostgresRequest, filters: CemeteryReadingFilter = {}): Promise<CemeteryPlotSummary[]> {
    return this.call(
      request,
      "cemetery.list-plots",
      "SELECT hall_api.list_cemetery_plots($1::jsonb) AS payload",
      [JSON.stringify(filters)],
      z.array(cemeteryPlotSummarySchema),
    );
  }

  openPlot(
    request: PostgresRequest,
    id: string,
    filters: CemeteryReadingFilter = {},
  ): Promise<CemeteryPlotRecord | null> {
    return this.call(
      request,
      "cemetery.open-plot",
      "SELECT hall_api.open_cemetery_plot($1::uuid, $2::jsonb) AS payload",
      [id, JSON.stringify(filters)],
      cemeteryPlotRecordSchema.nullable(),
    );
  }

  listExpiries(request: PostgresRequest, filters: CemeteryReadingFilter = {}): Promise<CemeteryExpiry[]> {
    return this.call(
      request,
      "cemetery.list-expiries",
      "SELECT hall_api.list_cemetery_expiries($1::jsonb) AS payload",
      [JSON.stringify(filters)],
      z.array(cemeteryExpirySchema),
    );
  }

  listReclaims(request: PostgresRequest): Promise<CemeteryReclaim[]> {
    return this.call(
      request,
      "cemetery.list-reclaims",
      "SELECT hall_api.list_cemetery_reclaims() AS payload",
      [],
      z.array(cemeteryReclaimSchema),
    );
  }

  createPlot(request: PostgresRequest, input: SaveCemeteryPlotInput): Promise<CemeteryPlotRecord> {
    return this.plot(request, "cemetery.create-plot", "SELECT hall_api.create_cemetery_plot($1::jsonb) AS payload", [
      JSON.stringify(input),
    ]);
  }

  updatePlot(
    request: PostgresRequest,
    id: string,
    expectedVersion: number,
    input: SaveCemeteryPlotInput,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.update-plot",
      "SELECT hall_api.update_cemetery_plot($1::uuid, $2::integer, $3::jsonb) AS payload",
      [id, expectedVersion, JSON.stringify(input)],
    );
  }

  archivePlot(request: PostgresRequest, id: string, expectedVersion: number): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.archive-plot",
      "SELECT hall_api.archive_cemetery_plot($1::uuid, $2::integer) AS payload",
      [id, expectedVersion],
    );
  }

  grantConcession(request: PostgresRequest, plotId: string, input: GrantTerms): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.grant-concession",
      "SELECT hall_api.grant_cemetery_concession($1::uuid, $2::jsonb) AS payload",
      [plotId, JSON.stringify(input)],
    );
  }

  updateConcession(
    request: PostgresRequest,
    id: string,
    expectedVersion: number,
    input: GrantTerms,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.update-concession",
      "SELECT hall_api.update_cemetery_concession($1::uuid, $2::integer, $3::jsonb) AS payload",
      [id, expectedVersion, JSON.stringify(input)],
      { type: "cemetery-concession", id: id },
    );
  }

  renewConcession(
    request: PostgresRequest,
    id: string,
    expectedVersion: number,
    input: ConcessionTerms,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.renew-concession",
      "SELECT hall_api.renew_cemetery_concession($1::uuid, $2::integer, $3::jsonb) AS payload",
      [id, expectedVersion, JSON.stringify(input)],
      { type: "cemetery-concession", id: id },
    );
  }

  relinquishConcession(
    request: PostgresRequest,
    id: string,
    expectedVersion: number,
    relinquishedOn: string,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.relinquish-concession",
      "SELECT hall_api.relinquish_cemetery_concession($1::uuid, $2::integer, $3::date) AS payload",
      [id, expectedVersion, relinquishedOn],
      { type: "cemetery-concession", id: id },
    );
  }

  recordBurial(
    request: PostgresRequest,
    plotId: string,
    input: RecordCemeteryBurialInput,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.record-burial",
      "SELECT hall_api.record_cemetery_burial($1::uuid, $2::jsonb) AS payload",
      [plotId, JSON.stringify(input)],
    );
  }

  updateBurial(
    request: PostgresRequest,
    id: string,
    expectedVersion: number,
    input: RecordCemeteryBurialInput,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.update-burial",
      "SELECT hall_api.update_cemetery_burial($1::uuid, $2::integer, $3::jsonb) AS payload",
      [id, expectedVersion, JSON.stringify(input)],
      { type: "cemetery-burial", id: id },
    );
  }

  reclaimAfterExpiry(
    request: PostgresRequest,
    concessionId: string,
    expectedVersion: number,
    orderOn: string,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.reclaim-after-expiry",
      "SELECT hall_api.reclaim_cemetery_concession_after_expiry($1::uuid, $2::integer, $3::date) AS payload",
      [concessionId, expectedVersion, orderOn],
      { type: "cemetery-concession", id: concessionId },
    );
  }

  openAbandonmentReclaim(
    request: PostgresRequest,
    concessionId: string,
    expectedVersion: number,
    input: Omit<OpenAbandonmentReclaimInput, "expectedVersion">,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.open-abandonment-reclaim",
      "SELECT hall_api.open_cemetery_abandonment_reclaim($1::uuid, $2::integer, $3::jsonb) AS payload",
      [concessionId, expectedVersion, JSON.stringify(input)],
      { type: "cemetery-concession", id: concessionId },
    );
  }

  reclaimCommonGround(
    request: PostgresRequest,
    plotId: string,
    expectedVersion: number,
    input: Omit<ReclaimCommonGroundInput, "expectedVersion">,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.reclaim-common-ground",
      "SELECT hall_api.reclaim_cemetery_common_ground($1::uuid, $2::integer, $3::jsonb) AS payload",
      [plotId, expectedVersion, JSON.stringify(input)],
    );
  }

  searchPlots(
    request: PostgresRequest,
    query: string,
    filters: CemeteryReadingFilter = {},
  ): Promise<CemeterySearchResult[]> {
    return this.call(
      request,
      "cemetery.search-plots",
      "SELECT hall_api.search_cemetery_plots($1::text, $2::jsonb) AS payload",
      [query, JSON.stringify(filters)],
      z.array(cemeterySearchResultSchema),
    );
  }

  openPlan(request: PostgresRequest): Promise<CemeteryPlan> {
    return this.call(
      request,
      "cemetery.open-plan",
      "SELECT hall_api.cemetery_plan() AS payload",
      [],
      cemeteryPlanSchema,
    );
  }

  calibratePlan(request: PostgresRequest, input: CalibrateCemeteryPlanInput): Promise<CemeteryPlan> {
    return this.transactions.run(
      { role: request.role, context: { ...request.context, action: "cemetery.calibrate-plan" } },
      async (client) => {
        const plan = await callJson(client, {
          text: "SELECT hall_api.calibrate_cemetery_plan($1::integer, $2::jsonb) AS payload",
          values: [input.expectedVersion, JSON.stringify(input.controlPoints)],
          schema: cemeteryPlanSchema,
        });
        await recordAuditEvent(client, { targetType: "cemetery-plan", targetId: null, outcome: "succeeded" });
        return plan;
      },
    );
  }

  importSurvey(request: PostgresRequest, survey: CemeterySurvey): Promise<CemeterySurveyImportResult> {
    return this.transactions.run(
      { role: request.role, context: { ...request.context, action: "cemetery.import-survey" } },
      async (client) => {
        const result = await callJson(client, {
          text: "SELECT hall_api.import_cemetery_survey($1::jsonb) AS payload",
          values: [JSON.stringify(survey)],
          schema: cemeterySurveyImportResultSchema,
        });
        await recordAuditEvent(client, {
          targetType: "cemetery-plan",
          targetId: null,
          outcome: "succeeded",
          details: result,
        });
        return result;
      },
    );
  }

  attachDocument(
    request: PostgresRequest,
    plotId: string,
    upload: CemeteryDocumentUpload,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.attach-document",
      "SELECT hall_api.attach_cemetery_document($1::uuid, $2::text, $3::text, $4::bytea) AS payload",
      [plotId, upload.name, upload.mediaType, upload.content],
    );
  }

  linkDocument(request: PostgresRequest, plotId: string, resourceId: string): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.link-document",
      "SELECT hall_api.link_cemetery_document($1::uuid, $2::uuid) AS payload",
      [plotId, resourceId],
    );
  }

  detachDocument(request: PostgresRequest, plotId: string, resourceId: string): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.detach-document",
      "SELECT hall_api.detach_cemetery_document($1::uuid, $2::uuid) AS payload",
      [plotId, resourceId],
    );
  }

  recordReclaimStep(
    request: PostgresRequest,
    reclaimId: string,
    expectedVersion: number,
    step: ReclaimStep,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.record-reclaim-step",
      "SELECT hall_api.record_cemetery_reclaim_step($1::uuid, $2::integer, $3::jsonb) AS payload",
      [reclaimId, expectedVersion, JSON.stringify(step)],
      { type: "cemetery-reclaim", id: reclaimId },
    );
  }

  cancelReclaim(
    request: PostgresRequest,
    reclaimId: string,
    expectedVersion: number,
    cancelledOn: string,
    reason: string,
  ): Promise<CemeteryPlotRecord> {
    return this.plot(
      request,
      "cemetery.cancel-reclaim",
      "SELECT hall_api.cancel_cemetery_reclaim($1::uuid, $2::integer, $3::date, $4::text) AS payload",
      [reclaimId, expectedVersion, cancelledOn, reason],
      { type: "cemetery-reclaim", id: reclaimId },
    );
  }
}
