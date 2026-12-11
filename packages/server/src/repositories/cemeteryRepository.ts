import type { PostgresCemetery, PostgresClient } from "@hall/postgres";
import { administrationCall, administrationRequest } from "../infrastructure/postgres/administrationRequest.js";
import type { RequestContextStore } from "../security/requestContext.js";

type Input<Name extends keyof PostgresCemetery> =
  Parameters<PostgresCemetery[Name]> extends [unknown, ...infer Rest] ? Rest : never;

export function createCemeteryRepository({
  postgresClient,
  requestContext,
}: {
  postgresClient: PostgresClient;
  requestContext: RequestContextStore;
}) {
  const store = postgresClient.cemetery;
  const request = () => administrationRequest(requestContext);
  return {
    listPlots: (...args: Input<"listPlots">) => administrationCall(() => store.listPlots(request(), ...args)),
    openPlot: (...args: Input<"openPlot">) => administrationCall(() => store.openPlot(request(), ...args)),
    listExpiries: (...args: Input<"listExpiries">) => administrationCall(() => store.listExpiries(request(), ...args)),
    listReclaims: () => administrationCall(() => store.listReclaims(request())),
    createPlot: (...args: Input<"createPlot">) => administrationCall(() => store.createPlot(request(), ...args)),
    updatePlot: (...args: Input<"updatePlot">) => administrationCall(() => store.updatePlot(request(), ...args)),
    archivePlot: (...args: Input<"archivePlot">) => administrationCall(() => store.archivePlot(request(), ...args)),
    grantConcession: (...args: Input<"grantConcession">) =>
      administrationCall(() => store.grantConcession(request(), ...args)),
    updateConcession: (...args: Input<"updateConcession">) =>
      administrationCall(() => store.updateConcession(request(), ...args)),
    renewConcession: (...args: Input<"renewConcession">) =>
      administrationCall(() => store.renewConcession(request(), ...args)),
    relinquishConcession: (...args: Input<"relinquishConcession">) =>
      administrationCall(() => store.relinquishConcession(request(), ...args)),
    recordBurial: (...args: Input<"recordBurial">) => administrationCall(() => store.recordBurial(request(), ...args)),
    updateBurial: (...args: Input<"updateBurial">) => administrationCall(() => store.updateBurial(request(), ...args)),
    reclaimAfterExpiry: (...args: Input<"reclaimAfterExpiry">) =>
      administrationCall(() => store.reclaimAfterExpiry(request(), ...args)),
    openAbandonmentReclaim: (...args: Input<"openAbandonmentReclaim">) =>
      administrationCall(() => store.openAbandonmentReclaim(request(), ...args)),
    recordReclaimStep: (...args: Input<"recordReclaimStep">) =>
      administrationCall(() => store.recordReclaimStep(request(), ...args)),
    cancelReclaim: (...args: Input<"cancelReclaim">) =>
      administrationCall(() => store.cancelReclaim(request(), ...args)),
    reclaimCommonGround: (...args: Input<"reclaimCommonGround">) =>
      administrationCall(() => store.reclaimCommonGround(request(), ...args)),
    searchPlots: (...args: Input<"searchPlots">) => administrationCall(() => store.searchPlots(request(), ...args)),
    openPlan: () => administrationCall(() => store.openPlan(request())),
    calibratePlan: (...args: Input<"calibratePlan">) =>
      administrationCall(() => store.calibratePlan(request(), ...args)),
    importSurvey: (...args: Input<"importSurvey">) => administrationCall(() => store.importSurvey(request(), ...args)),
    attachDocument: (...args: Input<"attachDocument">) =>
      administrationCall(() => store.attachDocument(request(), ...args)),
    linkDocument: (...args: Input<"linkDocument">) => administrationCall(() => store.linkDocument(request(), ...args)),
    detachDocument: (...args: Input<"detachDocument">) =>
      administrationCall(() => store.detachDocument(request(), ...args)),
  };
}

export type CemeteryRepository = ReturnType<typeof createCemeteryRepository>;
