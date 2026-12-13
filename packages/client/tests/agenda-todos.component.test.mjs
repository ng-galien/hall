import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { afterAll, beforeAll, test } from "vitest";

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sirenType = "application/vnd.siren+json";

const emptyCss = {
  name: "empty-css",
  setup(builder) {
    builder.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "empty-css" }));
    builder.onLoad({ filter: /.*/, namespace: "empty-css" }, () => ({ contents: "", loader: "css" }));
  },
};

function makeTodo(overrides = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Relancer le préfet",
    status: "open",
    dueDate: "2026-12-10",
    assigneeContactId: null,
    assignee: null,
    councilBusinessId: null,
    councilBusiness: null,
    councilMeetingId: null,
    councilMeeting: null,
    notesMarkdown: "",
    createdBy: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", displayName: "Secrétaire" },
    createdAt: "2026-12-05T08:00:00.000Z",
    updatedAt: "2026-12-05T08:00:00.000Z",
    completedAt: null,
    completedBy: null,
    version: 1,
    ...overrides,
  };
}

function makeTodoRepresentation(todo, actionNames) {
  const actions = actionNames.map((name) => {
    if (name === "todo.update") {
      return { name, method: "PUT", href: `/api/todos/${todo.id}`, type: "application/json" };
    }
    if (name === "todo.complete") {
      return { name, method: "POST", href: `/api/todos/${todo.id}/complete`, type: "application/json" };
    }
    if (name === "todo.reopen") {
      return { name, method: "POST", href: `/api/todos/${todo.id}/reopen`, type: "application/json" };
    }
    if (name === "todo.delete") {
      return { name, method: "POST", href: `/api/todos/${todo.id}/delete`, type: "application/json" };
    }
    return { name, method: "POST", href: "/api/todos", type: "application/json" };
  });
  return {
    class: ["agenda-todo"],
    properties: todo,
    actions,
    links: [{ rel: ["self"], href: `/api/todos/${todo.id}` }],
  };
}

function setupDom() {
  const dom = new JSDOM('<!doctype html><div id="host"></div>', {
    url: "http://localhost/app/calendar",
    pretendToBeVisual: true,
  });
  dom.window.matchMedia = (media) => ({
    media,
    matches: false,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  class FakeResizeObserver {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  }
  dom.window.ResizeObserver = FakeResizeObserver;
  const names = [
    "window",
    "document",
    "navigator",
    "localStorage",
    "fetch",
    "HTMLElement",
    "Element",
    "SVGElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "Node",
    "NodeFilter",
    "MutationObserver",
    "ResizeObserver",
    "Event",
    "CustomEvent",
    "MouseEvent",
    "KeyboardEvent",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "IS_REACT_ACT_ENVIRONMENT",
  ];
  const originals = Object.fromEntries(names.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of names) {
    if (key in dom.window) {
      Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true });
    }
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return {
    dom,
    restore() {
      for (const [key, descriptor] of Object.entries(originals)) {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          delete globalThis[key];
        }
      }
      dom.window.close();
    },
  };
}

let env;
let mod;
let createRoot;
let temporaryDir;

beforeAll(async () => {
  env = setupDom();
  ({ createRoot } = await import("react-dom/client"));
  temporaryDir = mkdtempSync(join(clientRoot, ".tmp-agenda-todos-"));
  try {
    const entry = join(temporaryDir, "entry.ts");
    const output = join(temporaryDir, "entry.mjs");
    writeFileSync(
      entry,
      `export * from ${JSON.stringify(join(clientRoot, "src/features/todos/todoStatus.ts"))};\n` +
        `export { CalendarList } from ${JSON.stringify(join(clientRoot, "src/features/calendar/CalendarList.tsx"))};\n` +
        `export { markdownExcerpt } from ${JSON.stringify(join(clientRoot, "src/lib/markdownExcerpt.ts"))};\n` +
        `export { TodoSection } from ${JSON.stringify(join(clientRoot, "src/features/todos/TodoSection.tsx"))};\n` +
        `export { TodoCreateSheet } from ${JSON.stringify(join(clientRoot, "src/features/todos/TodoCreateSheet.tsx"))};\n` +
        `export { TodoSheet } from ${JSON.stringify(join(clientRoot, "src/features/todos/TodoSheet.tsx"))};\n` +
        `export { todoCapabilities, useTodosStore } from ${JSON.stringify(join(clientRoot, "src/stores/todosStore.ts"))};\n` +
        `export { I18nProvider } from ${JSON.stringify(join(clientRoot, "src/i18n/I18nProvider.tsx"))};\n` +
        `export { TooltipProvider } from ${JSON.stringify(join(clientRoot, "src/components/ui/tooltip.tsx"))};\n`,
    );
    await build({
      entryPoints: [entry],
      outfile: output,
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      jsx: "automatic",
      alias: { "@": join(clientRoot, "src") },
      external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react-router-dom"],
      plugins: [emptyCss],
    });
    mod = await import(pathToFileURL(output).href);
  } catch (error) {
    rmSync(temporaryDir, { recursive: true, force: true });
    temporaryDir = null;
    env.restore();
    throw error;
  }
});

