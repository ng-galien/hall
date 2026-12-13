import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceClient } from "./client.js";
import { hallLearn } from "./learn.js";
import { createWorkspaceMcp } from "./server.js";

const appointmentId = "55555555-5555-4555-8555-555555555555";
const businessId = "66666666-6666-4666-8666-666666666666";
const siren = { "content-type": "application/vnd.siren+json" };

afterEach(() => vi.unstubAllGlobals());

// @verifies-requirement HALL-FR-CAL-300
it("describes the unified agenda in hall_learn and keeps meetings read only", () => {
  const overview = hallLearn("overview");
  expect("tools" in overview && overview.tools.agenda).toEqual([
    "hall_read_agenda",
    "hall_list_appointments",
    "hall_get_appointment",
    "hall_create_appointment",
    "hall_update_appointment",
    "hall_delete_appointment",
  ]);
  const agenda = hallLearn("agenda");
  const guidance = "guidance" in agenda ? agenda.guidance.join(" ") : "";
  expect(guidance).toContain("hall_read_agenda");
  expect(guidance).toContain("no meeting action");
  const meetings = hallLearn("meetings");
  expect("guidance" in meetings && meetings.guidance.join(" ")).toContain(
    "reads the date and time, number and reference of each scheduled meeting, nothing more",
  );
});

