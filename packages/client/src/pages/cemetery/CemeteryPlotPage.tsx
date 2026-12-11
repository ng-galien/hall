import type {
  ApiActionName,
  CemeteryBurial,
  CemeteryConcession,
  CemeteryLandmark,
  CemeteryPlotOutline,
  CemeteryPlotSummary,
  CemeteryReclaim,
  CemeteryRecordedState,
} from "@hall/api-contract";
import { cemeteryBurialDelayNeedsAttestation, matchDiscriminated } from "@hall/domain";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { HelpHint } from "../../components/HelpHint";
import { ResourceSearchField } from "../../components/search/ResourceSearchField";
import { EmptyState, Modal, PageHeader, RequestErrorBanner } from "../../components/Ui";
import { ListRow, ListRows } from "../../components/ui/list-row";
import { SectionHeader } from "../../components/ui/section-header";
import { CemeteryBurialForm, CemeteryConcessionForm, CemeteryStepForm } from "../../features/cemetery/CemeteryForms";
import { CemeteryMap } from "../../features/cemetery/CemeteryMap";
import { useSubmitting } from "../../hooks/useSubmitting";
import type { TranslationKey } from "../../i18n/en";
import { useI18n } from "../../i18n/I18nProvider";
import { type ApiErrorCode, apiErrorCode } from "../../services/apiClient";
import {
  attachCemeteryDocument,
  type CemeteryPlotView,
  cemeteryCan,
  cemeteryEntity,
  listCemeteryPlots,
  loadCemeteryPlan,
  openCemeteryPlot,
  runCemeteryAction,
} from "../../services/cemeteryApi";

type Dialog =
  | { kind: "grant" }
  | { kind: "updateConcession"; concession: CemeteryConcession }
  | { kind: "renew"; concession: CemeteryConcession }
  | { kind: "relinquish"; concession: CemeteryConcession }
  | { kind: "reclaimAfterExpiry"; concession: CemeteryConcession }
  | { kind: "openAbandonment"; concession: CemeteryConcession }
  | { kind: "commonGround" }
  | { kind: "recordBurial" }
  | { kind: "updateBurial"; burial: CemeteryBurial }
  | { kind: "reclaimStep"; reclaim: CemeteryReclaim }
  | { kind: "cancelReclaim"; reclaim: CemeteryReclaim };

const UNKNOWN = "unknown";
const recordedStates: readonly CemeteryRecordedState[] = ["unidentified", "free", "reclaimed", "commonGround"];

const stepDialog: Record<CemeteryReclaim["step"], TranslationKey> = {
  postingPending: "cemetery.recordPosting",
  secondReportPending: "cemetery.recordSecondReport",
  councilDecisionPending: "cemetery.recordCouncilDecision",
  orderPending: "cemetery.recordOrder",
  completed: "cemetery.recordOrder",
  cancelled: "cemetery.recordOrder",
};