afterAll(async () => {
  await new Promise((resolveTimer) => setTimeout(resolveTimer, 50));
  env?.restore();
  if (temporaryDir) {
    rmSync(temporaryDir, { recursive: true, force: true });
  }
});

function mount(element) {
  const container = document.createElement("div");
  document.getElementById("host").appendChild(container);
  const root = createRoot(container);
  return {
    container,
    async render(nextElement = element) {
      const tree = createElement(mod.I18nProvider, null, createElement(mod.TooltipProvider, null, nextElement));
      await act(async () => {
        root.render(tree);
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 20));
      container.remove();
    },
  };
}

// @verifies-requirement HALL-FR-CAL-250
// @verifies-requirement HALL-FR-CAL-270
// @verifies-requirement HALL-FR-CAL-280
test("todo status helpers and Siren capabilities reflect due state and declared actions strictly", () => {
  const today = "2026-12-05";
  assert.equal(mod.todoDueState(makeTodo({ dueDate: "2026-12-04" }), today), "overdue");
  assert.equal(mod.todoDueState(makeTodo({ dueDate: "2026-12-05" }), today), "today");
  assert.equal(mod.todoDueState(makeTodo({ dueDate: "2026-12-08" }), today), "upcoming");
  assert.equal(mod.todoDueState(makeTodo({ dueDate: null }), today), "undated");
  assert.equal(mod.todoDueState(makeTodo({ status: "completed", dueDate: "2026-12-01" }), today), "completed");

  assert.equal(mod.todoStatusTone("overdue"), "danger");
  assert.equal(mod.todoStatusTone("today"), "action");
  assert.equal(mod.todoStatusTone("upcoming"), "neutral");
  assert.equal(mod.todoStatusTone("completed"), "success");

  assert.equal(mod.addDays(today, 1), "2026-12-06");
  assert.equal(mod.nextWeekday(today, 5), "2026-12-11");

  const openTodo = makeTodo();
  const readonlyCaps = mod.todoCapabilities(makeTodoRepresentation(openTodo, []));
  assert.deepEqual(readonlyCaps, {
    update: false,
    complete: false,
    reopen: false,
    delete: false,
  });

  const fullCaps = mod.todoCapabilities(
    makeTodoRepresentation(openTodo, ["todo.update", "todo.complete", "todo.delete"]),
  );
  assert.deepEqual(fullCaps, {
    update: true,
    complete: true,
    reopen: false,
    delete: true,
  });
});

