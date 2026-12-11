import { SIREN_MEDIA_TYPE, type SirenEmbeddedEntity, type SirenEntity, type SirenLink } from "@hall/api-contract";
import { documentFormatSchema, matchLiteral } from "@hall/domain";
import type { NextFunction, Request, Response } from "express";
import { documentPreviewMode } from "../domain/documentPolicy.js";
import { canExecute } from "../security/authorization.js";
import { meetingAttendanceDocumentsAvailable } from "../services/meetingAttendanceDocumentService.js";
import { councilBusinessReorganizationActions } from "./councilBusinessReorganizationActions.js";
import { canFollowReadHref } from "./readAuthorization.js";
import { collectionActions, objectActions, withConductAuthorization } from "./sirenActionPolicy.js";
import {
  canonicalHref,
  classifySirenEntity,
  objectId,
  primaryObject,
  publicReference,
  type SirenEntityClass,
} from "./sirenEntityIdentity.js";

function isSirenEntity(value: unknown): value is SirenEntity {
  return Boolean(
    value && typeof value === "object" && "links" in value && Array.isArray((value as { links?: unknown }).links),
  );
}

export function objectLinks(request: Request, entityClass: SirenEntityClass, value: unknown): SirenLink[] {
  const links: SirenLink[] = [
    { rel: ["self"], href: canonicalHref(request, entityClass, value), type: SIREN_MEDIA_TYPE },
  ];
  const primary = primaryObject(entityClass, value);
  const id = objectId(primary);
  const reference = publicReference(entityClass, primary);
  const extraLinks = matchLiteral(entityClass, {
    "agenda-item": (): SirenLink[] =>
      id && primary
        ? [
            {
              rel: ["recusals"],
              href: `/api/council-meetings/${primary.councilMeetingId}/agenda-items/${id}/recusals`,
              type: SIREN_MEDIA_TYPE,
            },
          ]
        : [],
    attendance: () => [],
    "audit-event": () => [],
    authentication: () => [],
    "authentication-status": () => [],
    ballot: (): SirenLink[] =>
      typeof primary?.resultPreviewId === "string"
        ? [{ rel: ["result-preview"], href: `/api/ballot-previews/${primary.resultPreviewId}`, type: SIREN_MEDIA_TYPE }]
        : [],
    "ballot-preview": () => [],
    "delegation-membership": () => [],
    "committee-membership": () => [],
    contact: () => [],
    "council-business": (): SirenLink[] =>
      reference
        ? [{ rel: ["committees"], href: `/api/council-business/${reference}/committees`, type: SIREN_MEDIA_TYPE }]
        : [],
    "council-delegation": () => [],
    "council-committee": (): SirenLink[] =>
      id
        ? [{ rel: ["council-businesses"], href: `/api/council-committees/${id}/businesses`, type: SIREN_MEDIA_TYPE }]
        : [],
    "council-decision": (): SirenLink[] =>
      id
        ? [
            { rel: ["preview"], href: `/api/council-decisions/${id}/preview.pdf`, type: "application/pdf" },
            ...(primary?.documentId
              ? [{ rel: ["content"], href: `/api/council-decisions/${id}/content.pdf`, type: "application/pdf" }]
              : []),
          ]
        : [],
    "council-meeting": (): SirenLink[] =>
      reference
        ? [
            { rel: ["documents"], href: `/api/council-meetings/${reference}/documents`, type: SIREN_MEDIA_TYPE },
            { rel: ["conduct"], href: `/api/council-meetings/${reference}/conduct`, type: SIREN_MEDIA_TYPE },
            { rel: ["notices"], href: `/api/council-meetings/${reference}/notices`, type: SIREN_MEDIA_TYPE },
            ...(primary && meetingAttendanceDocumentsAvailable(primary)
              ? [
                  {
                    rel: ["attendance-sheet"],
                    href: `/api/council-meetings/${reference}/attendance-sheet.pdf`,
                    type: "application/pdf",
                  },
                  {
                    rel: ["proxy-form"],
                    href: `/api/council-meetings/${reference}/proxy-form.pdf`,
                    title:
                      "Query parameters: grantorMemberId (member in mandate), optional holderMemberId (another one)",
                    type: "application/pdf",
                  },
                ]
              : []),
            ...(primary?.closedAt && primary.minutesId
              ? [
                  {
                    rel: ["deliberation-list"],
                    href: `/api/council-meetings/${reference}/deliberation-list.pdf`,
                    type: "application/pdf",
                  },
                ]
              : []),
            ...((primary?.agendaRevision as { establishedAt?: unknown } | undefined)?.establishedAt
              ? [
                  {
                    rel: ["agenda-freeze"],
                    href: `/api/council-meetings/${reference}/agenda-freeze`,
                    type: SIREN_MEDIA_TYPE,
                  },
                ]
              : []),
          ]
        : [],
    "council-member": () => [],
    "council-term": () => [],
    entity: () => [],
    "hall-settings": () => [],
    "prepared-subject": (): SirenLink[] =>
      primary
        ? [
            ...(primary.textResourceId
              ? [
                  {
                    rel: ["content-resource"],
                    href: `/api/resources/${primary.textResourceId}`,
                    type: SIREN_MEDIA_TYPE,
                  },
                ]
              : []),
            { rel: ["report"], href: `/api/resources/${primary.reportResourceId}`, type: SIREN_MEDIA_TYPE },
          ]
        : [],
    "agenda-freeze": () => [],
    "meeting-notice": (): SirenLink[] =>
      id ? [{ rel: ["content"], href: `/api/meeting-notices/${id}/content`, type: "application/pdf" }] : [],
    minutes: (): SirenLink[] => {
      if (!id || !primary) return [];
      const links: SirenLink[] = [
        { rel: ["council-meeting"], href: `/api/council-meetings/${primary.councilMeetingId}`, type: SIREN_MEDIA_TYPE },
      ];
      if (!primary.generatedAt)
        links.push({ rel: ["preview"], href: `/api/minutes/${id}/preview`, type: "application/pdf" });
      if (primary.generatedAt && primary.documentId) {
        links.push({ rel: ["content"], href: `/api/minutes/${id}/content`, type: "application/pdf" });
      }
      return links;
    },
    resource: (): SirenLink[] => {
      if (!id || !reference || primary?.kind !== "document") return [];
      const parsedFormat = documentFormatSchema.safeParse(primary.format);
      if (!parsedFormat.success || typeof primary.mediaType !== "string") return [];
      const mediaType = primary.mediaType;
      const resourceLinks: SirenLink[] = [
        { rel: ["content"], href: `/api/resources/${reference}/content`, type: mediaType },
      ];
      const previewLink = matchLiteral(documentPreviewMode(parsedFormat.data), {
        native: (): SirenLink => ({
          rel: ["preview"],
          href: `/api/resources/${reference}/preview`,
          type: mediaType,
        }),
        convertible: (): SirenLink => ({
          rel: ["preview"],
          href: `/api/resources/${reference}/preview`,
          type: "text/markdown; charset=utf-8",
        }),
        unavailable: () => null,
      });
      if (previewLink) resourceLinks.push(previewLink);
      return resourceLinks;
    },
    session: () => [],
    template: () => [],
    "template-preview": () => [],
    "template-reference": () => [],
    user: () => [],
  });
  return [...links, ...extraLinks];
}