// @implements-requirement HALL-FR-CEM-010
// @implements-requirement HALL-FR-CEM-020
// @implements-requirement HALL-FR-CEM-030
// @implements-requirement HALL-FR-CEM-080
// @implements-requirement HALL-FR-CEM-110
// @implements-requirement HALL-FR-CEM-140
// @implements-requirement HALL-FR-CEM-180
// @implements-requirement HALL-FR-CEM-190
// @implements-requirement HALL-FR-CEM-200
/** One plot: its numbers and mention, its place on the plan, its concessions, its deceased, its reclaims, its documents. */
export function CemeteryPlotPage() {
  const { plotId = "" } = useParams();
  const navigate = useNavigate();
  const { t, formatDate } = useI18n();
  const { submitting, run } = useSubmitting();
  const [view, setView] = useState<CemeteryPlotView | null>(null);
  const [allPlots, setAllPlots] = useState<CemeteryPlotSummary[]>([]);
  const [landmarks, setLandmarks] = useState<CemeteryLandmark[]>([]);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<ApiErrorCode | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [kind, setKind] = useState<string>(UNKNOWN);
  const [recordedState, setRecordedState] = useState<CemeteryRecordedState>("unidentified");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const accept = useCallback((opened: CemeteryPlotView) => {
    setView(opened);
    setKind(opened.plot.kind ?? UNKNOWN);
    setRecordedState(opened.plot.recordedState);
  }, []);

  const load = useCallback(async () => {
    try {
      accept(await openCemeteryPlot(plotId));
      setMissing(false);
    } catch (caught) {
      const code = apiErrorCode(caught);
      if (code === "cemetery_plot_not_found" || code === "invalid_request") setMissing(true);
      else setError(code);
    }
  }, [plotId, accept]);

  useEffect(() => {
    void load();
    void Promise.all([listCemeteryPlots(), loadCemeteryPlan()])
      .then(([plots, plan]) => {
        setAllPlots(plots);
        setLandmarks(plan.plan.landmarks);
      })
      .catch(() => undefined);
  }, [load]);

  if (missing) return <EmptyState testId="cemetery-plot-missing">{t("cemetery.plotNotFound")}</EmptyState>;
  if (!view) return <LoadingIndicator size="zone" label={t("common.loading")} />;

  const { plot, representation } = view;
  const act = (entity: typeof representation, name: ApiActionName, input: Record<string, unknown> = {}) =>
    run(async () => {
      try {
        accept(await runCemeteryAction(entity, name, input));
        setDialog(null);
        setDrawing(false);
        setError(null);
        if (name === "cemetery.update-plot")
          void listCemeteryPlots()
            .then(setAllPlots)
            .catch(() => undefined);
      } catch (caught) {
        setError(apiErrorCode(caught));
      }
    });
  const canUpdatePlot = cemeteryCan(representation, "cemetery.update-plot");
  const plotFields = {
    reference: plot.reference,
    handwrittenNumber: plot.handwrittenNumber,
    planName: plot.planName,
    mention: plot.mention,
    section: plot.section,
    kind: plot.kind,
    places: plot.places,
    recordedState: plot.recordedState,
    notes: plot.notes,
  };
  const saveOutline = (outline: CemeteryPlotOutline | null) =>
    act(representation, "cemetery.update-plot", { ...plotFields, outline });
  const saveIdentity = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    void act(representation, "cemetery.update-plot", {
      reference: field("reference"),
      handwrittenNumber: field("handwrittenNumber"),
      planName: field("planName"),
      mention: field("mention"),
      section: field("section"),
      kind: kind === UNKNOWN ? null : kind,
      places: field("places") ? Number(field("places")) : null,
      recordedState,
      notes: String(form.get("notes") ?? ""),
      outline: plot.outline,
    });
  };
  const attach = (file: File) =>
    run(async () => {
      try {
        accept(await attachCemeteryDocument(representation, file));
        setError(null);
      } catch (caught) {
        setError(apiErrorCode(caught));
      }
    });

  const current = plot.currentConcession;
  const history = plot.concessions.filter((concession) => concession.endedOn !== null);
  const concessionEntity = (concession: CemeteryConcession) =>
    cemeteryEntity(representation, "concession", concession.id);
  const describeConcession = (concession: CemeteryConcession) =>
    [
      concession.kind ? t(`cemetery.concessionKind.${concession.kind}`) : null,
      concession.term === "perpetual"
        ? t("cemetery.perpetual")
        : concession.term === "unknown"
          ? t("cemetery.durationUnknown")
          : t("cemetery.durationYears", { years: concession.durationYears ?? "" }),
      concession.grantedOn
        ? `${t("cemetery.grantedOn")} ${formatDate(concession.grantedOn)}`
        : t("cemetery.grantedOnUnknown"),
      concession.expiresOn ? `${t("cemetery.expiresOn")} ${formatDate(concession.expiresOn)}` : null,
      concession.deedNumber ? `${t("cemetery.deedNumber")} ${concession.deedNumber}` : null,
      concession.maintainedByBequest ? t("cemetery.maintainedByBequest") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const holderTitle = (concession: CemeteryConcession) => concession.holder?.name ?? t("cemetery.holderUnknown");

  const command = (show: boolean, label: string, testId: string, onClick: () => void): ReactNode =>
    show ? (
      <Button key={testId} type="button" variant="secondary" onClick={onClick} data-testid={testId}>
        {label}
      </Button>
    ) : null;

  const dialogTitle = (open: Dialog): string =>
    matchDiscriminated(open, "kind", {
      grant: () => t("cemetery.grantConcession"),
      updateConcession: () => t("cemetery.editConcession"),
      renew: () => t("cemetery.renewConcession"),
      relinquish: () => t("cemetery.relinquishConcession"),
      reclaimAfterExpiry: () => t("cemetery.reclaimAfterExpiry"),
      openAbandonment: () => t("cemetery.openAbandonmentReclaim"),
      commonGround: () => t("cemetery.reclaimCommonGround"),
      recordBurial: () => t("cemetery.recordBurial"),
      updateBurial: () => t("cemetery.editBurial"),
      reclaimStep: ({ reclaim }) => t(stepDialog[reclaim.step]),
      cancelReclaim: () => t("cemetery.cancelReclaim"),
    });

  const close = () => setDialog(null);
  const attestation = cemeteryBurialDelayNeedsAttestation(plot)
    ? [{ name: "burialDelayAttested", label: t("cemetery.burialDelayAttested") }]
    : [];
  const reclaimStepForm = (reclaim: CemeteryReclaim): ReactNode => {
    const entity = cemeteryEntity(representation, "reclaim", reclaim.id);
    const submitStep = (step: string) => (input: Record<string, unknown>) =>
      void act(entity, "cemetery.record-reclaim-step", { step, ...input });
    const common = { submitting, onCancel: close, testId: "cemetery-reclaim-step" };
    if (reclaim.step === "postingPending")
      return (
        <CemeteryStepForm
          {...common}
          dates={[
            {
              name: "startedOn",
              label: t("cemetery.postingStartedOn"),
              hint: reclaim.latestPostingStartOn
                ? t("cemetery.latestPostingStart", { date: formatDate(reclaim.latestPostingStartOn) })
                : undefined,
            },
            {
              name: "certifiedOn",
              label: t("cemetery.postingCertifiedOn"),
              hint: t("cemetery.postingCertificateHint"),
            },
          ]}
          onSubmit={submitStep("posting")}
        />
      );
    if (reclaim.step === "councilDecisionPending")
      return (
        <CemeteryStepForm
          {...common}
          withDecision
          hint={
            reclaim.earliestCouncilMeetingOn
              ? t("cemetery.earliestCouncilMeeting", { date: formatDate(reclaim.earliestCouncilMeetingOn) })
              : undefined
          }
          onSubmit={submitStep("councilDecision")}
        />
      );
    const second = reclaim.step === "secondReportPending";
    return (
      <CemeteryStepForm
        {...common}
        dates={[
          {
            name: "date",
            label: t(second ? "cemetery.secondReportOn" : "cemetery.orderOn"),
            hint:
              second && reclaim.earliestSecondReportOn
                ? t("cemetery.earliestSecondReport", { date: formatDate(reclaim.earliestSecondReportOn) })
                : !second && reclaim.councilMeetingOn
                  ? t("cemetery.earliestOrder", { date: formatDate(reclaim.councilMeetingOn) })
                  : undefined,
          },
        ]}
        onSubmit={submitStep(second ? "secondReport" : "order")}
      />
    );
  };

  const dialogBody = (open: Dialog): ReactNode =>
    matchDiscriminated(open, "kind", {
      grant: () => (
        <CemeteryConcessionForm
          initial={null}
          mode="grant"
          submitting={submitting}
          onCancel={close}
          testId="cemetery-concession-grant"
          onSubmit={(input) => void act(representation, "cemetery.grant-concession", input)}
        />
      ),
      updateConcession: ({ concession }) => (
        <CemeteryConcessionForm
          initial={concession}
          mode="update"
          submitting={submitting}
          onCancel={close}
          testId="cemetery-concession-update"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.update-concession", input)}
        />
      ),
      renew: ({ concession }) => (
        <CemeteryConcessionForm
          initial={concession}
          mode="renew"
          previousExpiryKnown={concession.expiresOn !== null}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-concession-renew"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.renew-concession", input)}
        />
      ),
      relinquish: ({ concession }) => (
        <CemeteryStepForm
          dates={[{ name: "relinquishedOn", label: t("cemetery.date") }]}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-concession-relinquish"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.relinquish-concession", input)}
        />
      ),
      reclaimAfterExpiry: ({ concession }) => (
        <CemeteryStepForm
          dates={[{ name: "orderOn", label: t("cemetery.orderOn"), hint: t("cemetery.reclaimAfterExpiryHint") }]}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-reclaim-after-expiry"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.reclaim-after-expiry", input)}
        />
      ),
      openAbandonment: ({ concession }) => (
        <CemeteryStepForm
          dates={[
            { name: "firstReportOn", label: t("cemetery.firstReportOn"), hint: t("cemetery.abandonmentHint") },
            {
              name: "notorietyActOn",
              label: t("cemetery.notorietyActOn"),
              required: false,
              hint: t("cemetery.notorietyHint"),
            },
          ]}
          checks={attestation}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-abandonment-open"
          onSubmit={(input) =>
            void act(concessionEntity(concession), "cemetery.open-abandonment-reclaim", {
              burialDelayAttested: false,
              ...input,
            })
          }
        />
      ),
      commonGround: () => (
        <CemeteryStepForm
          dates={[{ name: "orderOn", label: t("cemetery.orderOn"), hint: t("cemetery.commonGroundHint") }]}
          checks={attestation}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-common-ground"
          onSubmit={(input) =>
            void act(representation, "cemetery.reclaim-common-ground", { burialDelayAttested: false, ...input })
          }
        />
      ),
      recordBurial: () => (
        <CemeteryBurialForm
          initial={null}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-burial-record"
          onSubmit={(input) => void act(representation, "cemetery.record-burial", input)}
        />
      ),
      updateBurial: ({ burial }) => (
        <CemeteryBurialForm
          initial={burial}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-burial-update"
          onSubmit={(input) =>
            void act(cemeteryEntity(representation, "burial", burial.id), "cemetery.update-burial", input)
          }
        />
      ),
      reclaimStep: ({ reclaim }) => reclaimStepForm(reclaim),
      cancelReclaim: ({ reclaim }) => (
        <CemeteryStepForm
          dates={[{ name: "cancelledOn", label: t("cemetery.date") }]}
          withReason
          submitting={submitting}
          onCancel={close}
          testId="cemetery-reclaim-cancel"
          onSubmit={(input) =>
            void act(cemeteryEntity(representation, "reclaim", reclaim.id), "cemetery.cancel-reclaim", input)
          }
        />
      ),
    });

  const planPlots = allPlots.length > 0 ? allPlots.map((entry) => (entry.id === plot.id ? plot : entry)) : [plot];
  const reclaimDetail = (reclaim: CemeteryReclaim) =>
    [
      reclaim.firstReportOn ? `${t("cemetery.firstReportOn")} ${formatDate(reclaim.firstReportOn)}` : null,
      reclaim.notorietyActOn ? `${t("cemetery.notorietyActOn")} ${formatDate(reclaim.notorietyActOn)}` : null,
      reclaim.postingStartedOn ? `${t("cemetery.postingStartedOn")} ${formatDate(reclaim.postingStartedOn)}` : null,
      reclaim.postingCertifiedOn
        ? `${t("cemetery.postingCertifiedOn")} ${formatDate(reclaim.postingCertifiedOn)}`
        : null,
      reclaim.secondReportOn ? `${t("cemetery.secondReportOn")} ${formatDate(reclaim.secondReportOn)}` : null,
      reclaim.councilMeetingOn ? `${t("cemetery.councilMeetingOn")} ${formatDate(reclaim.councilMeetingOn)}` : null,
      reclaim.orderOn ? `${t("cemetery.orderOn")} ${formatDate(reclaim.orderOn)}` : null,
      reclaim.burialDelayAttested ? t("cemetery.burialDelayAttestedRecorded") : null,
      reclaim.cancellationReason || null,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="page">
      <PageHeader
        title={t("cemetery.plot", { reference: plot.reference })}
        describesItem
        description={[
          plot.handwrittenNumber ? t("cemetery.handwrittenNumberShort", { number: plot.handwrittenNumber }) : null,
          plot.planName || null,
          t(`cemetery.status.${plot.status}`),
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        {command(
          cemeteryCan(representation, "cemetery.reclaim-common-ground"),
          t("cemetery.reclaimCommonGround"),
          "cemetery-common-ground-open",
          () => setDialog({ kind: "commonGround" }),
        )}
        {command(
          cemeteryCan(representation, "cemetery.archive-plot"),
          t("cemetery.archivePlot"),
          "cemetery-plot-archive",
          () => void act(representation, "cemetery.archive-plot"),
        )}
      </PageHeader>
      <div className="page-content cemetery-plot" data-testid="cemetery-plot" data-status={plot.status}>
        <RequestErrorBanner error={error} onDismiss={() => setError(null)} />

        <section>
          <SectionHeader title={t("cemetery.identity")} />
          <form className="cemetery-plot-identity" onSubmit={saveIdentity} data-testid="cemetery-plot-identity">
            <FieldRow>
              <Field label={t("cemetery.reference")}>
                <Input
                  name="reference"
                  required
                  maxLength={40}
                  defaultValue={plot.reference}
                  readOnly={!canUpdatePlot}
                  key={`r${plot.version}`}
                  data-testid="cemetery-plot-reference"
                />
              </Field>
              <Field label={t("cemetery.handwrittenNumber")}>
                <Input
                  name="handwrittenNumber"
                  maxLength={40}
                  defaultValue={plot.handwrittenNumber}
                  readOnly={!canUpdatePlot}
                  key={`h${plot.version}`}
                  data-testid="cemetery-plot-handwritten"
                />
              </Field>
              <Field label={t("cemetery.section")}>
                <Input
                  name="section"
                  maxLength={80}
                  defaultValue={plot.section}
                  readOnly={!canUpdatePlot}
                  key={`s${plot.version}`}
                />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label={t("cemetery.planName")}>
                <Input
                  name="planName"
                  maxLength={200}
                  defaultValue={plot.planName}
                  readOnly={!canUpdatePlot}
                  key={`p${plot.version}`}
                  data-testid="cemetery-plot-plan-name"
                />
              </Field>
              <Field label={t("cemetery.mention")}>
                <Input
                  name="mention"
                  maxLength={1000}
                  defaultValue={plot.mention}
                  readOnly={!canUpdatePlot}
                  key={`m${plot.version}`}
                  data-testid="cemetery-plot-mention"
                />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label={t("cemetery.kind")}>
                <Select value={kind} onValueChange={setKind} disabled={!canUpdatePlot}>
                  <SelectTrigger className="w-full" data-testid="cemetery-plot-identity-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inGround">{t("cemetery.kind.inGround")}</SelectItem>
                    <SelectItem value="vault">{t("cemetery.kind.vault")}</SelectItem>
                    <SelectItem value={UNKNOWN}>{t("cemetery.unknown")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("cemetery.places")}>
                <Input
                  name="places"
                  inputMode="numeric"
                  pattern="^[1-9][0-9]?$"
                  defaultValue={plot.places ?? ""}
                  readOnly={!canUpdatePlot}
                  key={`n${plot.version}`}
                  data-testid="cemetery-plot-places"
                />
              </Field>
              <Field label={t("cemetery.recordedState")} hint={t("cemetery.recordedStateHint")}>
                <Select
                  value={recordedState}
                  onValueChange={(next) => setRecordedState(next as CemeteryRecordedState)}
                  disabled={!canUpdatePlot}
                >
                  <SelectTrigger className="w-full" data-testid="cemetery-plot-recorded-state">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {recordedStates.map((state) => (
                      <SelectItem key={state} value={state} data-testid={`cemetery-plot-recorded-state-${state}`}>
                        {t(`cemetery.status.${state}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </FieldRow>
            <Field label={t("cemetery.notes")}>
              <Textarea
                name="notes"
                rows={2}
                defaultValue={plot.notes}
                readOnly={!canUpdatePlot}
                key={`o${plot.version}`}
              />
            </Field>
            {canUpdatePlot ? (
              <div className="dialog-actions">
                <Button type="submit" variant="primary" disabled={submitting} data-testid="cemetery-plot-save">
                  {t("cemetery.savePlot")}
                </Button>
              </div>
            ) : null}
          </form>
        </section>

        <section>
          <SectionHeader
            title={t("cemetery.outline")}
            commands={
              canUpdatePlot ? (
                drawing ? (
                  <div className="flex items-center gap-2">
                    <HelpHint text={t("cemetery.drawOutlineHint")} testId="cemetery-outline-help" />
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setDrawing(false)}
                      data-testid="cemetery-outline-cancel"
                    >
                      {t("cemetery.cancelDrawing")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setDrawing(true)}
                      data-testid="cemetery-outline-draw"
                    >
                      {t(plot.outline ? "cemetery.redrawOutline" : "cemetery.drawOutline")}
                    </Button>
                    {plot.outline ? (
                      <Button
                        type="button"
                        variant="plain"
                        onClick={() => void saveOutline(null)}
                        data-testid="cemetery-outline-clear"
                      >
                        {t("cemetery.clearOutline")}
                      </Button>
                    ) : null}
                  </div>
                )
              ) : undefined
            }
          />
          <CemeteryMap
            plots={planPlots}
            landmarks={landmarks}
            focusId={plot.id}
            drawing={drawing}
            onSelect={(id) => {
              if (id !== plot.id) navigate(`/cemetery/plots/${id}`);
            }}
            onOutline={(outline) => void saveOutline(outline)}
            testId="cemetery-plot-map"
          />
        </section>

        <section>
          <SectionHeader
            title={t("cemetery.currentConcession")}
            commands={command(
              cemeteryCan(representation, "cemetery.grant-concession"),
              t("cemetery.grantConcession"),
              "cemetery-concession-grant-open",
              () => setDialog({ kind: "grant" }),
            )}
          />
          {current ? (
            <ListRows>
              <ListRow
                title={holderTitle(current)}
                detail={describeConcession(current)}
                status={{
                  tone:
                    current.expiryStatus === "current"
                      ? "success"
                      : current.expiryStatus === "undetermined"
                        ? "neutral"
                        : current.expiryStatus === "expiringSoon"
                          ? "action"
                          : "danger",
                  label: t(`cemetery.expiry.${current.expiryStatus}`),
                  testId: "cemetery-current-concession-status",
                }}
                data-testid="cemetery-current-concession"
              >
                <div className="flex flex-wrap gap-2">
                  {[
                    command(
                      cemeteryCan(concessionEntity(current), "cemetery.update-concession"),
                      t("cemetery.editConcession"),
                      "cemetery-concession-update-open",
                      () => setDialog({ kind: "updateConcession", concession: current }),
                    ),
                    command(
                      cemeteryCan(concessionEntity(current), "cemetery.renew-concession"),
                      t("cemetery.renewConcession"),
                      "cemetery-concession-renew-open",
                      () => setDialog({ kind: "renew", concession: current }),
                    ),
                    command(
                      cemeteryCan(concessionEntity(current), "cemetery.relinquish-concession"),
                      t("cemetery.relinquishConcession"),
                      "cemetery-concession-relinquish-open",
                      () => setDialog({ kind: "relinquish", concession: current }),
                    ),
                    command(
                      cemeteryCan(concessionEntity(current), "cemetery.reclaim-after-expiry"),
                      t("cemetery.reclaimAfterExpiry"),
                      "cemetery-reclaim-after-expiry-open",
                      () => setDialog({ kind: "reclaimAfterExpiry", concession: current }),
                    ),
                    command(
                      cemeteryCan(concessionEntity(current), "cemetery.open-abandonment-reclaim"),
                      t("cemetery.openAbandonmentReclaim"),
                      "cemetery-abandonment-open-open",
                      () => setDialog({ kind: "openAbandonment", concession: current }),
                    ),
                  ]}
                </div>
              </ListRow>
            </ListRows>
          ) : (
            <EmptyState testId="cemetery-no-concession">{t("cemetery.noConcession")}</EmptyState>
          )}
          {history.length > 0 ? (
            <>
              <h3 className="cemetery-subtitle">{t("cemetery.concessionHistory")}</h3>
              <ListRows>
                {history.map((concession) => (
                  <ListRow
                    key={concession.id}
                    title={holderTitle(concession)}
                    detail={describeConcession(concession)}
                    status={{
                      tone: "neutral",
                      label: concession.endReason
                        ? t(`cemetery.endReason.${concession.endReason}`)
                        : t("cemetery.expiry.ended"),
                    }}
                    data-testid={`cemetery-concession-${concession.id}`}
                  />
                ))}
              </ListRows>
            </>
          ) : null}
        </section>

        <section>
          <SectionHeader
            title={t("cemetery.burials")}
            commands={command(
              cemeteryCan(representation, "cemetery.record-burial"),
              t("cemetery.recordBurial"),
              "cemetery-burial-record-open",
              () => setDialog({ kind: "recordBurial" }),
            )}
          />
          {plot.burials.length === 0 ? (
            <EmptyState testId="cemetery-burials-empty">{t("cemetery.burialsEmpty")}</EmptyState>
          ) : (
            <ListRows>
              {plot.burials.map((burial) => (
                <ListRow
                  key={burial.id}
                  title={[burial.lastName, burial.firstName].filter(Boolean).join(" ")}
                  detail={[
                    burial.birthName ? `${t("cemetery.birthName")} ${burial.birthName}` : null,
                    burial.bornOn ? `${t("cemetery.bornOn")} ${formatDate(burial.bornOn)}` : null,
                    burial.diedOn ? `${t("cemetery.diedOn")} ${formatDate(burial.diedOn)}` : null,
                    burial.buriedOn
                      ? `${t("cemetery.buriedOn")} ${formatDate(burial.buriedOn)}`
                      : t("cemetery.buriedOnUnknown"),
                    burial.exhumedOn ? `${t("cemetery.exhumedOn")} ${formatDate(burial.exhumedOn)}` : null,
                    burial.diedForFrance ? t("cemetery.diedForFrance") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  data-testid={`cemetery-burial-${burial.id}`}
                  action={command(
                    cemeteryCan(cemeteryEntity(representation, "burial", burial.id), "cemetery.update-burial"),
                    t("cemetery.editBurial"),
                    `cemetery-burial-update-open-${burial.id}`,
                    () => setDialog({ kind: "updateBurial", burial }),
                  )}
                />
              ))}
            </ListRows>
          )}
        </section>

        {plot.reclaims.length > 0 ? (
          <section>
            <SectionHeader title={t("cemetery.reclaims")} />
            <ListRows>
              {plot.reclaims.map((reclaim) => {
                const entity = cemeteryEntity(representation, "reclaim", reclaim.id);
                return (
                  <ListRow
                    key={reclaim.id}
                    title={t(`cemetery.reclaimKind.${reclaim.kind}`)}
                    detail={reclaimDetail(reclaim)}
                    status={{
                      tone:
                        reclaim.step === "completed" ? "success" : reclaim.step === "cancelled" ? "neutral" : "action",
                      label: t(`cemetery.step.${reclaim.step}`),
                      testId: `cemetery-reclaim-status-${reclaim.id}`,
                    }}
                    data-testid={`cemetery-reclaim-${reclaim.id}`}
                  >
                    <div className="flex flex-wrap gap-2">
                      {[
                        command(
                          cemeteryCan(entity, "cemetery.record-reclaim-step"),
                          dialogTitle({ kind: "reclaimStep", reclaim }),
                          `cemetery-reclaim-step-open-${reclaim.id}`,
                          () => setDialog({ kind: "reclaimStep", reclaim }),
                        ),
                        command(
                          cemeteryCan(entity, "cemetery.cancel-reclaim"),
                          t("cemetery.cancelReclaim"),
                          `cemetery-reclaim-cancel-open-${reclaim.id}`,
                          () => setDialog({ kind: "cancelReclaim", reclaim }),
                        ),
                      ]}
                    </div>
                  </ListRow>
                );
              })}
            </ListRows>
          </section>
        ) : null}

        <section>
          <SectionHeader
            title={t("cemetery.documents")}
            commands={
              cemeteryCan(representation, "cemetery.attach-document") ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={submitting}
                    onClick={() => fileRef.current?.click()}
                    data-testid="cemetery-document-attach"
                  >
                    {t("cemetery.attachDocument")}
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    hidden
                    data-testid="cemetery-document-file"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void attach(file);
                    }}
                  />
                  {cemeteryCan(representation, "cemetery.link-document") ? (
                    <div className="cemetery-document-link">
                      <ResourceSearchField
                        testId="cemetery-document-link"
                        label={t("cemetery.linkDocument")}
                        scope={{ documentsOnly: true }}
                        onPick={(item) => void act(representation, "cemetery.link-document", { resourceId: item.id })}
                      />
                    </div>
                  ) : null}
                </div>
              ) : undefined
            }
          />
          {plot.documents.length === 0 ? (
            <EmptyState testId="cemetery-documents-empty">{t("cemetery.documentsEmpty")}</EmptyState>
          ) : (
            <ListRows>
              {plot.documents.map((document) => (
                <ListRow
                  key={document.resourceId}
                  title={
                    <Link to={`/workspace?${new URLSearchParams({ resource: document.resourceId })}`}>
                      {document.name}
                    </Link>
                  }
                  detail={document.fullPath}
                  data-testid={`cemetery-document-${document.resourceId}`}
                  action={command(
                    cemeteryCan(
                      cemeteryEntity(representation, "document", document.resourceId),
                      "cemetery.detach-document",
                    ),
                    t("cemetery.detachDocument"),
                    `cemetery-document-detach-${document.resourceId}`,
                    () =>
                      void act(
                        cemeteryEntity(representation, "document", document.resourceId),
                        "cemetery.detach-document",
                      ),
                  )}
                />
              ))}
            </ListRows>
          )}
        </section>

        <Modal open={dialog !== null} title={dialog ? dialogTitle(dialog) : ""} onClose={() => setDialog(null)}>
          {dialog ? dialogBody(dialog) : null}
        </Modal>
      </div>
    </div>
  );
}
