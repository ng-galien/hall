import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { FileIcon, FullscreenIcon } from "../../../components/icons";
import { DocumentObjectViewer } from "../../../features/documents/DocumentObjectViewer";
import { NativeDocumentFrame } from "../../../features/documents/NativeDocumentFrame";
import { useI18n } from "../../../i18n/I18nProvider";
import { minutesContentHref } from "../../../services/minutesApi";

// @implements-requirement HALL-FR-MTG-360 (the minutes settled at the item are read in the item)
/** Minutes settled at a minutes approval item: their PDF in the item, opened full screen in the shared viewer; without
 * a PDF document, the link to the minutes page. */
export function ConductMinutesDocument({ minutesId, documentId }: { minutesId: string; documentId: string | null }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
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
  const title = t("live.previousMinutes");
  const href = minutesContentHref(minutesId);
  return (
    <section className="conduct-block conduct-minutes-document" data-testid="live-minutes-document">
      <h2>{title}</h2>
      <div className="document-embed">
        <NativeDocumentFrame url={href} mediaType="application/pdf" title={title} testId="live-minutes-frame" />
        <Button
          variant="secondary"
          size="icon"
          className="document-embed-expand"
          data-testid="live-minutes-expand"
          aria-label={t("common.fullscreen")}
          title={t("common.fullscreen")}
          onClick={() => setExpanded(true)}
        >
          <FullscreenIcon />
        </Button>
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
