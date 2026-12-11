import { z } from "zod";

const cemeteryDateSchema = z.iso.date();
const version = z.number().int().positive();

// @implements-requirement HALL-FR-CEM-010
export const cemeteryPlotKindSchema = z.enum(["inGround", "vault"]);
// @implements-requirement HALL-FR-CEM-200
export const cemeteryRecordedStateSchema = z.enum(["unidentified", "free", "reclaimed", "commonGround"]);
// @implements-requirement HALL-FR-CEM-020
export const cemeteryPlotStatusSchema = z.enum([
  "conceded",
  "expired",
  "reclaiming",
  "unidentified",
  "free",
  "reclaimed",
  "commonGround",
]);
// @implements-requirement HALL-FR-CEM-030
export const cemeteryConcessionKindSchema = z.enum(["individual", "collective", "family"]);
// @implements-requirement HALL-FR-CEM-040
export const cemeteryConcessionTermSchema = z.enum(["fixed", "perpetual", "unknown"]);
// @implements-requirement HALL-FR-CEM-070
export const cemeteryConcessionEndReasonSchema = z.enum([
  "renewed",
  "reclaimedAfterExpiry",
  "reclaimedForAbandonment",
  "relinquished",
]);
// @implements-requirement HALL-FR-CEM-090
export const cemeteryExpiryStatusSchema = z.enum([
  "ended",
  "current",
  "expiringSoon",
  "expiredRenewable",
  "reclaimable",
  "undetermined",
]);
export const cemeteryReclaimKindSchema = z.enum(["afterExpiry", "abandonment", "commonGround"]);
// @implements-requirement HALL-FR-CEM-110
export const cemeteryReclaimStepSchema = z.enum([
  "postingPending",
  "secondReportPending",
  "councilDecisionPending",
  "orderPending",
  "completed",
  "cancelled",
]);

// @implements-requirement HALL-FR-CEM-040
export const cemeteryDurationYearsSchema = z
  .number()
  .int()
  .refine((years) => (years >= 1 && years <= 15) || years === 30 || years === 50, "invalid_concession_duration")
  .nullable();

const planPointSchema = z.tuple([z.number(), z.number()]);

/** A polygon in the coordinates of the cemetery plan (survey units, y downwards). */
export const cemeteryPlotOutlineSchema = z
  .object({
    type: z.literal("Polygon"),
    coordinates: z.array(z.array(planPointSchema).min(4)).min(1),
  })
  .strict();

const plotReferenceSchema = z.object({ id: z.uuid(), reference: z.string().min(1) }).strict();

export const cemeteryConcessionSchema = z
  .object({
    id: z.uuid(),
    plotId: z.uuid(),
    holderContactId: z.uuid().nullable(),
    holderName: z.string(),
    holder: z.object({ contactId: z.uuid().nullable(), name: z.string() }).strict().nullable(),
    kind: cemeteryConcessionKindSchema.nullable(),
    beneficiaries: z.string(),
    term: cemeteryConcessionTermSchema,
    durationYears: z.number().int().positive().nullable(),
    grantedOn: cemeteryDateSchema.nullable(),
    expiresOn: cemeteryDateSchema.nullable(),
    amountPaid: z.string().nullable(),
    deedNumber: z.string(),
    maintainedByBequest: z.boolean(),
    renewsConcessionId: z.uuid().nullable(),
    endedOn: cemeteryDateSchema.nullable(),
    endReason: cemeteryConcessionEndReasonSchema.nullable(),
    expiryStatus: cemeteryExpiryStatusSchema,
    version,
  })
  .strict();

export const cemeteryExpirySchema = cemeteryConcessionSchema
  .extend({ plot: plotReferenceSchema.extend({ section: z.string() }).strict() })
  .strict();

export const cemeteryBurialSchema = z
  .object({
    id: z.uuid(),
    plotId: z.uuid(),
    lastName: z.string().min(1),
    firstName: z.string(),
    birthName: z.string(),
    bornOn: cemeteryDateSchema.nullable(),
    diedOn: cemeteryDateSchema.nullable(),
    buriedOn: cemeteryDateSchema.nullable(),
    exhumedOn: cemeteryDateSchema.nullable(),
    diedForFrance: z.boolean(),
    notes: z.string(),
    version,
  })
  .strict();

