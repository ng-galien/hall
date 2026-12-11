import { isResourceNameRefusal } from "@hall/api-contract";
import type { ErrorRequestHandler } from "express";
import { MulterError } from "multer";
import { ZodError } from "zod";
import { CouncilClientError } from "../clients/councilClient.js";
import { logger } from "../core/logger.js";
import { hallSqlState, PersistenceError, statementTimeout } from "../repositories/errors.js";
import { DomainError } from "../services/errors.js";
import { sendProblem } from "./problemDetails.js";

// @implements-requirement HALL-FR-WSP-390
// @implements-requirement HALL-FR-WSP-420
// @implements-requirement HALL-FR-DIR-150
// @implements-requirement HALL-FR-WSP-440
// @implements-requirement HALL-FR-WSP-450
// @implements-requirement HALL-FR-USR-060
// @implements-requirement HALL-FR-WSP-480
// @implements-requirement HALL-FR-USR-110
const postgresProblems: ReadonlyMap<string, { readonly status: number; readonly code: string }> = new Map([
  ["HV850", { status: 409, code: "mail_draft_changed" }],
  ["HV851", { status: 409, code: "mail_submission_blocks_changes" }],
  ["HV852", { status: 413, code: "mail_attachments_too_large" }],
  ["HV860", { status: 409, code: "todo_changed" }],
  ["HV861", { status: 404, code: "todo_not_found" }],
  ["HV862", { status: 409, code: "todo_state_conflict" }],
  ["HV870", { status: 403, code: "permission_denied" }],
  ["HV871", { status: 404, code: "cemetery_plot_not_found" }],
  ["HV872", { status: 409, code: "cemetery_plot_changed" }],
  ["HV873", { status: 409, code: "cemetery_plot_archived" }],
  ["HV874", { status: 409, code: "cemetery_plot_has_current_concession" }],
  ["HV875", { status: 404, code: "cemetery_concession_not_found" }],
  ["HV876", { status: 409, code: "cemetery_concession_changed" }],
  ["HV877", { status: 409, code: "cemetery_concession_ended" }],
  ["HV878", { status: 409, code: "cemetery_plot_already_conceded" }],
  ["HV879", { status: 409, code: "cemetery_concession_not_renewable" }],
  ["HV880", { status: 404, code: "cemetery_burial_not_found" }],
  ["HV881", { status: 409, code: "cemetery_burial_changed" }],
  ["HV882", { status: 404, code: "cemetery_reclaim_not_found" }],
  ["HV883", { status: 409, code: "cemetery_reclaim_changed" }],
  ["HV884", { status: 409, code: "cemetery_reclaim_closed" }],
  ["HV885", { status: 409, code: "cemetery_reclaim_step_out_of_order" }],
  ["HV886", { status: 409, code: "cemetery_reclaim_conditions_unmet" }],
  ["HV887", { status: 409, code: "cemetery_reclaim_already_open" }],
  ["HV888", { status: 409, code: "cemetery_holder_unavailable" }],
  ["HV889", { status: 404, code: "cemetery_council_decision_not_found" }],
  ["HV890", { status: 409, code: "cemetery_concession_maintained_by_bequest" }],
  ["HV891", { status: 409, code: "cemetery_notoriety_act_required" }],
  ["HV892", { status: 409, code: "cemetery_burial_delay_attestation_required" }],
  ["HV893", { status: 409, code: "cemetery_died_for_france_protected" }],
  ["HV894", { status: 409, code: "cemetery_plan_calibration_changed" }],
  ["HV895", { status: 404, code: "cemetery_document_not_found" }],
  ["HV896", { status: 400, code: "cemetery_document_name_invalid" }],
  ["HV897", { status: 409, code: "cemetery_plot_not_common_ground" }],
  ["HV801", { status: 409, code: "built_in_administrator_protected" }],
  ["HV802", { status: 400, code: "invalid_authorization_grant" }],
  ["HV803", { status: 409, code: "authorization_role_changed" }],
  ["HV804", { status: 409, code: "authorization_role_in_use" }],
  ["HV614", { status: 403, code: "permission_denied" }],
  ["HV615", { status: 403, code: "permission_denied" }],
  ["HV617", { status: 422, code: "councillor_requires_active_member" }],
  ["HV618", { status: 400, code: "invalid_request" }],
  ["HV619", { status: 403, code: "administrator_role_requires_administrator" }],
  ["HV707", { status: 409, code: "personal_workspace_resource_not_associable" }],
  ["HV713", { status: 409, code: "council_business_report_not_deletable" }],
  ["HV714", { status: 409, code: "council_business_folder_not_deletable" }],
  ["HV715", { status: 409, code: "meeting_cited_document_not_deletable" }],
]);

