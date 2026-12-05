// biome-ignore-all lint/a11y/noNoninteractiveTabindex: The scrollable roll-call region must be focusable for keyboard scrolling.
import type { ProxyLimitException } from "@hall/api-contract";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HelpHint } from "../../../components/HelpHint";
import {
  CheckCircleIcon,
  FileIcon,
  GavelIcon,
  MoreIcon,
  SignIcon,
  UploadIcon,
  WarningIcon,
} from "../../../components/icons";
import { ResourceSearchField } from "../../../components/search/ResourceSearchField";
import { Modal, RequestErrorBanner } from "../../../components/Ui";
import { MeetingAttendingPersons } from "../../../features/council-meetings/MeetingAttendingPersons";
import { MeetingEntryBlockers } from "../../../features/council-meetings/MeetingEntryBlockers";
import { MeetingReconvocationForm } from "../../../features/council-meetings/MeetingReconvocationForm";
import { type ProxyDocument, uploadProxyDocument } from "../../../features/council-meetings/proxyDocumentUpload";
import { withRegisteredProxies } from "../../../features/council-meetings/proxyRegistrationRollCall";
import { quorumFailureAwaitingReconvocation } from "../../../features/council-meetings/reconvocationPolicy";
import {
  clearRollCallDraft,
  loadRollCallDraft,
  mergeRollCallDraftAttendance,
  saveRollCallDraft,
} from "../../../features/council-meetings/rollCallDraft";
import type { useCouncilMeeting } from "../../../hooks/useCouncilMeeting";
import { useSubmitting } from "../../../hooks/useSubmitting";
import { useI18n } from "../../../i18n/I18nProvider";
import type { CouncilMemberView } from "../../../models/directory";
import type { LiveMeetingMemberAttendance as Attendance, LiveMeetingPresentation } from "../../../models/liveMeeting";
import { type ApiErrorCode, apiErrorCode } from "../../../services/apiClient";
import { openDocumentaryResource } from "../../../services/resourcesApi";
import { meetingOpeningBlock } from "../meetingOpeningPolicy";

const directStatuses = ["present", "excused", "absent"] as const;

export function memberInitials(member: CouncilMemberView): string {
  return `${member.contact.firstName.slice(0, 1)}${member.contact.lastName.slice(0, 1)}`;
}

