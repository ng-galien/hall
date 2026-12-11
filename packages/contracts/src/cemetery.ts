import { z } from "zod";

const cemeteryDateSchema = z.iso.date();
const version = z.number().int().positive();

// @implements-requirement HALL-FR-CEM-010
export const cemeteryPlotKindSchema = z.enum(["inGround", "vault"]);
// @implements-requirement HALL-FR-CEM-020
export const cemeteryPlotStatusSchema = z.enum(["free", "conceded", "expired", "reclaiming"]);
// @implements-requirement HALL-FR-CEM-030
export const cemeteryConcessionKindSchema = z.enum(["individual", "collective", "family"]);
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
]);
export const cemeteryReclaimKindSchema = z.enum(["afterExpiry", "abandonment"]);
// @implements-requirement HALL-FR-CEM-110
export const cemeteryReclaimStepSchema = z.enum([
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

export const cemeteryPlotOutlineSchema = z
  .object({
    type: z.literal("Polygon"),
    coordinates: z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).min(1),
  })
  .strict();

const plotReferenceSchema = z.object({ id: z.uuid(), reference: z.string().min(1) }).strict();

export const cemeteryConcessionSchema = z
  .object({
    id: z.uuid(),
    plotId: z.uuid(),
    holderContactId: z.uuid(),
    holder: z.object({ id: z.uuid(), name: z.string() }).strict().nullable(),
    kind: cemeteryConcessionKindSchema,
    beneficiaries: z.string(),
    durationYears: z.number().int().positive().nullable(),
    grantedOn: cemeteryDateSchema,
    expiresOn: cemeteryDateSchema.nullable(),
    amountPaid: z.string().nullable(),
    deedNumber: z.string(),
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
    diedOn: cemeteryDateSchema,
    buriedOn: cemeteryDateSchema,
    exhumedOn: cemeteryDateSchema.nullable(),
    notes: z.string(),
    version,
  })
  .strict();

export const cemeteryReclaimSchema = z
  .object({
    id: z.uuid(),
    concessionId: z.uuid(),
    plot: plotReferenceSchema.nullable(),
    kind: cemeteryReclaimKindSchema,
    step: cemeteryReclaimStepSchema,
    firstReportOn: cemeteryDateSchema.nullable(),
    secondReportOn: cemeteryDateSchema.nullable(),
    earliestSecondReportOn: cemeteryDateSchema.nullable(),
    councilDecisionId: z.uuid().nullable(),
    orderOn: cemeteryDateSchema.nullable(),
    cancelledOn: cemeteryDateSchema.nullable(),
    cancellationReason: z.string(),
    version,
  })
  .strict();

export const cemeteryPlotSummarySchema = z
  .object({
    id: z.uuid(),
    reference: z.string().min(1),
    section: z.string(),
    kind: cemeteryPlotKindSchema,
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
    canManage: z.boolean(),
  })
  .strict();

export const cemeteryPlotSchema = cemeteryPlotRecordSchema.omit({ canManage: true });

export const cemeteryReadingFilterSchema = z
  .object({ today: cemeteryDateSchema.optional(), includeArchived: z.boolean().optional() })
  .strict();

export const saveCemeteryPlotSchema = z
  .object({
    reference: z.string().trim().min(1).max(40),
    section: z.string().trim().max(80),
    kind: cemeteryPlotKindSchema,
    notes: z.string(),
    outline: cemeteryPlotOutlineSchema.nullable(),
  })
  .strict();

export const cemeteryVersionSchema = z.object({ expectedVersion: version }).strict();

const concessionTermsShape = {
  holderContactId: z.uuid(),
  kind: cemeteryConcessionKindSchema,
  beneficiaries: z.string(),
  durationYears: cemeteryDurationYearsSchema,
  amountPaid: z
    .string()
    .regex(/^\d{1,10}(\.\d{1,2})?$/)
    .nullable(),
  deedNumber: z.string().trim().max(80),
};

export const grantCemeteryConcessionSchema = z
  .object({ ...concessionTermsShape, grantedOn: cemeteryDateSchema })
  .strict();
export const updateCemeteryConcessionSchema = grantCemeteryConcessionSchema
  .extend({ expectedVersion: version })
  .strict();
export const renewCemeteryConcessionSchema = z.object({ ...concessionTermsShape, expectedVersion: version }).strict();
export const relinquishCemeteryConcessionSchema = z
  .object({ expectedVersion: version, relinquishedOn: cemeteryDateSchema })
  .strict();

const burialShape = {
  lastName: z.string().trim().min(1),
  firstName: z.string().trim(),
  birthName: z.string().trim(),
  bornOn: cemeteryDateSchema.nullable(),
  diedOn: cemeteryDateSchema,
  buriedOn: cemeteryDateSchema,
  exhumedOn: cemeteryDateSchema.nullable(),
  notes: z.string(),
};

// @implements-requirement HALL-FR-CEM-080
export const recordCemeteryBurialSchema = z
  .object(burialShape)
  .strict()
  .refine((burial) => !burial.bornOn || burial.bornOn <= burial.diedOn, "birth_after_death")
  .refine((burial) => burial.buriedOn >= burial.diedOn, "burial_before_death")
  .refine((burial) => !burial.exhumedOn || burial.exhumedOn >= burial.buriedOn, "exhumation_before_burial");
export const updateCemeteryBurialSchema = z
  .object({ ...burialShape, expectedVersion: version })
  .strict()
  .refine((burial) => !burial.bornOn || burial.bornOn <= burial.diedOn, "birth_after_death")
  .refine((burial) => burial.buriedOn >= burial.diedOn, "burial_before_death")
  .refine((burial) => !burial.exhumedOn || burial.exhumedOn >= burial.buriedOn, "exhumation_before_burial");

export const reclaimAfterExpirySchema = z.object({ expectedVersion: version, orderOn: cemeteryDateSchema }).strict();
export const openAbandonmentReclaimSchema = z
  .object({ expectedVersion: version, firstReportOn: cemeteryDateSchema })
  .strict();
export const recordCemeteryReclaimStepSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("secondReport"), expectedVersion: version, date: cemeteryDateSchema }).strict(),
  z.object({ step: z.literal("councilDecision"), expectedVersion: version, councilDecisionId: z.uuid() }).strict(),
  z.object({ step: z.literal("order"), expectedVersion: version, date: cemeteryDateSchema }).strict(),
]);
export const cancelCemeteryReclaimSchema = z
  .object({ expectedVersion: version, cancelledOn: cemeteryDateSchema, reason: z.string().trim().min(1) })
  .strict();

