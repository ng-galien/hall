import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { CopyReferenceButton, copyObjectReference } from "../../components/CopyReferenceButton";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { ArrowDownIcon, CalendarIcon, PdfIcon, ShareIcon } from "../../components/icons";
import { MarkdownView } from "../../components/MarkdownView";
import { ShareButton } from "../../components/ShareButton";
import { Modal, PageHeader, RequestErrorBanner } from "../../components/Ui";
import { Button } from "../../components/ui/button";
import { SectionHeader } from "../../components/ui/section-header";
import { DocumentViewerDialog } from "../../features/documents/DocumentViewerDialog";
import { NativeDocumentFrame } from "../../features/documents/NativeDocumentFrame";
import { useI18n } from "../../i18n/I18nProvider";
import { apiFile, downloadFile, shareOrDownload } from "../../services/fileSharing";
import { ScreenTitle, ScreenTitleCommands } from "../../shell/headerTrail";
import { usePhoneLayout } from "../../shell/usePhoneLayout";
import { type PhoneDocumentAction, PhoneDocumentActions, phoneActionIcons } from "../workspace/PhoneDocumentActions";
import { useCouncilDecisionDraft } from "./useCouncilDecisionDraft";
import "../../features/documents/DocumentViewer.css";
import { HelpHint } from "../../components/HelpHint";
import { Disclosure } from "../../components/ui/disclosure";

export function CouncilDecisionDetailPage() {
  const { decisionId = "" } = useParams();
  return <CouncilDecisionDetail key={decisionId} id={decisionId} />;
}

