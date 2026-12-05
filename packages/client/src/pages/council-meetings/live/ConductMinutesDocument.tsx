import type { MinutesSummary } from "@hall/api-contract";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { FileIcon } from "../../../components/icons";
import { DocumentObjectViewer } from "../../../features/documents/DocumentObjectViewer";
import { NativeDocumentFrame } from "../../../features/documents/NativeDocumentFrame";
import { OpenFullscreenButton } from "../../../features/documents/OpenFullscreenButton";
import { useI18n } from "../../../i18n/I18nProvider";
import { minutesContentHref, openMinutes } from "../../../services/minutesApi";

// @implements-requirement HALL-FR-MTG-360 (the minutes settled at the item are read in the item)
/** Minutes settled at a minutes approval item: their PDF in the item, opened full screen in the shared viewer; without
 * a PDF document, the link to the minutes page. */
export function ConductMinutesDocument({ minutesId, documentId }: { minutesId: string; documentId: string | null }) {
  const { t, formatFullDate } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [minutes, setMinutes] = useState<MinutesSummary | null>(null);
  useEffect(() => {
    if (!documentId) return;
    let active = true;
    void openMinutes(minutesId)
      .then((result) => {
        if (active) setMinutes(result.data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [minutesId, documentId]);
  if (!documentId) {
    return (
      <Button asChild variant="plain" className="conduct-document-chip conduct-minutes-link">
        <Link to={`/minutes/${minutesId}`} data-testid="live-minutes-link">
          <FileIcon aria-hidden="true" />
          {t("minutes.open")}
        </Link>
      </Button>
    );
  }
  const title = minutes
    ? minutes.scheduledAt
      ? t("live.minutesReference", { number: String(minutes.meetingNumber), date: formatFullDate(minutes.scheduledAt) })
      : t("live.minutesReferenceUndated", { number: String(minutes.meetingNumber) })
    : t("live.previousMinutes");
  const href = minutesContentHref(minutesId);
  return (
    <section className="conduct-block conduct-minutes-document" data-testid="live-minutes-document">
      <div className="conduct-minutes-heading">
        <h2>{title}</h2>
        <OpenFullscreenButton testId="live-minutes-expand" onOpen={() => setExpanded(true)} />
      </div>
      <div className="document-embed">
        <NativeDocumentFrame url={href} mediaType="application/pdf" title={title} testId="live-minutes-frame" />
      </div>
      {expanded ? (
        <DocumentObjectViewer
          title={title}
          objectUrl={href}
          mediaType="application/pdf"
          onClose={() => setExpanded(false)}
        />
      ) : null}
    </section>
  );
}
