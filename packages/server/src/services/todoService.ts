import type { AgendaTodoListFilter, AgendaTodoRecord, CreateAgendaTodoInput } from "@hall/api-contract";
import type { TodoRepository } from "../repositories/todoRepository.js";
import type { RequestContextStore } from "../security/requestContext.js";
import { DomainError } from "./errors.js";

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-260
export function createTodoService({
  todoRepository,
  requestContext,
}: {
  todoRepository: TodoRepository;
  requestContext: RequestContextStore;
}) {
  const actorDisplayName = () => requestContext.current()?.principal?.displayName ?? null;
  return {
    list: (filters: AgendaTodoListFilter = {}): Promise<AgendaTodoRecord[]> => todoRepository.list(filters),
    open: async (id: string): Promise<AgendaTodoRecord> => {
      const todo = await todoRepository.open(id);
      if (!todo) throw new DomainError("todo_not_found", 404);
      return todo;
    },
    create: (input: CreateAgendaTodoInput): Promise<AgendaTodoRecord> =>
      todoRepository.create(input, actorDisplayName()),
    update: (id: string, expectedVersion: number, input: CreateAgendaTodoInput): Promise<AgendaTodoRecord> =>
      todoRepository.update(id, expectedVersion, input),
    complete: (id: string, expectedVersion: number): Promise<AgendaTodoRecord> =>
      todoRepository.complete(id, expectedVersion, actorDisplayName()),
    reopen: (id: string, expectedVersion: number): Promise<AgendaTodoRecord> =>
      todoRepository.reopen(id, expectedVersion),
    delete: async (id: string, expectedVersion: number): Promise<void> => {
      const deleted = await todoRepository.delete(id, expectedVersion);
      if (!deleted) throw new DomainError("todo_not_found", 404);
    },
  };
}

export type TodoService = ReturnType<typeof createTodoService>;
