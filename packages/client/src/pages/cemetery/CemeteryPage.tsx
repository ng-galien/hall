import type { CemeteryExpiry, CemeteryPlotSummary, CemeteryReclaim, SirenEntity } from "@hall/api-contract";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MapIcon } from "../../components/icons";
import {
  CollectionToolbar,
  EmptyState,
  Modal,
  matchesQuery,
  PageHeader,
  RequestErrorBanner,
  useCollectionView,
} from "../../components/Ui";
import { CreateButton } from "../../components/ui/create-button";
import { ListRow, type ListRowStatusTone, ListRows } from "../../components/ui/list-row";
import { CemeteryMap } from "../../features/cemetery/CemeteryMap";
import { useSubmitting } from "../../hooks/useSubmitting";
import { useI18n } from "../../i18n/I18nProvider";
import { type ApiErrorCode, apiErrorCode } from "../../services/apiClient";
import {
  cemeteryCan,
  listCemeteryExpiries,
  listCemeteryPlots,
  listCemeteryReclaims,
  loadCemeteryRoot,
  runCemeteryAction,
} from "../../services/cemeteryApi";
import { loadCommunePosition } from "../../services/hallSettingsApi";

const tabs = ["plan", "plots", "expiries", "reclaims"] as const;
type CemeteryTab = (typeof tabs)[number];

export const plotStatusTones: Record<CemeteryPlotSummary["status"], ListRowStatusTone> = {
  free: "success",
  conceded: "neutral",
  expired: "action",
  reclaiming: "danger",
};

// @implements-requirement HALL-FR-CEM-020
// @implements-requirement HALL-FR-CEM-090
// @implements-requirement HALL-FR-CEM-140
/** The cemetery: its plan, the register of plots, the concessions that come to expiry and the open reclaims. */
export function CemeteryPage() {
  const { t, formatDate } = useI18n();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab: CemeteryTab = tabs.includes(requestedTab as CemeteryTab) ? (requestedTab as CemeteryTab) : "plan";
  const { submitting, run } = useSubmitting();
  const { query, setQuery } = useCollectionView();
  const [root, setRoot] = useState<SirenEntity | null>(null);
  const [plots, setPlots] = useState<CemeteryPlotSummary[] | null>(null);
  const [expiries, setExpiries] = useState<CemeteryExpiry[]>([]);
  const [reclaims, setReclaims] = useState<CemeteryReclaim[]>([]);
  const [center, setCenter] = useState<[number, number] | null>(null);
  const [error, setError] = useState<ApiErrorCode | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [kind, setKind] = useState<"inGround" | "vault">("inGround");

  const load = useCallback(async () => {
    try {
      const [rootResult, plotList, expiryList, reclaimList] = await Promise.all([
        loadCemeteryRoot(),
        listCemeteryPlots(),
        listCemeteryExpiries(),
        listCemeteryReclaims(),
      ]);
      setRoot(rootResult.representation);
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

  const canCreate = cemeteryCan(root, "cemetery.create-plot");
  const visiblePlots = (plots ?? []).filter((plot) =>
    matchesQuery(query, plot.reference, plot.section, plot.currentConcession?.holder?.name),
  );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await run(async () => {
      try {
        const created = await runCemeteryAction(root, "cemetery.create-plot", {
          reference: String(form.get("reference") ?? "").trim(),
          section: String(form.get("section") ?? "").trim(),
          kind,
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

  return (
    <div className="page">
      <PageHeader title={t("cemetery.title")} hint={t("cemetery.hint")} />
      <div className="page-content">
        <RequestErrorBanner error={error} onDismiss={() => setError(null)} />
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
                {plots.every((plot) => plot.outline === null) ? (
                  <EmptyState testId="cemetery-plan-empty">{t("cemetery.planEmpty")}</EmptyState>
                ) : null}
                <CemeteryMap plots={plots} center={center} onSelect={(id) => navigate(`/cemetery/plots/${id}`)} />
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
                          plot.section,
                          t(`cemetery.kind.${plot.kind}`),
                          plot.currentConcession?.holder?.name,
                          t("cemetery.burialCount", { count: plot.burialCount }),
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
                ) : (
                  <ListRows className="list-full-titles">
                    {expiries.map((expiry) => (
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
                )}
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
                            tone: "action",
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
              <Field label={t("cemetery.section")}>
                <Input name="section" maxLength={80} data-testid="cemetery-plot-section" />
              </Field>
            </FieldRow>
            <Field label={t("cemetery.kind")}>
              <Select value={kind} onValueChange={(next) => setKind(next as "inGround" | "vault")}>
                <SelectTrigger className="w-full" data-testid="cemetery-plot-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="inGround">{t("cemetery.kind.inGround")}</SelectItem>
                  <SelectItem value="vault">{t("cemetery.kind.vault")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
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
