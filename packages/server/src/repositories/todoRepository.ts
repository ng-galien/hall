import type { PostgresClient, PostgresTodo } from "@hall/postgres";
import { administrationCall, administrationRequest } from "../infrastructure/postgres/administrationRequest.js";
import type { RequestContextStore } from "../security/requestContext.js";

type Input<Name extends keyof PostgresTodo> =
  Parameters<PostgresTodo[Name]> extends [unknown, ...infer Rest] ? Rest : never;

export function createTodoRepository({
  postgresClient,
  requestContext,
}: {
  postgresClient: PostgresClient;
  requestContext: RequestContextStore;
}) {
  const store = postgresClient.todo;
  const request = () => administrationRequest(requestContext);
  return {
    list: (...args: Input<"list">) => administrationCall(() => store.list(request(), ...args)),
    open: (...args: Input<"open">) => administrationCall(() => store.open(request(), ...args)),
    create: (...args: Input<"create">) => administrationCall(() => store.create(request(), ...args)),
    update: (...args: Input<"update">) => administrationCall(() => store.update(request(), ...args)),
    complete: (...args: Input<"complete">) => administrationCall(() => store.complete(request(), ...args)),
    reopen: (...args: Input<"reopen">) => administrationCall(() => store.reopen(request(), ...args)),
    delete: (...args: Input<"delete">) => administrationCall(() => store.delete(request(), ...args)),
  };
}

export type TodoRepository = ReturnType<typeof createTodoRepository>;
