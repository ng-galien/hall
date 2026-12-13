import { eventParticipantSchema, eventScheduleSchema } from "@hall/contracts";
import { z } from "zod";
import { resourceIdSchema, resourceNameSchema, resourcePathSchema, resourceSlugSchema } from "./resources.js";

/** The longest period the agenda reads at once, in days. */
export const AGENDA_MAXIMUM_DAYS = 366;

const agendaDateSchema = z.iso.date();

function periodDays(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
}

/** The days of the agenda, both included, in the time zone of Hall. */
export const agendaPeriodFieldsSchema = z.object({ from: agendaDateSchema, to: agendaDateSchema }).strict();

// @implements-requirement HALL-FR-CAL-300
export const agendaPeriodSchema = agendaPeriodFieldsSchema
  .refine(({ from, to }) => to >= from, { message: "The end day must not precede the start day", path: ["to"] })
  .refine(({ from, to }) => periodDays(from, to) <= AGENDA_MAXIMUM_DAYS, {
    message: `The period covers at most ${AGENDA_MAXIMUM_DAYS} days`,
    path: ["to"],
  });
export type AgendaPeriod = z.infer<typeof agendaPeriodSchema>;

export const agendaAppointmentListFilterFieldsSchema = z
  .object({
    from: agendaDateSchema.optional(),
    to: agendaDateSchema.optional(),
    participantId: z.uuid().optional(),
  })
  .strict();

export const agendaAppointmentListFilterSchema = agendaAppointmentListFilterFieldsSchema.refine(
  ({ from, to }) => !from || !to || to >= from,
  { message: "The end day must not precede the start day", path: ["to"] },
);
export type AgendaAppointmentListFilter = z.infer<typeof agendaAppointmentListFilterSchema>;

/** An appointment of the agenda: the event resource, its schedule and the names of its contact participants. */
export const agendaAppointmentSchema = z
  .object({
    kind: z.literal("appointment"),
    start: z.string().min(1),
    id: resourceIdSchema,
    slug: resourceSlugSchema,
    title: resourceNameSchema,
    path: resourcePathSchema,
    schedule: eventScheduleSchema,
    location: z.string(),
    participants: z.array(eventParticipantSchema),
    contactNames: z.record(z.string(), z.string()),
    content: z.string(),
    version: z.number().int().positive(),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type AgendaAppointment = z.infer<typeof agendaAppointmentSchema>;

/** A scheduled council meeting as the agenda reads it: its date, number and reference only. */
export const agendaMeetingSchema = z
  .object({
    kind: z.literal("meeting"),
    start: z.iso.datetime({ offset: true }),
    id: resourceIdSchema,
    number: z.number().int().positive(),
    reference: z.string().min(1),
    scheduledAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type AgendaMeeting = z.infer<typeof agendaMeetingSchema>;

export { eventParticipantSchema, eventScheduleSchema };
