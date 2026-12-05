import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { OpenFullscreenIcon } from "../../components/icons";
import { useI18n } from "../../i18n/I18nProvider";

/** Command placed after the name of a document that opens it full screen. */
export function OpenFullscreenButton({
  testId,
  className,
  onOpen,
}: {
  testId: string;
  className?: string;
  onOpen(): void;
}) {
  const { t } = useI18n();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          className={className ? `document-fullscreen-button ${className}` : "document-fullscreen-button"}
          variant="plain"
          size="icon"
          data-testid={testId}
          aria-label={t("workspace.openDocumentFullscreen")}
          onClick={onOpen}
        >
          <OpenFullscreenIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("workspace.openDocumentFullscreen")}</TooltipContent>
    </Tooltip>
  );
}