export const cemeteryReclaimSchema = z
  .object({
    id: z.uuid(),
    concessionId: z.uuid().nullable(),
    plot: plotReferenceSchema.nullable(),
    kind: cemeteryReclaimKindSchema,
    step: cemeteryReclaimStepSchema,
    firstReportOn: cemeteryDateSchema.nullable(),
    notorietyActOn: cemeteryDateSchema.nullable(),
    burialDelayAttested: z.boolean(),
    postingStartedOn: cemeteryDateSchema.nullable(),
    latestPostingStartOn: cemeteryDateSchema.nullable(),
    postingCertifiedOn: cemeteryDateSchema.nullable(),
    secondReportOn: cemeteryDateSchema.nullable(),
    earliestSecondReportOn: cemeteryDateSchema.nullable(),
    councilDecisionId: z.uuid().nullable(),
    councilMeetingOn: cemeteryDateSchema.nullable(),
    earliestCouncilMeetingOn: cemeteryDateSchema.nullable(),
    orderOn: cemeteryDateSchema.nullable(),
    cancelledOn: cemeteryDateSchema.nullable(),
    cancellationReason: z.string(),
    version,
  })
  .strict();

// @implements-requirement HALL-FR-CEM-180
export const cemeteryPlotDocumentSchema = z
  .object({
    resourceId: z.uuid(),
    name: z.string().min(1),
    fullPath: z.string().min(1),
    mediaType: z.string().nullable(),
    attachedAt: z.string(),
  })
  .strict();

export const cemeteryPlotSummarySchema = z
  .object({
    id: z.uuid(),
    reference: z.string().min(1),
    handwrittenNumber: z.string(),
    planName: z.string(),
    mention: z.string(),
    section: z.string(),
    kind: cemeteryPlotKindSchema.nullable(),
    places: z.number().int().positive().nullable(),
    recordedState: cemeteryRecordedStateSchema,
    notes: z.string(),
    outline: cemeteryPlotOutlineSchema.nullable(),
    archived: z.boolean(),
    status: cemeteryPlotStatusSchema,
    currentConcession: cemeteryConcessionSchema.nullable(),
    burialCount: z.number().int().nonnegative(),
    version,
  })
  .strict();

export const cemeteryPlotRecordSchema = cemeteryPlotSummarySchema
  .extend({
    concessions: z.array(cemeteryConcessionSchema),
    burials: z.array(cemeteryBurialSchema),
    reclaims: z.array(cemeteryReclaimSchema),
    documents: z.array(cemeteryPlotDocumentSchema),
    canManage: z.boolean(),
  })
  .strict();

export const cemeteryPlotSchema = cemeteryPlotRecordSchema.omit({ canManage: true });

// @implements-requirement HALL-FR-CEM-170
export const cemeterySearchFieldSchema = z.enum([
  "reference",
  "handwrittenNumber",
  "planName",
  "mention",
  "burial",
  "holder",
]);
export const cemeterySearchResultSchema = cemeteryPlotSummarySchema
  .extend({
    matches: z.array(z.object({ field: cemeterySearchFieldSchema, text: z.string() }).strict()).min(1),
  })
  .strict();
export const cemeterySearchQuerySchema = z.object({ q: z.string().trim().min(1).max(200) }).strict();

// @implements-requirement HALL-FR-CEM-150
export const cemeteryLandmarkKindSchema = z.enum(["building", "wall"]);
export const cemeteryLandmarkSchema = z
  .object({ id: z.uuid(), kind: cemeteryLandmarkKindSchema, name: z.string(), outline: cemeteryPlotOutlineSchema })
  .strict();

// @implements-requirement HALL-FR-CEM-160
export const cemeteryControlPointSchema = z
  .object({ plan: planPointSchema, map: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]) })
  .strict();
export const cemeteryCalibrationSchema = z
  .object({ controlPoints: z.array(cemeteryControlPointSchema), version: z.number().int().nonnegative() })
  .strict();
export const cemeteryPlanSchema = z
  .object({
    landmarks: z.array(cemeteryLandmarkSchema),
    calibration: cemeteryCalibrationSchema,
    canManage: z.boolean(),
  })
  .strict();
export const calibrateCemeteryPlanSchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    controlPoints: z.array(cemeteryControlPointSchema).max(50),
  })
  .strict()
  .refine((input) => input.controlPoints.length === 0 || input.controlPoints.length >= 2, "two_control_points");

export const cemeteryReadingFilterSchema = z
  .object({ today: cemeteryDateSchema.optional(), includeArchived: z.boolean().optional() })
  .strict();

const placesSchema = z.number().int().min(1).max(50).nullable();

export const saveCemeteryPlotSchema = z
  .object({
    reference: z.string().trim().min(1).max(40),
    handwrittenNumber: z.string().trim().max(40),
    planName: z.string().trim().max(200),
    mention: z.string().trim().max(1000),
    section: z.string().trim().max(80),
    kind: cemeteryPlotKindSchema.nullable(),
    places: placesSchema,
    recordedState: cemeteryRecordedStateSchema,
    notes: z.string(),
    outline: cemeteryPlotOutlineSchema.nullable(),
  })
  .strict();

export const cemeteryVersionSchema = z.object({ expectedVersion: version }).strict();

const concessionTermsShape = {
  holderContactId: z.uuid().nullable(),
  holderName: z.string().trim().max(200),
  kind: cemeteryConcessionKindSchema.nullable(),
  beneficiaries: z.string(),
  term: cemeteryConcessionTermSchema,
  durationYears: cemeteryDurationYearsSchema,
  amountPaid: z
    .string()
    .regex(/^\d{1,10}(\.\d{1,2})?$/)
    .nullable(),
  deedNumber: z.string().trim().max(80),
  maintainedByBequest: z.boolean(),
};

type ConcessionTerms = Readonly<{ term: z.infer<typeof cemeteryConcessionTermSchema>; durationYears: number | null }>;
const termMatchesDuration = (terms: ConcessionTerms) =>
  terms.term === "fixed" ? terms.durationYears !== null : terms.durationYears === null;

export const grantCemeteryConcessionSchema = z
  .object({ ...concessionTermsShape, grantedOn: cemeteryDateSchema.nullable() })
  .strict()
  .refine(termMatchesDuration, "duration_matches_term");
export const updateCemeteryConcessionSchema = z
  .object({ ...concessionTermsShape, grantedOn: cemeteryDateSchema.nullable(), expectedVersion: version })
  .strict()
  .refine(termMatchesDuration, "duration_matches_term");
// @implements-requirement HALL-FR-CEM-060
export const renewCemeteryConcessionSchema = z
  .object({
    ...concessionTermsShape,
    renewedOn: cemeteryDateSchema,
    grantedOn: cemeteryDateSchema.nullable(),
    expectedVersion: version,
  })
  .strict()
  .refine(termMatchesDuration, "duration_matches_term");
export const relinquishCemeteryConcessionSchema = z
  .object({ expectedVersion: version, relinquishedOn: cemeteryDateSchema })
  .strict();

const burialShape = {
  lastName: z.string().trim().min(1),
  firstName: z.string().trim(),
  birthName: z.string().trim(),
  bornOn: cemeteryDateSchema.nullable(),
  diedOn: cemeteryDateSchema.nullable(),
  buriedOn: cemeteryDateSchema.nullable(),
  exhumedOn: cemeteryDateSchema.nullable(),
  diedForFrance: z.boolean(),
  notes: z.string(),
};

type BurialDates = Readonly<{
  bornOn: string | null;
  diedOn: string | null;
  buriedOn: string | null;
  exhumedOn: string | null;
}>;
const notBefore = (later: string | null, earlier: string | null) => !later || !earlier || later >= earlier;
const birthBeforeDeath = (burial: BurialDates) => notBefore(burial.diedOn, burial.bornOn);
const burialAfterDeath = (burial: BurialDates) => notBefore(burial.buriedOn, burial.diedOn);
const exhumationAfterBurial = (burial: BurialDates) => notBefore(burial.exhumedOn, burial.buriedOn);

// @implements-requirement HALL-FR-CEM-080
export const recordCemeteryBurialSchema = z
  .object(burialShape)
  .strict()
  .refine(birthBeforeDeath, "birth_after_death")
  .refine(burialAfterDeath, "burial_before_death")
  .refine(exhumationAfterBurial, "exhumation_before_burial");
