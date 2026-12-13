import request from "supertest";
import { describe, expect, it } from "vitest";
import { createPostgresHttpTestServer, domainBody } from "../src/__tests__/testServer.js";

const password = "Agenda-mcp-test-2026!";

// Deliberate assertion boundary: tool results are JSON read by the assertions below.
// biome-ignore lint/suspicious/noExplicitAny: each assertion selects the shape it checks
type Json = any;
type ToolResult = { isError: boolean; value: Record<string, Json> };

function sessionCookie(headers: Record<string, string | string[] | undefined>): string {
  const raw = headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list.map((entry) => entry.split(";")[0]).join("; ");
}

const items = (agenda: ToolResult) =>
  (agenda.value.entities as {
    class: string[];
    properties: Record<string, Json>;
    actions?: unknown[];
    links: unknown[];
  }[]) ?? [];

// @verifies-requirement HALL-FR-CAL-300
describe("unified agenda through the MCP connector", () => {
  it("reads appointments, meetings and tasks of a period and manages appointments under Hall rights and versions", async () => {
    const { agent: admin, url } = await createPostgresHttpTestServer({ devAutoLogin: false });
    const bootstrap = await admin
      .post("/api/auth/bootstrap")
      .send({ email: "admin@example.test", displayName: "Admin Mairie", password })
      .expect(201);
    const adminCookie = sessionCookie(bootstrap.headers);
    await admin.put("/api/council-terms").send({ expectedMemberCount: 3 }).expect(200);

    const call = async (cookie: string, name: string, args: object): Promise<ToolResult> => {
      const response = await request(url)
        .post("/mcp")
        .set("cookie", cookie)
        .set("accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
        .expect(200);
      expect(response.body.error).toBeUndefined();
      return {
        isError: response.body.result.isError === true,
        value: JSON.parse(response.body.result.content[0].text),
      };
    };
    const asAdmin = (name: string, args: object) => call(adminCookie, name, args);

    const camille = domainBody<{ id: string }>(
      await admin.post("/api/contacts").send({ firstName: "Camille", lastName: "Durand" }).expect(201),
    );
    const aliceContact = domainBody<{ id: string }>(
      await admin.post("/api/contacts").send({ firstName: "Alice", lastName: "Martin" }).expect(201),
    );
    await admin
      .post("/api/council-members")
      .send({ contactId: aliceContact.id, role: "councillor", termStartedOn: "2026-03-01" })
      .expect(201);
    await admin
      .post("/api/users")
      .send({
        email: "alice@example.test",
        displayName: "Alice Martin",
        password,
        roles: ["councillor"],
        contactId: aliceContact.id,
      })
      .expect(201);
    const login = await request(url)
      .post("/api/auth/login")
      .send({ email: "alice@example.test", password })
      .expect(200);
    const aliceCookie = sessionCookie(login.headers);
    const asAlice = (name: string, args: object) => call(aliceCookie, name, args);

    const meeting = domainBody<{ id: string }>(await admin.post("/api/council-meetings").send({}).expect(201));
    const dueTask = domainBody<{ id: string }>(
      await admin.post("/api/todos").send({ title: "Relancer le préfet", dueDate: "2026-12-15" }).expect(201),
    );
    await admin.post("/api/todos").send({ title: "Après la période", dueDate: "2026-12-21" }).expect(201);

    const timed = await asAdmin("hall_create_appointment", {
      name: "Rencontre avec l'architecte",
      location: "Mairie",
      content: "Plans de la toiture",
      participants: [
        { kind: "contact", contactId: camille.id },
        { kind: "guest", name: "M. Bernard" },
      ],
      schedule: { kind: "timed", start: "2026-12-15T10:00:00+01:00", end: "2026-12-15T11:00:00+01:00" },
    });
    expect(timed.isError, JSON.stringify(timed.value)).toBe(false);
    expect(timed.value.properties).toMatchObject({
      kind: "appointment",
      title: "Rencontre avec l'architecte",
      path: "",
      contactNames: { [camille.id]: "Camille Durand" },
      version: 1,
    });
    const endsBefore = await asAdmin("hall_create_appointment", {
      name: "Veille",
      schedule: { kind: "allDay", start: "2026-12-14", end: "2026-12-15" },
    });
    const lastDay = await asAdmin("hall_create_appointment", {
      name: "Marché de Noël",
      schedule: { kind: "allDay", start: "2026-12-20", end: "2026-12-21" },
    });
    expect(endsBefore.isError || lastDay.isError).toBe(false);

    const period = { from: "2026-12-15", to: "2026-12-20" };
    const beforeScheduling = await asAdmin("hall_read_agenda", period);
    expect(items(beforeScheduling).map((item) => item.properties.kind)).toEqual(["todo", "appointment", "appointment"]);

    await admin
      .put(`/api/council-meetings/${meeting.id}/schedule`)
      .send({ scheduledAt: "2026-12-18T19:00:00Z", location: "Salle du conseil" })
      .expect(200);
    const agenda = await asAdmin("hall_read_agenda", period);
    expect(agenda.isError, JSON.stringify(agenda.value)).toBe(false);
    expect(agenda.value.properties).toMatchObject({ ...period, timeZone: "Europe/Paris", count: 4 });
    expect(items(agenda).map((item) => [item.properties.kind, item.properties.start])).toEqual([
      ["todo", "2026-12-15"],
      ["appointment", "2026-12-15T10:00:00+01:00"],
      ["meeting", "2026-12-18T19:00:00+00:00"],
      ["appointment", "2026-12-20"],
    ]);
    expect(items(agenda)[0]!.properties.id).toBe(dueTask.id);
    const meetingItem = items(agenda)[2]!;
    expect(meetingItem.properties).toMatchObject({ id: meeting.id, number: 1 });
    expect(Object.keys(meetingItem.properties).sort()).toEqual(
      ["id", "kind", "number", "reference", "scheduledAt", "start"].sort(),
    );
    expect(meetingItem.actions ?? []).toEqual([]);
    expect(JSON.stringify(meetingItem.links)).not.toContain("/api/council-meetings");

    expect((await asAdmin("hall_read_agenda", { from: "2026-12-20", to: "2026-12-15" })).isError).toBe(true);
    expect((await asAdmin("hall_read_agenda", { from: "2026-01-01", to: "2027-01-05" })).isError).toBe(true);
    const empty = await asAdmin("hall_read_agenda", { from: "2027-03-01", to: "2027-03-07" });
    expect(empty.value.properties.count).toBe(0);

    const byParticipant = await asAdmin("hall_list_appointments", { participantId: camille.id });
    expect(items(byParticipant).map((item) => item.properties.title)).toEqual(["Rencontre avec l'architecte"]);
    const byDays = await asAdmin("hall_list_appointments", { from: "2026-12-14", to: "2026-12-14" });
    expect(items(byDays).map((item) => item.properties.title)).toEqual(["Veille"]);

    const folder = domainBody<{ id: string }>(
      await admin.post("/api/resources").send({ kind: "folder", path: "", name: "Classeur" }).expect(201),
    );
    expect((await asAdmin("hall_get_appointment", { id: folder.id })).isError).toBe(true);

    const business = domainBody<{ id: string }>(
      await admin
        .post("/api/council-business")
        .send({ path: "conseil", name: "Toiture école", reportName: "Rapport", reportContent: "" })
        .expect(201),
    );
    const forBusiness = await asAdmin("hall_create_appointment", {
      name: "Visite de la toiture",
      councilBusinessId: business.id,
      schedule: { kind: "allDay", start: "2026-12-16", end: "2026-12-17" },
    });
    expect(forBusiness.isError, JSON.stringify(forBusiness.value)).toBe(false);
    expect(forBusiness.value.properties.path).toBe("conseil/Toiture école");

    const id = timed.value.properties.id as string;
    const stale = await asAdmin("hall_update_appointment", {
      id,
      expectedVersion: 9,
      schedule: { kind: "allDay", start: "2026-12-16", end: "2026-12-17" },
    });
    expect(stale.isError).toBe(true);
    const unchanged = await asAdmin("hall_get_appointment", { id });
    expect(unchanged.value.properties).toMatchObject({ version: 1, location: "Mairie" });

    const updated = await asAdmin("hall_update_appointment", {
      id,
      expectedVersion: 1,
      name: "Rencontre avec l'architecte des bâtiments",
      location: "École",
      content: "Plans de la toiture",
      participants: [{ kind: "contact", contactId: camille.id }],
      schedule: { kind: "timed", start: "2026-12-15T14:00:00+01:00", end: "2026-12-15T15:00:00+01:00" },
    });
    expect(updated.isError, JSON.stringify(updated.value)).toBe(false);
    expect(updated.value.properties).toMatchObject({
      title: "Rencontre avec l'architecte des bâtiments",
      location: "École",
      participants: [{ kind: "contact", contactId: camille.id }],
      schedule: { kind: "timed", start: "2026-12-15T14:00:00+01:00", end: "2026-12-15T15:00:00+01:00" },
    });

    const aliceAgenda = await asAlice("hall_read_agenda", period);
    expect(aliceAgenda.value.properties.count).toBe(5);
    const own = await asAlice("hall_create_appointment", {
      name: "Permanence d'Alice",
      schedule: { kind: "allDay", start: "2026-12-17", end: "2026-12-18" },
    });
    expect(own.isError, JSON.stringify(own.value)).toBe(false);
    const ownId = own.value.properties.id as string;
    const ownUpdated = await asAlice("hall_update_appointment", {
      id: ownId,
      expectedVersion: own.value.properties.version,
      location: "Salle des associations",
      schedule: { kind: "allDay", start: "2026-12-17", end: "2026-12-18" },
    });
    expect(ownUpdated.isError, JSON.stringify(ownUpdated.value)).toBe(false);
    const current = await asAlice("hall_get_appointment", { id });
    expect(current.value.actions ?? []).toEqual([]);
    const refusedUpdate = await asAlice("hall_update_appointment", {
      id,
      expectedVersion: current.value.properties.version,
      schedule: { kind: "allDay", start: "2026-12-16", end: "2026-12-17" },
    });
    expect(refusedUpdate.isError).toBe(true);
    expect(refusedUpdate.value.error).toContain("Action unavailable");
    const refusedDelete = await asAlice("hall_delete_appointment", {
      id,
      expectedVersion: current.value.properties.version,
    });
    expect(refusedDelete.isError).toBe(true);
    const ownDeleted = await asAlice("hall_delete_appointment", {
      id: ownId,
      expectedVersion: ownUpdated.value.properties.version,
    });
    expect(ownDeleted.value).toEqual({ success: true });

    const staleDelete = await asAdmin("hall_delete_appointment", { id, expectedVersion: 1 });
    expect(staleDelete.isError).toBe(true);
    expect((await asAdmin("hall_get_appointment", { id })).isError).toBe(false);
    const deleted = await asAdmin("hall_delete_appointment", {
      id,
      expectedVersion: current.value.properties.version,
    });
    expect(deleted.value).toEqual({ success: true });
    const after = await asAdmin("hall_read_agenda", period);
    expect(items(after).map((item) => item.properties.title ?? item.properties.kind)).toEqual([
      "Relancer le préfet",
      "Visite de la toiture",
      "meeting",
      "Marché de Noël",
    ]);
  });
});
