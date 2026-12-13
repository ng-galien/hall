import {
  type AgendaAppointment,
  type AgendaAppointmentListFilter,
  SIREN_MEDIA_TYPE,
  type SirenAction,
  type SirenEmbeddedEntity,
  type SirenEntity,
  type SirenLink,
} from "@hall/api-contract";
import type { AgendaAppointmentEntry, AgendaItem, AgendaReading } from "../services/agendaService.js";
import { todoRepresentation } from "./todoRepresentation.js";

const link = (rel: string, href: string): SirenLink => ({ rel: [rel], href, type: SIREN_MEDIA_TYPE });

function query(values: Record<string, string | undefined>): string {
  const parameters = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== undefined) parameters.set(name, value);
  return parameters.size > 0 ? `?${parameters}` : "";
}

// @implements-requirement HALL-FR-CAL-300
/** An appointment with the actions its resource advertises; its writes remain those of /api/resources. */
export function appointmentRepresentation({
  appointment,
  representation,
}: AgendaAppointmentEntry): SirenEntity<AgendaAppointment> {
  return {
    class: ["agenda-appointment"],
    properties: appointment,
    actions: representation.actions ?? [],
    links: [
      link("self", `/api/agenda/appointments/${appointment.id}`),
      link("resource", `/api/resources/${appointment.slug}`),
      link("collection", "/api/agenda/appointments"),
    ],
  };
}

function itemRepresentation(item: AgendaItem, agendaHref: string): SirenEmbeddedEntity {
  if (item.kind === "appointment") return { ...appointmentRepresentation(item), rel: ["item"] };
  if (item.kind === "meeting")
    return {
      class: ["agenda-meeting"],
      rel: ["item"],
      properties: item.meeting,
      links: [link("collection", agendaHref)],
    };
  const todo = todoRepresentation(item.todo);
  return {
    ...todo,
    rel: ["item"],
    properties: { kind: "todo", start: item.todo.dueDate, ...todo.properties },
  };
}

export function agendaRepresentation(reading: AgendaReading): SirenEntity {
  const href = `/api/agenda${query(reading.period)}`;
  return {
    class: ["agenda"],
    properties: {
      from: reading.period.from,
      to: reading.period.to,
      timeZone: reading.timeZone,
      count: reading.items.length,
    },
    entities: reading.items.map((item) => itemRepresentation(item, href)),
    links: [link("self", href), link("appointments", "/api/agenda/appointments"), link("todos", "/api/todos")],
  };
}

export function appointmentCollectionRepresentation(
  filter: AgendaAppointmentListFilter,
  entries: readonly AgendaAppointmentEntry[],
  creation: SirenAction | undefined,
): SirenEntity {
  return {
    class: ["agenda-appointment-collection"],
    properties: { count: entries.length },
    entities: entries.map((entry) => ({ ...appointmentRepresentation(entry), rel: ["item"] })),
    actions: creation ? [creation] : [],
    links: [link("self", `/api/agenda/appointments${query(filter)}`)],
  };
}
