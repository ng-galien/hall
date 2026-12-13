import type {
  AgendaAppointment,
  AgendaAppointmentListFilter,
  AgendaMeeting,
  AgendaPeriod,
  AgendaTodoRecord,
  CouncilMeeting,
  ResourceDetail,
  SirenAction,
  SirenEntity,
} from "@hall/api-contract";
import type { CouncilClient } from "../clients/councilClient.js";
import type { ResourcesClient } from "../clients/resourcesClient.js";
import type { HallSettingsRepository } from "../repositories/contracts.js";
import type { DirectoryService } from "./directoryService.js";
import { DomainError } from "./errors.js";
import type { TodoService } from "./todoService.js";

type EventResource = Extract<ResourceDetail, { kind: "event" }>;

export interface AgendaAppointmentEntry {
  appointment: AgendaAppointment;
  representation: SirenEntity;
}

export type AgendaItem =
  | ({ kind: "appointment" } & AgendaAppointmentEntry)
  | { kind: "meeting"; meeting: AgendaMeeting }
  | { kind: "todo"; todo: AgendaTodoRecord };

export interface AgendaReading {
  period: AgendaPeriod;
  timeZone: string;
  items: AgendaItem[];
}

const OPENING_CONCURRENCY = 8;

async function mapBounded<Input, Output>(
  inputs: readonly Input[],
  operation: (input: Input) => Promise<Output>,
): Promise<Output[]> {
  const outputs: Output[] = new Array(inputs.length);
  let next = 0;
  const worker = async () => {
    while (next < inputs.length) {
      const index = next++;
      outputs[index] = await operation(inputs[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(OPENING_CONCURRENCY, inputs.length) }, worker));
  return outputs;
}

/** The local wall-clock time of an instant in a time zone, as YYYY-MM-DDTHH:mm:ss. */
export function localDateTime(instant: string, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Local start and exclusive end of an appointment; an all-day range starts and ends at local midnight. */
function appointmentBounds(appointment: AgendaAppointment, timeZone: string): { start: string; end: string } {
  const { schedule } = appointment;
  return schedule.kind === "allDay"
    ? { start: `${schedule.start}T00:00:00`, end: `${schedule.end}T00:00:00` }
    : { start: localDateTime(schedule.start, timeZone), end: localDateTime(schedule.end, timeZone) };
}

function overlaps(
  appointment: AgendaAppointment,
  timeZone: string,
  from: string | undefined,
  to: string | undefined,
): boolean {
  const bounds = appointmentBounds(appointment, timeZone);
  if (from && bounds.end <= `${from}T00:00:00`) return false;
  if (to && bounds.start >= `${nextDay(to)}T00:00:00`) return false;
  return true;
}

/** Order of time: an all-day appointment, then a task, at local midnight of its day, before the timed items. */
function sortKey(item: AgendaItem, timeZone: string): [string, number, string] {
  if (item.kind === "todo") return [`${item.todo.dueDate}T00:00:00`, 1, item.todo.title];
  if (item.kind === "meeting")
    return [localDateTime(item.meeting.scheduledAt, timeZone), 2, String(item.meeting.number).padStart(6, "0")];
  const { schedule } = item.appointment;
  return schedule.kind === "allDay"
    ? [`${schedule.start}T00:00:00`, 0, item.appointment.title]
    : [localDateTime(schedule.start, timeZone), 2, item.appointment.title];
}

function inTimeOrder<Item extends AgendaItem>(items: Item[], timeZone: string): Item[] {
  const keyed = items.map((item) => ({ item, key: sortKey(item, timeZone) }));
  keyed.sort(
    (left, right) =>
      left.key[0].localeCompare(right.key[0]) || left.key[1] - right.key[1] || left.key[2].localeCompare(right.key[2]),
  );
  return keyed.map(({ item }) => item);
}

function agendaMeeting(meeting: CouncilMeeting & { scheduledAt: string }): AgendaMeeting {
  return {
    kind: "meeting",
    start: meeting.scheduledAt,
    id: meeting.id,
    number: meeting.number,
    reference: meeting.slug ?? meeting.id,
    scheduledAt: meeting.scheduledAt,
  };
}

// @implements-requirement HALL-FR-CAL-300
/**
 * The agenda read by period: appointments, scheduled council meetings and tasks due, as the Agenda screen shows them,
 * read under the rights of the connected account.
 */
export function createAgendaService({
  resourcesClient,
  councilClient,
  todoService,
  directoryService,
  hallSettingsRepository,
}: {
  resourcesClient: ResourcesClient;
  councilClient: CouncilClient;
  todoService: TodoService;
  directoryService: DirectoryService;
  hallSettingsRepository: HallSettingsRepository;
}) {
  const timeZone = async () => (await hallSettingsRepository.get()).timeZone;

  const contactNames = async (events: readonly EventResource[]): Promise<Map<string, string>> => {
    const wanted = new Set(
      events.flatMap((event) =>
        event.document.participants.flatMap((participant) =>
          participant.kind === "contact" ? [participant.contactId] : [],
        ),
      ),
    );
    if (wanted.size === 0) return new Map();
    const contacts = await directoryService.listContacts(true);
    return new Map(
      contacts
        .filter((contact) => wanted.has(contact.id))
        .map((contact) => [contact.id, `${contact.firstName} ${contact.lastName}`]),
    );
  };

  const entry = (event: EventResource, representation: SirenEntity, names: Map<string, string>) => {
    const appointment: AgendaAppointment = {
      kind: "appointment",
      start: event.document.schedule.start,
      id: event.id,
      slug: event.slug,
      title: event.name,
      path: event.path,
      schedule: event.document.schedule,
      location: event.document.location,
      participants: event.document.participants,
      contactNames: Object.fromEntries(
        event.document.participants.flatMap((participant) => {
          const name = participant.kind === "contact" ? names.get(participant.contactId) : undefined;
          return participant.kind === "contact" && name ? [[participant.contactId, name]] : [];
        }),
      ),
      content: event.document.content,
      version: event.version,
      updatedAt: event.updatedAt,
    };
    return { appointment, representation };
  };

  const readableEvents = async (): Promise<{ event: EventResource; representation: SirenEntity }[]> => {
    const catalog = await resourcesClient.listAll();
    const opened = await mapBounded(
      catalog.data.filter((resource) => resource.kind === "event"),
      (resource) => resourcesClient.open(resource.id),
    );
    return opened.flatMap((resource) =>
      resource?.data.kind === "event" ? [{ event: resource.data, representation: resource.representation }] : [],
    );
  };

  const appointments = async (
    filter: AgendaAppointmentListFilter,
    zone: string,
  ): Promise<(AgendaAppointmentEntry & { kind: "appointment" })[]> => {
    const events = (await readableEvents()).filter(
      ({ event }) =>
        !filter.participantId ||
        event.document.participants.some(
          (participant) => participant.kind === "contact" && participant.contactId === filter.participantId,
        ),
    );
    const names = await contactNames(events.map(({ event }) => event));
    return events
      .map(({ event, representation }) => ({ kind: "appointment" as const, ...entry(event, representation, names) }))
      .filter(({ appointment }) => overlaps(appointment, zone, filter.from, filter.to));
  };

  return {
    async read(period: AgendaPeriod): Promise<AgendaReading> {
      const zone = await timeZone();
      const [appointmentItems, meetings, todos] = await Promise.all([
        appointments(period, zone),
        councilClient.listMeetings(),
        todoService.list({ from: period.from, to: period.to }),
      ]);
      const meetingItems = meetings
        .filter((meeting): meeting is CouncilMeeting & { scheduledAt: string } => meeting.scheduledAt !== null)
        .filter((meeting) => {
          const day = localDateTime(meeting.scheduledAt, zone).slice(0, 10);
          return day >= period.from && day <= period.to;
        })
        .map((meeting) => ({ kind: "meeting" as const, meeting: agendaMeeting(meeting) }));
      const todoItems = todos.filter((todo) => todo.dueDate !== null).map((todo) => ({ kind: "todo" as const, todo }));
      return {
        period,
        timeZone: zone,
        items: inTimeOrder<AgendaItem>([...appointmentItems, ...meetingItems, ...todoItems], zone),
      };
    },
    async listAppointments(filter: AgendaAppointmentListFilter): Promise<AgendaAppointmentEntry[]> {
      const zone = await timeZone();
      return inTimeOrder(await appointments(filter, zone), zone);
    },
    async openAppointment(reference: string): Promise<AgendaAppointmentEntry> {
      const resource = await resourcesClient.open(reference);
      if (resource?.data.kind !== "event") throw new DomainError("resource_not_found", 404);
      const names = await contactNames([resource.data]);
      return entry(resource.data, resource.representation, names);
    },
    async appointmentCreation(): Promise<SirenAction | undefined> {
      const root = await resourcesClient.listFolder("");
      return root?.representation.actions?.find((action) => action.name === "resource.create-event");
    },
  };
}

export type AgendaService = ReturnType<typeof createAgendaService>;