function embeddedEntity(
  request: Request,
  entityClass: SirenEntityClass,
  value: Record<string, unknown>,
): SirenEmbeddedEntity {
  value = withConductAuthorization(request, value) as Record<string, unknown>;
  const actions = [
    ...objectActions(request, entityClass, value),
    ...councilBusinessReorganizationActions(request, entityClass, value),
  ];
  return {
    rel: ["item"],
    class: [entityClass],
    properties: value,
    actions: actions.length > 0 ? actions : undefined,
    links: objectLinks(request, entityClass, value),
  };
}

export function toSirenRepresentation(request: Request, input: unknown): SirenEntity {
  const payload = Array.isArray(input) ? input : withConductAuthorization(request, input);
  const entityClass = classifySirenEntity(request, payload);
  const collection = Array.isArray(payload);
  const objectCollection = collection && payload.every((item) => item && typeof item === "object");
  const properties = collection
    ? objectCollection
      ? { count: payload.length }
      : { items: payload }
    : (payload as Record<string, unknown>);
  const links: SirenLink[] = objectLinks(request, entityClass, collection ? null : payload);
  const actions = collection
    ? collectionActions(request, entityClass)
    : [
        ...objectActions(request, entityClass, payload),
        ...councilBusinessReorganizationActions(request, entityClass, payload),
      ];
  return {
    class: [collection ? `${entityClass}-collection` : entityClass],
    properties,
    entities: objectCollection
      ? payload.map((item) => embeddedEntity(request, entityClass, item as Record<string, unknown>))
      : undefined,
    actions: actions.length > 0 ? actions : undefined,
    links,
  };
}

