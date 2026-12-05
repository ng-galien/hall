import { type AgendaTodo, type CreateAgendaTodoInput, findSirenAction, type SirenEntity } from "@hall/api-contract";
import { create } from "zustand";
import { type ApiErrorCode, apiErrorCode, submitSirenAction } from "../services/apiClient";
import { listTodos, openTodo } from "../services/todosApi";

export interface TodoCapabilities {
  update: boolean;
  complete: boolean;
  reopen: boolean;
  delete: boolean;
}

export function todoCapabilities(representation: SirenEntity | null | undefined): TodoCapabilities {
  return {
    update: Boolean(representation && findSirenAction(representation, "todo.update")),
    complete: Boolean(representation && findSirenAction(representation, "todo.complete")),
    reopen: Boolean(representation && findSirenAction(representation, "todo.reopen")),
    delete: Boolean(representation && findSirenAction(representation, "todo.delete")),
  };
}

function sortTodos(items: readonly AgendaTodo[]): AgendaTodo[] {
  return [...items].sort((left, right) => {
    const leftDone = left.status === "completed" ? 1 : 0;
    const rightDone = right.status === "completed" ? 1 : 0;
    if (leftDone !== rightDone) return leftDone - rightDone;
    if (leftDone === 0) {
      const leftUndated = left.dueDate === null ? 1 : 0;
      const rightUndated = right.dueDate === null ? 1 : 0;
      if (leftUndated !== rightUndated) return leftUndated - rightUndated;
      if (left.dueDate && right.dueDate && left.dueDate !== right.dueDate) {
        return left.dueDate.localeCompare(right.dueDate);
      }
      return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
    }
    const leftCompleted = left.completedAt ?? "";
    const rightCompleted = right.completedAt ?? "";
    if (leftCompleted !== rightCompleted) return rightCompleted.localeCompare(leftCompleted);
    return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
  });
}

function upsertTodo(
  todos: readonly AgendaTodo[],
  representations: Readonly<Record<string, SirenEntity>>,
  todo: AgendaTodo,
  representation: SirenEntity | null,
) {
  const nextTodos = sortTodos([...todos.filter((entry) => entry.id !== todo.id), todo]);
  const nextRepresentations = representation
    ? { ...representations, [todo.id]: representation }
    : { ...representations };
  return { todos: nextTodos, representations: nextRepresentations };
}

interface TodosState {
  todos: AgendaTodo[];
  representations: Record<string, SirenEntity>;
  collectionRepresentation: SirenEntity | null;
  canCreate: boolean;
  loaded: boolean;
  loading: boolean;
  error: ApiErrorCode | null;
  load(): Promise<boolean>;
  refreshOne(id: string): Promise<AgendaTodo | null>;
  create(input: CreateAgendaTodoInput): Promise<AgendaTodo | null>;
  update(id: string, input: CreateAgendaTodoInput): Promise<AgendaTodo | null>;
  complete(id: string): Promise<AgendaTodo | null>;
  reopen(id: string): Promise<AgendaTodo | null>;
  remove(id: string): Promise<boolean>;
  clearError(): void;
}

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-260
// @implements-requirement HALL-FR-CAL-270
export const useTodosStore = create<TodosState>((set, get) => ({
  todos: [],
  representations: {},
  collectionRepresentation: null,
  canCreate: false,
  loaded: false,
  loading: false,
  error: null,
  clearError() {
    set({ error: null });
  },
  async load() {
    set({ loading: true, error: null });
    try {
      const { todos, collection, representations } = await listTodos();
      set({
        todos: sortTodos(todos),
        representations,
        collectionRepresentation: collection,
        canCreate: Boolean(collection && findSirenAction(collection, "todo.create")),
        loaded: true,
        loading: false,
      });
      return true;
    } catch (error) {
      set({ error: apiErrorCode(error), loading: false });
      return false;
    }
  },
  async refreshOne(id) {
    try {
      const result = await openTodo(id);
      const state = get();
      set({
        ...upsertTodo(state.todos, state.representations, result.data, result.representation),
        error: null,
      });
      return result.data;
    } catch (error) {
      set({ error: apiErrorCode(error) });
      return null;
    }
  },
  async create(input) {
    set({ error: null });
    try {
      let collection = get().collectionRepresentation;
      if (!collection) {
        await get().load();
        collection = get().collectionRepresentation;
      }
      if (!collection) return null;
      const result = await submitSirenAction<AgendaTodo>(collection, "todo.create", input);
      const state = get();
      set({
        ...upsertTodo(state.todos, state.representations, result.data, result.representation),
        error: null,
      });
      return result.data;
    } catch (error) {
      set({ error: apiErrorCode(error) });
      return null;
    }
  },
  async update(id, input) {
    set({ error: null });
    const state = get();
    const todo = state.todos.find((entry) => entry.id === id);
    const representation = state.representations[id];
    if (!todo || !representation) return null;
    try {
      const result = await submitSirenAction<AgendaTodo>(representation, "todo.update", {
        ...input,
        expectedVersion: todo.version,
      });
      const current = get();
      set({
        ...upsertTodo(current.todos, current.representations, result.data, result.representation),
        error: null,
      });
      return result.data;
    } catch (error) {
      set({ error: apiErrorCode(error) });
      return null;
    }
  },
  async complete(id) {
    set({ error: null });
    const state = get();
    const todo = state.todos.find((entry) => entry.id === id);
    const representation = state.representations[id];
    if (!todo || !representation) return null;
    try {
      const result = await submitSirenAction<AgendaTodo>(representation, "todo.complete", {
        expectedVersion: todo.version,
      });
      const current = get();
      set({
        ...upsertTodo(current.todos, current.representations, result.data, result.representation),
        error: null,
      });
      return result.data;
    } catch (error) {
      set({ error: apiErrorCode(error) });
      return null;
    }
  },
  async reopen(id) {
    set({ error: null });
    const state = get();
    const todo = state.todos.find((entry) => entry.id === id);
    const representation = state.representations[id];
    if (!todo || !representation) return null;
    try {
      const result = await submitSirenAction<AgendaTodo>(representation, "todo.reopen", {
        expectedVersion: todo.version,
      });
      const current = get();
      set({
        ...upsertTodo(current.todos, current.representations, result.data, result.representation),
        error: null,
      });
      return result.data;
    } catch (error) {
      set({ error: apiErrorCode(error) });
      return null;
    }
  },
  async remove(id) {
    set({ error: null });
    const state = get();
    const todo = state.todos.find((entry) => entry.id === id);
    const representation = state.representations[id];
    if (!todo || !representation) return false;
    try {
      await submitSirenAction<void>(representation, "todo.delete", {
        expectedVersion: todo.version,
      });
      const current = get();
      const { [id]: _removed, ...restRepresentations } = current.representations;
      set({
        todos: current.todos.filter((entry) => entry.id !== id),
        representations: restRepresentations,
        error: null,
      });
      return true;
    } catch (error) {
      set({ error: apiErrorCode(error) });
      return false;
    }
  },
}));
