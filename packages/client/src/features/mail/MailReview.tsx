import { findSirenAction, findSirenLink, type MailMessage, type MailPreview } from "@hall/api-contract";
import { useState } from "react";
import { FileIcon, PdfIcon } from "../../components/icons";
import { Modal, RequestErrorBanner } from "../../components/Ui";
import { Button } from "../../components/ui/button";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorCode, type SirenApiResult, submitSirenAction } from "../../services/apiClient";

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

function formatRecipient(entry: MailPreview["recipients"][number]) {
  if (entry.name && entry.address && entry.name.toLowerCase() !== entry.address.toLowerCase()) {
    return `${entry.name} <${entry.address}>`;
  }
  return entry.address || entry.name;
}

/**
 * The review of a message before sending, or of a past sending: sender, recipients line by line, the message as it
 * leaves, its attachments and its anomalies; the confirmation sends it when the server offers it.
 * @implements-requirement HALL-FR-EML-020
 */
export function MailReview({
  review,
  onClose,
  onSent,
}: {
  review: SirenApiResult<MailPreview>;
  onClose(): void;
  onSent?: (result: SirenApiResult<MailMessage>) => void;
}) {
  const { t } = useI18n();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const errorCode = error ? apiErrorCode(error) : null;
  const staleReview = errorCode === "mail_review_changed" || errorCode === "mail_submission_blocks_changes";
  const historical = review.representation?.class?.includes("mail-submission-preview") ?? false;
  const canSend = Boolean(onSent && review.representation && findSirenAction(review.representation, "mail.send"));
  const recipientKinds = (["to", "cc", "bcc"] as const)
    .map((kind) => ({
      kind,
      entries: review.data.recipients.filter((entry) => entry.kind === kind),
    }))
    .filter(({ kind, entries }) => kind === "to" || entries.length > 0);
  const showReplyTo = Boolean(review.data.replyToAddress && review.data.replyToAddress !== review.data.senderAddress);

  const footer = canSend ? (
    <div className="dialog-actions">
      <Button variant="secondary" disabled={busy} onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button
        data-testid="mail-send-confirm"
        disabled={busy || staleReview}
        pending={busy}
        pendingLabel={t("mail.submitting")}
        onClick={() => {
          setBusy(true);
          setError(null);
          void submitSirenAction<MailMessage>(review.representation!, "mail.send", {
            expectedRevision: review.data.revision,
            fingerprint: review.data.fingerprint,
            requestKey,
          })
            .then((result) => onSent?.(result))
            .catch(setError)
            .finally(() => setBusy(false));
        }}
      >
        {t("mail.send")}
      </Button>
    </div>
  ) : historical ? undefined : (
    <div className="mail-review-footer-blocked">
      <p className="mail-review-unavailable">{t("mail.sendUnavailable")}</p>
      <Button variant="secondary" onClick={onClose}>
        {t("common.close")}
      </Button>
    </div>
  );

  return (
    <Modal
      open
      size="wide"
      testId="mail-review-dialog"
      title={t(historical ? "mail.preview" : "mail.reviewTitle")}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={footer}
    >
      <div className="mail-review-content">
        <RequestErrorBanner error={error ? apiErrorCode(error) : null} onDismiss={() => setError(null)} />
        {review.data.issues.length > 0 ? (
          <div className="mail-review-issues" role="alert" data-testid="mail-review-issues">
            {review.data.issues.map((issue) => (
              <p key={`${issue.code}-${issue.recipientIndex ?? "message"}`} className="mail-review-issue">
                {t(`mail.issue.${issue.code}`)}
              </p>
            ))}
          </div>
        ) : null}
        <div className="mail-review-header">
          <p className="mail-review-subject">{review.data.subject || t("mail.noSubject")}</p>
          <dl className="mail-review-meta">
            <div className="mail-review-meta-row">
              <dt>{t("mail.from")}</dt>
              <dd>{review.data.senderAddress || "—"}</dd>
            </div>
            {showReplyTo ? (
              <div className="mail-review-meta-row">
                <dt>{t("mail.replyTo")}</dt>
                <dd>{review.data.replyToAddress}</dd>
              </div>
            ) : null}
            {recipientKinds.map(({ kind, entries }) => (
              <div key={kind} className="mail-review-meta-row">
                <dt>{t(`mail.${kind}`)}</dt>
                <dd>
                  {entries.length > 0 ? (
                    entries.map(formatRecipient).join(", ")
                  ) : (
                    <span className="mail-review-empty">{t("mail.noRecipients")}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <iframe
          title={t("mail.preview")}
          data-testid="mail-preview-body"
          sandbox=""
          srcDoc={review.data.html}
          className="mail-review-body"
        />
        {review.data.attachments.length > 0 ? (
          <div className="mail-review-attachments-section">
            <p className="mail-review-attachments-title">{t("mail.attachmentsTitle")}</p>
            <ul className="mail-attachments mail-review-attachments">
              {review.data.attachments.map((file) => {
                const entity = review.representation?.entities?.find(
                  (entry) => "properties" in entry && entry.properties?.id === file.id,
                );
                const href = entity && "properties" in entity ? findSirenLink(entity, "content")?.href : undefined;
                const Glyph = file.mediaType === "application/pdf" ? PdfIcon : FileIcon;
                return (
                  <li key={file.id} className="mail-attachment mail-review-attachment">
                    <Glyph aria-hidden="true" />
                    {href ? (
                      <a
                        className="mail-attachment-name"
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        data-testid={`mail-review-attachment-${file.id}`}
                      >
                        {file.fileName}
                      </a>
                    ) : (
                      <span className="mail-attachment-name">{file.fileName}</span>
                    )}
                    <span className="mail-attachment-size">{formatFileSize(file.byteSize)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