// @verifies-requirement HALL-FR-CAL-260
// @verifies-requirement HALL-FR-CAL-270
// @verifies-requirement HALL-FR-CAL-280
test("TodoSection hides completed rows behind toggle and disables check buttons without Siren actions", async () => {
  const openOwned = makeTodo({ id: "11111111-1111-4111-8111-111111111111", title: "Appeler la préfecture" });
  const openOther = makeTodo({ id: "22222222-2222-4222-8222-222222222222", title: "Tâche d’un autre élu" });
  const completed = makeTodo({
    id: "33333333-3333-4333-8333-333333333333",
    title: "Publier l’arrêté",
    status: "completed",
    completedAt: "2026-12-05T07:30:00.000Z",
    completedBy: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", displayName: "Secrétaire" },
  });

  const representations = {
    [openOwned.id]: makeTodoRepresentation(openOwned, ["todo.update", "todo.complete", "todo.delete"]),
    [openOther.id]: makeTodoRepresentation(openOther, []),
    [completed.id]: makeTodoRepresentation(completed, ["todo.reopen"]),
  };

  const toggled = [];
  const view = mount(
    createElement(mod.TodoSection, {
      title: "Tâches",
      testId: "programme-todos",
      todos: [openOwned, openOther, completed],
      representations,
      canCreate: false,
      onSelect: () => undefined,
      onToggle: async (todo) => {
        toggled.push(todo.id);
      },
    }),
  );
  await view.render();

  const ownedCheck = document.querySelector(`[data-testid="programme-todos-check-${openOwned.id}"]`);
  const otherCheck = document.querySelector(`[data-testid="programme-todos-check-${openOther.id}"]`);
  assert.ok(ownedCheck);
  assert.ok(otherCheck);
  assert.equal(ownedCheck.disabled, false);
  assert.equal(otherCheck.disabled, true);
  assert.equal(document.querySelector(`[data-testid="programme-todos-row-${completed.id}"]`), null);

  await act(async () => {
    ownedCheck.click();
  });
  assert.deepEqual(toggled, [openOwned.id]);

  const toggleCompleted = document.querySelector('[data-testid="programme-todos-completed-toggle"]');
  assert.ok(toggleCompleted);
  assert.equal(toggleCompleted.getAttribute("aria-pressed"), "false");
  await act(async () => {
    toggleCompleted.click();
  });
  assert.equal(toggleCompleted.getAttribute("aria-pressed"), "true");
  assert.ok(document.querySelector(`[data-testid="programme-todos-row-${completed.id}"]`));

  await view.unmount();
});

// @verifies-requirement HALL-FR-CAL-280
test("a task completed today stays in place, checked and struck through; earlier ones stay in the folded group", async () => {
  const now = new Date();
  const yesterday = new Date(now.getTime() - 36 * 60 * 60 * 1000);
  const first = makeTodo({ id: "a1111111-1111-4111-8111-111111111111", title: "Première", dueDate: "2026-12-01" });
  const doneToday = makeTodo({
    id: "a2222222-2222-4222-8222-222222222222",
    title: "Faite aujourd’hui",
    dueDate: "2026-12-02",
    status: "completed",
    completedAt: now.toISOString(),
    completedBy: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", displayName: "Secrétaire" },
  });
  const last = makeTodo({ id: "a3333333-3333-4333-8333-333333333333", title: "Dernière", dueDate: "2026-12-03" });
  const doneBefore = makeTodo({
    id: "a4444444-4444-4444-8444-444444444444",
    title: "Faite hier",
    status: "completed",
    completedAt: yesterday.toISOString(),
    completedBy: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", displayName: "Secrétaire" },
  });
  const toggled = [];
  const view = mount(
    createElement(mod.TodoSection, {
      title: "Tâches",
      testId: "today-todos",
      todos: [first, last, doneToday, doneBefore],
      representations: { [doneToday.id]: makeTodoRepresentation(doneToday, ["todo.reopen"]) },
      canCreate: false,
      onSelect: () => undefined,
      onToggle: (todo) => {
        toggled.push(todo.id);
      },
    }),
  );
  await view.render();
  const rows = [...document.querySelectorAll('[data-testid^="today-todos-row-"]')].map((row) =>
    row.getAttribute("data-testid"),
  );
  assert.deepEqual(rows, [
    `today-todos-row-${first.id}`,
    `today-todos-row-${doneToday.id}`,
    `today-todos-row-${last.id}`,
  ]);
  const doneRow = document.querySelector(`[data-testid="today-todos-row-${doneToday.id}"]`);
  assert.ok(doneRow.classList.contains("todo-row-completed"));
  const doneCheck = document.querySelector(`[data-testid="today-todos-check-${doneToday.id}"]`);
  assert.equal(doneCheck.getAttribute("aria-pressed"), "true");
  assert.equal(doneCheck.disabled, false);
  await act(async () => {
    doneCheck.click();
  });
  assert.deepEqual(toggled, [doneToday.id]);
  assert.equal(document.querySelector('[data-testid="today-todos-count"]').textContent, "2");
  const toggle = document.querySelector('[data-testid="today-todos-completed-toggle"]');
  assert.match(toggle.textContent, /\(1\)/);
  assert.equal(document.querySelector(`[data-testid="today-todos-row-${doneBefore.id}"]`), null);
  await act(async () => {
    toggle.click();
  });
  assert.ok(document.querySelector(`[data-testid="today-todos-row-${doneBefore.id}"]`));
  assert.equal(document.querySelectorAll(`[data-testid="today-todos-row-${doneToday.id}"]`).length, 1);
  await view.unmount();
});

