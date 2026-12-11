import type { CemeteryConcession, CemeteryPlotRecord, CemeteryReclaim } from "@hall/contracts";
import { matchLiteral } from "./match.js";

export type CemeteryConcessionOperations = Readonly<{
  update: boolean;
  renew: boolean;
  relinquish: boolean;
  reclaimAfterExpiry: boolean;
  openAbandonmentReclaim: boolean;
}>;

/** True while a reclaim waits for its next step. */
export function cemeteryReclaimIsOpen(reclaim: CemeteryReclaim): boolean {
  return matchLiteral(reclaim.step, {
    postingPending: () => true,
    secondReportPending: () => true,
    councilDecisionPending: () => true,
    orderPending: () => true,
    completed: () => false,
    cancelled: () => false,
  });
}

// @implements-requirement HALL-FR-CEM-060
// @implements-requirement HALL-FR-CEM-070
// @implements-requirement HALL-FR-CEM-100
// @implements-requirement HALL-FR-CEM-120
/**
 * Read projection only. PostgreSQL owns each transition and rechecks it under lock. A renewal is
 * offered whatever the expiry status, since an old renewal is entered at the date of its act.
 */
export function cemeteryConcessionOperations(
  concession: CemeteryConcession,
  reclaims: readonly CemeteryReclaim[],
): CemeteryConcessionOperations {
  const reclaimOpen = reclaims.some(
    (reclaim) => reclaim.concessionId === concession.id && cemeteryReclaimIsOpen(reclaim),
  );
  const current = concession.expiryStatus !== "ended";
  const free = current && !reclaimOpen;
  return {
    update: current,
    renew: free && concession.term !== "perpetual",
    relinquish: free,
    reclaimAfterExpiry: free && concession.expiryStatus === "reclaimable",
    openAbandonmentReclaim: free && !concession.maintainedByBequest,
  };
}

// @implements-requirement HALL-FR-CEM-010
// @implements-requirement HALL-FR-CEM-050
// @implements-requirement HALL-FR-CEM-190
/** Read projection only: what the plot accepts. */
export function cemeteryPlotOperations(plot: CemeteryPlotRecord) {
  const active = !plot.archived;
  const unconceded = active && plot.currentConcession === null;
  return {
    update: active,
    archive: unconceded,
    grantConcession: unconceded,
    recordBurial: active,
    reclaimCommonGround:
      unconceded &&
      plot.recordedState === "commonGround" &&
      plot.burials.length > 0 &&
      !plot.reclaims.some((reclaim) => cemeteryReclaimIsOpen(reclaim)),
    attachDocument: active,
  } as const;
}

/** The burials whose date is unknown, which require the attestation of the delay. */
export function cemeteryBurialDelayNeedsAttestation(plot: Pick<CemeteryPlotRecord, "burials">): boolean {
  return plot.burials.some((burial) => burial.buriedOn === null);
}
