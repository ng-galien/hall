import {
  agendaTodoListFilterSchema,
  agendaTodoVersionSchema,
  createAgendaTodoSchema,
  updateAgendaTodoSchema,
} from "@hall/api-contract";
import { Router } from "express";
import { z } from "zod";
import type { Cradle } from "../../core/container.js";
import { declareWorkspaceChange } from "../../realtime/workspaceChanges.js";
import { requireActionPermission } from "../apiCommandAuthorization.js";
import { sendProblem } from "../problemDetails.js";
import { routeParameter } from "../routeParameter.js";
import { todoCollectionRepresentation, todoRepresentation } from "../todoRepresentation.js";

const param = (value: string | string[] | undefined) => z.uuid().parse(routeParameter(value)).toLowerCase();

function queryString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function todoScope(todo: { id: string; councilBusinessId: string | null; councilMeetingId: string | null }) {
  return {
    kind: "todo" as const,
    todoId: todo.id,
    ...(todo.councilBusinessId ? { councilBusinessId: todo.councilBusinessId } : {}),
    ...(todo.councilMeetingId ? { councilMeetingId: todo.councilMeetingId } : {}),
  };
}

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-260
// @implements-requirement HALL-FR-CAL-270
export function createTodoRouter({ todoService }: Cradle): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const filters = agendaTodoListFilterSchema.parse({
      status: queryString(request.query.status),
      from: queryString(request.query.from),
      to: queryString(request.query.to),
      businessId: queryString(request.query.businessId),
      meetingId: queryString(request.query.meetingId),
      assigneeId: queryString(request.query.assigneeId),
      today: queryString(request.query.today),
    });
    const todos = await todoService.list(filters);
    response.json(todoCollectionRepresentation(request, todos));
  });

  router.post("/", requireActionPermission("todo.create"), async (request, response) => {
    const created = await todoService.create(createAgendaTodoSchema.parse(request.body));
    declareWorkspaceChange(response, todoScope(created));
    response.status(201).json(todoRepresentation(created));
  });

  router.get("/:id", async (request, response) => {
    const todo = await todoService.open(param(request.params.id));
    response.json(todoRepresentation(todo));
  });

  router.put("/:id", async (request, response) => {
    const id = param(request.params.id);
    if (!request.authorization || !(await request.authorization.allows("todo.update", { todoId: id }))) {
      sendProblem(request, response, 403, "permission_denied");
      return;
    }
    const { expectedVersion, ...input } = updateAgendaTodoSchema.parse(request.body);
    const updated = await todoService.update(id, expectedVersion, input);
    declareWorkspaceChange(response, todoScope(updated));
    response.json(todoRepresentation(updated));
  });

  router.post("/:id/complete", async (request, response) => {
    const id = param(request.params.id);
    if (!request.authorization || !(await request.authorization.allows("todo.complete", { todoId: id }))) {
      sendProblem(request, response, 403, "permission_denied");
      return;
    }
    const { expectedVersion } = agendaTodoVersionSchema.parse(request.body);
    const completed = await todoService.complete(id, expectedVersion);
    declareWorkspaceChange(response, todoScope(completed));
    response.json(todoRepresentation(completed));
  });

  router.post("/:id/reopen", async (request, response) => {
    const id = param(request.params.id);
    if (!request.authorization || !(await request.authorization.allows("todo.reopen", { todoId: id }))) {
      sendProblem(request, response, 403, "permission_denied");
      return;
    }
    const { expectedVersion } = agendaTodoVersionSchema.parse(request.body);
    const reopened = await todoService.reopen(id, expectedVersion);
    declareWorkspaceChange(response, todoScope(reopened));
    response.json(todoRepresentation(reopened));
  });

  router.post("/:id/delete", async (request, response) => {
    const id = param(request.params.id);
    if (!request.authorization || !(await request.authorization.allows("todo.delete", { todoId: id }))) {
      sendProblem(request, response, 403, "permission_denied");
      return;
    }
    const { expectedVersion } = agendaTodoVersionSchema.parse(request.body);
    await todoService.delete(id, expectedVersion);
    declareWorkspaceChange(response, { kind: "todo", todoId: id });
    response.status(204).end();
  });

  return router;
}