function CouncilDecisionDetail({ id }: { id: string }) {
  const { t, formatDateTime } = useI18n();
  const draft = useCouncilDecisionDraft(id);
  const [confirming, setConfirming] = useState(false);
  const { decision } = draft;
  const preparationMarkers = decision?.state === "draft" && hasPreparationMarkers(draft.content);
  const phone = usePhoneLayout();
  const navigate = useNavigate();
  const reference = {
    name: [decision?.number, decision?.title].filter(Boolean).join(" · "),
    page: `/app/council-decisions/${id}`,
    href: `/api/council-decisions/${id}`,
  };
  const decisionFile = () => apiFile(draft.downloadHref!, `${decision?.title}.pdf`);
  const phoneActions: PhoneDocumentAction[] = decision
    ? [
        ...(draft.canView
          ? [
              {
                id: "decision-view",
                label: t(decision.state === "frozen" ? "decisionDocument.view" : "minutes.preview"),
                icon: <PdfIcon />,
                onSelect: () => void draft.view(),
              },
            ]
          : []),
        ...(draft.downloadHref
          ? [
              {
                id: "decision-share",
                label: t("common.share"),
                icon: <ShareIcon />,
                onSelect: () => void decisionFile().then(shareOrDownload),
              },
              {
                id: "decision-download",
                label: t("common.download"),
                icon: <ArrowDownIcon />,
                onSelect: () => void decisionFile().then(downloadFile),
              },
            ]
          : []),
        {
          id: "decision-source-meeting",
          label: formatDateTime(decision.facts.meeting.startedAt),
          icon: <CalendarIcon />,
          onSelect: () => navigate(`/meetings/${decision.councilMeetingId}`),
        },
        {
          id: "copy-reference",
          label: t("reference.copy"),
          icon: <phoneActionIcons.copy />,
          onSelect: () => void copyObjectReference(reference).catch(() => undefined),
        },
      ]
    : [];
  return (
    <div className="page" data-testid="decision-detail">
      {phone && decision ? (
        <>
          <ScreenTitle>
            {decision.number
              ? t("decisions.numberLabel", { number: unbreakableNumber(decision.number) })
              : decision.title}
          </ScreenTitle>
          <PhoneDocumentActions actions={phoneActions} />
        </>
      ) : null}
      <PageHeader
        title={decision?.title ?? t("decisions.title")}
        description={decision?.number ? t("decisions.numberLabel", { number: decision.number }) : ""}
      />
      {decision && !phone ? (
        <ScreenTitleCommands>
          <CopyReferenceButton reference={reference} />
        </ScreenTitleCommands>
      ) : null}
      <div className="page-content admin-detail-page">
        <RequestErrorBanner error={draft.error} />
        {draft.loading ? (
          <LoadingIndicator size="zone" label={t("common.loading")} />
        ) : !decision ? (
          <Button data-testid="decision-load-retry" variant="secondary" onClick={() => void draft.load()}>
            {t("common.retry")}
          </Button>
        ) : null}
        {decision ? (
          <>
            {phone ? (
              <div className="decision-phone-heading">
                <h2>{decision.title}</h2>
                {decision.number ? <p>{t("decisions.numberLabel", { number: decision.number })}</p> : null}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              {phone ? null : (
                <Link
                  className="record-context-link"
                  to={`/meetings/${decision.councilMeetingId}`}
                  data-testid="decision-source-meeting"
                >
                  <CalendarIcon aria-hidden="true" />
                  {formatDateTime(decision.facts.meeting.startedAt)}
                </Link>
              )}
              <p className="meeting-state">
                <span
                  className="list-row-status"
                  data-tone={decision.facts.ballot.result === "approve" ? "success" : "danger"}
                >
                  {t(decision.facts.ballot.result === "approve" ? "status.adopted" : "status.rejected")}
                </span>
                <span className="list-row-status" data-tone="neutral" data-testid="decision-document-state">
                  {t(decision.state === "draft" ? "decisionDocument.draft" : "decisionDocument.frozen")}
                </span>
              </p>
            </div>
            <Disclosure
              title={t("decisionDocument.submitted")}
              testId="decision-submitted-text"
              toggleTestId="decision-submitted-toggle"
              contentTestId="decision-submitted-content"
            >
              <MarkdownView markdown={decision.facts.proposal.submittedText} />
            </Disclosure>
            <section
              className="admin-detail-surface admin-record decision-writing"
              aria-labelledby="decision-writing-title"
            >
              <SectionHeader
                titleId="decision-writing-title"
                title={t("decisionDocument.writing")}
                hint={<HelpHint text={t("decisionDocument.fidelity")} />}
                hidden={phone && !draft.canEdit}
                commands={
                  <>
                    <span
                      className="record-state"
                      data-save={draft.saving ? "saving" : draft.dirty ? "dirty" : "saved"}
                      role="status"
                      data-testid="decision-save-status"
                    >
                      {draft.saving
                        ? t("common.saving")
                        : draft.dirty
                          ? t("workspace.saveDirty")
                          : t("workspace.saved")}
                    </span>
                  </>
                }
              />
              {preparationMarkers ? (
                <p className="text-sm text-muted" role="status" data-testid="decision-preparation-warning">
                  {t("decisionDocument.preparationNotice")}
                </p>
              ) : null}
              {draft.canEdit ? (
                <MarkdownEditor
                  testId="decision-writing"
                  markdown={draft.content}
                  onChange={draft.edit}
                  onBlur={() => void draft.flush()}
                  readOnly={draft.freezing}
                />
              ) : (
                <MarkdownView markdown={draft.content} />
              )}
              {draft.error && draft.dirty ? (
                <Button variant="secondary" data-testid="decision-save-retry" onClick={() => void draft.flush()}>
                  {t("common.retry")}
                </Button>
              ) : null}
            </section>
            <div className="flex flex-wrap items-center gap-3">
              {draft.canView && !phone ? (
                <Button
                  variant="secondary"
                  data-testid="decision-view"
                  disabled={draft.freezing}
                  onClick={() => void draft.view()}
                >
                  <PdfIcon />
                  {t(decision.state === "frozen" ? "decisionDocument.view" : "minutes.preview")}
                </Button>
              ) : null}
              {draft.downloadHref && !phone ? (
                <ShareButton
                  testId="decision-share"
                  file={() => apiFile(draft.downloadHref!, `${decision.title}.pdf`)}
                />
              ) : null}
              {draft.downloadHref && !phone ? (
                <Button asChild variant="secondary">
                  <a href={draft.downloadHref} download data-testid="decision-download">
                    <ArrowDownIcon />
                    {t("common.download")}
                  </a>
                </Button>
              ) : null}
              {draft.canFreeze ? (
                <Button
                  data-testid="decision-freeze"
                  disabled={draft.freezing || draft.saving}
                  onClick={() => setConfirming(true)}
                >
                  {t("decisionDocument.freeze")}
                </Button>
              ) : null}
              {decision.frozenAt ? <span>{formatDateTime(decision.frozenAt)}</span> : null}
            </div>
            <p className="text-sm text-muted">{t("decisionDocument.formalities")}</p>
            <Modal
              open={confirming}
              title={t("decisionDocument.freeze")}
              testId="decision-freeze-dialog"
              onClose={() => {
                if (!draft.freezing) setConfirming(false);
              }}
            >
              <p>{t("decisionDocument.freezeConfirmation")}</p>
              {preparationMarkers ? (
                <p className="text-sm text-muted" data-testid="decision-freeze-preparation-warning">
                  {t("decisionDocument.preparationNotice")}
                </p>
              ) : null}
              <Button
                data-testid="decision-freeze-confirm"
                disabled={draft.freezing}
                pending={draft.freezing}
                pendingLabel={t("decisionDocument.freeze")}
                onClick={() =>
                  void draft.freeze().then((ok) => {
                    if (ok) setConfirming(false);
                  })
                }
              >
                {t("decisionDocument.freeze")}
              </Button>
            </Modal>
            {draft.documentUrl ? (
              <DocumentViewerDialog
                testId="decision-document-dialog"
                titleId="decision-document-dialog-title"
                title={[decision.number, decision.title].filter(Boolean).join(" · ")}
                description={t(decision.state === "frozen" ? "decisionDocument.frozen" : "decisionDocument.draft")}
                closeTestId="decision-document-close"
                onClose={draft.closeDocument}
              >
                <NativeDocumentFrame
                  url={draft.documentUrl}
                  mediaType="application/pdf"
                  title={[decision.number, decision.title].filter(Boolean).join(" · ")}
                  testId="decision-document-frame"
                />
              </DocumentViewerDialog>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** A word joiner after each hyphen keeps a decision number on one line: the title wraps between words only. */
function unbreakableNumber(number: string) {
  return number.replaceAll("-", "-\u2060");
}

/** Detects preparation task checkboxes or proposal phrasing still left in a deliberation draft. */
export function hasPreparationMarkers(markdown: string): boolean {
  return /^\s*[-*+]\s+\[[ xX]\]/m.test(markdown) || /\bil est propos[ée] au conseil municipal\b/i.test(markdown);
}
