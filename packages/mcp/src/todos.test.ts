import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, expect, it, vi } from "vitest";
import { describeAction, todoActions } from "./actions.js";
import { WorkspaceClient } from "./client.js";
import { hallLearn } from "./learn.js";
import { createWorkspaceMcp } from "./server.js";

const todoId = "11111111-1111-4111-8111-111111111111";

afterEach(() => vi.unstubAllGlobals());

// @verifies-requirement HALL-FR-CAL-290
it("documents shared agenda todos in hall_learn and exposes schemas for all todo Siren actions", () => {
  const overview = hallLearn("overview");
  expect("tools" in overview && overview.tools.todos).toEqual([
    "hall_list_todos",
    "hall_get_todo",
    "hall_create_todo",
    "hall_update_todo",
    "hall_complete_todo",
    "hall_reopen_todo",
    "hall_delete_todo",
  ]);
  const topic = hallLearn("todos");
  expect(topic.topic).toBe("todos");
  expect("guidance" in topic && topic.guidance.join(" ")).toContain("todoAuthorOrAssignee");
  for (const name of Object.keys(todoActions) as (keyof typeof todoActions)[]) {
    const described = describeAction(name);
    expect(described.inputSchema).toBeDefined();
    expect(described.fileRequired).toBe(false);
  }
});