export type CemeteryPlotKind = z.infer<typeof cemeteryPlotKindSchema>;
export type CemeteryPlotStatus = z.infer<typeof cemeteryPlotStatusSchema>;
export type CemeteryConcessionKind = z.infer<typeof cemeteryConcessionKindSchema>;
export type CemeteryConcessionEndReason = z.infer<typeof cemeteryConcessionEndReasonSchema>;
export type CemeteryExpiryStatus = z.infer<typeof cemeteryExpiryStatusSchema>;
export type CemeteryReclaimStep = z.infer<typeof cemeteryReclaimStepSchema>;
export type CemeteryPlotOutline = z.infer<typeof cemeteryPlotOutlineSchema>;
export type CemeteryConcession = z.infer<typeof cemeteryConcessionSchema>;
export type CemeteryExpiry = z.infer<typeof cemeteryExpirySchema>;
export type CemeteryBurial = z.infer<typeof cemeteryBurialSchema>;
export type CemeteryReclaim = z.infer<typeof cemeteryReclaimSchema>;
export type CemeteryPlotSummary = z.infer<typeof cemeteryPlotSummarySchema>;
export type CemeteryPlotRecord = z.infer<typeof cemeteryPlotRecordSchema>;
export type CemeteryPlot = z.infer<typeof cemeteryPlotSchema>;
export type CemeteryReadingFilter = z.infer<typeof cemeteryReadingFilterSchema>;
export type SaveCemeteryPlotInput = z.infer<typeof saveCemeteryPlotSchema>;
export type GrantCemeteryConcessionInput = z.infer<typeof grantCemeteryConcessionSchema>;
export type RenewCemeteryConcessionInput = z.infer<typeof renewCemeteryConcessionSchema>;
export type RecordCemeteryBurialInput = z.infer<typeof recordCemeteryBurialSchema>;
export type RecordCemeteryReclaimStepInput = z.infer<typeof recordCemeteryReclaimStepSchema>;
