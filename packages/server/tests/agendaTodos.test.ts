import type { AgendaTodo, AuthorizationConfiguration, LiveEvent } from "@hall/api-contract";
import request from "supertest";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createPostgresHttpTestServer, domainBody } from "../src/__tests__/testServer.js";

const password = "Agenda-todo-test-2026!";

const actionNames = (entity: { actions?: Array<{ name: string }> }) =>
  (entity.actions ?? []).map((entry) => entry.name);

// @verifies-requirement HALL-FR-CAL-250
// @verifies-requirement HALL-FR-CAL-260
// @verifies-requirement HALL-FR-CAL-270
// @verifies-requirement HALL-FR-CAL-290
describe("shared agenda todos HTTP, Siren, RBAC and SSE", () => {
  it("supports full CRUD, filtering, optimistic locking, RBAC todoAuthorOrAssignee, same-origin protection and live updates", async () => {
    const { agent: admin, url } = await createPostgresHttpTestServer({ devAutoLogin: false });
    const bootstrapRes = await admin
      .post("/api/auth/bootstrap")
      .send({ email: "admin@example.test", displayName: "Admin Mairie", password })
      .expect(201);
    const rawSetCookie = bootstrapRes.headers["set-cookie"] as string | string[] | undefined;
    const cookieList = Array.isArray(rawSetCookie) ? rawSetCookie : rawSetCookie ? [rawSetCookie] : [];
    const adminCookie = cookieList.map((entry) => entry.split(";")[0]).join("; ");
    await admin.put("/api/council-terms").send({ expectedMemberCount: 3 }).expect(200);

    const createCouncillor = async (firstName: string, email: string) => {
      const contact = domainBody<{ id: string }>(
        await admin.post("/api/contacts").send({ firstName, lastName: "Martin" }).expect(201),
      );
      await admin
        .post("/api/council-members")
        .send({ contactId: contact.id, role: "councillor", termStartedOn: "2026-03-01" })
        .expect(201);
      await admin
        .post("/api/users")
        .send({ email, displayName: `${firstName} Martin`, password, roles: ["councillor"], contactId: contact.id })
        .expect(201);
      const agent = request.agent(url);
      await agent.post("/api/auth/login").send({ email, password }).expect(200);
      return { contactId: contact.id, agent };
    };

    const alice = await createCouncillor("Alice", "alice@example.test");
    const bob = await createCouncillor("Bob", "bob@example.test");

    // Verify authorization configuration exposes todo.create & todo.manage
    const rolesConfig = domainBody<AuthorizationConfiguration>(await admin.get("/api/roles").expect(200));
    expect(rolesConfig.accesses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ access: "todo.create", conditions: ["always"] }),
        expect.objectContaining({ access: "todo.manage", conditions: ["always", "todoAuthorOrAssignee"] }),
      ]),
    );

    const business = domainBody<{ id: string }>(
      await admin
        .post("/api/council-business")
        .send({ path: "conseil", name: "Toiture école", reportName: "Rapport", reportContent: "" })
        .expect(201),
    );
    const meeting = domainBody<{ id: string }>(await admin.post("/api/council-meetings").send({}).expect(201));

    const publishedEvents: LiveEvent[] = [];
    const wsUrl = `${url.replace(/^http/, "ws")}/api/live?kind=workspace`;
    const ws = new WebSocket(wsUrl, { headers: { Cookie: adminCookie, Origin: url } });
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    ws.on("message", (data) => {
      publishedEvents.push(JSON.parse(String(data)) as LiveEvent);
    });

    // Invalid calendar date is rejected with HTTP 400 (never 500)
    await admin.post("/api/todos").send({ title: "Date invalide", dueDate: "2026-02-31" }).expect(400);

    // Cross-origin POST is rejected by enforceSameOrigin
    await admin
      .post("/api/todos")
      .set("Origin", "https://evil.example")
      .send({ title: "Cross-origin attempt" })
      .expect(403);

    // Create dated task assigned to Alice and linked to business & meeting
    const createdResponse = await admin
      .post("/api/todos")
      .send({
        title: "Relancer l’architecte",
        dueDate: "2026-12-10",
        assigneeContactId: alice.contactId,
        councilBusinessId: business.id,
        councilMeetingId: meeting.id,
        notesMarkdown: "Vérifier le devis mis à jour",
      })
      .expect(201);
    const created = domainBody<AgendaTodo>(createdResponse);
    expect(created.title).toBe("Relancer l’architecte");
    expect(created.status).toBe("open");
    expect(created.version).toBe(1);
    expect(created.assignee?.name).toBe("Alice Martin");
    expect(created.councilBusiness?.title).toBe("Toiture école");
    expect(created.councilMeeting?.id).toBe(meeting.id);
    expect(actionNames(createdResponse.body)).toEqual(["todo.update", "todo.complete", "todo.delete"]);

    // Verify live event broadcast over /api/live?kind=workspace
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(publishedEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "workspace.changed",
          change: expect.objectContaining({
            kind: "todo",
            todoId: created.id,
            councilBusinessId: business.id,
            councilMeetingId: meeting.id,
          }),
        }),
      ]),
    );

    // Create undated task by Admin
    const undated = domainBody<AgendaTodo>(
      await admin.post("/api/todos").send({ title: "Mettre à jour le panneau d’affichage" }).expect(201),
    );

    // Filtering & ordering
    const filteredByBusiness = domainBody<AgendaTodo[]>(
      await admin.get(`/api/todos?status=open&businessId=${business.id}`).expect(200),
    );
    expect(filteredByBusiness.map((todo) => todo.id)).toEqual([created.id]);

    const allTodos = domainBody<AgendaTodo[]>(await admin.get("/api/todos").expect(200));
    expect(allTodos.map((todo) => todo.id)).toEqual([created.id, undated.id]);

    // Bob (other councillor) can read and create, but sees NO manage actions on Alice's task and gets 403
    const bobList = await bob.agent.get("/api/todos").expect(200);
    expect(actionNames(bobList.body)).toEqual(["todo.create"]);
    const bobRead = await bob.agent.get(`/api/todos/${created.id}`).expect(200);
    expect(actionNames(bobRead.body)).toEqual([]);
    await bob.agent.post(`/api/todos/${created.id}/complete`).send({ expectedVersion: 1 }).expect(403);
    await bob.agent.post(`/api/todos/${created.id}/delete`).send({ expectedVersion: 1 }).expect(403);

    // Alice (assigned councillor) sees manage actions and can complete & reopen (including uppercase UUID URL)
    const aliceRead = await alice.agent.get(`/api/todos/${created.id.toUpperCase()}`).expect(200);
    expect(actionNames(aliceRead.body)).toEqual(["todo.update", "todo.complete", "todo.delete"]);

    const completedResponse = await alice.agent
      .post(`/api/todos/${created.id.toUpperCase()}/complete`)
      .send({ expectedVersion: 1 })
      .expect(200);
    const completed = domainBody<AgendaTodo>(completedResponse);
    expect(completed.status).toBe("completed");
    expect(completed.completedAt).not.toBeNull();
    expect(completed.completedBy?.displayName).toBe("Alice Martin");
    expect(completed.version).toBe(2);
    expect(actionNames(completedResponse.body)).toEqual(["todo.update", "todo.reopen", "todo.delete"]);

    // Optimistic locking conflict with stale version
    await alice.agent.put(`/api/todos/${created.id}`).send({ title: "Stale update", expectedVersion: 1 }).expect(409);

    // Reopen then update then permanently delete
    const reopened = domainBody<AgendaTodo>(
      await alice.agent.post(`/api/todos/${created.id}/reopen`).send({ expectedVersion: 2 }).expect(200),
    );
    expect(reopened.status).toBe("open");
    expect(reopened.completedAt).toBeNull();
    expect(reopened.version).toBe(3);

    const updated = domainBody<AgendaTodo>(
      await alice.agent
        .put(`/api/todos/${created.id}`)
        .send({
          title: "Relancer l’architecte (urgent)",
          dueDate: "2026-12-12",
          assigneeContactId: alice.contactId,
          councilBusinessId: business.id,
          councilMeetingId: meeting.id,
          notesMarkdown: "Appel effectué",
          expectedVersion: 3,
        })
        .expect(200),
    );
    expect(updated.title).toBe("Relancer l’architecte (urgent)");
    expect(updated.version).toBe(4);

    await alice.agent.post(`/api/todos/${created.id}/delete`).send({ expectedVersion: 4 }).expect(204);
    await admin.get(`/api/todos/${created.id}`).expect(404);

    // MCP over HTTP (/mcp) enforces the exact same RBAC and Siren workflow for hall_*_todo
    const mcpCall = async (caller: typeof alice.agent, name: string, args: object) => {
      const response = await caller
        .post("/mcp")
        .set("Accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
        .expect(200);
      return {
        payload: JSON.parse(response.body.result.content[0].text),
        isError: Boolean(response.body.result.isError),
      };
    };

    const mcpCreated = await mcpCall(alice.agent, "hall_create_todo", {
      title: "Tâche créée via MCP",
      dueDate: "2026-12-15",
      councilBusinessId: business.id,
    });
    expect(mcpCreated.isError).toBe(false);
    const mcpTodoId = mcpCreated.payload.properties.id as string;

    const bobMcpList = await mcpCall(bob.agent, "hall_list_todos", { status: "open" });
    expect(bobMcpList.isError).toBe(false);
    expect(JSON.stringify(bobMcpList.payload)).toContain(mcpTodoId);

    const bobMcpDenied = await mcpCall(bob.agent, "hall_complete_todo", {
      id: mcpTodoId,
      expectedVersion: 1,
    });
    expect(bobMcpDenied.isError).toBe(true);

    const aliceMcpComplete = await mcpCall(alice.agent, "hall_complete_todo", {
      id: mcpTodoId,
      expectedVersion: 1,
    });
    expect(aliceMcpComplete.isError).toBe(false);
    expect(aliceMcpComplete.payload.properties.status).toBe("completed");
    expect(aliceMcpComplete.payload.properties.version).toBe(2);

    const aliceMcpDelete = await mcpCall(alice.agent, "hall_delete_todo", {
      id: mcpTodoId,
      expectedVersion: 2,
    });
    expect(aliceMcpDelete.isError).toBe(false);

    ws.close();
  });
});