// @verifies-requirement HALL-FR-CAL-290
it("runs the full hall_*_todo lifecycle through Siren actions under the session cookie and refuses stale versions or missing permissions", async () => {
  let state = {
    id: todoId,
    title: "Relancer le préfet",
    status: "open" as "open" | "completed",
    dueDate: "2026-12-10" as string | null,
    assigneeContactId: null as string | null,
    councilBusinessId: null as string | null,
    councilMeetingId: null as string | null,
    notesMarkdown: "",
    completedAt: null as string | null,
    completedBy: null as { id: string; displayName: string } | null,
    version: 1,
  };
  let canManage = true;
  let exists = true;

  const todoEntity = () => ({
    class: ["agenda-todo"],
    properties: state,
    links: [{ rel: ["self"], href: `/api/todos/${state.id}` }],
    actions: canManage
      ? [
          {
            name: "todo.update",
            method: "PUT",
            href: `/api/todos/${state.id}`,
            type: "application/json",
            fields: [{ name: "expectedVersion", type: "hidden", value: state.version }],
          },
          state.status === "open"
            ? {
                name: "todo.complete",
                method: "POST",
                href: `/api/todos/${state.id}/complete`,
                type: "application/json",
                fields: [{ name: "expectedVersion", type: "hidden", value: state.version }],
              }
            : {
                name: "todo.reopen",
                method: "POST",
                href: `/api/todos/${state.id}/reopen`,
                type: "application/json",
                fields: [{ name: "expectedVersion", type: "hidden", value: state.version }],
              },
          {
            name: "todo.delete",
            method: "POST",
            href: `/api/todos/${state.id}/delete`,
            type: "application/json",
            fields: [{ name: "expectedVersion", type: "hidden", value: state.version }],
          },
        ]
      : [],
  });

  const fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.pathname === "/api/todos" && method === "GET") {
      return new Response(
        JSON.stringify({
          class: ["agenda-todo-collection"],
          properties: { count: exists ? 1 : 0 },
          entities: exists ? [{ ...todoEntity(), rel: ["item"] }] : [],
          actions: [{ name: "todo.create", method: "POST", href: "/api/todos", type: "application/json" }],
          links: [{ rel: ["self"], href: "/api/todos" }],
        }),
        { headers: { "content-type": "application/vnd.siren+json" } },
      );
    }
    if (url.pathname === "/api/todos" && method === "POST") {
      const payload = JSON.parse(String(init?.body));
      state = { ...state, title: payload.title, dueDate: payload.dueDate ?? null, version: 1 };
      exists = true;
      return new Response(JSON.stringify(todoEntity()), {
        status: 201,
        headers: { "content-type": "application/vnd.siren+json" },
      });
    }
    if (url.pathname === `/api/todos/${todoId}` && method === "GET") {
      return new Response(JSON.stringify(todoEntity()), {
        headers: { "content-type": "application/vnd.siren+json" },
      });
    }
    if (url.pathname === `/api/todos/${todoId}` && method === "PUT") {
      const payload = JSON.parse(String(init?.body));
      state = { ...state, title: payload.title, version: state.version + 1 };
      return new Response(JSON.stringify(todoEntity()), {
        headers: { "content-type": "application/vnd.siren+json" },
      });
    }
    if (url.pathname === `/api/todos/${todoId}/complete` && method === "POST") {
      state = {
        ...state,
        status: "completed",
        completedAt: "2026-12-05T08:00:00.000Z",
        completedBy: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", displayName: "Secrétaire" },
        version: state.version + 1,
      };
      return new Response(JSON.stringify(todoEntity()), {
        headers: { "content-type": "application/vnd.siren+json" },
      });
    }
    if (url.pathname === `/api/todos/${todoId}/reopen` && method === "POST") {
      state = { ...state, status: "open", completedAt: null, completedBy: null, version: state.version + 1 };
      return new Response(JSON.stringify(todoEntity()), {
        headers: { "content-type": "application/vnd.siren+json" },
      });
    }
    if (url.pathname === `/api/todos/${todoId}/delete` && method === "POST") {
      exists = false;
      return new Response(null, { status: 204 });
    }
    return new Response("Not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);

  const server = createWorkspaceMcp(new WorkspaceClient("https://hall.example", "session-todo"));
  const client = new Client({ name: "test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        "hall_list_todos",
        "hall_get_todo",
        "hall_create_todo",
        "hall_update_todo",
        "hall_complete_todo",
        "hall_reopen_todo",
        "hall_delete_todo",
      ]),
    );
    const deleteTool = tools.tools.find((tool) => tool.name === "hall_delete_todo");
    expect(deleteTool?.annotations?.destructiveHint).toBe(true);
    const updateTool = tools.tools.find((tool) => tool.name === "hall_update_todo");
    expect(updateTool?.annotations?.idempotentHint).toBe(false);

    const listed = await client.callTool({
      name: "hall_list_todos",
      arguments: {
        status: "open",
        from: "2026-12-01",
        to: "2026-12-31",
        today: "2026-12-05",
        businessId: "22222222-2222-4222-8222-222222222222",
        meetingId: "33333333-3333-4333-8333-333333333333",
        assigneeId: "44444444-4444-4444-8444-444444444444",
      },
    });
    expect(listed.isError).not.toBe(true);
    const listUrl = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(listUrl.pathname).toBe("/api/todos");
    expect(listUrl.searchParams.get("status")).toBe("open");
    expect(listUrl.searchParams.get("from")).toBe("2026-12-01");
    expect(listUrl.searchParams.get("to")).toBe("2026-12-31");
    expect(listUrl.searchParams.get("today")).toBe("2026-12-05");
    expect(listUrl.searchParams.get("businessId")).toBe("22222222-2222-4222-8222-222222222222");
    expect(listUrl.searchParams.get("meetingId")).toBe("33333333-3333-4333-8333-333333333333");
    expect(listUrl.searchParams.get("assigneeId")).toBe("44444444-4444-4444-8444-444444444444");

    const rawClient = new WorkspaceClient("https://hall.example", "session-todo");
    for (const badHref of [
      "https://evil.example/api/todos",
      "/api/todos-evil",
      "/api/todos/../users",
      "/api/todos/%2fusers",
    ]) {
      await expect(rawClient.read(badHref)).rejects.toThrow();
    }

    const created = await client.callTool({
      name: "hall_create_todo",
      arguments: { title: "Préparer les convocations", dueDate: "2026-12-12" },
    });
    expect(created.isError).not.toBe(true);
    expect(JSON.stringify(created)).toContain("Préparer les convocations");

    const loaded = await client.callTool({
      name: "hall_get_todo",
      arguments: { id: todoId.toUpperCase() },
    });
    expect(loaded.isError).not.toBe(true);

    const updated = await client.callTool({
      name: "hall_update_todo",
      arguments: {
        id: todoId,
        expectedVersion: 1,
        title: "Préparer les convocations (v2)",
        dueDate: "2026-12-12",
        assigneeContactId: null,
        councilBusinessId: null,
        councilMeetingId: null,
        notesMarkdown: "À vérifier",
      },
    });
    expect(updated.isError).not.toBe(true);
    expect(state.version).toBe(2);

    const staleAttempt = await client.callTool({
      name: "hall_complete_todo",
      arguments: { id: todoId, expectedVersion: 1 },
    });
    expect(staleAttempt.isError).toBe(true);
    expect(JSON.stringify(staleAttempt)).toContain("Conflicting action context: expectedVersion");

    const completed = await client.callTool({
      name: "hall_complete_todo",
      arguments: { id: todoId, expectedVersion: 2 },
    });
    expect(completed.isError).not.toBe(true);
    expect(state.status).toBe("completed");
    expect(state.version).toBe(3);

    const reopened = await client.callTool({
      name: "hall_reopen_todo",
      arguments: { id: todoId, expectedVersion: 3 },
    });
    expect(reopened.isError).not.toBe(true);
    expect(state.status).toBe("open");
    expect(state.version).toBe(4);

    canManage = false;
    const mutationsBefore = fetch.mock.calls.filter((call) => (call[1]?.method ?? "GET") !== "GET").length;
    const forbidden = await client.callTool({
      name: "hall_delete_todo",
      arguments: { id: todoId, expectedVersion: 4 },
    });
    expect(forbidden.isError).toBe(true);
    expect(fetch.mock.calls.filter((call) => (call[1]?.method ?? "GET") !== "GET")).toHaveLength(mutationsBefore);

    canManage = true;
    const deleted = await client.callTool({
      name: "hall_delete_todo",
      arguments: { id: todoId, expectedVersion: 4 },
    });
    expect(deleted.isError).not.toBe(true);
    expect(exists).toBe(false);

    const writeCall = fetch.mock.calls.find((call) => call[1]?.method === "PUT");
    expect(new Headers(writeCall?.[1]?.headers).get("Cookie")).toBe("hall_session=session-todo");
  } finally {
    await client.close();
    await server.close();
  }
});
