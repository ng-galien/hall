import { z } from "zod";

export const todoDateSchema = z.iso.date();

export const agendaTodoStatusSchema = z.enum(["open", "completed"]);
export const agendaTodoFilterStatusSchema = z.enum(["open", "completed", "overdue"]);

export const agendaTodoActorSchema = z
  .object({
    id: z.string().min(1),
    displayName: z.string().min(1),
  })
  .strict();

export const agendaTodoAssigneeSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
  })
  .strict();

export const agendaTodoBusinessSchema = z
  .object({
    id: z.uuid(),
    title: z.string().min(1),
    path: z.string().min(1),
    slug: z.string().min(1),
  })
  .strict();

export const agendaTodoMeetingSchema = z
  .object({
    id: z.uuid(),
    number: z.number().int().positive(),
    scheduledAt: z.string().nullable(),
  })
  .strict();

export const agendaTodoSchema = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1),
    status: agendaTodoStatusSchema,
    dueDate: todoDateSchema.nullable(),
    assigneeContactId: z.uuid().nullable(),
    assignee: agendaTodoAssigneeSchema.nullable(),
    councilBusinessId: z.uuid().nullable(),
    councilBusiness: agendaTodoBusinessSchema.nullable(),
    councilMeetingId: z.uuid().nullable(),
    councilMeeting: agendaTodoMeetingSchema.nullable(),
    notesMarkdown: z.string(),
    completedAt: z.string().nullable(),
    completedBy: agendaTodoActorSchema.nullable(),
    createdBy: agendaTodoActorSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
    version: z.number().int().positive(),
  })
  .strict();

export const agendaTodoRecordSchema = agendaTodoSchema
  .extend({
    canManage: z.boolean(),
  })
  .strict();

export const createAgendaTodoSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    dueDate: todoDateSchema.nullable().optional(),
    assigneeContactId: z.uuid().nullable().optional(),
    councilBusinessId: z.uuid().nullable().optional(),
    councilMeetingId: z.uuid().nullable().optional(),
    notesMarkdown: z.string().max(20000).optional(),
  })
  .strict();

export const updateAgendaTodoSchema = createAgendaTodoSchema
  .extend({
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export const agendaTodoVersionSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export const agendaTodoListFilterSchema = z
  .object({
    status: agendaTodoFilterStatusSchema.optional(),
    from: todoDateSchema.optional(),
    to: todoDateSchema.optional(),
    businessId: z.uuid().optional(),
    meetingId: z.uuid().optional(),
    assigneeId: z.uuid().optional(),
    today: todoDateSchema.optional(),
  })
  .strict();

export type AgendaTodoStatus = z.infer<typeof agendaTodoStatusSchema>;
export type AgendaTodoFilterStatus = z.infer<typeof agendaTodoFilterStatusSchema>;
export type AgendaTodo = z.infer<typeof agendaTodoSchema>;
export type AgendaTodoRecord = z.infer<typeof agendaTodoRecordSchema>;
export type CreateAgendaTodoInput = z.infer<typeof createAgendaTodoSchema>;
export type UpdateAgendaTodoInput = z.infer<typeof updateAgendaTodoSchema>;
export type AgendaTodoVersionInput = z.infer<typeof agendaTodoVersionSchema>;
export type AgendaTodoListFilter = z.infer<typeof agendaTodoListFilterSchema>;
