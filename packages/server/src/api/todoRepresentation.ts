import {
  type AgendaTodo,
  type AgendaTodoRecord,
  SIREN_MEDIA_TYPE,
  type SirenAction,
  type SirenEntity,
  type SirenLink,
} from "@hall/api-contract";
import type { Request } from "express";
import { canExecute } from "../security/authorization.js";
import { action } from "./sirenActionPolicy.js";

const link = (href: string, rel = "self"): SirenLink => ({ rel: [rel], href, type: SIREN_MEDIA_TYPE });

function todoProperties(record: AgendaTodoRecord): AgendaTodo {
  const { canManage: _canManage, ...properties } = record;
  return properties;
}

// @implements-requirement HALL-FR-CAL-270
export function todoRepresentation(record: AgendaTodoRecord): SirenEntity<AgendaTodo> {
  const href = `/api/todos/${record.id}`;
  const actions: SirenAction[] = [];
  if (record.canManage) {
    actions.push({
      ...action("todo.update", "PUT", href),
      fields: [{ name: "expectedVersion", type: "hidden", value: record.version }],
    });
    if (record.status === "open") {
      actions.push({
        ...action("todo.complete", "POST", `${href}/complete`),
        fields: [{ name: "expectedVersion", type: "hidden", value: record.version }],
      });
    } else {
      actions.push({
        ...action("todo.reopen", "POST", `${href}/reopen`),
        fields: [{ name: "expectedVersion", type: "hidden", value: record.version }],
      });
    }
    actions.push({
      ...action("todo.delete", "POST", `${href}/delete`),
      fields: [{ name: "expectedVersion", type: "hidden", value: record.version }],
    });
  }
  const links: SirenLink[] = [link(href), link("/api/todos", "collection")];
  if (record.councilBusiness) {
    links.push(link(`/api/council-business/${record.councilBusiness.id}`, "council-business"));
  }
  if (record.councilMeeting) {
    links.push(link(`/api/council-meetings/${record.councilMeeting.id}`, "council-meeting"));
  }
  return {
    class: ["agenda-todo"],
    properties: todoProperties(record),
    actions,
    links,
  };
}

export function todoCollectionRepresentation(request: Request, records: readonly AgendaTodoRecord[]): SirenEntity {
  const actions: SirenAction[] = canExecute(request, "todo.create")
    ? [action("todo.create", "POST", "/api/todos")]
    : [];
  return {
    class: ["agenda-todo-collection"],
    properties: { count: records.length },
    entities: records.map((record) => ({ ...todoRepresentation(record), rel: ["item"] })),
    actions,
    links: [link("/api/todos")],
  };
}
