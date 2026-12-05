import type { AgendaTodo, AgendaTodoListFilter, SirenEmbeddedEntity, SirenEntity } from "@hall/api-contract";
import { apiSirenRequest } from "./apiClient";

export interface TodoListResult {
  todos: AgendaTodo[];
  collection: SirenEntity | null;
  representations: Record<string, SirenEntity>;
}

function queryString(filters?: AgendaTodoListFilter): string {
  if (!filters) return "";
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.businessId) params.set("businessId", filters.businessId);
  if (filters.meetingId) params.set("meetingId", filters.meetingId);
  if (filters.assigneeId) params.set("assigneeId", filters.assigneeId);
  if (filters.today) params.set("today", filters.today);
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

// @implements-requirement HALL-FR-CAL-250
export async function listTodos(filters?: AgendaTodoListFilter): Promise<TodoListResult> {
  const result = await apiSirenRequest<AgendaTodo[]>(`/todos${queryString(filters)}`);
  const representations: Record<string, SirenEntity> = {};
  for (const entity of result.representation?.entities ?? []) {
    if ("properties" in entity && entity.properties && typeof (entity.properties as { id?: unknown }).id === "string") {
      const embedded = entity as SirenEmbeddedEntity<AgendaTodo>;
      representations[embedded.properties!.id] = embedded;
    }
  }
  return {
    todos: result.data,
    collection: result.representation,
    representations,
  };
}

export function openTodo(id: string) {
  return apiSirenRequest<AgendaTodo>(`/todos/${id}`);
}