// @verifies-requirement HALL-FR-CAL-280
test("a task row shows its assignee, business, meeting and notes, and nothing for what is missing", async () => {
  const rich = makeTodo({
    id: "44444444-4444-4444-8444-444444444444",
    title: "Préparer la salle",
    assigneeContactId: "55555555-5555-4555-8555-555555555555",
    assignee: { id: "55555555-5555-4555-8555-555555555555", name: "Marie Martin" },
    councilBusinessId: "66666666-6666-4666-8666-666666666666",
    councilBusiness: {
      id: "66666666-6666-4666-8666-666666666666",
      title: "Réfection du lavoir",
      path: "Affaires",
      slug: "refection-du-lavoir",
    },
    councilMeetingId: "77777777-7777-4777-8777-777777777777",
    councilMeeting: { id: "77777777-7777-4777-8777-777777777777", number: 12, scheduledAt: null },
    notesMarkdown: "# Matériel\n\n- **Chaises** et _tables_",
  });
  const poor = makeTodo({ id: "88888888-8888-4888-8888-888888888888", title: "Relancer le préfet", dueDate: null });
  const section = (hideBusiness) =>
    createElement(mod.TodoSection, {
      title: "Tâches",
      testId: "facts-todos",
      todos: [rich, poor],
      representations: {},
      canCreate: false,
      onSelect: () => undefined,
      onToggle: () => undefined,
      hideBusiness,
    });
  const view = mount(section(false));
  await view.render();
  const text = (id) => document.querySelector(`[data-testid="${id}"]`)?.textContent;
  assert.equal(text(`facts-todos-assignee-${rich.id}`), "Marie Martin");
  assert.equal(text(`facts-todos-business-${rich.id}`), "Réfection du lavoir");
  assert.match(text(`facts-todos-meeting-${rich.id}`), /12/);
  assert.equal(text(`facts-todos-notes-${rich.id}`), "Matériel Chaises et tables");
  const poorRow = document.querySelector(`[data-testid="facts-todos-row-${poor.id}"]`);
  assert.equal(poorRow.querySelectorAll(".list-row-facts, .list-row-fact, .list-row-detail-text").length, 0);
  await view.render(section(true));
  assert.equal(document.querySelector(`[data-testid="facts-todos-business-${rich.id}"]`), null);
  assert.ok(document.querySelector(`[data-testid="facts-todos-assignee-${rich.id}"]`));
  await view.unmount();
});

