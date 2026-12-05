import {
  type AgendaTodoListFilter,
  type AgendaTodoRecord,
  agendaTodoRecordSchema,
  type CreateAgendaTodoInput,
} from "@hall/contracts";
import type { Pool } from "pg";
import { z } from "zod";
import type { PostgresRequest } from "./callContext.js";
import { callJson } from "./jsonCall.js";
import { PostgresTransactionManager } from "./transaction.js";

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-260
// @implements-requirement HALL-FR-CAL-270
export class PostgresTodo {
  private readonly transactions: PostgresTransactionManager;

  constructor(pool: Pool) {
    this.transactions = new PostgresTransactionManager(pool);
  }

  private call<T>(
    request: PostgresRequest,
    action: string,
    sql: string,
    values: readonly unknown[],
    schema: z.ZodType<T>,
  ) {
    return this.transactions.run({ role: request.role, context: { ...request.context, action } }, (client) =>
      callJson(client, { text: sql, values, schema }),
    );
  }

  list(request: PostgresRequest, filters: AgendaTodoListFilter = {}): Promise<AgendaTodoRecord[]> {
    return this.call(
      request,
      "todo.list",
      "SELECT hall_api.list_agenda_todos($1::jsonb) AS payload",
      [JSON.stringify(filters)],
      z.array(agendaTodoRecordSchema),
    );
  }

  open(request: PostgresRequest, id: string): Promise<AgendaTodoRecord | null> {
    return this.call(
      request,
      "todo.open",
      "SELECT hall_api.open_agenda_todo($1::uuid) AS payload",
      [id],
      agendaTodoRecordSchema.nullable(),
    );
  }

  create(
    request: PostgresRequest,
    input: CreateAgendaTodoInput,
    actorDisplayName?: string | null,
  ): Promise<AgendaTodoRecord> {
    return this.call(
      request,
      "todo.create",
      "SELECT hall_api.create_agenda_todo($1::jsonb, $2::text) AS payload",
      [JSON.stringify(input), actorDisplayName ?? null],
      agendaTodoRecordSchema,
    );
  }

  update(
    request: PostgresRequest,
    id: string,
    expectedVersion: number,
    input: CreateAgendaTodoInput,
  ): Promise<AgendaTodoRecord> {
    return this.call(
      request,
      "todo.update",
      "SELECT hall_api.update_agenda_todo($1::uuid, $2::integer, $3::jsonb) AS payload",
      [id, expectedVersion, JSON.stringify(input)],
      agendaTodoRecordSchema,
    );
  }

  complete(
    request: PostgresRequest,
    id: string,
    expectedVersion: number,
    actorDisplayName?: string | null,
  ): Promise<AgendaTodoRecord> {
    return this.call(
      request,
      "todo.complete",
      "SELECT hall_api.complete_agenda_todo($1::uuid, $2::integer, $3::text) AS payload",
      [id, expectedVersion, actorDisplayName ?? null],
      agendaTodoRecordSchema,
    );
  }

  reopen(request: PostgresRequest, id: string, expectedVersion: number): Promise<AgendaTodoRecord> {
    return this.call(
      request,
      "todo.reopen",
      "SELECT hall_api.reopen_agenda_todo($1::uuid, $2::integer) AS payload",
      [id, expectedVersion],
      agendaTodoRecordSchema,
    );
  }

  delete(request: PostgresRequest, id: string, expectedVersion: number): Promise<boolean> {
    return this.call(
      request,
      "todo.delete",
      "SELECT to_jsonb(hall_api.delete_agenda_todo($1::uuid, $2::integer)) AS payload",
      [id, expectedVersion],
      z.boolean(),
    );
  }
}
