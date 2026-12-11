import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import type { TranslationKey } from "../i18n/en";
import { useI18n } from "../i18n/I18nProvider";
import { normalizeForSearch } from "../lib/search";
import type { ApiErrorCode } from "../services/apiClient";
import { ScreenTitle, ScreenTitleCommands, ScreenTitleFacts, ScreenTitleHint } from "../shell/headerTrail";
import { usePhoneLayout } from "../shell/usePhoneLayout";
import { HelpHint } from "./HelpHint";
import { CloseIcon } from "./icons";
import { focusFirstCommand } from "./ui/initial-focus";
import { SearchInput } from "./ui/search-input";

/**
 * Names the screen in the large title of the screen header and lays out what goes with it: the information icon of
 * its explanation right after the title, its description (a fact such as a date or a place) under the title, and the
 * controls of the page. It never repeats the title.
 */
export function PageHeader({
  title,
  description,
  hint,
  children,
  titleAction,
  above,
  describesItem,
}: {
  title: string;
  /** A fact about the screen, such as the date and place of a meeting, written under the title. */
  description?: string;
  /** A sentence that explains the screen, behind the information icon right after the title. */
  hint?: string;
  /** An opened item: its description goes under its large title and its commands on the line of the title. */
  describesItem?: boolean;
  children?: ReactNode;
  titleAction?: ReactNode;
  above?: ReactNode;
}) {
  const controls = titleAction || children;
  return (
    <>
      <ScreenTitle>{title}</ScreenTitle>
      {hint ? (
        <ScreenTitleHint>
          <HelpHint text={hint} testId="page-hint" />
        </ScreenTitleHint>
      ) : null}
      {describesItem && description ? (
        <ScreenTitleFacts>
          <p className="page-header-description">{description}</p>
        </ScreenTitleFacts>
      ) : null}
      {describesItem && controls ? (
        <ScreenTitleCommands>
          {titleAction}
          {children}
        </ScreenTitleCommands>
      ) : null}
      {above || (description && !describesItem) || (controls && !describesItem) ? (
        <div className="page-header">
          {above}
          {description && !describesItem ? <p className="page-header-description">{description}</p> : null}
          {controls && !describesItem ? (
            <div className="page-header-controls">
              {titleAction}
              {children}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function EmptyState({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="empty-state" data-testid={testId}>
      {children}
    </div>
  );
}

/** Substring match over fields using the shared search normalization; an empty query matches. */
export function matchesQuery(query: string, ...fields: (string | null | undefined)[]): boolean {
  const needle = normalizeForSearch(query.trim());
  if (!needle) return true;
  return fields.some((field) => field && normalizeForSearch(field).includes(needle));
}

/** Query of a collection. */
export function useCollectionView() {
  const [query, setQuery] = useState("");
  return { query, setQuery };
}

export function CollectionToolbar({
  query,
  onQueryChange,
  children,
}: {
  query: string;
  onQueryChange(query: string): void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="collection-toolbar">
      <SearchInput
        type="search"
        data-testid="collection-search"
        value={query}
        placeholder={t("common.searchPlaceholder")}
        aria-label={t("common.search")}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
      />
      <div className="collection-toolbar-side">{children}</div>
    </div>
  );
}

export function Modal({
  open,
  title,
  children,
  onClose,
  testId,
  initialFocusRef,
  returnFocusRef,
  size = "default",
  hint,
  footer,
}: {
  open: boolean;
  title: string;
  /** The explanation of the window, behind the information icon after its title. */
  hint?: string;
  children: ReactNode;
  onClose(): void;
  testId?: string;
  initialFocusRef?: { current: HTMLElement | null };
  returnFocusRef?: { current: HTMLElement | null };
  size?: "default" | "wide";
  /** Content kept in view under the scrolling body, such as the refusal of a choice made in a long list. */
  footer?: ReactNode;
}) {
  const phone = usePhoneLayout();
  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => !nextOpen && onClose()}
      side={phone ? "bottom" : "center"}
      size={size}
      title={title}
      titleAddon={hint ? <HelpHint text={hint} /> : null}
      footer={footer}
      testId={testId}
      closeTestId={testId ? `${testId}-close` : undefined}
      bodyTestId={testId ? `${testId}-content` : undefined}
      onCloseAutoFocus={
        returnFocusRef
          ? (event) => {
              event.preventDefault();
              returnFocusRef.current?.focus();
            }
          : undefined
      }
      onOpenAutoFocus={(event) => {
        if (!initialFocusRef) {
          focusFirstCommand(event);
          return;
        }
        event.preventDefault();
        initialFocusRef.current?.focus();
      }}
    >
      {children}
    </Sheet>
  );
}

export const errorTranslationKeys: Record<ApiErrorCode, TranslationKey> = {
  ballot_preview_stale: "error.ballot_preview_stale",
  agenda_item_notes_clear_unconfirmed: "error.agenda_item_notes_clear_unconfirmed",
  ballot_already_confirmed: "error.ballot_already_confirmed",
  ballot_candidate_invalid: "error.ballot_candidate_invalid",
  ballot_preview_not_found: "error.ballot_preview_not_found",
  ballot_preview_required: "error.ballot_preview_required",
  ballot_preview_mismatch: "error.ballot_preview_mismatch",
  ballot_preview_immutable: "error.ballot_preview_immutable",
  ballot_procedure_unsupported: "error.ballot_procedure_unsupported",
  ballot_voter_no_longer_eligible: "error.ballot_voter_no_longer_eligible",
  quorum_membership_required: "error.quorum_membership_required",
  quorum_attendance_incomplete: "error.quorum_attendance_incomplete",
  quorum_not_met: "error.quorum_not_met",
  discussion_quorum_required: "error.discussion_quorum_required",
  membership_record_invalid: "error.membership_record_invalid",
  current_proxy_invalid: "error.current_proxy_invalid",
  meeting_conduct_closed: "error.meeting_conduct_closed",
  conduct_chronology_invalid: "error.conduct_chronology_invalid",
  attendance_movement_unavailable: "error.attendance_movement_unavailable",
  ballot_totals_invalid: "error.ballot_totals_invalid",
  agenda_ballot_required: "error.agenda_ballot_required",
  agenda_inconsistent: "error.agenda_inconsistent",
  agenda_item_not_found: "error.agenda_item_not_found",
  agenda_order_invalid: "error.agenda_order_invalid",
  agenda_sequence_invalid: "error.agenda_sequence_invalid",
  attendance_incomplete: "error.attendance_incomplete",
  authentication_required: "error.authentication_required",
  permission_denied: "error.permission_denied",
  password_change_required: "error.password_change_required",
  password_must_differ: "error.password_must_differ",
  password_link_unusable: "error.password_link_unusable",
  password_link_too_frequent: "error.password_link_too_frequent",
  invalid_current_password: "error.invalid_current_password",
  invalid_credentials: "error.invalid_credentials",
  bootstrap_unavailable: "error.bootstrap_unavailable",
  last_administrator_required: "error.last_administrator_required",
  administrator_role_requires_administrator: "error.administrator_role_requires_administrator",
  built_in_administrator_protected: "error.built_in_administrator_protected",
  invalid_authorization_grant: "error.invalid_authorization_grant",
  authorization_role_changed: "error.authorization_role_changed",
  authorization_role_in_use: "error.authorization_role_in_use",

  councillor_requires_active_member: "error.councillor_requires_active_member",
  personal_workspace_resource_not_associable: "error.personal_workspace_resource_not_associable",
  council_business_report_not_deletable: "error.council_business_report_not_deletable",
  council_business_folder_not_deletable: "error.council_business_folder_not_deletable",
  meeting_cited_document_not_deletable: "error.meeting_cited_document_not_deletable",
  meeting_dossier_unavailable: "error.meeting_dossier_unavailable",
  deliberation_list_unavailable: "error.deliberation_list_unavailable",
  proxy_form_invalid: "error.proxy_form_invalid",
  meeting_attendance_documents_closed: "error.meeting_attendance_documents_closed",
  ballot_already_recorded: "error.ballot_already_recorded",
  ballot_not_found: "error.ballot_not_found",
  ballot_voters_invalid: "error.ballot_voters_invalid",
  conflict: "error.conflict",
  user_email_conflict: "error.user_email_conflict",
  workspace_title_conflict: "error.workspace_title_conflict",
  resource_name_required: "error.resource_name_required",
  resource_name_reserved: "error.resource_name_reserved",
  resource_name_too_long: "error.resource_name_too_long",
  workspace_folder_conflict: "error.workspace_folder_conflict",
  workspace_folder_not_found: "error.workspace_folder_not_found",
  council_decision_not_found: "error.council_decision_not_found",
  council_member_not_found: "error.council_member_not_found",
  council_term_not_configured: "error.council_term_not_configured",
  council_term_capacity_reached: "error.council_term_capacity_reached",
  council_term_capacity_below_active_count: "error.council_term_capacity_below_active_count",
  contact_not_found: "error.contact_not_found",
  contact_archived: "error.contact_archived",
  contact_already_active_council_member: "error.contact_already_active_council_member",
  contact_has_active_council_membership: "error.contact_has_active_council_membership",
  upload_too_large: "error.upload_too_large",
  invalid_request: "error.invalid_request",
  invalid_meeting_transition: "error.invalid_meeting_transition",
  meeting_not_found: "error.meeting_not_found",
  meeting_officers_required: "error.meeting_officers_required",
  minutes_approval_required: "error.minutes_approval_required",
  network_unavailable: "error.network_unavailable",
  official_source_access_denied: "error.official_source_access_denied",
  official_source_invalid_response: "error.official_source_invalid_response",
  official_source_unavailable: "error.official_source_unavailable",
  proxy_invalid: "error.proxy_invalid",
  quorum_not_reached: "error.quorum_not_reached",
  recusal_already_recorded: "error.recusal_already_recorded",
  recusal_recording_closed: "error.recusal_recording_closed",
  recusal_member_not_declared: "error.recusal_member_not_declared",
  recused_member_cannot_participate: "error.recused_member_cannot_participate",
  recusal_member_not_present: "error.recusal_member_not_present",
  recusal_withdrawal_closed: "error.recusal_withdrawal_closed",
  ballot_chair_invalid: "error.ballot_chair_invalid",
  ballot_officers_not_present: "error.ballot_officers_not_present",
  meeting_officer_change_invalid: "error.meeting_officer_change_invalid",
  auxiliary_attendance_invalid: "error.auxiliary_attendance_invalid",
  attendance_outside_membership: "error.attendance_outside_membership",
  agenda_revision_item_moved: "error.agenda_revision_item_moved",
  proxy_consecutive_limit: "error.proxy_consecutive_limit",
  closed_session_invalid: "error.closed_session_invalid",
  proxy_registration_closed: "error.proxy_registration_closed",
  proxy_holder_already_registered: "error.proxy_holder_already_registered",
  proxy_grantor_already_registered: "error.proxy_grantor_already_registered",
  proxy_registration_invalid: "error.proxy_registration_invalid",
  proxy_document_already_registered: "error.proxy_document_already_registered",
  recusal_immutable: "error.recusal_immutable",
  recusal_occurrence_locked: "error.recusal_occurrence_locked",
  request_too_large: "error.request_too_large",
  spreadsheet_too_large: "error.spreadsheet_too_large",
  request_failed: "error.request_failed",
  database_statement_timeout: "error.database_statement_timeout",
  resource_content_unavailable: "error.resource_content_unavailable",
  resource_preview_conversion_failed: "error.resource_preview_conversion_failed",
  resource_preview_unavailable: "error.resource_preview_unavailable",
  resource_not_found: "error.resource_not_found",
  council_business_has_dependencies: "error.council_business_has_dependencies",
  council_business_not_found: "error.council_business_not_found",
  council_committee_not_found: "error.council_committee_not_found",
  committee_membership_not_found: "error.committee_membership_not_found",
  attendance_not_found: "error.attendance_not_found",
  csrf_validation_failed: "error.csrf_validation_failed",
  route_not_found: "error.route_not_found",
  todo_changed: "error.todo_changed",
  todo_not_found: "error.todo_not_found",
  todo_state_conflict: "error.todo_state_conflict",
  cemetery_plot_not_found: "error.cemetery_plot_not_found",
  cemetery_plot_changed: "error.cemetery_plot_changed",
  cemetery_plot_archived: "error.cemetery_plot_archived",
  cemetery_plot_has_current_concession: "error.cemetery_plot_has_current_concession",
  cemetery_concession_not_found: "error.cemetery_concession_not_found",
  cemetery_concession_changed: "error.cemetery_concession_changed",
  cemetery_concession_ended: "error.cemetery_concession_ended",
  cemetery_plot_already_conceded: "error.cemetery_plot_already_conceded",
  cemetery_concession_not_renewable: "error.cemetery_concession_not_renewable",
  cemetery_burial_not_found: "error.cemetery_burial_not_found",
  cemetery_burial_changed: "error.cemetery_burial_changed",
  cemetery_reclaim_not_found: "error.cemetery_reclaim_not_found",
  cemetery_reclaim_changed: "error.cemetery_reclaim_changed",
  cemetery_reclaim_closed: "error.cemetery_reclaim_closed",
  cemetery_reclaim_step_out_of_order: "error.cemetery_reclaim_step_out_of_order",
  cemetery_reclaim_conditions_unmet: "error.cemetery_reclaim_conditions_unmet",
  cemetery_reclaim_already_open: "error.cemetery_reclaim_already_open",
  cemetery_holder_unavailable: "error.cemetery_holder_unavailable",
  cemetery_council_decision_not_found: "error.cemetery_council_decision_not_found",
  cemetery_concession_maintained_by_bequest: "error.cemetery_concession_maintained_by_bequest",
  cemetery_notoriety_act_required: "error.cemetery_notoriety_act_required",
  cemetery_burial_delay_attestation_required: "error.cemetery_burial_delay_attestation_required",
  cemetery_died_for_france_protected: "error.cemetery_died_for_france_protected",
  cemetery_plan_calibration_changed: "error.cemetery_plan_calibration_changed",
  cemetery_document_not_found: "error.cemetery_document_not_found",
  cemetery_document_name_invalid: "error.cemetery_document_name_invalid",
  cemetery_plot_not_common_ground: "error.cemetery_plot_not_common_ground",
  cemetery_survey_invalid: "error.cemetery_survey_invalid",
  mail_draft_changed: "error.mail_draft_changed",
  mail_review_changed: "error.mail_review_changed",
  mail_submission_blocks_changes: "error.mail_submission_blocks_changes",
  mail_attachments_too_large: "error.mail_attachments_too_large",
  too_many_login_attempts: "error.too_many_login_attempts",
};

export function RequestErrorBanner({
  error,
  onDismiss,
  compact = false,
  testId = "request-error-dismiss",
}: {
  error: ApiErrorCode | null;
  onDismiss?(): void;
  compact?: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  return error ? (
    <div
      className={`${compact ? "error-banner error-banner-compact" : "error-banner"}${onDismiss ? " flex items-center gap-2" : ""}`}
      role="alert"
    >
      <span className={onDismiss ? "flex-1" : undefined}>{t(errorTranslationKeys[error])}</span>
      {onDismiss ? (
        <Button
          type="button"
          variant="plain"
          size="icon"
          onClick={onDismiss}
          aria-label={t("common.close")}
          data-testid={testId}
        >
          <CloseIcon />
        </Button>
      ) : null}
    </div>
  ) : null;
}
