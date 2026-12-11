import type {
  CemeteryControlPoint,
  CemeteryExpiry,
  CemeteryPlotSummary,
  CemeteryReclaim,
  CemeterySearchResult,
  SirenEntity,
} from "@hall/api-contract";
import type { CemeterySurveyError } from "@hall/domain";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { SearchInput } from "@/components/ui/search-input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CenterOnFeatureIcon, MapIcon, UploadIcon } from "../../components/icons";
import {
  CollectionToolbar,
  EmptyState,
  Modal,
  PageHeader,
  RequestErrorBanner,
  useCollectionView,
} from "../../components/Ui";
import { CreateButton } from "../../components/ui/create-button";
import { ListRow, type ListRowStatusTone, ListRows } from "../../components/ui/list-row";
import { CemeteryCalibration } from "../../features/cemetery/CemeteryCalibration";
import { CemeteryMap } from "../../features/cemetery/CemeteryMap";
import { useSubmitting } from "../../hooks/useSubmitting";
import { useI18n } from "../../i18n/I18nProvider";
import { ApiError, type ApiErrorCode, apiErrorCode } from "../../services/apiClient";
import {
  type CemeteryPlanView,
  calibrateCemeteryPlan,
  cemeteryCan,
  importCemeterySurvey,
  listCemeteryExpiries,
  listCemeteryPlots,
  listCemeteryReclaims,
  loadCemeteryPlan,
  loadCemeteryRoot,
  runCemeteryAction,
  searchCemetery,
} from "../../services/cemeteryApi";
import { loadCommunePosition } from "../../services/hallSettingsApi";

const tabs = ["plan", "plots", "expiries", "reclaims"] as const;
type CemeteryTab = (typeof tabs)[number];

export const plotStatusTones: Record<CemeteryPlotSummary["status"], ListRowStatusTone> = {
  conceded: "neutral",
  expired: "action",
  reclaiming: "danger",
  free: "success",
  reclaimed: "success",
  commonGround: "neutral",
  unidentified: "neutral",
};

