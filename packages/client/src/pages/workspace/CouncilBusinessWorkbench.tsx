import { findSirenLink } from "@hall/api-contract";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { copyObjectReference } from "../../components/CopyReferenceButton";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { ColorIcon, EditIcon, PinIcon, PinnedIcon } from "../../components/icons";
import { MarkdownView } from "../../components/MarkdownView";
import { RequestErrorBanner } from "../../components/Ui";
import { ListRow, ListRows } from "../../components/ui/list-row";
import { CouncilBusinessCommittees } from "../../features/council-business/CouncilBusinessCommittees";
import { CouncilBusinessGlyph } from "../../features/council-business/CouncilBusinessGlyph";
import { DocumentaryResourceGlyph } from "../../features/documents/DocumentaryResourceGlyph";
import { usePdfCommands, usePdfPreview } from "../../features/documents/PdfPreviewButton";
import { ResourcePreview } from "../../features/documents/ResourcePreview";
import { useEditorDocumentUpload } from "../../features/documents/useEditorDocumentUpload";
import { useWorkspaceResourceImageUpload } from "../../features/documents/useWorkspaceResourceImageUpload";
import { ResourceChangesControl } from "../../features/resources/ResourceChangesControl";
import { resourceCapabilities } from "../../features/resources/resourceCapabilities";
import type { ResourceSession } from "../../features/resources/useResourceSession";
import { useTextWriting } from "../../features/resources/useTextWriting";
import { ScopedTodosSection } from "../../features/todos/ScopedTodosSection";
import { ReferenceBusinessContext, useReferenceMentionables } from "../../hooks/useReferenceMentionables";
import { useSubmitting } from "../../hooks/useSubmitting";
import { useI18n } from "../../i18n/I18nProvider";
import type { CouncilBusinessView } from "../../models/councilBusiness";
import type { ApiErrorCode } from "../../services/apiClient";
import { usePhoneLayout } from "../../shell/usePhoneLayout";
import { useCouncilBusinessStore } from "../../stores/councilBusinessStore";
import { useCouncilDecisionsStore } from "../../stores/councilDecisionsStore";
import { useWorkspaceCouncilActivityStore } from "../../stores/workspaceCouncilActivityStore";
import { useWorkspaceResourcesStore } from "../../stores/workspaceResourcesStore";
import { AttachmentPicker } from "./AttachmentPicker";
import { BusinessDocumentTree, BusinessFolderCreateButton, useBusinessDocuments } from "./BusinessDocumentTree";
import { CouncilBusinessSubjects } from "./CouncilBusinessSubjects";
import { FolderColorPicker } from "./FolderColorPicker";
import {
  type PhoneDocumentAction,
  PhoneDocumentActions,
  PhoneRenameDialog,
  phoneActionIcons,
  pinIcon,
} from "./PhoneDocumentActions";
import { WorkspaceWorkbenchHeader } from "./WorkspaceWorkbenchHeader";
import type { WorkspaceCreateKind } from "./workspaceCreateKind";
import type { WorkspaceSelection } from "./workspaceItemReference";
import { useWorkspacePrefsStore } from "./workspacePrefs";
import "./CouncilBusinessWorkbench.css";

