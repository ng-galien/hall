import type { CemeteryConcession, CemeteryReclaim } from "@hall/contracts";
import { describe, expect, it } from "vitest";
import { cemeteryConcessionOperations } from "../src/cemetery.js";

const concession = (overrides: Partial<CemeteryConcession> = {}): CemeteryConcession => ({
  id: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0001",
  plotId: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0002",
  holderContactId: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0003",
  holder: null,
  kind: "family",
  beneficiaries: "",
  durationYears: 15,
  grantedOn: "2012-03-01",
  expiresOn: "2027-03-01",
  amountPaid: null,
  deedNumber: "",
  renewsConcessionId: null,
  endedOn: null,
  endReason: null,
  expiryStatus: "current",
  version: 1,
  ...overrides,
});

const openReclaim: CemeteryReclaim = {
  id: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0004",
  concessionId: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0001",
  plot: null,
  kind: "abandonment",
  step: "secondReportPending",
  firstReportOn: "2026-01-15",
  secondReportOn: null,
  earliestSecondReportOn: "2029-01-15",
  councilDecisionId: null,
  orderOn: null,
  cancelledOn: null,
  cancellationReason: "",
  version: 1,
};

describe("cemetery concession operations", () => {
  // @verifies-requirement HALL-FR-CEM-060
  it("offers renewal of a temporary concession until two years after expiry, never of a perpetual one", () => {
    expect(cemeteryConcessionOperations(concession(), []).renew).toBe(true);
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "expiredRenewable" }), []).renew).toBe(true);
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "reclaimable" }), []).renew).toBe(false);
    expect(cemeteryConcessionOperations(concession({ durationYears: null, expiresOn: null }), []).renew).toBe(false);
  });

  // @verifies-requirement HALL-FR-CEM-100
  it("offers the reclaim after expiry only for a reclaimable concession", () => {
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "reclaimable" }), []).reclaimAfterExpiry).toBe(true);
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "expiredRenewable" }), []).reclaimAfterExpiry).toBe(
      false,
    );
  });

  // @verifies-requirement HALL-FR-CEM-120
  it("offers no second reclaim, renewal or relinquishment while a reclaim is open", () => {
    const operations = cemeteryConcessionOperations(concession(), [openReclaim]);
    expect(operations).toMatchObject({ openAbandonmentReclaim: false, renew: false, relinquish: false, update: true });
  });

  // @verifies-requirement HALL-FR-CEM-070
  it("offers nothing on an ended concession", () => {
    expect(
      Object.values(cemeteryConcessionOperations(concession({ expiryStatus: "ended", endedOn: "2027-03-01" }), [])),
    ).toEqual([false, false, false, false, false]);
  });
});