// @verifies-requirement HALL-FR-CAL-220
test("an appointment card shows its hours, place, people, business and notes; a bare one keeps its hours and title", async () => {
  assert.equal(mod.markdownExcerpt(""), "");
  assert.equal(
    mod.markdownExcerpt("## Ordre\n\n1. [Budget](https://example.org) **voté**\n\n---"),
    "Ordre Budget voté",
  );
  const local = (day, hour) => new Date(`${day}T${hour}:00`).toISOString();
  const occurrences = [
    {
      id: "rich",
      title: "Réunion de chantier",
      start: local("2026-09-15", "10:00"),
      end: local("2026-09-15", "11:30"),
      allDay: false,
      location: "Lavoir",
      resourceId: "rich",
      participants: { names: ["Marie Martin", "Paul Invité"], unnamed: 2 },
      councilBusiness: "Réfection du lavoir",
      notes: "Apporter les plans",
    },
    {
      id: "bare",
      title: "Permanence",
      start: local("2026-09-15", "14:00"),
      end: local("2026-09-15", "15:00"),
      allDay: false,
      resourceId: "bare",
      participants: { names: [], unnamed: 0 },
    },
    {
      id: "trip",
      title: "Congrès",
      start: local("2026-09-16", "16:00"),
      end: local("2026-09-18", "10:00"),
      allDay: false,
      resourceId: "trip",
      participants: { names: [], unnamed: 3 },
    },
    {
      id: "meeting-1",
      title: "Conseil",
      start: local("2026-09-17", "18:00"),
      allDay: false,
      meetingReference: "1",
      location: "Salle des fêtes",
      chair: "Marie Martin",
      meetingPhase: "inProgress",
    },
  ];
  const view = mount(createElement(mod.CalendarList, { occurrences, from: "2026-09-14", onOpen: () => undefined }));
  await view.render();
  const text = (id) => document.querySelector(`[data-testid="${id}"]`)?.textContent;
  const card = (day, id) =>
    document.querySelector(`[data-testid="calendar-list-day-${day}"] [data-testid="calendar-list-item-${id}"]`);
  assert.match(card("2026-09-15", "rich").textContent, /10 h 00 – 11 h 30/);
  assert.equal(text("calendar-list-location-rich"), "Lavoir");
  assert.equal(text("calendar-list-participants-rich"), "Marie Martin, Paul Invité +2");
  assert.equal(text("calendar-list-business-rich"), "Réfection du lavoir");
  assert.equal(text("calendar-list-notes-rich"), "Apporter les plans");
  assert.match(card("2026-09-15", "bare").textContent, /14 h 00 – 15 h 00/);
  assert.equal(
    card("2026-09-15", "bare").querySelectorAll(".list-row-facts, .list-row-fact, .list-row-detail").length,
    0,
  );
  assert.match(card("2026-09-16", "trip").textContent, /16 h 00 – 18 .+, 10 h 00/);
  assert.doesNotMatch(card("2026-09-17", "trip").textContent, /h 00/);
  assert.match(card("2026-09-18", "trip").textContent, /10 h 00/);
  assert.match(text("calendar-list-participants-trip"), /3/);
  assert.match(card("2026-09-17", "meeting-1").textContent, /18 h 00/);
  assert.equal(text("calendar-list-location-meeting-1"), "Salle des fêtes");
  assert.match(text("calendar-list-chair-meeting-1"), /Marie Martin/);
  assert.equal(document.querySelector('[data-testid="calendar-list-secretary-meeting-1"]'), null);
  assert.ok(card("2026-09-17", "meeting-1").querySelector(".list-row-status"));
  await view.unmount();
});

// @verifies-requirement HALL-FR-CAL-250
// @verifies-requirement HALL-FR-CAL-280
test("TodoCreateSheet allows switching to appointment mode and invokes todo.create Siren action", async () => {
  const createdPayloads = [];
  const createdTodo = makeTodo({
    id: "55555555-5555-4555-8555-555555555555",
    title: "Préparer les convocations",
    councilBusinessId: "66666666-6666-4666-8666-666666666666",
  });
  const createdRep = makeTodoRepresentation(createdTodo, ["todo.update", "todo.complete", "todo.delete"]);

  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = (init.method ?? "GET").toUpperCase();
    if (method === "POST" && href.endsWith("/api/todos")) {
      createdPayloads.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(createdRep), { status: 201, headers: { "content-type": sirenType } });
    }
    return new Response(JSON.stringify({ entities: [] }), { status: 200, headers: { "content-type": sirenType } });
  };

  mod.useTodosStore.setState({
    todos: [],
    representations: {},
    collectionRepresentation: {
      class: ["agenda-todo-collection"],
      actions: [{ name: "todo.create", method: "POST", href: "/api/todos", type: "application/json" }],
      entities: [],
      links: [{ rel: ["self"], href: "/api/todos" }],
    },
    canCreate: true,
    loading: false,
    loaded: true,
    error: null,
  });

  let switched = false;
  let closed = false;
  const view = mount(
    createElement(mod.TodoCreateSheet, {
      open: true,
      defaults: { councilBusinessId: "66666666-6666-4666-8666-666666666666" },
      onClose: () => {
        closed = true;
      },
      onSwitchToEvent: () => {
        switched = true;
      },
    }),
  );
  await view.render();

  const switchToEvent = document.querySelector('[data-testid="create-kind-event"]');
  assert.ok(switchToEvent);
  assert.equal(switchToEvent.getAttribute("aria-pressed"), "false");
  await act(async () => {
    switchToEvent.click();
  });
  assert.equal(switched, true);

  const titleInput = document.querySelector('[data-testid="todo-title"]');
  assert.ok(titleInput);
  const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  await act(async () => {
    valueSetter.call(titleInput, "Préparer les convocations");
    titleInput.dispatchEvent(new window.Event("input", { bubbles: true }));
  });

  const submitButton = document.querySelector('[data-testid="todo-create-submit"]');
  assert.ok(submitButton);
  assert.equal(submitButton.disabled, false);
  const form = document.getElementById("todo-create-form");
  assert.ok(form);
  await act(async () => {
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  });

  assert.equal(createdPayloads.length, 1);
  assert.equal(createdPayloads[0].title, "Préparer les convocations");
  assert.equal(createdPayloads[0].councilBusinessId, "66666666-6666-4666-8666-666666666666");
  assert.equal(closed, true);

  await view.unmount();
});

