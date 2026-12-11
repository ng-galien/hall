import type {
  ApiActionName,
  CemeteryBurial,
  CemeteryConcession,
  CemeteryPlotOutline,
  CemeteryReclaim,
} from "@hall/api-contract";
import { matchDiscriminated } from "@hall/domain";
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Modal, PageHeader, RequestErrorBanner } from "../../components/Ui";
import { ListRow, ListRows } from "../../components/ui/list-row";
import { SectionHeader } from "../../components/ui/section-header";
import { CemeteryBurialForm, CemeteryConcessionForm, CemeteryStepForm } from "../../features/cemetery/CemeteryForms";
import { CemeteryMap } from "../../features/cemetery/CemeteryMap";
import { useSubmitting } from "../../hooks/useSubmitting";
import { useI18n } from "../../i18n/I18nProvider";
import { type ApiErrorCode, apiErrorCode } from "../../services/apiClient";
import {
  type CemeteryPlotView,
  cemeteryCan,
  cemeteryEntity,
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
  | { kind: "recordBurial" }
  | { kind: "updateBurial"; burial: CemeteryBurial }
  | { kind: "reclaimStep"; reclaim: CemeteryReclaim }
  | { kind: "cancelReclaim"; reclaim: CemeteryReclaim };

// @implements-requirement HALL-FR-CEM-010
// @implements-requirement HALL-FR-CEM-020
// @implements-requirement HALL-FR-CEM-030
// @implements-requirement HALL-FR-CEM-080
// @implements-requirement HALL-FR-CEM-110
// @implements-requirement HALL-FR-CEM-140
/** One plot: what it is, where it lies, its concessions, the deceased persons it holds and its reclaims. */
export function CemeteryPlotPage() {
  const { plotId = "" } = useParams();
  const { t, formatDate } = useI18n();
  const { submitting, run } = useSubmitting();
  const [view, setView] = useState<CemeteryPlotView | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<ApiErrorCode | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [kind, setKind] = useState<"inGround" | "vault">("inGround");

  const load = useCallback(async () => {
    try {
      const opened = await openCemeteryPlot(plotId);
      setView(opened);
      setKind(opened.plot.kind);
      setMissing(false);
    } catch (caught) {
      const code = apiErrorCode(caught);
      if (code === "cemetery_plot_not_found" || code === "invalid_request") setMissing(true);
      else setError(code);
    }
  }, [plotId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (missing) return <EmptyState testId="cemetery-plot-missing">{t("cemetery.plotNotFound")}</EmptyState>;
  if (!view) return <LoadingIndicator size="zone" label={t("common.loading")} />;

  const { plot, representation } = view;
  const act = (entity: typeof representation, name: ApiActionName, input: Record<string, unknown> = {}) =>
    run(async () => {
      try {
        const next = await runCemeteryAction(entity, name, input);
        setView(next);
        setKind(next.plot.kind);
        setDialog(null);
        setDrawing(false);
        setError(null);
      } catch (caught) {
        setError(apiErrorCode(caught));
      }
    });
  const canUpdatePlot = cemeteryCan(representation, "cemetery.update-plot");
  const plotFields = { reference: plot.reference, section: plot.section, kind: plot.kind, notes: plot.notes };
  const saveOutline = (outline: CemeteryPlotOutline | null) =>
    act(representation, "cemetery.update-plot", { ...plotFields, outline });
  const saveIdentity = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act(representation, "cemetery.update-plot", {
      reference: String(form.get("reference") ?? "").trim(),
      section: String(form.get("section") ?? "").trim(),
      kind,
      notes: String(form.get("notes") ?? ""),
      outline: plot.outline,
    });
  };

  const current = plot.currentConcession;
  const history = plot.concessions.filter((concession) => concession.endedOn !== null);
  const concessionEntity = (concession: CemeteryConcession) =>
    cemeteryEntity(representation, "concession", concession.id);
  const describeConcession = (concession: CemeteryConcession) =>
    [
      t(`cemetery.concessionKind.${concession.kind}`),
      concession.durationYears === null
        ? t("cemetery.perpetual")
        : t("cemetery.durationYears", { years: concession.durationYears }),
      `${t("cemetery.grantedOn")} ${formatDate(concession.grantedOn)}`,
      concession.expiresOn ? `${t("cemetery.expiresOn")} ${formatDate(concession.expiresOn)}` : null,
      concession.deedNumber ? `${t("cemetery.deedNumber")} ${concession.deedNumber}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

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
      recordBurial: () => t("cemetery.recordBurial"),
      updateBurial: () => t("cemetery.editBurial"),
      reclaimStep: ({ reclaim }) =>
        t(
          reclaim.step === "secondReportPending"
            ? "cemetery.recordSecondReport"
            : reclaim.step === "councilDecisionPending"
              ? "cemetery.recordCouncilDecision"
              : "cemetery.recordOrder",
        ),
      cancelReclaim: () => t("cemetery.cancelReclaim"),
    });

  const close = () => setDialog(null);
  const reclaimStepForm = (reclaim: CemeteryReclaim): ReactNode => {
    const entity = cemeteryEntity(representation, "reclaim", reclaim.id);
    const step = reclaim.step;
    if (step === "councilDecisionPending")
      return (
        <CemeteryStepForm
          dateName={null}
          withDecision
          submitting={submitting}
          onCancel={close}
          testId="cemetery-reclaim-step"
          onSubmit={(input) => void act(entity, "cemetery.record-reclaim-step", { step: "councilDecision", ...input })}
        />
      );
    return (
      <CemeteryStepForm
        dateName="date"
        dateLabel={t(step === "secondReportPending" ? "cemetery.secondReportOn" : "cemetery.orderOn")}
        hint={
          step === "secondReportPending" && reclaim.earliestSecondReportOn
            ? t("cemetery.earliestSecondReport", { date: formatDate(reclaim.earliestSecondReportOn) })
            : undefined
        }
        submitting={submitting}
        onCancel={close}
        testId="cemetery-reclaim-step"
        onSubmit={(input) =>
          void act(entity, "cemetery.record-reclaim-step", {
            step: step === "secondReportPending" ? "secondReport" : "order",
            ...input,
          })
        }
      />
    );
  };

  const dialogBody = (open: Dialog): ReactNode =>
    matchDiscriminated(open, "kind", {
      grant: () => (
        <CemeteryConcessionForm
          initial={null}
          withGrantDate
          submitting={submitting}
          onCancel={close}
          testId="cemetery-concession-grant"
          onSubmit={(input) => void act(representation, "cemetery.grant-concession", input)}
        />
      ),
      updateConcession: ({ concession }) => (
        <CemeteryConcessionForm
          initial={concession}
          withGrantDate
          submitting={submitting}
          onCancel={close}
          testId="cemetery-concession-update"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.update-concession", input)}
        />
      ),
      renew: ({ concession }) => (
        <>
          <p className="modal-hint">{t("cemetery.renewHint")}</p>
          <CemeteryConcessionForm
            initial={concession}
            withGrantDate={false}
            submitting={submitting}
            onCancel={close}
            testId="cemetery-concession-renew"
            onSubmit={(input) => void act(concessionEntity(concession), "cemetery.renew-concession", input)}
          />
        </>
      ),
      relinquish: ({ concession }) => (
        <CemeteryStepForm
          dateName="relinquishedOn"
          submitting={submitting}
          onCancel={close}
          testId="cemetery-concession-relinquish"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.relinquish-concession", input)}
        />
      ),
      reclaimAfterExpiry: ({ concession }) => (
        <CemeteryStepForm
          dateName="orderOn"
          dateLabel={t("cemetery.orderOn")}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-reclaim-after-expiry"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.reclaim-after-expiry", input)}
        />
      ),
      openAbandonment: ({ concession }) => (
        <CemeteryStepForm
          dateName="firstReportOn"
          dateLabel={t("cemetery.firstReportOn")}
          hint={t("cemetery.abandonmentHint")}
          submitting={submitting}
          onCancel={close}
          testId="cemetery-abandonment-open"
          onSubmit={(input) => void act(concessionEntity(concession), "cemetery.open-abandonment-reclaim", input)}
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
          dateName="cancelledOn"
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

  return (
    <div className="page">
      <PageHeader
        title={t("cemetery.plot", { reference: plot.reference })}
        describesItem
        description={[plot.section, t(`cemetery.status.${plot.status}`)].filter(Boolean).join(" · ")}
      >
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
              <Field label={t("cemetery.kind")}>
                <Select
                  value={kind}
                  onValueChange={(next) => setKind(next as "inGround" | "vault")}
                  disabled={!canUpdatePlot}
                >
                  <SelectTrigger className="w-full" data-testid="cemetery-plot-identity-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inGround">{t("cemetery.kind.inGround")}</SelectItem>
                    <SelectItem value="vault">{t("cemetery.kind.vault")}</SelectItem>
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
                key={`n${plot.version}`}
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
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setDrawing(false)}
                    data-testid="cemetery-outline-cancel"
                  >
                    {t("cemetery.cancelDrawing")}
                  </Button>
                ) : (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setDrawing(true)}
                      data-testid="cemetery-outline-draw"
                    >
                      {t("cemetery.drawOutline")}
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
          {drawing ? <p className="modal-hint">{t("cemetery.drawOutlineHint")}</p> : null}
          {!plot.outline && !drawing ? <p className="page-header-description">{t("cemetery.noOutline")}</p> : null}
          <CemeteryMap
            plots={[plot]}
            selectedId={plot.id}
            drawing={drawing}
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
                title={current.holder?.name ?? ""}
                detail={describeConcession(current)}
                status={{
                  tone:
                    current.expiryStatus === "current"
                      ? "success"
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
                    title={concession.holder?.name ?? ""}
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
                    `${t("cemetery.diedOn")} ${formatDate(burial.diedOn)}`,
                    `${t("cemetery.buriedOn")} ${formatDate(burial.buriedOn)}`,
                    burial.exhumedOn ? `${t("cemetery.exhumedOn")} ${formatDate(burial.exhumedOn)}` : null,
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
                    detail={[
                      reclaim.firstReportOn
                        ? `${t("cemetery.firstReportOn")} ${formatDate(reclaim.firstReportOn)}`
                        : null,
                      reclaim.secondReportOn
                        ? `${t("cemetery.secondReportOn")} ${formatDate(reclaim.secondReportOn)}`
                        : null,
                      reclaim.orderOn ? `${t("cemetery.orderOn")} ${formatDate(reclaim.orderOn)}` : null,
                      reclaim.cancellationReason || null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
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

        <Modal open={dialog !== null} title={dialog ? dialogTitle(dialog) : ""} onClose={() => setDialog(null)}>
          {dialog ? dialogBody(dialog) : null}
        </Modal>
      </div>
    </div>
  );
}
