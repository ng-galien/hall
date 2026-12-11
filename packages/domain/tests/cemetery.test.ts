import type { CemeteryConcession, CemeteryPlotRecord, CemeteryReclaim } from "@hall/contracts";
import { describe, expect, it } from "vitest";
import {
  cemeteryBurialDelayNeedsAttestation,
  cemeteryConcessionOperations,
  cemeteryPlotOperations,
  cemeteryReclaimIsOpen,
} from "../src/cemetery.js";
import { cemeteryOutlineOnMap, cemeteryPlanTransform } from "../src/cemeteryPlan.js";
import { cemeterySurveyMentionReading, readCemeterySurvey, readCemeterySurveyFile } from "../src/cemeterySurvey.js";

const concession = (overrides: Partial<CemeteryConcession> = {}): CemeteryConcession => ({
  id: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0001",
  plotId: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0002",
  holderContactId: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0003",
  holderName: "",
  holder: null,
  kind: "family",
  beneficiaries: "",
  term: "fixed",
  durationYears: 15,
  grantedOn: "2012-03-01",
  expiresOn: "2027-03-01",
  amountPaid: null,
  deedNumber: "",
  maintainedByBequest: false,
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
  step: "postingPending",
  firstReportOn: "2026-01-15",
  notorietyActOn: null,
  burialDelayAttested: false,
  postingStartedOn: null,
  latestPostingStartOn: "2026-01-23",
  postingCertifiedOn: null,
  secondReportOn: null,
  earliestSecondReportOn: null,
  councilDecisionId: null,
  councilMeetingOn: null,
  earliestCouncilMeetingOn: null,
  orderOn: null,
  cancelledOn: null,
  cancellationReason: "",
  version: 1,
};

describe("cemetery concession operations", () => {
  // @verifies-requirement HALL-FR-CEM-060
  it("offers the renewal of any current non-perpetual concession, an old register included", () => {
    expect(cemeteryConcessionOperations(concession(), []).renew).toBe(true);
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "reclaimable" }), []).renew).toBe(true);
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "undetermined", grantedOn: null }), []).renew).toBe(
      true,
    );
    expect(
      cemeteryConcessionOperations(concession({ term: "perpetual", durationYears: null, expiresOn: null }), []).renew,
    ).toBe(false);
  });

  // @verifies-requirement HALL-FR-CEM-100
  it("offers the reclaim after expiry only for a reclaimable concession", () => {
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "reclaimable" }), []).reclaimAfterExpiry).toBe(true);
    expect(cemeteryConcessionOperations(concession({ expiryStatus: "expiredRenewable" }), []).reclaimAfterExpiry).toBe(
      false,
    );
  });

  // @verifies-requirement HALL-FR-CEM-110
  it("offers no abandonment reclaim of a concession maintained under a legacy", () => {
    expect(cemeteryConcessionOperations(concession({ maintainedByBequest: true }), []).openAbandonmentReclaim).toBe(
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

const square = (x: number, y: number): [number, number][] => [
  [x, y],
  [x + 80, y],
  [x + 80, y + 120],
  [x, y + 120],
];

describe("cemetery survey", () => {
  // @verifies-requirement HALL-FR-CEM-150
  it("reads the bare survey list: numbers, name, mention, state, places and a closed outline", () => {
    const reading = readCemeterySurvey([
      { number: "1", handwritten: "", name: "Sans nom indiqué", source_note: "", polygon: square(100, 400) },
      {
        number: "2",
        handwritten: "116",
        name: "Famille Aubépine",
        source_note: "Mention imprimée « LIBRE ».",
        polygon: square(190, 400),
      },
      {
        number: "3",
        handwritten: "",
        name: "",
        source_note: "Mention imprimée « 2 places ».",
        polygon: square(280, 400),
      },
      {
        number: "4",
        handwritten: "",
        name: "",
        source_note: "Mention imprimée « Reprise ».",
        polygon: square(370, 400),
      },
    ]);
    if (!reading.ok) throw new Error("survey refused");
    expect(reading.survey.landmarks).toBeNull();
    expect(
      reading.survey.plots.map(({ reference, handwrittenNumber, planName, recordedState, places }) => ({
        reference,
        handwrittenNumber,
        planName,
        recordedState,
        places,
      })),
    ).toEqual([
      { reference: "1", handwrittenNumber: "", planName: "", recordedState: "unidentified", places: null },
      { reference: "2", handwrittenNumber: "116", planName: "Famille Aubépine", recordedState: "free", places: null },
      { reference: "3", handwrittenNumber: "", planName: "", recordedState: "unidentified", places: 2 },
      { reference: "4", handwrittenNumber: "", planName: "", recordedState: "reclaimed", places: null },
    ]);
    expect(reading.survey.plots[0]?.outline.coordinates[0]).toHaveLength(5);
  });

  // @verifies-requirement HALL-FR-CEM-150
  it("refuses a survey that repeats a printed number and keeps its landmarks otherwise", () => {
    const refused = readCemeterySurvey({
      plots: [
        { number: "60-E", handwritten: "", name: "", source_note: "", polygon: square(0, 0) },
        { number: "60-e", handwritten: "", name: "", source_note: "", polygon: square(100, 0) },
      ],
    });
    expect(refused.ok).toBe(false);
    const accepted = readCemeterySurvey({
      plots: [{ number: "60-E", handwritten: "", name: "", source_note: "", polygon: square(0, 0) }],
      landmarks: [{ kind: "building", name: "Église", polygon: square(500, 0) }],
    });
    expect(accepted.ok && accepted.survey.landmarks?.[0]?.kind).toBe("building");
  });
});

describe("cemetery survey file", () => {
  // @verifies-requirement HALL-FR-CEM-150
  it("names every refused line with its number and its reason", () => {
    const reading = readCemeterySurveyFile({
      plots: [
        { number: "X1", polygon: square(0, 0) },
        { number: "X1", polygon: square(100, 0) },
        { name: "sans numéro", polygon: square(200, 0) },
        {
          number: 7,
          polygon: [
            [0, 0],
            [1, 1],
          ],
        },
      ],
    });
    expect(reading.ok).toBe(false);
    expect(!reading.ok && reading.errors).toEqual([
      { part: "plot", line: 3, number: null, reason: "missingNumber", previousLine: null },
      { part: "plot", line: 4, number: "7", reason: "invalidOutline", previousLine: null },
    ]);
    const duplicate = readCemeterySurveyFile([
      { number: "X1", polygon: square(0, 0) },
      { number: "X1", polygon: square(100, 0) },
    ]);
    expect(!duplicate.ok && duplicate.errors).toEqual([
      { part: "plot", line: 2, number: "X1", reason: "duplicateNumber", previousLine: 1 },
    ]);
    expect(readCemeterySurveyFile("texte").ok).toBe(false);
  });
});

describe("cemetery plan calibration", () => {
  // @verifies-requirement HALL-FR-CEM-160
  it("places the plan on the map from two control points and reports residuals from three", () => {
    const transform = cemeteryPlanTransform([
      { plan: [0, 0], map: [6.0, 46.7] },
      { plan: [1000, 0], map: [6.001, 46.7] },
    ]);
    if (!transform) throw new Error("no transform");
    const [longitude, latitude] = transform.toMap([500, 0]);
    expect(longitude).toBeCloseTo(6.0005, 6);
    expect(latitude).toBeCloseTo(46.7, 6);
    const below = transform.toMap([0, 1000]);
    expect(below[1]).toBeLessThan(46.7);
    const fitted = cemeteryPlanTransform([
      { plan: [0, 0], map: [6.0, 46.7] },
      { plan: [1000, 0], map: [6.001, 46.7] },
      { plan: [0, 1000], map: [6.0, 46.69931] },
    ]);
    expect(fitted?.residualsInMetres).toHaveLength(3);
    expect(Math.max(...(fitted?.residualsInMetres ?? [Infinity]))).toBeLessThan(5);
    expect(cemeteryPlanTransform([{ plan: [0, 0], map: [6, 46.7] }])).toBeNull();
  });
});

const plot = (overrides: Partial<CemeteryPlotRecord> = {}): CemeteryPlotRecord => ({
  id: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0002",
  reference: "A-1",
  handwrittenNumber: "",
  planName: "",
  mention: "",
  section: "",
  kind: null,
  places: null,
  recordedState: "commonGround",
  notes: "",
  outline: null,
  archived: false,
  status: "free",
  currentConcession: null,
  burialCount: 1,
  version: 1,
  concessions: [],
  burials: [burial()],
  reclaims: [],
  documents: [],
  canManage: true,
  ...overrides,
});

function burial(overrides: Partial<CemeteryPlotRecord["burials"][number]> = {}): CemeteryPlotRecord["burials"][number] {
  return {
    id: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0005",
    plotId: "6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0002",
    lastName: "Martin",
    firstName: "Jeanne",
    birthName: "",
    bornOn: null,
    diedOn: null,
    buriedOn: "2001-05-04",
    exhumedOn: null,
    diedForFrance: false,
    notes: "",
    version: 1,
    ...overrides,
  };
}

describe("cemetery reclaim steps", () => {
  // @verifies-requirement HALL-FR-CEM-110
  it("keeps a reclaim open until it is completed or cancelled", () => {
    const steps = [
      "postingPending",
      "secondReportPending",
      "councilDecisionPending",
      "orderPending",
      "completed",
      "cancelled",
    ] as const;
    expect(steps.map((step) => cemeteryReclaimIsOpen({ ...openReclaim, step }))).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("cemetery plot operations", () => {
  // @verifies-requirement HALL-FR-CEM-010
  // @verifies-requirement HALL-FR-CEM-050
  // @verifies-requirement HALL-FR-CEM-190
  it("offers the common-ground reclaim of an unconceded plot with burials and no open reclaim", () => {
    expect(cemeteryPlotOperations(plot())).toEqual({
      update: true,
      archive: true,
      grantConcession: true,
      recordBurial: true,
      reclaimCommonGround: true,
      attachDocument: true,
    });
    expect(cemeteryPlotOperations(plot({ burials: [] })).reclaimCommonGround).toBe(false);
    expect(cemeteryPlotOperations(plot({ recordedState: "free" })).reclaimCommonGround).toBe(false);
    expect(
      cemeteryPlotOperations(plot({ reclaims: [{ ...openReclaim, concessionId: null }] })).reclaimCommonGround,
    ).toBe(false);
    expect(
      cemeteryPlotOperations(plot({ reclaims: [{ ...openReclaim, concessionId: null, step: "completed" }] }))
        .reclaimCommonGround,
    ).toBe(true);
  });

  // @verifies-requirement HALL-FR-CEM-050
  it("offers no second concession on a conceded plot and nothing on an archived plot", () => {
    expect(cemeteryPlotOperations(plot({ currentConcession: concession() }))).toMatchObject({
      update: true,
      archive: false,
      grantConcession: false,
      reclaimCommonGround: false,
    });
    expect(Object.values(cemeteryPlotOperations(plot({ archived: true })))).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  // @verifies-requirement HALL-FR-CEM-110
  it("asks for the burial delay attestation when a burial date is unknown", () => {
    expect(cemeteryBurialDelayNeedsAttestation(plot())).toBe(false);
    expect(cemeteryBurialDelayNeedsAttestation(plot({ burials: [burial(), burial({ buriedOn: null })] }))).toBe(true);
  });
});

describe("cemetery survey refusals", () => {
  // @verifies-requirement HALL-FR-CEM-150
  it("reads the places of a mention only between one and fifty", () => {
    expect(cemeterySurveyMentionReading("Mention imprimée « 0 place ».")).toEqual({
      recordedState: "unidentified",
      places: null,
    });
    expect(cemeterySurveyMentionReading("Mention imprimée « 60 places ».").places).toBeNull();
    expect(cemeterySurveyMentionReading("LIBRE, 4 places")).toEqual({ recordedState: "free", places: 4 });
  });

  // @verifies-requirement HALL-FR-CEM-150
  it("refuses an empty survey, a file without plots and a landmark without outline", () => {
    expect(readCemeterySurvey([])).toEqual({ ok: false, issues: [{ path: ["plots"], message: "empty_survey" }] });
    expect(readCemeterySurveyFile({ plots: [] })).toEqual({
      ok: false,
      errors: [{ part: "file", line: null, number: null, reason: "emptySurvey", previousLine: null }],
    });
    expect(readCemeterySurveyFile({ landmarks: [] })).toEqual({
      ok: false,
      errors: [{ part: "file", line: null, number: null, reason: "notASurvey", previousLine: null }],
    });
    expect(readCemeterySurveyFile({ plots: "liste" })).toEqual({
      ok: false,
      errors: [{ part: "file", line: null, number: null, reason: "notASurvey", previousLine: null }],
    });
    const landmark = readCemeterySurveyFile({
      plots: [{ number: "1", polygon: square(0, 0) }],
      landmarks: [{ kind: "building", name: "Église" }],
    });
    expect(!landmark.ok && landmark.errors).toEqual([
      { part: "landmark", line: 1, number: null, reason: "invalidOutline", previousLine: null },
    ]);
    const value = readCemeterySurveyFile([{ number: "1", name: 3, polygon: square(0, 0) }]);
    expect(!value.ok && value.errors).toEqual([
      { part: "plot", line: 1, number: "1", reason: "invalidValue", previousLine: null },
    ]);
  });

  // @verifies-requirement HALL-FR-CEM-150
  it("keeps an outline already closed by the survey", () => {
    const closed = [...square(0, 0), [0, 0] as [number, number]];
    const reading = readCemeterySurveyFile([{ number: "1", polygon: closed }]);
    expect(reading.ok && reading.survey.plots[0]?.outline.coordinates[0]).toHaveLength(5);
  });
});

describe("cemetery plan on the map", () => {
  // @verifies-requirement HALL-FR-CEM-160
  it("refuses control points that are all the same plan point and places an outline on the map", () => {
    expect(
      cemeteryPlanTransform([
        { plan: [10, 10], map: [6.0, 46.7] },
        { plan: [10, 10], map: [6.001, 46.7] },
      ]),
    ).toBeNull();
    const transform = cemeteryPlanTransform([
      { plan: [0, 0], map: [6.0, 46.7] },
      { plan: [1000, 0], map: [6.001, 46.7] },
    ]);
    if (!transform) throw new Error("no transform");
    expect(transform.metresPerPlanUnit).toBeGreaterThan(0);
    const outline = cemeteryOutlineOnMap({ type: "Polygon", coordinates: [square(0, 0)] }, transform);
    expect(outline.type).toBe("Polygon");
    expect(outline.coordinates[0]?.[0]?.[0]).toBeCloseTo(6.0, 6);
    expect(outline.coordinates[0]).toHaveLength(4);
  });
});