// @verifies-requirement HALL-FR-CAL-260
// @verifies-requirement HALL-FR-CAL-270
// @verifies-requirement HALL-FR-CAL-280
test("TodoSheet enforces two-step delete confirmation and a single Siren-gated reopen action on completed todos", async () => {
  const deleted = [];
  const reopened = [];
  const completedTodo = makeTodo({
    id: "44444444-4444-4444-8444-444444444444",
    title: "Clôturer le dossier",
    status: "completed",
    completedAt: "2026-12-05T07:30:00.000Z",
    completedBy: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", displayName: "Secrétaire" },
  });
  const rep = makeTodoRepresentation(completedTodo, ["todo.update", "todo.reopen", "todo.delete"]);

  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = (init.method ?? "GET").toUpperCase();
    if (method === "GET" && href.endsWith(`/api/todos/${completedTodo.id}`)) {
      return new Response(JSON.stringify(rep), { status: 200, headers: { "content-type": sirenType } });
    }
    if (method === "POST" && href.endsWith(`/api/todos/${completedTodo.id}/reopen`)) {
      reopened.push(completedTodo.id);
      const openAgain = { ...completedTodo, status: "open", completedAt: null, completedBy: null, version: 2 };
      return new Response(
        JSON.stringify(makeTodoRepresentation(openAgain, ["todo.update", "todo.complete", "todo.delete"])),
        { status: 200, headers: { "content-type": sirenType } },
      );
    }
    if (method === "POST" && href.endsWith(`/api/todos/${completedTodo.id}/delete`)) {
      deleted.push(completedTodo.id);
      return new Response(null, { status: 204 });
    }
    return new Response(JSON.stringify({ entities: [] }), { status: 200, headers: { "content-type": sirenType } });
  };

  mod.useTodosStore.setState({
    todos: [completedTodo],
    representations: { [completedTodo.id]: rep },
    collectionRepresentation: null,
    canCreate: true,
    loading: false,
    loaded: true,
    error: null,
  });

  let closed = false;
  const view = mount(
    createElement(mod.TodoSheet, {
      todoId: completedTodo.id,
      onClose: () => {
        closed = true;
      },
    }),
  );
  await view.render();

  const banner = document.querySelector('[data-testid="todo-completed-banner"]');
  assert.ok(banner);
  assert.equal(document.querySelector('[data-testid="todo-toggle-status"]'), null);

  const deleteTrigger = document.querySelector('[data-testid="todo-delete-start"]');
  assert.ok(deleteTrigger);
  await act(async () => {
    deleteTrigger.click();
  });
  assert.deepEqual(deleted, []);
  assert.ok(document.querySelector('[data-testid="todo-delete-confirm-box"]'));

  const reopenButton = document.querySelector('[data-testid="todo-banner-reopen"]');
  assert.ok(reopenButton);
  await act(async () => {
    reopenButton.click();
  });
  assert.deepEqual(reopened, [completedTodo.id]);

  const confirmDelete = document.querySelector('[data-testid="todo-delete-confirm"]');
  assert.ok(confirmDelete);
  await act(async () => {
    confirmDelete.click();
  });
  assert.deepEqual(deleted, [completedTodo.id]);
  assert.equal(closed, true);

  await view.unmount();
});