// @verifies-requirement HALL-FR-CAL-300
it("reads the agenda and manages an appointment through advertised Siren actions with version checks", async () => {
  let state = {
    title: "Rencontre",
    path: "",
    version: 2,
    document: {
      content: "",
      location: "Mairie",
      schedule: { kind: "allDay", start: "2026-12-15", end: "2026-12-16" },
      participants: [] as unknown[],
    },
  };
  let exists = true;
  let renameRefused = false;
  const writes: string[] = [];
  const appointment = () => ({
    class: ["agenda-appointment"],
    properties: {
      kind: "appointment",
      id: appointmentId,
      slug: "rencontre",
      title: state.title,
      path: state.path,
      version: state.version,
      ...state.document,
    },
    actions: [
      { name: "resource.update-content", method: "PUT", href: `/api/resources/${appointmentId}/content` },
      {
        name: "resource.relocate",
        method: "PATCH",
        href: `/api/resources/${appointmentId}/location`,
        fields: [
          { name: "path", type: "text", value: state.path },
          { name: "name", type: "text", value: state.title },
        ],
      },
      { name: "resource.delete", method: "DELETE", href: `/api/resources/${appointmentId}` },
    ],
    links: [{ rel: ["self"], href: `/api/agenda/appointments/${appointmentId}` }],
  });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: siren });
  const fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    if (method !== "GET") writes.push(`${method} ${url.pathname}`);
    if (url.pathname === "/api/agenda" && method === "GET")
      return json({ class: ["agenda"], properties: { count: 0 }, entities: [], links: [{ rel: ["self"], href: "/" }] });
    if (url.pathname === `/api/council-business/${businessId}`)
      return json({ properties: { id: businessId, folderResourceId: appointmentId.replace(/5/g, "7") }, links: [] });
    if (url.pathname === `/api/resources/${appointmentId.replace(/5/g, "7")}`)
      return json({ properties: { kind: "folder", fullPath: "conseil/Toiture école" }, links: [] });
    if (url.pathname === "/api/agenda/appointments" && method === "GET")
      return json({
        class: ["agenda-appointment-collection"],
        entities: [],
        actions: [
          {
            name: "resource.create-event",
            method: "POST",
            href: "/api/resources/events",
            fields: [
              { name: "kind", type: "text", value: "event" },
              { name: "path", type: "text", value: "" },
              { name: "name", type: "text" },
              { name: "councilBusinessId", type: "text" },
            ],
          },
        ],
        links: [{ rel: ["self"], href: "/api/agenda/appointments" }],
      });
    if (url.pathname === "/api/resources/events" && method === "POST") {
      const payload = JSON.parse(String(init?.body));
      state = { ...state, title: payload.name, path: payload.path, document: payload.document, version: 1 };
      exists = true;
      return json({ properties: { id: appointmentId }, links: [] }, 201);
    }
    if (url.pathname === `/api/agenda/appointments/${appointmentId}` && method === "GET")
      return exists ? json(appointment()) : new Response("{}", { status: 404 });
    if (url.pathname === `/api/resources/${appointmentId}/content` && method === "PUT") {
      const payload = JSON.parse(String(init?.body));
      if (payload.expectedVersion !== state.version) return new Response("{}", { status: 409 });
      state = { ...state, document: payload.document, version: state.version + 1 };
      return json(appointment());
    }
    if (url.pathname === `/api/resources/${appointmentId}/location` && method === "PATCH") {
      if (renameRefused) return new Response('{"code":"resource_name_taken"}', { status: 409 });
      const payload = JSON.parse(String(init?.body));
      state = { ...state, title: payload.name, path: payload.path, version: state.version + 1 };
      return json(appointment());
    }
    if (url.pathname === `/api/resources/${appointmentId}` && method === "DELETE") {
      exists = false;
      return new Response(null, { status: 204 });
    }
    return new Response("Not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);

  const server = createWorkspaceMcp(new WorkspaceClient("https://hall.example", "session-agenda"));
  const client = new Client({ name: "test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { text: string }[];
    return { isError: result.isError === true, value: JSON.parse(content[0]!.text) };
  };
  try {
    const tools = await client.listTools();
    expect(tools.tools.find((tool) => tool.name === "hall_delete_appointment")?.annotations?.destructiveHint).toBe(
      true,
    );
    expect(tools.tools.find((tool) => tool.name === "hall_read_agenda")?.annotations?.readOnlyHint).toBe(true);

    expect((await call("hall_read_agenda", { from: "2026-12-14", to: "2026-12-20" })).isError).toBe(false);
    const agendaUrl = new URL(String(fetch.mock.calls.at(-1)?.[0]));
    expect(`${agendaUrl.pathname}${agendaUrl.search}`).toBe("/api/agenda?from=2026-12-14&to=2026-12-20");

    await call("hall_list_appointments", { participantId: businessId, from: "2026-12-01" });
    const listUrl = new URL(String(fetch.mock.calls.at(-1)?.[0]));
    expect(listUrl.searchParams.get("participantId")).toBe(businessId);
    expect(listUrl.searchParams.get("from")).toBe("2026-12-01");

    const created = await call("hall_create_appointment", {
      name: "Visite du chantier",
      councilBusinessId: businessId,
      schedule: { kind: "timed", start: "2026-12-15T10:00:00+01:00", end: "2026-12-15T11:00:00+01:00" },
    });
    expect(created.isError, JSON.stringify(created.value)).toBe(false);
    expect(state.path).toBe("conseil/Toiture école");
    expect(state.document).toEqual({
      content: "",
      location: "",
      schedule: { kind: "timed", start: "2026-12-15T10:00:00+01:00", end: "2026-12-15T11:00:00+01:00" },
      participants: [],
    });
    expect(created.value.properties.title).toBe("Visite du chantier");

    writes.length = 0;
    const stale = await call("hall_update_appointment", {
      id: appointmentId,
      expectedVersion: 7,
      schedule: { kind: "allDay", start: "2026-12-16", end: "2026-12-17" },
    });
    expect(stale.isError).toBe(true);
    expect(stale.value.error).toContain("Nothing was written");
    expect(writes).toEqual([]);

    const updated = await call("hall_update_appointment", {
      id: appointmentId,
      expectedVersion: 1,
      name: "Visite du chantier de l'école",
      location: "École",
      schedule: { kind: "allDay", start: "2026-12-16", end: "2026-12-17" },
    });
    expect(updated.isError, JSON.stringify(updated.value)).toBe(false);
    expect(writes).toEqual([
      `PUT /api/resources/${appointmentId}/content`,
      `PATCH /api/resources/${appointmentId}/location`,
    ]);
    expect(updated.value.properties).toMatchObject({
      title: "Visite du chantier de l'école",
      path: "conseil/Toiture école",
      location: "École",
      version: 3,
    });

    renameRefused = true;
    const halfSaved = await call("hall_update_appointment", {
      id: appointmentId,
      expectedVersion: 3,
      name: "Autre nom",
      schedule: { kind: "allDay", start: "2026-12-16", end: "2026-12-17" },
    });
    expect(halfSaved.isError).toBe(true);
    expect(halfSaved.value.error).toContain("were saved; the new name was refused");
    expect(state.document.location).toBe("");

    writes.length = 0;
    const staleDelete = await call("hall_delete_appointment", { id: appointmentId, expectedVersion: 3 });
    expect(staleDelete.isError).toBe(true);
    expect(writes).toEqual([]);
    expect(exists).toBe(true);

    const deleted = await call("hall_delete_appointment", { id: appointmentId, expectedVersion: 4 });
    expect(deleted.value).toEqual({ success: true });
    expect(writes).toEqual([`DELETE /api/resources/${appointmentId}`]);
    expect(exists).toBe(false);
  } finally {
    await client.close();
    await server.close();
  }
});
