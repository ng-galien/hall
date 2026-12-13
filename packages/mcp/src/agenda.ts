import {
  eventParticipantSchema,
  eventScheduleSchema,
  resourceNameSchema,
  resourcePathSchema,
} from "@hall/api-contract";
import { z } from "zod";
import type { HallAction } from "./actions.js";
import type { Upload } from "./client.js";

export interface AgendaClient {
  read(href: string): Promise<unknown>;
  execute(href: string, name: HallAction, input: Record<string, unknown>, file?: Upload): Promise<unknown>;
}

const versionSchema = z.number().int().positive();

/** The document of an appointment; omitted optional fields are empty, as in a full replacement. */
const appointmentDocumentFields = {
  schedule: eventScheduleSchema,
  location: z.string().max(500).optional(),
  participants: z.array(eventParticipantSchema).optional(),
  content: z.string().optional(),
};

export const createAppointmentSchema = z
  .object({
    name: resourceNameSchema,
    ...appointmentDocumentFields,
    councilBusinessId: z.uuid().optional(),
    path: resourcePathSchema.optional(),
  })
  .strict();

export const updateAppointmentSchema = z
  .object({
    id: z.uuid(),
    expectedVersion: versionSchema,
    name: resourceNameSchema.optional(),
    ...appointmentDocumentFields,
  })
  .strict();

export const appointmentVersionSchema = z.object({ id: z.uuid(), expectedVersion: versionSchema }).strict();

const appointmentReadSchema = z
  .object({
    properties: z.object({ id: z.string(), title: z.string(), path: z.string(), version: versionSchema }).passthrough(),
  })
  .passthrough();
const createdSchema = z.object({ properties: z.object({ id: z.string() }).passthrough() }).passthrough();
const businessSchema = z.object({ properties: z.object({ folderResourceId: z.string() }).passthrough() }).passthrough();
const folderSchema = z.object({ properties: z.object({ fullPath: z.string() }).passthrough() }).passthrough();

export const appointmentsHref = "/api/agenda/appointments";
export const appointmentHref = (id: string) => `${appointmentsHref}/${id.toLowerCase()}`;

function document(input: z.infer<typeof updateAppointmentSchema> | z.infer<typeof createAppointmentSchema>) {
  return {
    content: input.content ?? "",
    location: input.location ?? "",
    schedule: input.schedule,
    participants: input.participants ?? [],
  };
}

/** Reads the appointment and refuses, before any write, when its version is not the expected one. */
async function currentAppointment(client: AgendaClient, id: string, expectedVersion: number) {
  const current = appointmentReadSchema.parse(await client.read(appointmentHref(id)));
  if (current.properties.version !== expectedVersion)
    throw new Error(
      `Version conflict: the appointment is at version ${current.properties.version}, not ${expectedVersion}. Nothing was written; read it again with hall_get_appointment.`,
    );
  return current.properties;
}

// @implements-requirement HALL-FR-CAL-300
/** Creates an appointment at the root of the workspace, or in the folder of the given affair as the Agenda screen does. */
export async function createAppointment(client: AgendaClient, input: z.infer<typeof createAppointmentSchema>) {
  let path = input.path;
  if (path === undefined && input.councilBusinessId) {
    const business = businessSchema.parse(await client.read(`/api/council-business/${input.councilBusinessId}`));
    const folder = folderSchema.parse(await client.read(`/api/resources/${business.properties.folderResourceId}`));
    path = folder.properties.fullPath;
  }
  const created = createdSchema.parse(
    await client.execute(appointmentsHref, "resource.create-event", {
      kind: "event",
      path: path ?? "",
      name: input.name,
      ...(input.councilBusinessId ? { councilBusinessId: input.councilBusinessId } : {}),
      document: document(input),
    }),
  );
  return client.read(appointmentHref(created.properties.id));
}

/** Replaces the document under the version check of the server, then renames when the name changes. */
export async function updateAppointment(client: AgendaClient, input: z.infer<typeof updateAppointmentSchema>) {
  const current = await currentAppointment(client, input.id, input.expectedVersion);
  const href = appointmentHref(input.id);
  await client.execute(href, "resource.update-content", {
    kind: "event",
    expectedVersion: input.expectedVersion,
    document: document(input),
  });
  if (input.name !== undefined && input.name !== current.title) {
    try {
      await client.execute(href, "resource.relocate", { path: current.path, name: input.name });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "refused";
      throw new Error(`The schedule, location, participants and notes were saved; the new name was refused: ${reason}`);
    }
  }
  return client.read(href);
}

/** Deletes the appointment when it is still at the expected version. */
export async function deleteAppointment(client: AgendaClient, input: z.infer<typeof appointmentVersionSchema>) {
  await currentAppointment(client, input.id, input.expectedVersion);
  return client.execute(appointmentHref(input.id), "resource.delete", {});
}