// @verifies-requirement HALL-FR-CAL-260
// @verifies-requirement HALL-FR-CAL-270
// @verifies-requirement HALL-FR-CAL-280
test("TodoSheet adopts clean background updates, preserves dirty user edits, enforces read-only Siren state and surfaces 404 errors", async () => {
  const v1 = makeTodo({ id: "77777777-7777-4777-8777-777777777777", title: "Version 1", version: 1 });
  const v2 = makeTodo({ id: v1.id, title: "Version 2 serveur", version: 2 });
  const v3 = makeTodo({ id: v1.id, title: "Version 3 serveur", version: 3 });
  const v1Rep = makeTodoRepresentation(v1, ["todo.update", "todo.complete", "todo.delete"]);
  const v2Rep = makeTodoRepresentation(v2, ["todo.update", "todo.complete", "todo.delete"]);
  const v3Rep = makeTodoRepresentation(v3, ["todo.update", "todo.complete", "todo.delete"]);

  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.endsWith(`/api/todos/${v1.id}`)) {
      return new Response(JSON.stringify(v1Rep), { status: 200, headers: { "content-type": sirenType } });
    }
    if (href.endsWith("/api/todos/99999999-9999-4999-8999-999999999999")) {
      return new Response(JSON.stringify({ code: "todo_not_found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ entities: [] }), { status: 200, headers: { "content-type": sirenType } });
  };

  mod.useTodosStore.setState({
    todos: [v1],
    representations: { [v1.id]: v1Rep },
    collectionRepresentation: null,
    canCreate: true,
    loading: false,
    loaded: true,
    error: null,
  });

  const view = mount(createElement(mod.TodoSheet, { todoId: v1.id, onClose: () => undefined }));
  await view.render();

  const titleInput = () => document.querySelector('[data-testid="todo-title"]');
  assert.equal(titleInput().value, "Version 1");

  await act(async () => {
    mod.useTodosStore.setState({ todos: [v2], representations: { [v1.id]: v2Rep } });
  });
  assert.equal(titleInput().value, "Version 2 serveur");
  assert.equal(document.querySelector('[data-testid="todo-save"]').disabled, true);

  const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  await act(async () => {
    valueSetter.call(titleInput(), "Édition en cours");
    titleInput().dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await act(async () => {
    mod.useTodosStore.setState({ todos: [v3], representations: { [v1.id]: v3Rep } });
  });
  assert.equal(titleInput().value, "Édition en cours");
  assert.equal(document.querySelector('[data-testid="todo-save"]').disabled, false);

  const readonlyTodo = makeTodo({ id: "88888888-8888-4888-8888-888888888888", title: "Lecture seule" });
  const readonlyRep = makeTodoRepresentation(readonlyTodo, []);
  await act(async () => {
    mod.useTodosStore.setState({
      todos: [readonlyTodo],
      representations: { [readonlyTodo.id]: readonlyRep },
    });
  });
  await view.render(createElement(mod.TodoSheet, { todoId: readonlyTodo.id, onClose: () => undefined }));
  assert.equal(titleInput().readOnly, true);
  assert.equal(document.querySelector('[data-testid="todo-save"]'), null);
  assert.equal(document.querySelector('[data-testid="todo-delete-start"]'), null);
  assert.equal(document.querySelector('[data-testid="todo-toggle-status"]'), null);

  await view.render(
    createElement(mod.TodoSheet, {
      todoId: "99999999-9999-4999-8999-999999999999",
      onClose: () => undefined,
    }),
  );
  await act(async () => {
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 20));
  });
  assert.ok(document.querySelector('[data-testid="request-error-dismiss"]'));
  assert.equal(document.querySelector('[role="status"]'), null);

  await view.unmount();
});