function filterReadLinks(request: Request, entity: SirenEntity): SirenEntity {
  return {
    ...entity,
    links: entity.links?.filter((link) => canFollowReadHref(request, link.href)),
    actions: entity.actions?.filter((action) => action.method !== "GET" || canFollowReadHref(request, action.href)),
    entities: entity.entities?.map((child) =>
      "properties" in child ? { ...filterReadLinks(request, child), rel: child.rel } : child,
    ),
  };
}

export function sirenResponses(request: Request, response: Response, next: NextFunction): void {
  const json = response.json.bind(response);
  response.json = ((payload: unknown) => {
    if (response.statusCode >= 400 || request.path === "/health") return json(payload);
    response.type(SIREN_MEDIA_TYPE);
    return json(filterReadLinks(request, isSirenEntity(payload) ? payload : toSirenRepresentation(request, payload)));
  }) as Response["json"];
  next();
}

export function apiRootRepresentation(request: Request): SirenEntity<{ authenticated: boolean }> {
  const links: SirenLink[] = [
    { rel: ["self"], href: "/api", type: SIREN_MEDIA_TYPE },
    { rel: ["authentication-status"], href: "/api/auth/status", type: SIREN_MEDIA_TYPE },
  ];
  if (request.principal) {
    links.push({ rel: ["session"], href: "/api/auth/session", type: SIREN_MEDIA_TYPE });
    links.push({ rel: ["settings"], href: "/api/settings", type: SIREN_MEDIA_TYPE });
    links.push(
      { rel: ["council-meetings"], href: "/api/council-meetings", type: SIREN_MEDIA_TYPE },
      { rel: ["minutes"], href: "/api/minutes", type: SIREN_MEDIA_TYPE },
      { rel: ["council-decisions"], href: "/api/council-decisions", type: SIREN_MEDIA_TYPE },
      { rel: ["council-members"], href: "/api/council-members", type: SIREN_MEDIA_TYPE },
      { rel: ["council-terms"], href: "/api/council-terms", type: SIREN_MEDIA_TYPE },
      { rel: ["mail"], href: "/api/mail", type: SIREN_MEDIA_TYPE },
      { rel: ["todos"], href: "/api/todos", type: SIREN_MEDIA_TYPE },
      { rel: ["cemetery"], href: "/api/cemetery", type: SIREN_MEDIA_TYPE },
      { rel: ["contacts"], href: "/api/contacts", type: SIREN_MEDIA_TYPE },
      { rel: ["resources"], href: "/api/resources", type: SIREN_MEDIA_TYPE },
      { rel: ["council-business"], href: "/api/council-business", type: SIREN_MEDIA_TYPE },
      { rel: ["templates"], href: "/api/templates", type: SIREN_MEDIA_TYPE },
      { rel: ["council-delegations"], href: "/api/council-delegations", type: SIREN_MEDIA_TYPE },
      { rel: ["council-committees"], href: "/api/council-committees", type: SIREN_MEDIA_TYPE },
    );
    if (canExecute(request, "role.list")) {
      links.push({ rel: ["roles"], href: "/api/roles", type: SIREN_MEDIA_TYPE });
    }
    if (canExecute(request, "user.list")) {
      links.push({ rel: ["users"], href: "/api/users", type: SIREN_MEDIA_TYPE });
    }
    if (canExecute(request, "audit-event.list")) {
      links.push({ rel: ["audit-events"], href: "/api/audit-events", type: SIREN_MEDIA_TYPE });
    }
  }
  return { class: ["hall-api"], properties: { authenticated: Boolean(request.principal) }, links };
}