// @implements-requirement HALL-FR-CEM-020
// @implements-requirement HALL-FR-CEM-090
// @implements-requirement HALL-FR-CEM-140
// @implements-requirement HALL-FR-CEM-150
// @implements-requirement HALL-FR-CEM-160
// @implements-requirement HALL-FR-CEM-170
/** The cemetery: its plan and its search, the register of plots, the concessions to renew and the open reclaims. */
export function CemeteryPage() {
  const { t, formatDate } = useI18n();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab: CemeteryTab = tabs.includes(requestedTab as CemeteryTab) ? (requestedTab as CemeteryTab) : "plan";
  const { submitting, run } = useSubmitting();
  const { query, setQuery } = useCollectionView();
  const [root, setRoot] = useState<SirenEntity | null>(null);
  const [plan, setPlan] = useState<CemeteryPlanView | null>(null);
  const [plots, setPlots] = useState<CemeteryPlotSummary[] | null>(null);
  const [expiries, setExpiries] = useState<CemeteryExpiry[]>([]);
  const [reclaims, setReclaims] = useState<CemeteryReclaim[]>([]);
  const [center, setCenter] = useState<[number, number] | null>(null);
  const [error, setError] = useState<ApiErrorCode | null>(null);
  const [imported, setImported] = useState<string | null>(null);
  const [surveyErrors, setSurveyErrors] = useState<readonly CemeterySurveyError[]>([]);
  const [listResults, setListResults] = useState<CemeterySearchResult[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<CemeterySearchResult[] | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const surveyRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const [rootResult, planView, plotList, expiryList, reclaimList] = await Promise.all([
        loadCemeteryRoot(),
        loadCemeteryPlan(),
        listCemeteryPlots(),
        listCemeteryExpiries(),
        listCemeteryReclaims(),
      ]);
      setRoot(rootResult.representation);
      setPlan(planView);
      setPlots(plotList);
      setExpiries(expiryList);
      setReclaims(reclaimList);
      setError(null);
    } catch (caught) {
      setError(apiErrorCode(caught));
      setPlots((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadCommunePosition()
      .then((position) => setCenter(position ?? null))
      .catch(() => setCenter(null));
  }, [load]);

  useEffect(() => {
    const words = search.trim();
    if (!words) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchCemetery(words)
        .then((found) => {
          setResults(found);
          setFocusId(found[0]?.id ?? null);
        })
        .catch((caught) => setError(apiErrorCode(caught)));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const words = query.trim();
    if (!words) {
      setListResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchCemetery(words)
        .then(setListResults)
        .catch((caught) => setError(apiErrorCode(caught)));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const canCreate = cemeteryCan(root, "cemetery.create-plot");
  const canImport = cemeteryCan(plan?.representation ?? null, "cemetery.import-survey");
  const canCalibrate = cemeteryCan(plan?.representation ?? null, "cemetery.calibrate-plan");
  const plotsById = new Map((plots ?? []).map((plot) => [plot.id, plot]));
  const visiblePlots =
    query.trim() === ""
      ? (plots ?? [])
      : (listResults ?? []).flatMap((result) => {
          const plot = plotsById.get(result.id);
          return plot ? [plot] : [];
        });
  const listMatches = new Map((listResults ?? []).map((result) => [result.id, result]));
  const datedExpiries = expiries.filter((expiry) => expiry.expiryStatus !== "undetermined");
  const undeterminedExpiries = expiries.filter((expiry) => expiry.expiryStatus === "undetermined");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await run(async () => {
      try {
        const created = await runCemeteryAction(root, "cemetery.create-plot", {
          reference: String(form.get("reference") ?? "").trim(),
          handwrittenNumber: String(form.get("handwrittenNumber") ?? "").trim(),
          planName: "",
          mention: "",
          section: String(form.get("section") ?? "").trim(),
          kind: null,
          places: null,
          recordedState: "free",
          notes: "",
          outline: null,
        });
        setAddOpen(false);
        navigate(`/cemetery/plots/${created.plot.id}`);
      } catch (caught) {
        setError(apiErrorCode(caught));
      }
    });
  };

  const importSurvey = (file: File) =>
    run(async () => {
      try {
        setImported(null);
        setSurveyErrors([]);
        const survey: unknown = JSON.parse(await file.text());
        const result = await importCemeterySurvey(plan?.representation ?? null, survey);
        setImported(
          [
            t("cemetery.surveyImported", {
              created: result.created,
              updated: result.updated,
              unchanged: result.unchanged,
            }),
            result.landmarks ? t("cemetery.surveyLandmarks", { count: result.landmarks }) : null,
          ]
            .filter(Boolean)
            .join(" "),
        );
        await load();
      } catch (caught) {
        if (caught instanceof SyntaxError)
          setSurveyErrors([{ part: "file", line: null, number: null, reason: "notASurvey", previousLine: null }]);
        else if (caught instanceof ApiError && caught.code === "cemetery_survey_invalid")
          setSurveyErrors(caught.problemErrors as CemeterySurveyError[]);
        else setError(apiErrorCode(caught));
      }
    });

  const saveCalibration = (controlPoints: CemeteryControlPoint[]) =>
    run(async () => {
      try {
        setPlan(await calibrateCemeteryPlan(plan?.representation ?? null, controlPoints));
        setCalibrating(false);
      } catch (caught) {
        setError(apiErrorCode(caught));
      }
    });

  const surveyErrorText = (entry: CemeterySurveyError) =>
    [
      entry.line === null
        ? null
        : t(entry.part === "landmark" ? "cemetery.surveyError.landmarkLine" : "cemetery.surveyError.line", {
            line: entry.line,
          }),
      entry.number ? t("cemetery.surveyError.number", { number: entry.number }) : null,
      t(`cemetery.surveyError.${entry.reason}`, { line: entry.previousLine ?? "" }),
    ]
      .filter(Boolean)
      .join(" · ");

  const matchText = (result: CemeterySearchResult) =>
    result.matches
      .filter((match) => match.field !== "reference" && match.field !== "handwrittenNumber")
      .map((match) => `${t(`cemetery.searchField.${match.field}`)} ${match.text}`)
      .join(" · ");

  return (
    <div className="page">
      <PageHeader title={t("cemetery.title")} hint={t("cemetery.hint")} />
      <div className="page-content">
        <RequestErrorBanner error={error} onDismiss={() => setError(null)} />
        {imported ? (
          <p className="cemetery-import-result" role="status" data-testid="cemetery-survey-result">
            {imported}
          </p>
        ) : null}
        {surveyErrors.length > 0 ? (
          <div className="cemetery-survey-errors" role="alert" data-testid="cemetery-survey-errors">
            <strong>{t("error.cemetery_survey_invalid")}</strong>
            <ul>
              {surveyErrors.map((entry) => (
                <li key={`${entry.part}:${entry.line}:${entry.reason}:${entry.number}`}>{surveyErrorText(entry)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <Tabs value={tab} onValueChange={(next) => setSearchParams({ tab: next }, { replace: true })}>
          <TabsList>
            {tabs.map((entry) => (
              <TabsTrigger key={entry} value={entry} data-testid={`cemetery-tab-${entry}`}>
                {t(`cemetery.tab.${entry}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          {plots === null ? (
            <LoadingIndicator size="zone" label={t("common.loading")} />
          ) : (
            <>
              <TabsContent value="plan">
                {calibrating && plan ? (
                  <CemeteryCalibration
                    plots={plots}
                    landmarks={plan.plan.landmarks}
                    initial={plan.plan.calibration.controlPoints}
                    center={center}
                    submitting={submitting}
                    onSave={(controlPoints) => void saveCalibration(controlPoints)}
                    onCancel={() => setCalibrating(false)}
                  />
                ) : (
                  <div className="cemetery-plan">
                    <div className="collection-toolbar">
                      <SearchInput
                        type="search"
                        value={search}
                        placeholder={t("cemetery.searchPlaceholder")}
                        aria-label={t("cemetery.search")}
                        onChange={(event) => setSearch(event.currentTarget.value)}
                        data-testid="cemetery-search"
                      />
                      <div className="collection-toolbar-side">
                        {canImport ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={submitting}
                              onClick={() => surveyRef.current?.click()}
                              data-testid="cemetery-survey-import"
                            >
                              <UploadIcon aria-hidden="true" />
                              {t("cemetery.importSurvey")}
                            </Button>
                            <input
                              ref={surveyRef}
                              type="file"
                              accept="application/json,.json"
                              hidden
                              data-testid="cemetery-survey-file"
                              onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                if (file) void importSurvey(file);
                              }}
                            />
                          </>
                        ) : null}
                        {canCalibrate ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setCalibrating(true)}
                            data-testid="cemetery-calibrate"
                          >
                            <CenterOnFeatureIcon aria-hidden="true" />
                            {t("cemetery.calibratePlan")}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {results !== null ? (
                      results.length === 0 ? (
                        <EmptyState testId="cemetery-search-empty">{t("common.noSearchResults")}</EmptyState>
                      ) : (
                        <ListRows className="cemetery-search-results" data-testid="cemetery-search-results">
                          {results.map((result) => (
                            <ListRow
                              key={result.id}
                              to={`/cemetery/plots/${result.id}`}
                              openFromTitle
                              openTestId={`cemetery-search-open-${result.id}`}
                              openLabel={t("cemetery.openPlot", { reference: result.reference })}
                              title={result.reference}
                              detail={[
                                result.handwrittenNumber
                                  ? t("cemetery.handwrittenNumberShort", { number: result.handwrittenNumber })
                                  : null,
                                matchText(result) || result.planName || null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              status={{
                                tone: plotStatusTones[result.status],
                                label: t(`cemetery.status.${result.status}`),
                              }}
                              action={
                                <Button
                                  type="button"
                                  variant={focusId === result.id ? "secondary" : "plain"}
                                  aria-pressed={focusId === result.id}
                                  onClick={() => setFocusId(result.id)}
                                  data-testid={`cemetery-search-locate-${result.id}`}
                                >
                                  <MapIcon aria-hidden="true" />
                                  {t("cemetery.locate")}
                                </Button>
                              }
                            />
                          ))}
                        </ListRows>
                      )
                    ) : null}
                    {plots.every((plot) => plot.outline === null) ? (
                      <EmptyState testId="cemetery-plan-empty">{t("cemetery.planEmpty")}</EmptyState>
                    ) : null}
                    <CemeteryMap
                      plots={plots}
                      landmarks={plan?.plan.landmarks ?? []}
                      focusId={results === null ? null : focusId}
                      onSelect={(id) => navigate(`/cemetery/plots/${id}`)}
                    />
                  </div>
                )}
              </TabsContent>
              <TabsContent value="plots">
                <CollectionToolbar query={query} onQueryChange={setQuery}>
                  <CreateButton
                    testId="cemetery-plot-add"
                    options={
                      canCreate
                        ? [
                            {
                              id: "plot",
                              label: t("cemetery.addPlot"),
                              Icon: MapIcon,
                              nature: "data",
                              onSelect: () => setAddOpen(true),
                            },
                          ]
                        : []
                    }
                  />
                </CollectionToolbar>
                {visiblePlots.length === 0 ? (
                  <EmptyState testId="cemetery-plots-empty">
                    {t(plots.length === 0 ? "cemetery.plotsEmpty" : "common.noSearchResults")}
                  </EmptyState>
                ) : (
                  <ListRows className="list-full-titles">
                    {visiblePlots.map((plot) => (
                      <ListRow
                        key={plot.id}
                        to={`/cemetery/plots/${plot.id}`}
                        openFromTitle
                        openTestId={`cemetery-plot-open-${plot.id}`}
                        openLabel={t("cemetery.openPlot", { reference: plot.reference })}
                        title={plot.reference}
                        detail={[
                          plot.handwrittenNumber
                            ? t("cemetery.handwrittenNumberShort", { number: plot.handwrittenNumber })
                            : null,
                          plot.planName,
                          plot.mention,
                          plot.section,
                          plot.kind ? t(`cemetery.kind.${plot.kind}`) : null,
                          plot.currentConcession?.holder?.name,
                          plot.burialCount > 0 ? t("cemetery.burialCount", { count: plot.burialCount }) : null,
                          (() => {
                            const found = listMatches.get(plot.id);
                            return found ? matchText(found) || null : null;
                          })(),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        status={{
                          tone: plotStatusTones[plot.status],
                          label: t(`cemetery.status.${plot.status}`),
                          testId: `cemetery-plot-status-${plot.id}`,
                        }}
                      />
                    ))}
                  </ListRows>
                )}
              </TabsContent>
              <TabsContent value="expiries">
                {expiries.length === 0 ? (
                  <EmptyState testId="cemetery-expiries-empty">{t("cemetery.expiriesEmpty")}</EmptyState>
                ) : null}
                {datedExpiries.length > 0 ? (
                  <ListRows className="list-full-titles">
                    {datedExpiries.map((expiry) => (
                      <ListRow
                        key={expiry.id}
                        to={`/cemetery/plots/${expiry.plot.id}`}
                        openFromTitle
                        openTestId={`cemetery-expiry-open-${expiry.id}`}
                        openLabel={t("cemetery.openPlot", { reference: expiry.plot.reference })}
                        title={expiry.plot.reference}
                        detail={[
                          expiry.holder?.name,
                          expiry.expiresOn ? `${t("cemetery.expiresOn")} ${formatDate(expiry.expiresOn)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        status={{
                          tone: expiry.expiryStatus === "expiringSoon" ? "action" : "danger",
                          label: t(`cemetery.expiry.${expiry.expiryStatus}`),
                          testId: `cemetery-expiry-status-${expiry.id}`,
                        }}
                      />
                    ))}
                  </ListRows>
                ) : null}
                {undeterminedExpiries.length > 0 ? (
                  <>
                    <h3 className="cemetery-subtitle">{t("cemetery.expiry.undeterminedList")}</h3>
                    <ListRows className="list-full-titles" data-testid="cemetery-expiries-undetermined">
                      {undeterminedExpiries.map((expiry) => (
                        <ListRow
                          key={expiry.id}
                          to={`/cemetery/plots/${expiry.plot.id}`}
                          openFromTitle
                          openTestId={`cemetery-expiry-open-${expiry.id}`}
                          openLabel={t("cemetery.openPlot", { reference: expiry.plot.reference })}
                          title={expiry.plot.reference}
                          detail={expiry.holder?.name ?? t("cemetery.holderUnknown")}
                          status={{
                            tone: "neutral",
                            label: t("cemetery.expiry.undetermined"),
                            testId: `cemetery-expiry-status-${expiry.id}`,
                          }}
                        />
                      ))}
                    </ListRows>
                  </>
                ) : null}
              </TabsContent>
              <TabsContent value="reclaims">
                {reclaims.length === 0 ? (
                  <EmptyState testId="cemetery-reclaims-empty">{t("cemetery.reclaimsEmpty")}</EmptyState>
                ) : (
                  <ListRows className="list-full-titles">
                    {reclaims
                      .flatMap(({ plot, ...reclaim }) => (plot ? [{ ...reclaim, plot }] : []))
                      .map((reclaim) => (
                        <ListRow
                          key={reclaim.id}
                          to={`/cemetery/plots/${reclaim.plot.id}`}
                          openFromTitle
                          openTestId={`cemetery-reclaim-open-${reclaim.id}`}
                          openLabel={t("cemetery.openPlot", { reference: reclaim.plot.reference })}
                          title={reclaim.plot.reference}
                          detail={t(`cemetery.reclaimKind.${reclaim.kind}`)}
                          status={{
                            tone: reclaim.step === "completed" || reclaim.step === "cancelled" ? "neutral" : "action",
                            label: t(`cemetery.step.${reclaim.step}`),
                            testId: `cemetery-reclaim-step-${reclaim.id}`,
                          }}
                        />
                      ))}
                  </ListRows>
                )}
              </TabsContent>
            </>
          )}
        </Tabs>
        <Modal open={canCreate && addOpen} title={t("cemetery.addPlot")} onClose={() => setAddOpen(false)}>
          <form className="modal-form" onSubmit={submit} data-testid="cemetery-plot-create-form">
            <FieldRow>
              <Field label={t("cemetery.reference")}>
                <Input name="reference" required maxLength={40} data-testid="cemetery-plot-reference" />
              </Field>
              <Field label={t("cemetery.handwrittenNumber")}>
                <Input name="handwrittenNumber" maxLength={40} data-testid="cemetery-plot-handwritten" />
              </Field>
              <Field label={t("cemetery.section")}>
                <Input name="section" maxLength={80} data-testid="cemetery-plot-section" />
              </Field>
            </FieldRow>
            <div className="dialog-actions">
              <Button variant="secondary" type="button" onClick={() => setAddOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={submitting}
                pending={submitting}
                data-testid="cemetery-plot-create-submit"
              >
                {t("common.create")}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </div>
  );
}
