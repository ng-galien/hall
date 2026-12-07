import type { MailMessage, MailSubmission } from "@hall/api-contract";
import { Button } from "../../components/ui/button";
import { useI18n } from "../../i18n/I18nProvider";
import { accountMailCauseKey } from "../users/accountMailCause";
import { mailStatus } from "./mailStatus";

/** Human-readable explanation of a failed or uncertain submission, combining its recorded cause and next step. */
export function MailSubmissionAlert({ submission, testId }: { submission: MailSubmission; testId?: string }) {
  const { t } = useI18n();
  if (submission.verification || (submission.status !== "failed" && submission.status !== "unknown")) return null;
  const cause = submission.errorCode ? t(accountMailCauseKey(submission.errorCode)) : null;
  const guidance = submission.status === "unknown" ? t("mail.unknownHelp") : t("mail.failedHelp");
  return (
    <div className="mail-sending-help" data-tone="danger" role="alert" data-testid={testId}>
      {cause ? <p className="mail-sending-cause">{cause}</p> : null}
      <p>{guidance}</p>
    </div>
  );
}

/**
 * Shared history of submissions for a message, rendered both in the reader (sent/unknown) and in the editor (after a
 * failed attempt) so the user always sees what happened and why.
 * @implements-requirement HALL-FR-EML-060
 */
export function MailSubmissions({
  message,
  loadingSubmissionId,
  onPreview,
}: {
  message: MailMessage;
  loadingSubmissionId: string | null;
  onPreview(submissionId: string): void;
}) {
  const { t, formatDateTime } = useI18n();
  if (message.submissions.length === 0) return null;
  return (
    <section className="mail-sendings" aria-label={t("mail.sendings")} data-testid="mail-sendings">
      <h3 className="mail-sendings-title">{t("mail.sendings")}</h3>
      {message.submissions.map((submission) => {
        const status = mailStatus(t, { ...message, submissions: [submission] });
        const loading = loadingSubmissionId === submission.id;
        return (
          <div key={submission.id} className="mail-sending" data-testid={`mail-submission-${submission.id}`}>
            <p className="mail-sending-line">
              <span className="record-state" data-tone={status.tone}>
                {status.label}
              </span>
              <span>{formatDateTime(submission.startedAt)}</span>
              <Button
                variant="plain"
                disabled={loadingSubmissionId !== null}
                pending={loading}
                pendingLabel={t("mail.preparingPreview")}
                data-testid={`mail-submission-preview-${submission.id}`}
                onClick={() => onPreview(submission.id)}
              >
                {t("mail.preview")}
              </Button>
            </p>
            <MailSubmissionAlert submission={submission} testId={`mail-submission-alert-${submission.id}`} />
            {submission.verification ? (
              <p className="mail-sending-help">
                {t(submission.verification.outcome === "sent" ? "mail.verifiedSent" : "mail.verifiedNotSent")} ·{" "}
                {submission.verification.notes}
              </p>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