export const updateCemeteryBurialSchema = z
  .object({ ...burialShape, expectedVersion: version })
  .strict()
  .refine(birthBeforeDeath, "birth_after_death")
  .refine(burialAfterDeath, "burial_before_death")
  .refine(exhumationAfterBurial, "exhumation_before_burial");

export const reclaimAfterExpirySchema = z.object({ expectedVersion: version, orderOn: cemeteryDateSchema }).strict();
// @implements-requirement HALL-FR-CEM-110
export const openAbandonmentReclaimSchema = z
  .object({
    expectedVersion: version,
    firstReportOn: cemeteryDateSchema,
    notorietyActOn: cemeteryDateSchema.nullable(),
    burialDelayAttested: z.boolean(),
  })
  .strict();
// @implements-requirement HALL-FR-CEM-190
export const reclaimCommonGroundSchema = z
  .object({ expectedVersion: version, orderOn: cemeteryDateSchema, burialDelayAttested: z.boolean() })
  .strict();
export const recordCemeteryReclaimStepSchema = z.discriminatedUnion("step", [
  z
    .object({
      step: z.literal("posting"),
      expectedVersion: version,
      startedOn: cemeteryDateSchema,
      certifiedOn: cemeteryDateSchema,
    })
    .strict(),
  z.object({ step: z.literal("secondReport"), expectedVersion: version, date: cemeteryDateSchema }).strict(),
  z.object({ step: z.literal("councilDecision"), expectedVersion: version, councilDecisionId: z.uuid() }).strict(),
  z.object({ step: z.literal("order"), expectedVersion: version, date: cemeteryDateSchema }).strict(),
]);
export const cancelCemeteryReclaimSchema = z
  .object({ expectedVersion: version, cancelledOn: cemeteryDateSchema, reason: z.string().trim().min(1) })
  .strict();

// @implements-requirement HALL-FR-CEM-180
export const linkCemeteryDocumentSchema = z.object({ resourceId: z.uuid() }).strict();

// @implements-requirement HALL-FR-CEM-150
/** One plot as the importer stores it, after reading the survey file. */
export const cemeterySurveyPlotSchema = z
  .object({
    reference: z.string().min(1).max(40),
    handwrittenNumber: z.string().max(40),
    planName: z.string().max(200),
    mention: z.string().max(1000),
    recordedState: cemeteryRecordedStateSchema,
    places: placesSchema,
    outline: cemeteryPlotOutlineSchema,
  })
  .strict();
export const cemeterySurveyLandmarkSchema = z
  .object({ kind: cemeteryLandmarkKindSchema, name: z.string().max(200), outline: cemeteryPlotOutlineSchema })
  .strict();
export const cemeterySurveySchema = z
  .object({
    plots: z.array(cemeterySurveyPlotSchema),
    landmarks: z.array(cemeterySurveyLandmarkSchema).nullable(),
  })
  .strict();

const surveyPolygonSchema = z.array(planPointSchema).min(3);
/** One plot of the survey file, as the plan survey writes it. */
export const cemeterySurveyFilePlotSchema = z.looseObject({
  number: z.union([z.string(), z.number()]).transform(String).pipe(z.string().trim().min(1).max(40)),
  handwritten: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => (value === null || value === undefined ? "" : String(value).trim()))
    .pipe(z.string().max(40)),
  name: z
    .string()
    .nullish()
    .transform((value) => value ?? ""),
  source_note: z
    .string()
    .nullish()
    .transform((value) => value ?? ""),
  polygon: surveyPolygonSchema,
});
export const cemeterySurveyFileLandmarkSchema = z.looseObject({
  kind: cemeteryLandmarkKindSchema,
  name: z
    .string()
    .nullish()
    .transform((value) => value ?? ""),
  polygon: surveyPolygonSchema,
});
/** The survey file: the bare list of plots, or the plots with the church and the wall. */
export const cemeterySurveyFileSchema = z.union([
  z.array(cemeterySurveyFilePlotSchema),
  z.looseObject({
    plots: z.array(cemeterySurveyFilePlotSchema),
    landmarks: z.array(cemeterySurveyFileLandmarkSchema).optional(),
  }),
]);