// @implements-requirement HALL-FR-WSP-370
// @implements-requirement HALL-FR-WSP-480
export function CouncilBusinessWorkbench({
  business,
  reportSession,
  onCreate,
}: {
  business: CouncilBusinessView;
  reportSession: ResourceSession;
  onCreate(kind: WorkspaceCreateKind, title?: string): Promise<WorkspaceSelection>;
}) {
  const mentionables = useReferenceMentionables(business.id);
  const { canUpload: canUploadImage, uploadImage } = useWorkspaceResourceImageUpload();
  const uploadDocument = useEditorDocumentUpload(business.folderPath, business.id);
  const { t, formatDate } = useI18n();
  const phone = usePhoneLayout();
  const [phoneRenaming, setPhoneRenaming] = useState(false);
  const [informationOpen, setInformationOpen] = useState(false);
  const openReportChanges = useRef<(() => void) | null>(null);
  const reportPdf = usePdfPreview({
    markdown: reportSession.content,
    title: `${t("meeting.report")} · ${business.title}`,
    testId: "business-report-pdf-preview",
  });
  const reportPdfCommands = usePdfCommands({
    markdown: reportSession.content,
    title: `${t("meeting.report")} · ${business.title}`,
    testId: "business-report-pdf-preview",
    disabled: !reportSession.resource,
  });
  const { submitting, run } = useSubmitting();
  const preparedSubjects = useCouncilBusinessStore((state) => state.preparedSubjects);
  const subjectResourceKey = preparedSubjects
    .filter((subject) => subject.councilBusinessId === business.id)
    .map((subject) => subject.textResourceId)
    .join("\n");
  const subjectResourceIds = useMemo(
    () => new Set(subjectResourceKey.split("\n").filter(Boolean)),
    [subjectResourceKey],
  );
  const documents = useBusinessDocuments(business, subjectResourceIds);
  const phoneDocuments = [
    ...documents.filed.filter(
      (resource): resource is (typeof business.resources)[number] => resource.kind !== "folder",
    ),
    ...documents.elsewhere,
  ];
  const folderRepresentation = useWorkspaceResourcesStore(
    (state) => state.representations[business.folderResourceId] ?? null,
  );
  const folderCapabilities = resourceCapabilities(folderRepresentation);
  const folderColor = useWorkspaceResourcesStore(
    (state) => state.catalog.find((entry) => entry.id === business.folderResourceId)?.color ?? null,
  );
  const [choosingColor, setChoosingColor] = useState(false);
  const loadCouncilActivity = useWorkspaceCouncilActivityStore((state) => state.load);
  const [actionError, setActionError] = useState<ApiErrorCode | null>(null);
  const [viewedResourceId, setViewedResourceId] = useState<string | null>(null);
  const [documentsState, setDocumentsState] = useState({ businessId: business.id, open: false });
  const documentsOpen = phone || (documentsState.businessId === business.id && documentsState.open);
  const setDocumentsOpen = (open: boolean) => setDocumentsState({ businessId: business.id, open });
  useEffect(() => {
    setDocumentsState((current) =>
      current.businessId === business.id ? current : { businessId: business.id, open: false },
    );
  }, [business.id]);
  const { isPinned, togglePin } = useWorkspacePrefsStore();
  const pinned = isPinned({ kind: "councilBusiness", id: business.id });
  const editable = reportSession.editable;
  const writing = useTextWriting({
    id: reportSession.resource?.id ?? null,
    editable: reportSession.editable,
    content: reportSession.content,
    dirty: reportSession.dirty,
    flush: reportSession.flush,
    save: async () => {
      const saved = await reportSession.save();
      if (saved) await useCouncilBusinessStore.getState().refresh(business.id);
      return saved;
    },
    reload: reportSession.reload,
    opensEmptyForWriting: false,
  });
  const showReportEditor = writing.editing;

  const documentsLoaded = useCouncilBusinessStore((state) => Boolean(state.resourceItemsLoadedById?.[business.id]));
  const documentsError = useCouncilBusinessStore((state) => state.resourceItemsErrorById?.[business.id] ?? null);

  useEffect(() => {
    const store = useCouncilBusinessStore.getState();
    void Promise.all([store.loadPreparedSubjects(business.id), useCouncilDecisionsStore.getState().load()]);
  }, [business.id]);

  const renameBusiness = async (nextTitle: string) => {
    const renamed = await run(async () => {
      setActionError(null);
      const folder = await useWorkspaceResourcesStore.getState().relocate(business.folderResourceId, {
        path: business.folderPath,
        name: nextTitle,
      });
      if (!folder) {
        setActionError(useWorkspaceResourcesStore.getState().error);
        useWorkspaceResourcesStore.setState({ error: null });
        return false;
      }
      return Boolean(await useCouncilBusinessStore.getState().refresh(business.id));
    });
    return Boolean(renamed);
  };

  const saveReport = async () => {
    const saved = await reportSession.save();
    if (saved) await useCouncilBusinessStore.getState().refresh(business.id);
    return saved;
  };

  const createDocument = async (kind: WorkspaceCreateKind, title?: string) => {
    const selection = await onCreate(kind, title);
    if (!selection) return false;
    await useCouncilBusinessStore.getState().loadResources(business.id);
    if (selection.kind === "resource") setViewedResourceId(selection.id);
    return true;
  };

  const reference = {
    name: business.title,
    path: business.folderPath || undefined,
    page: `/app/workspace?${new URLSearchParams({ path: business.folderPath, councilBusiness: business.id })}`,
    href: `/api/council-business/${business.id}`,
  };
  const phoneDate = editable
    ? t("workspace.updatedOn", { date: formatDate(business.updatedAt) })
    : t("workspace.createdOn", { date: formatDate(business.createdAt) });
  const phoneActions: PhoneDocumentAction[] = [
    ...(reportSession.resource
      ? reportPdf.referencesDocuments
        ? [
            {
              id: "pdf-without-documents",
              label: `${t("editor.pdfPreview")} · ${t("editor.pdfWithoutDocuments")}`,
              icon: <phoneActionIcons.pdf />,
              onSelect: () => void reportPdf.openPreview(false),
            },
            {
              id: "pdf-with-documents",
              label: `${t("editor.pdfPreview")} · ${t("editor.pdfWithDocuments")}`,
              icon: <phoneActionIcons.pdf />,
              onSelect: () => void reportPdf.openPreview(true),
            },
          ]
        : [
            {
              id: "pdf",
              label: t("editor.pdfPreview"),
              icon: <phoneActionIcons.pdf />,
              onSelect: () => void reportPdf.openPreview(false),
            },
          ]
      : []),
    {
      id: "pin",
      label: t(pinned ? "workspace.unpinShort" : "workspace.pin"),
      icon: pinIcon(pinned),
      onSelect: () => togglePin({ kind: "councilBusiness", id: business.id }),
    },
    {
      id: "copy-reference",
      label: t("reference.copy"),
      icon: <phoneActionIcons.copy />,
      onSelect: () => void copyObjectReference(reference).catch(() => undefined),
    },
    ...(reportSession.representation && findSirenLink(reportSession.representation, "changes")
      ? [
          {
            id: "changes",
            label: t("resourceChanges.open"),
            icon: <phoneActionIcons.changes />,
            onSelect: () => openReportChanges.current?.(),
          },
        ]
      : []),
    ...(folderCapabilities.relocate
      ? [{ id: "rename", label: t("common.rename"), icon: <EditIcon />, onSelect: () => setPhoneRenaming(true) }]
      : []),
    ...(folderCapabilities.updateMetadata
      ? [
          {
            id: "folder-color",
            label: t("workspace.folderColor"),
            icon: <ColorIcon />,
            onSelect: () => window.setTimeout(() => setChoosingColor(true), 0),
          },
        ]
      : []),
  ];

  return (
    <ReferenceBusinessContext.Provider value={business.id}>
      <div
        className={`workbench workspace-business-workbench${phone ? " phone-business" : ""}`}
        data-testid="council-business-workbench"
        data-editing={phone && showReportEditor ? "true" : undefined}
      >
        {phone ? writing.control : null}
        {phone ? (
          <>
            <PhoneDocumentActions actions={phoneActions} />
            {choosingColor ? (
              <FolderColorPicker
                folderId={business.folderResourceId}
                color={folderColor}
                anchor={<span data-testid="business-folder-color-anchor" />}
                onClose={() => setChoosingColor(false)}
                onError={setActionError}
              />
            ) : null}
            <RequestErrorBanner error={phoneRenaming ? null : (actionError ?? reportSession.actionError)} />
          </>
        ) : (
          <WorkspaceWorkbenchHeader
            icon={<CouncilBusinessGlyph business={business} large color={folderColor} />}
            title={business.title}
            titleLabel={t("meeting.subject")}
            date={
              editable ? { kind: "updated", value: business.updatedAt } : { kind: "created", value: business.createdAt }
            }
            onTitleChange={folderCapabilities.relocate ? renameBusiness : undefined}
            hint={<CouncilBusinessCommittees businessId={business.id} />}
            reference={reference}
            primary={writing.button}
            frequent={[
              {
                id: "pin",
                label: t(pinned ? "workspace.unpinShort" : "workspace.pin"),
                icon: pinned ? <PinnedIcon /> : <PinIcon />,
                testId: "workspace-workbench-pin",
                pressed: pinned,
                onSelect: () => togglePin({ kind: "councilBusiness", id: business.id }),
              },
            ]}
            menu={reportPdfCommands.commands}
            dialogs={reportPdfCommands.view}
            actionError={actionError ?? reportSession.actionError}
          />
        )}

        <section className="workbench-section" data-testid="business-report" aria-label={t("meeting.report")}>
          <div className="grid gap-1.5">
            {reportSession.resource ? (
              showReportEditor ? (
                <div data-testid="business-report-editor">
                  <MarkdownEditor
                    title={`${t("meeting.report")} : ${business.title}`}
                    markdown={reportSession.content}
                    onChange={reportSession.setContent}
                    mentionables={mentionables}
                    searchContext={business.folderPath}
                    onUploadImage={
                      canUploadImage
                        ? (file) => uploadImage(file, { kind: "textResourceContent", id: business.reportResourceId })
                        : undefined
                    }
                    onUploadDocument={uploadDocument}
                    phoneWriting
                  />
                </div>
              ) : (
                <div data-testid="business-report-readonly">
                  {reportSession.content ? (
                    <MarkdownView markdown={reportSession.content} />
                  ) : (
                    <p className="workspace-list-empty">{t("meeting.itemReportEmpty")}</p>
                  )}
                </div>
              )
            ) : reportSession.detailsFailed ? (
              <div className="business-report-load-failure" data-testid="business-report-load-error">
                <RequestErrorBanner error={reportSession.actionError ?? "request_failed"} />
                <Button
                  variant="secondary"
                  onClick={() => void reportSession.reload()}
                  data-testid="business-report-retry"
                >
                  {t("common.retry")}
                </Button>
              </div>
            ) : (
              <LoadingIndicator
                size="zone"
                className="business-report-loading"
                label={t("common.loading")}
                data-testid="business-report-loading"
              />
            )}
          </div>
          {showReportEditor && (!reportSession.autosaveEnabled || reportSession.actionError) ? (
            <div className="workbench-actions">
              <span className="composer-editor-spacer" />
              <Button
                data-testid="business-report-save"
                variant="primary"
                disabled={submitting || reportSession.submitting || !reportSession.dirty || !reportSession.editable}
                onClick={() => void run(saveReport)}
                pending={submitting || reportSession.submitting}
              >
                {t("common.save")}
              </Button>
            </div>
          ) : null}
        </section>
        <CouncilBusinessSubjects businessId={business.id} />
        <ScopedTodosSection
          title={t("todos.businessSectionTitle")}
          testId="business-todos"
          councilBusinessId={business.id}
          className="business-content-section"
        />
        <CollapsibleSection
          className="business-content-section"
          testId="business-category-documents"
          title={t("workspace.documentCategory")}
          count={documentsLoaded && documents.loaded ? documents.count : undefined}
          open={documentsOpen}
          onOpenChange={setDocumentsOpen}
          actions={
            <>
              {phone ? null : (
                <BusinessFolderCreateButton
                  root={documents.root}
                  onCreated={() => void useCouncilBusinessStore.getState().loadResources(business.id)}
                />
              )}
              <AttachmentPicker
                business={business}
                disabled={submitting}
                onCreate={createDocument}
                onAttached={() => void loadCouncilActivity()}
                onError={setActionError}
              />
            </>
          }
        >
          {!documentsOpen ? null : documentsError ? (
            <div data-testid="business-documents-load-error">
              <RequestErrorBanner error={documentsError} />
              <Button
                data-testid="business-documents-retry"
                onClick={() => void useCouncilBusinessStore.getState().loadResources(business.id)}
              >
                {t("common.retry")}
              </Button>
            </div>
          ) : !documentsLoaded ? (
            <LoadingIndicator size="zone" label={t("common.loading")} />
          ) : phone ? (
            phoneDocuments.length ? (
              <ListRows className="business-phone-list" data-testid="business-phone-documents">
                {phoneDocuments.map((resource) => (
                  <ListRow
                    key={resource.id}
                    to={`/workspace?${new URLSearchParams({ path: resource.path, resource: resource.id, fromBusiness: business.id })}`}
                    openTestId={`business-phone-document-${resource.id}`}
                    head={<DocumentaryResourceGlyph resource={resource} />}
                    title={resource.name}
                  />
                ))}
              </ListRows>
            ) : (
              <p className="workspace-list-empty" data-testid="business-documents-empty">
                {t("workspace.businessDocumentsEmpty")}
              </p>
            )
          ) : (
            <BusinessDocumentTree
              business={business}
              documents={documents}
              onOpen={setViewedResourceId}
              onChanged={async () => {
                await useCouncilBusinessStore.getState().loadResources(business.id);
              }}
            />
          )}
        </CollapsibleSection>

        {phone ? (
          <>
            <CollapsibleSection
              className="phone-document-information"
              testId="phone-document-information"
              title={t("workspace.information")}
              open={informationOpen}
              onOpenChange={setInformationOpen}
            >
              {informationOpen ? (
                <div className="phone-document-information-body">
                  <p>{phoneDate}</p>
                  <CouncilBusinessCommittees businessId={business.id} />
                </div>
              ) : null}
            </CollapsibleSection>
            {reportSession.resource ? (
              <ResourceChangesControl
                openRef={openReportChanges}
                resourceId={reportSession.resource.id}
                representation={reportSession.representation}
                onInvalidated={() => {
                  if (!reportSession.dirty && !reportSession.submitting) void reportSession.reload();
                }}
              />
            ) : null}
            {reportPdf.view}
            <PhoneRenameDialog
              open={phoneRenaming}
              name={business.title}
              error={actionError}
              onClose={() => {
                setPhoneRenaming(false);
                setActionError(null);
              }}
              onRename={renameBusiness}
            />
          </>
        ) : null}

        {viewedResourceId ? (
          <ResourcePreview
            resourceId={viewedResourceId}
            onClose={() => {
              setViewedResourceId(null);
              void useCouncilBusinessStore.getState().loadPreparedSubjects(business.id);
            }}
          />
        ) : null}
      </div>
    </ReferenceBusinessContext.Provider>
  );
}
