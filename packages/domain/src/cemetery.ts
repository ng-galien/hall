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
/** Read projection only. PostgreSQL owns each transition and rechecks it under lock. */
export function cemeteryConcessionOperations(
  concession: CemeteryConcession,
  reclaims: readonly CemeteryReclaim[],
): CemeteryConcessionOperations {
  const reclaimOpen = reclaims.some(
    (reclaim) => reclaim.concessionId === concession.id && cemeteryReclaimIsOpen(reclaim),
  );
  const temporary = concession.durationYears !== null;
  return matchLiteral(concession.expiryStatus, {
    ended: () => ({
      update: false,
      renew: false,
      relinquish: false,
      reclaimAfterExpiry: false,
      openAbandonmentReclaim: false,
    }),
    current: () => ({
      update: true,
      renew: temporary && !reclaimOpen,
      relinquish: !reclaimOpen,
      reclaimAfterExpiry: false,
      openAbandonmentReclaim: !reclaimOpen,
    }),
    expiringSoon: () => ({
      update: true,
      renew: !reclaimOpen,
      relinquish: !reclaimOpen,
      reclaimAfterExpiry: false,
      openAbandonmentReclaim: !reclaimOpen,
    }),
    expiredRenewable: () => ({
      update: true,
      renew: !reclaimOpen,
      relinquish: !reclaimOpen,
      reclaimAfterExpiry: false,
      openAbandonmentReclaim: !reclaimOpen,
    }),
    reclaimable: () => ({
      update: true,
      renew: false,
      relinquish: !reclaimOpen,
      reclaimAfterExpiry: !reclaimOpen,
      openAbandonmentReclaim: !reclaimOpen,
    }),
  });
}

// @implements-requirement HALL-FR-CEM-010
// @implements-requirement HALL-FR-CEM-050
/** Read projection only: whether the plot accepts a new concession, new deceased persons or archiving. */
export function cemeteryPlotOperations(plot: CemeteryPlotRecord) {
  const active = !plot.archived;
  return {
    update: active,
    archive: active && plot.currentConcession === null,
    grantConcession: active && plot.currentConcession === null,
    recordBurial: active,
  } as const;
}