export const cemeterySurveyImportResultSchema = z
  .object({
    created: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative(),
    landmarks: z.number().int().nonnegative().nullable(),
  })
  .strict();

/** A calibrated plot as a feature of the Hall maps, in WGS84. */
export const cemeteryMapFeatureCollectionSchema = z
  .object({
    type: z.literal("FeatureCollection"),
    features: z.array(
      z
        .object({
          type: z.literal("Feature"),
          id: z.uuid(),
          geometry: z
            .object({
              type: z.literal("Polygon"),
              coordinates: z.array(z.array(z.tuple([z.number(), z.number()]))),
            })
            .strict(),
          properties: z
            .object({ reference: z.string(), handwrittenNumber: z.string(), status: cemeteryPlotStatusSchema })
            .strict(),
        })
        .strict(),
    ),
  })
  .strict();

export type CemeteryPlotKind = z.infer<typeof cemeteryPlotKindSchema>;
export type CemeteryRecordedState = z.infer<typeof cemeteryRecordedStateSchema>;
export type CemeteryPlotStatus = z.infer<typeof cemeteryPlotStatusSchema>;
export type CemeteryConcessionKind = z.infer<typeof cemeteryConcessionKindSchema>;
export type CemeteryConcessionTerm = z.infer<typeof cemeteryConcessionTermSchema>;
export type CemeteryConcessionEndReason = z.infer<typeof cemeteryConcessionEndReasonSchema>;
export type CemeteryExpiryStatus = z.infer<typeof cemeteryExpiryStatusSchema>;
export type CemeteryReclaimStep = z.infer<typeof cemeteryReclaimStepSchema>;
export type CemeteryPlotOutline = z.infer<typeof cemeteryPlotOutlineSchema>;
export type CemeteryConcession = z.infer<typeof cemeteryConcessionSchema>;
export type CemeteryExpiry = z.infer<typeof cemeteryExpirySchema>;
export type CemeteryBurial = z.infer<typeof cemeteryBurialSchema>;
export type CemeteryReclaim = z.infer<typeof cemeteryReclaimSchema>;
export type CemeteryPlotDocument = z.infer<typeof cemeteryPlotDocumentSchema>;
export type CemeteryPlotSummary = z.infer<typeof cemeteryPlotSummarySchema>;
export type CemeteryPlotRecord = z.infer<typeof cemeteryPlotRecordSchema>;
export type CemeteryPlot = z.infer<typeof cemeteryPlotSchema>;
export type CemeterySearchResult = z.infer<typeof cemeterySearchResultSchema>;
export type CemeteryLandmark = z.infer<typeof cemeteryLandmarkSchema>;
export type CemeteryControlPoint = z.infer<typeof cemeteryControlPointSchema>;
export type CemeteryPlan = z.infer<typeof cemeteryPlanSchema>;
export type CalibrateCemeteryPlanInput = z.infer<typeof calibrateCemeteryPlanSchema>;
export type CemeteryReadingFilter = z.infer<typeof cemeteryReadingFilterSchema>;
export type SaveCemeteryPlotInput = z.infer<typeof saveCemeteryPlotSchema>;
export type GrantCemeteryConcessionInput = z.infer<typeof grantCemeteryConcessionSchema>;
export type RenewCemeteryConcessionInput = z.infer<typeof renewCemeteryConcessionSchema>;
export type RecordCemeteryBurialInput = z.infer<typeof recordCemeteryBurialSchema>;
export type OpenAbandonmentReclaimInput = z.infer<typeof openAbandonmentReclaimSchema>;
export type ReclaimCommonGroundInput = z.infer<typeof reclaimCommonGroundSchema>;
export type RecordCemeteryReclaimStepInput = z.infer<typeof recordCemeteryReclaimStepSchema>;
export type CemeterySurvey = z.infer<typeof cemeterySurveySchema>;
export type CemeterySurveyFile = z.infer<typeof cemeterySurveyFileSchema>;
export type CemeterySurveyImportResult = z.infer<typeof cemeterySurveyImportResultSchema>;
export type CemeteryMapFeatureCollection = z.infer<typeof cemeteryMapFeatureCollectionSchema>;