type LoggedError = {
  readonly type: string;
  readonly message: string;
  readonly code?: string;
  readonly stack?: string;
  readonly cause?: LoggedError;
};

// @implements-requirement HALL-TR-DST-050
/** The type, message, code and stack of an error and of its causes, without the detail, query or parameters of a database error. */
export function loggedError(error: unknown, depth = 0): LoggedError {
  if (!(error instanceof Error)) return { type: typeof error, message: String(error) };
  const code = "code" in error && typeof error.code === "string" ? error.code : undefined;
  const cause = depth < 8 && error.cause !== undefined ? loggedError(error.cause, depth + 1) : undefined;
  return {
    type: error.constructor.name || error.name,
    message: error.message,
    ...(code === undefined ? {} : { code }),
    ...(error.stack === undefined ? {} : { stack: error.stack }),
    ...(cause === undefined ? {} : { cause }),
  };
}

// @implements-requirement HALL-TR-DST-040
// @implements-requirement HALL-TR-DST-050
// @implements-requirement HALL-FR-DOC-590
export const errorHandler: ErrorRequestHandler = (error, request, response, _next) => {
  const sqlState = hallSqlState(error);
  if (response.locals) response.locals.sqlState = sqlState;
  if (statementTimeout(error)) {
    sendProblem(request, response, 503, "database_statement_timeout");
    return;
  }
  const postgresProblem = sqlState === null ? undefined : postgresProblems.get(sqlState);
  if (postgresProblem) {
    sendProblem(request, response, postgresProblem.status, postgresProblem.code);
    return;
  }
  if (error instanceof URIError) {
    sendProblem(request, response, 400, "invalid_request");
    return;
  }
  if (error instanceof Error && "type" in error && error.type === "entity.too.large") {
    sendProblem(request, response, 413, "request_too_large");
    return;
  }
  if (error instanceof SyntaxError && "type" in error && error.type === "entity.parse.failed") {
    sendProblem(request, response, 400, "invalid_request");
    return;
  }
  if (error instanceof ZodError) {
    const nameRefusal = error.issues.find((issue) => isResourceNameRefusal(issue.message))?.message;
    sendProblem(request, response, 400, nameRefusal ?? "invalid_request", { errors: error.issues });
    return;
  }
  if (error instanceof DomainError) {
    sendProblem(request, response, error.statusCode, error.code, error.detail ? { detail: error.detail } : {});
    return;
  }
  if (error instanceof CouncilClientError) {
    sendProblem(request, response, error.failure === "invalidResourceLocation" ? 400 : 409, error.failure);
    return;
  }
  if (error instanceof PersistenceError) {
    const code = error.constraint?.startsWith("council_term_")
      ? error.constraint
      : error.constraint === "resource_location_unique" ||
          error.constraint === "resource_folder_target" ||
          error.constraint === "one_resource_title_per_folder" ||
          error.constraint === "one_council_business_title_per_folder"
        ? "workspace_title_conflict"
        : error.code;
    sendProblem(request, response, 409, code);
    return;
  }
  if (error instanceof MulterError) {
    const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    sendProblem(request, response, status, error.code === "LIMIT_FILE_SIZE" ? "upload_too_large" : "invalid_request");
    return;
  }
  logger.error({ requestId: request.requestId, error: loggedError(error) }, "Unhandled HTTP request error");
  sendProblem(request, response, 500, "request_failed");
};