// @implements-requirement HALL-FR-ATT-160 (the exception declared for each written proxy at the roll call)
// @implements-requirement HALL-FR-ATT-190 (the proxies registered before the meeting are applied at the opening roll call)
export function RollCallView({
  aggregate,
  members,
  mode,
  meetingActions,
  onDone,
}: {
  aggregate: LiveMeetingPresentation;
  members: CouncilMemberView[];
  mode: "opening" | "adjust";
  meetingActions: ReturnType<typeof useCouncilMeeting>;
  onDone(): void;
}) {
  const { t, formatNumber } = useI18n();
  const { submitting, run } = useSubmitting();
  const [proxyDocuments, setProxyDocuments] = useState<ProxyDocument[]>([]);
  const [knownDocumentNames, setKnownDocumentNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [uploadError, setUploadError] = useState<ApiErrorCode | null>(null);
  const [proxyMemberId, setProxyMemberId] = useState<string | null>(null);
  const conduct = meetingActions.workspace?.conduct;
  const activeMemberIds = useMemo(() => new Set(members.map((member) => member.id)), [members]);
  const savedDraft = useMemo(
    () => (mode === "opening" ? loadRollCallDraft(aggregate.meeting.id) : null),
    [mode, aggregate.meeting.id],
  );
  const [proxyExceptions, setProxyExceptions] = useState<ReadonlyMap<string, ProxyLimitException>>(() => {
    const map = new Map((conduct?.proxyExceptions ?? []).map((entry) => [entry.proxyDocumentId, entry.basis]));
    for (const [docId, basis] of savedDraft?.proxyExceptions ?? []) map.set(docId, basis);
    return map;
  });
  const persistedExceptions = JSON.stringify(conduct?.proxyExceptions ?? []);
  useEffect(() => {
    const entries: { proxyDocumentId: string; basis: ProxyLimitException }[] = JSON.parse(persistedExceptions);
    setProxyExceptions((current) => {
      const next = new Map(mode === "opening" ? current : []);
      for (const entry of entries) next.set(entry.proxyDocumentId, entry.basis);
      return next;
    });
  }, [persistedExceptions, mode]);
  const proxyException = (documentId: string | null) => (documentId ? (proxyExceptions.get(documentId) ?? null) : null);
  const openingObservation = conduct?.quorumObservations
    .filter((observation) => observation.agendaItemId === null)
    .at(-1);
  const failedObservation = quorumFailureAwaitingReconvocation(conduct);
  const [draftOfficers, setDraftOfficers] = useState({
    chairMemberId: savedDraft?.officers.chairMemberId ?? aggregate.meeting.chairMemberId,
    secretaryMemberId: savedDraft?.officers.secretaryMemberId ?? aggregate.meeting.secretaryMemberId,
  });
  const meeting = { ...aggregate.meeting, ...draftOfficers };
  const registrations = mode === "opening" ? (conduct?.proxyRegistrations ?? []) : [];
  const startingAttendance = withRegisteredProxies(aggregate.attendance, registrations, aggregate.meeting.id);
  const [draftAttendance, setDraftAttendance] = useState<Attendance[]>(() =>
    mode === "opening"
      ? mergeRollCallDraftAttendance(startingAttendance, savedDraft, activeMemberIds)
      : startingAttendance,
  );
  const startingSnapshot = JSON.stringify(startingAttendance);
  const persistedAttendance = useRef(startingSnapshot);
  useEffect(() => {
    if (startingSnapshot !== persistedAttendance.current) {
      persistedAttendance.current = startingSnapshot;
      const serverEntries: Attendance[] = JSON.parse(startingSnapshot);
      setDraftAttendance((current) => {
        if (mode !== "opening") return serverEntries;
        const merged = new Map(current.map((entry) => [entry.memberId, entry]));
        for (const entry of serverEntries) {
          if (!merged.has(entry.memberId)) merged.set(entry.memberId, entry);
        }
        return [...merged.values()];
      });
    }
  }, [startingSnapshot, mode]);
  useEffect(() => {
    if (mode !== "opening") return;
    saveRollCallDraft(aggregate.meeting.id, {
      attendance: draftAttendance,
      officers: draftOfficers,
      proxyExceptions: [...proxyExceptions.entries()],
    });
  }, [mode, aggregate.meeting.id, draftAttendance, draftOfficers, proxyExceptions]);
  const attendanceByMember = useMemo(
    () => new Map(draftAttendance.map((attendance) => [attendance.memberId, attendance])),
    [draftAttendance],
  );
  const referencedDocumentIds = useMemo(
    () =>
      [...new Set(draftAttendance.flatMap((entry) => (entry.proxyDocumentId ? [entry.proxyDocumentId] : [])))].join(
        ",",
      ),
    [draftAttendance],
  );
  useEffect(() => {
    let cancelled = false;
    const ids = referencedDocumentIds ? referencedDocumentIds.split(",") : [];
    if (ids.length === 0) return;
    void Promise.all(ids.map(openDocumentaryResource))
      .then((results) => {
        if (cancelled) return;
        setProxyDocuments((current) => [
          ...current,
          ...results.flatMap(({ data }) =>
            data.kind === "document" && !current.some((document) => document.id === data.id) ? [data] : [],
          ),
        ]);
        setKnownDocumentNames((current) => {
          const next = new Map(current);
          for (const { data } of results) next.set(data.id, data.name);
          return next;
        });
      })
      .catch((error) => {
        if (!cancelled) setUploadError(apiErrorCode(error));
      });
    return () => {
      cancelled = true;
    };
  }, [referencedDocumentIds]);
  const openingBlock = meetingOpeningBlock({
    ...aggregate,
    meeting,
    attendance: draftAttendance,
  });
  const openingBlockers = meetingActions.workspace!.meeting.openingBlockers;

  const record = (memberId: string, status: (typeof directStatuses)[number]) => {
    setDraftAttendance((current) => [
      ...current.filter((entry) => entry.memberId !== memberId),
      {
        id: attendanceByMember.get(memberId)?.id ?? `draft-${memberId}`,
        meetingId: meeting.id,
        memberId,
        status,
        proxyHolderMemberId: null,
        proxyDocumentId: null,
        version: 1,
      },
    ]);
  };

  const markAllPresent = () => {
    setDraftAttendance(
      members.map((member) => {
        const current = attendanceByMember.get(member.id);
        return current?.status === "represented"
          ? current
          : {
              id: current?.id ?? `draft-${member.id}`,
              meetingId: meeting.id,
              memberId: member.id,
              status: "present",
              proxyHolderMemberId: null,
              proxyDocumentId: null,
              version: 1,
            };
      }),
    );
  };

  const submitProxy = (
    memberId: string,
    proxyHolderMemberId: string,
    proxyDocumentId: string,
    exception: ProxyLimitException | null,
  ) => {
    setProxyExceptions((current) => {
      const next = new Map(current);
      if (exception) next.set(proxyDocumentId, exception);
      else next.delete(proxyDocumentId);
      return next;
    });
    setDraftAttendance((current) => [
      ...current.filter((entry) => entry.memberId !== memberId),
      {
        id: attendanceByMember.get(memberId)?.id ?? `draft-${memberId}`,
        meetingId: meeting.id,
        memberId,
        status: "represented",
        proxyHolderMemberId,
        proxyDocumentId,
        version: 1,
      },
    ]);
    setProxyMemberId(null);
  };

  const uploadRollCallProxyDocument = (file: File) =>
    run(async () => {
      setUploadError(null);
      try {
        const document = await uploadProxyDocument(meeting.id, file);
        if (document)
          setProxyDocuments((current) => [...current.filter((entry) => entry.id !== document.id), document]);
        return document;
      } catch (error) {
        setUploadError(apiErrorCode(error));
        return null;
      }
    });

  const officersEditable = meetingActions.can("meeting.set-officers");
  const designateOfficer = (memberId: string, seat: "chair" | "secretary") => {
    const chairMemberId = seat === "chair" ? memberId : meeting.chairMemberId;
    const secretaryMemberId = seat === "secretary" ? memberId : meeting.secretaryMemberId;
    setDraftOfficers({ chairMemberId, secretaryMemberId });
  };

  const openMeeting = () =>
    run(async () => {
      if (!meeting.chairMemberId || !meeting.secretaryMemberId) return false;
      const result = await meetingActions.recordOpening({
        chairMemberId: meeting.chairMemberId,
        secretaryMemberId: meeting.secretaryMemberId,
        attendance: draftAttendance.map((entry) =>
          entry.status === "represented"
            ? {
                councilMemberId: entry.memberId,
                status: entry.status,
                proxyHolderCouncilMemberId: entry.proxyHolderMemberId!,
                proxyDocumentId: entry.proxyDocumentId!,
                proxyException: proxyException(entry.proxyDocumentId),
              }
            : { councilMemberId: entry.memberId, status: entry.status },
        ),
      });
      if (result?.meeting.startedAt) {
        clearRollCallDraft(aggregate.meeting.id);
        onDone();
      }
      return result !== null;
    });

  return (
    <section className="rollcall" aria-labelledby="rollcall-heading">
      <header className="rollcall-header">
        <div>
          <h1 id="rollcall-heading" data-testid="live-rollcall-heading">
            {t(mode === "opening" ? "live.rollCallTitle" : "live.rollCallAdjustTitle")}
          </h1>
          <p>
            {t("meeting.attendanceProgress", {
              recorded: formatNumber(draftAttendance.length),
              total: formatNumber(members.length),
            })}
          </p>
        </div>
        <div className="rollcall-header-actions">
          {meetingActions.can("meeting.record-attendance") ? (
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={markAllPresent}
              data-testid="live-attendance-all-present"
              pending={submitting}
            >
              {t("meeting.markAllPresent")}
            </Button>
          ) : null}
          {mode === "adjust" ? (
            <Button
              variant="primary"
              data-testid="live-attendance-save"
              disabled={submitting || !meetingActions.can("meeting.record-attendance-events")}
              onClick={() =>
                void run(async () => {
                  const saved = await meetingActions.recordAttendanceEvents({
                    changes: draftAttendance.map((entry) => ({
                      councilMemberId: entry.memberId,
                      status: entry.status,
                      proxyHolderCouncilMemberId: entry.proxyHolderMemberId,
                      proxyDocumentId: entry.proxyDocumentId,
                      proxyException: entry.status === "represented" ? proxyException(entry.proxyDocumentId) : null,
                    })),
                  });
                  if (saved) onDone();
                })
              }
            >
              {t("live.backToConduct")}
            </Button>
          ) : null}
        </div>
      </header>

      <section
        className="rollcall-content"
        data-testid="live-rollcall-content"
        tabIndex={0}
        aria-labelledby="rollcall-heading"
      >
        <ul className="rollcall-grid">
          {members.map((member) => {
            const current = attendanceByMember.get(member.id);
            const editingProxy = proxyMemberId === member.id;
            const isChair = meeting.chairMemberId === member.id;
            const isSecretary = meeting.secretaryMemberId === member.id;
            const officerAbsent = (isChair || isSecretary) && Boolean(current) && current?.status !== "present";
            return (
              <li
                className={`rollcall-tile rollcall-tile-${current?.status ?? "unrecorded"}${isChair || isSecretary ? " rollcall-tile-officer" : ""}`}
                key={member.id}
              >
                <div className="rollcall-tile-identity">
                  <span className="rollcall-avatar" aria-hidden="true">
                    {memberInitials(member)}
                  </span>
                  <div>
                    <strong>
                      {member.contact.firstName} {member.contact.lastName}
                    </strong>
                    <span className="rollcall-tile-subline">
                      {t(`role.${member.role}`)}
                      {isChair ? (
                        <span
                          className={`rollcall-officer-chip${officerAbsent ? " rollcall-officer-chip-warning" : ""}`}
                          title={officerAbsent ? t("live.officerMustBePresent") : undefined}
                        >
                          {officerAbsent ? <WarningIcon aria-hidden="true" /> : <GavelIcon aria-hidden="true" />}
                          {t("live.chairChip")}
                        </span>
                      ) : null}
                      {isSecretary ? (
                        <span
                          className={`rollcall-officer-chip${officerAbsent ? " rollcall-officer-chip-warning" : ""}`}
                          title={officerAbsent ? t("live.officerMustBePresent") : undefined}
                        >
                          {officerAbsent ? <WarningIcon aria-hidden="true" /> : <SignIcon aria-hidden="true" />}
                          {t("live.secretaryChip")}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  {officersEditable ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          className="rollcall-tile-menu"
                          data-testid={`live-member-actions-${member.id}`}
                          variant="plain"
                          size="icon"
                          aria-label={t("live.tileMenu")}
                        >
                          <MoreIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem
                          disabled={isChair || submitting}
                          data-testid={`live-designate-chair-${member.id}`}
                          onSelect={() => designateOfficer(member.id, "chair")}
                        >
                          <GavelIcon />
                          {t("live.makeChair")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={isSecretary || submitting}
                          data-testid={`live-designate-secretary-${member.id}`}
                          onSelect={() => designateOfficer(member.id, "secretary")}
                        >
                          <SignIcon />
                          {t("live.makeSecretary")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </div>

                <div className="rollcall-tile-choices">
                  {directStatuses.map((status) => (
                    <Button
                      variant="plain"
                      className={`rollcall-choice rollcall-choice-${status}${current?.status === status ? " rollcall-choice-active" : ""}`}
                      aria-pressed={current?.status === status}
                      disabled={submitting}
                      data-testid={`live-attendance-${member.id}-${status}`}
                      onClick={() => record(member.id, status)}
                      key={status}
                    >
                      {t(`attendance.${status}`)}
                    </Button>
                  ))}
                  <Button
                    variant="plain"
                    className={`rollcall-choice rollcall-choice-represented${current?.status === "represented" ? " rollcall-choice-active" : ""}`}
                    aria-pressed={current?.status === "represented"}
                    aria-expanded={editingProxy}
                    disabled={submitting}
                    onClick={() => setProxyMemberId(editingProxy ? null : member.id)}
                    data-testid={`live-attendance-${member.id}-represented`}
                  >
                    {t("live.proxyChoice")}
                  </Button>
                </div>
                {current?.status === "represented" && current.proxyHolderMemberId ? (
                  <p className="rollcall-proxy-summary">
                    {t("ballot.representedBy", {
                      holder: (() => {
                        const holder = members.find((candidate) => candidate.id === current.proxyHolderMemberId);
                        return holder ? `${holder.contact.firstName} ${holder.contact.lastName}` : "";
                      })(),
                    })}
                  </p>
                ) : null}
                {current?.status === "represented" &&
                current.proxyHolderMemberId &&
                attendanceByMember.get(current.proxyHolderMemberId)?.status !== "present" ? (
                  <p
                    className="rollcall-proxy-summary rollcall-check-pending"
                    data-testid={`live-proxy-holder-absent-${member.id}`}
                  >
                    <WarningIcon aria-hidden="true" /> {t("live.proxyHolderNotPresent")}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {conduct ? (
          <div className="rollcall-attending">
            <MeetingAttendingPersons
              entries={conduct.auxiliaryAttendances}
              members={members}
              canDeclare={meetingActions.can("meeting.declare-auxiliary-attendance")}
              canCorrect={meetingActions.can("meeting.correct-auxiliary-attendance")}
              error={meetingActions.actionError}
              onDeclare={meetingActions.declareAuxiliaryAttendance}
              onCorrect={meetingActions.correctAuxiliaryAttendance}
            />
          </div>
        ) : null}
      </section>
      {mode === "opening" ? (
        <footer className="rollcall-footer">
          <div role="status">
            <MeetingEntryBlockers blockers={openingBlockers} />
            {openingObservation?.facts.verdict === "notMet" ? (
              <span className="rollcall-check rollcall-check-pending" data-testid="live-opening-quorum-not-met">
                <WarningIcon aria-hidden="true" />
                {t("meeting.openingRecordedWithoutQuorum", {
                  present: formatNumber(openingObservation.facts.presentCount),
                  required: formatNumber(openingObservation.facts.requiredPresent),
                })}
              </span>
            ) : openingBlock ? (
              <span className="rollcall-check rollcall-check-pending">
                <WarningIcon aria-hidden="true" />
                {t(`meeting.opening.${openingBlock}`)}
              </span>
            ) : openingBlockers.length ? null : (
              <span className="rollcall-check rollcall-check-prepared" data-testid="live-rollcall-prepared">
                <CheckCircleIcon aria-hidden="true" />
                {t(
                  meetingActions.can("meeting.record-opening")
                    ? "live.rollCallPrepared"
                    : "live.rollCallOpeningUnavailable",
                )}
              </span>
            )}
          </div>
          <div className="rollcall-footer-actions">
            {failedObservation && meetingActions.can("meeting.record-reconvocation") ? (
              <MeetingReconvocationForm
                observation={failedObservation}
                agendaItems={meetingActions.workspace?.agendaItems ?? []}
                onSubmit={meetingActions.recordReconvocation}
                error={meetingActions.actionError}
              />
            ) : null}
            <Button
              variant="primary"
              disabled={
                submitting ||
                Boolean(openingBlock) ||
                openingBlockers.length > 0 ||
                !meetingActions.can("meeting.record-opening")
              }
              onClick={() => void openMeeting()}
              data-testid="live-meeting-start"
              pending={submitting}
            >
              {t("meeting.action.open")}
            </Button>
          </div>
        </footer>
      ) : null}

      {(() => {
        const proxyMember = members.find((member) => member.id === proxyMemberId) ?? null;
        if (!proxyMember) return null;
        const holderCandidates = members
          .filter(
            (candidate) =>
              candidate.id !== proxyMember.id && attendanceByMember.get(candidate.id)?.status === "present",
          )
          .map((candidate) => ({
            member: candidate,
            alreadyHolding: [...attendanceByMember.values()].some(
              (attendance) => attendance.proxyHolderMemberId === candidate.id && attendance.memberId !== proxyMember.id,
            ),
          }));
        const documentsOfOtherMembers = new Set(
          [...attendanceByMember.values()]
            .filter((attendance) => attendance.memberId !== proxyMember.id)
            .map((attendance) => attendance.proxyDocumentId),
        );
        const unassignedDocuments = proxyDocuments.filter((document) => !documentsOfOtherMembers.has(document.id));
        return (
          <ProxyModal
            member={proxyMember}
            onlyUnassignedDocumentId={unassignedDocuments.length === 1 ? (unassignedDocuments[0]?.id ?? null) : null}
            current={attendanceByMember.get(proxyMember.id)}
            currentException={proxyException(attendanceByMember.get(proxyMember.id)?.proxyDocumentId ?? null)}
            holderCandidates={holderCandidates}
            proxyDocuments={proxyDocuments}
            knownDocumentNames={knownDocumentNames}
            onDocumentPicked={(id, name) => setKnownDocumentNames((current) => new Map(current).set(id, name))}
            submitting={submitting}
            uploadError={uploadError}
            onDismissError={() => setUploadError(null)}
            onUploadFile={meetingActions.can("meeting.upload-proxy-document") ? uploadRollCallProxyDocument : undefined}
            onSubmit={(holderId, documentId, exception) => submitProxy(proxyMember.id, holderId, documentId, exception)}
            onClose={() => setProxyMemberId(null)}
          />
        );
      })()}
    </section>
  );
}

const proxyExceptionChoices = ["none", "illness", "maternityLeave"] as const;

function ProxyModal({
  member,
  current,
  currentException,
  holderCandidates,
  proxyDocuments,
  knownDocumentNames,
  onlyUnassignedDocumentId,
  submitting,
  onUploadFile,
  onDocumentPicked,
  uploadError,
  onDismissError,
  onSubmit,
  onClose,
}: {
  member: CouncilMemberView;
  current: Attendance | undefined;
  currentException: ProxyLimitException | null;
  holderCandidates: { member: CouncilMemberView; alreadyHolding: boolean }[];
  proxyDocuments: ProxyDocument[];
  knownDocumentNames: ReadonlyMap<string, string>;
  onlyUnassignedDocumentId: string | null;
  uploadError: ApiErrorCode | null;
  onDismissError(): void;
  submitting: boolean;
  onUploadFile?: (file: File) => Promise<ProxyDocument | null | undefined>;
  onDocumentPicked(id: string, name: string): void;
  onSubmit(holderId: string, documentId: string, exception: ProxyLimitException | null): void;
  onClose(): void;
}) {
  const { t, formatFileSize } = useI18n();
  const [holderId, setHolderId] = useState<string | null>(current?.proxyHolderMemberId ?? null);
  const [documentId, setDocumentId] = useState<string | null>(current?.proxyDocumentId ?? onlyUnassignedDocumentId);
  const [pickedLabel, setPickedLabel] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [exception, setException] = useState<ProxyLimitException | null>(currentException);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const selectedProxyDocument = documentId
    ? (proxyDocuments.find((document) => document.id === documentId) ?? null)
    : null;
  const selectedDocumentLabel =
    selectedProxyDocument?.name ??
    pickedLabel ??
    (documentId ? knownDocumentNames.get(documentId) : null) ??
    t("meeting.proxyDocument");

  const handleFile = (file: File | undefined) => {
    if (!file || !onUploadFile) return;
    void onUploadFile(file).then((document) => {
      if (document) {
        setDocumentId(document.id);
        setPickedLabel(document.name);
        onDocumentPicked(document.id, document.name);
      }
    });
  };

  return (
    <Modal
      open
      testId="live-proxy-dialog"
      title={t("live.proxyModalTitle", { member: `${member.contact.firstName} ${member.contact.lastName}` })}
      hint={t("live.proxyModalDescription")}
      onClose={onClose}
    >
      <div className="modal-form">
        <RequestErrorBanner error={uploadError} onDismiss={onDismissError} />

        <section aria-labelledby="proxy-holder-heading">
          <h3 className="picker-heading" id="proxy-holder-heading">
            {t("meeting.proxyHolder")}
          </h3>
          {holderCandidates.length === 0 ? (
            <p className="picker-empty">{t("live.noHolderCandidates")}</p>
          ) : (
            <div className="picker-grid">
              {holderCandidates.map(({ member: candidate, alreadyHolding }) => (
                <Button
                  variant="plain"
                  className={`picker-card${holderId === candidate.id ? " picker-card-active" : ""}`}
                  aria-pressed={holderId === candidate.id}
                  disabled={alreadyHolding}
                  data-testid={`live-proxy-holder-${candidate.id}`}
                  onClick={() => setHolderId(candidate.id)}
                  key={candidate.id}
                >
                  <span className="rollcall-avatar" aria-hidden="true">
                    {memberInitials(candidate)}
                  </span>
                  <span className="picker-card-copy">
                    <strong>
                      {candidate.contact.firstName} {candidate.contact.lastName}
                    </strong>
                    <span>{alreadyHolding ? t("live.alreadyHoldsProxy") : t(`role.${candidate.role}`)}</span>
                  </span>
                </Button>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="proxy-document-heading">
          <div className="flex items-center gap-1">
            <h3 className="picker-heading" id="proxy-document-heading">
              {t("meeting.proxyDocument")}
            </h3>
            <HelpHint text={t("live.uploadProxyHint")} testId="live-proxy-document-hint" />
          </div>
          {onUploadFile ? (
            <input
              data-testid="live-proxy-file"
              disabled={submitting}
              ref={fileInput}
              type="file"
              aria-label={t("documents.file")}
              className="visually-hidden-input"
              onChange={(event) => {
                handleFile(event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          ) : null}
          {documentId ? (
            <div
              className="picker-card picker-card-active proxy-selected-document"
              data-testid={`live-proxy-document-${documentId}`}
              data-selected="true"
            >
              <FileIcon aria-hidden="true" />
              <span className="picker-card-copy">
                <strong>{selectedDocumentLabel}</strong>
                {selectedProxyDocument ? <span>{formatFileSize(selectedProxyDocument.binary.byteSize)}</span> : null}
              </span>
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                data-testid="live-proxy-document-clear"
                onClick={() => {
                  setDocumentId(null);
                  setPickedLabel(null);
                }}
              >
                {t("proxies.withdraw")}
              </Button>
            </div>
          ) : (
            <div className="proxy-document-picker">
              {onUploadFile ? (
                <section
                  className={`proxy-dropzone${dragActive ? " proxy-dropzone-active" : ""}`}
                  aria-label={t("live.proxyDropzone")}
                  data-testid="live-proxy-dropzone"
                  onDragEnter={(event) => {
                    event.preventDefault();
                    if (!submitting) setDragActive(true);
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (!submitting) setDragActive(true);
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragActive(false);
                    if (!submitting) handleFile(event.dataTransfer.files?.[0]);
                  }}
                >
                  <UploadIcon aria-hidden="true" />
                  <span className="proxy-dropzone-copy">{t("live.proxyDropzone")}</span>
                  <div className="proxy-dropzone-actions">
                    <Button
                      type="button"
                      variant="secondary"
                      data-testid="live-proxy-upload"
                      disabled={submitting}
                      onClick={() => fileInput.current?.click()}
                    >
                      <UploadIcon aria-hidden="true" />
                      {t("live.uploadProxy")}
                    </Button>
                    <ResourceSearchField
                      testId="live-proxy-document-search"
                      label={t("proxies.chooseDocument")}
                      scope={{ types: ["document"] }}
                      disabled={submitting}
                      onPick={({ id, label }) => {
                        setDocumentId(id);
                        setPickedLabel(label);
                        onDocumentPicked(id, label);
                      }}
                    />
                  </div>
                </section>
              ) : (
                <ResourceSearchField
                  testId="live-proxy-document-search"
                  label={t("proxies.chooseDocument")}
                  scope={{ types: ["document"] }}
                  disabled={submitting}
                  onPick={({ id, label }) => {
                    setDocumentId(id);
                    setPickedLabel(label);
                    onDocumentPicked(id, label);
                  }}
                />
              )}
              {proxyDocuments.length > 0 ? (
                <div className="picker-grid">
                  {proxyDocuments.map((document) => (
                    <Button
                      variant="plain"
                      className="picker-card"
                      aria-pressed="false"
                      data-testid={`live-proxy-document-${document.id}`}
                      onClick={() => {
                        setDocumentId(document.id);
                        setPickedLabel(document.name);
                      }}
                      key={document.id}
                    >
                      <FileIcon aria-hidden="true" />
                      <span className="picker-card-copy">
                        <strong>{document.name}</strong>
                        <span>{formatFileSize(document.binary.byteSize)}</span>
                      </span>
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </section>

        <fieldset className="grid gap-2" data-testid="live-proxy-exception">
          <legend className="picker-heading flex items-center gap-1">
            {t("live.proxyException")}
            <HelpHint text={t("live.proxyExceptionHint")} testId="live-proxy-exception-hint" />
          </legend>
          {proxyExceptionChoices.map((choice) => (
            <label className="flex items-center gap-2" key={choice}>
              <input
                type="radio"
                name="proxyException"
                data-testid={`live-proxy-exception-${choice}`}
                checked={(exception ?? "none") === choice}
                onChange={() => setException(choice === "none" ? null : choice)}
              />
              {t(`live.proxyException.${choice}`)}
            </label>
          ))}
        </fieldset>

        <div className="rollcall-proxy-actions">
          <Button data-testid="live-proxy-cancel" variant="secondary" type="button" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            data-testid="live-proxy-confirm"
            disabled={submitting || !holderId || !documentId}
            onClick={() => holderId && documentId && onSubmit(holderId, documentId, exception)}
            pending={submitting}
          >
            {t("meeting.confirmProxy")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
