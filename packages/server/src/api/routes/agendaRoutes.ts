import { agendaAppointmentListFilterSchema, agendaPeriodSchema, resourceReferenceSchema } from "@hall/api-contract";
import { Router } from "express";
import type { Cradle } from "../../core/container.js";
import {
  agendaRepresentation,
  appointmentCollectionRepresentation,
  appointmentRepresentation,
} from "../agendaRepresentation.js";
import { routeParameter } from "../routeParameter.js";

function queryString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

// @implements-requirement HALL-FR-CAL-300
/** Readings of the agenda; appointments are written through the actions of their resource. */
export function createAgendaRouter({ agendaService }: Cradle): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const period = agendaPeriodSchema.parse({
      from: queryString(request.query.from),
      to: queryString(request.query.to),
    });
    response.json(agendaRepresentation(await agendaService.read(period)));
  });

  router.get("/appointments", async (request, response) => {
    const filter = agendaAppointmentListFilterSchema.parse({
      from: queryString(request.query.from),
      to: queryString(request.query.to),
      participantId: queryString(request.query.participantId),
    });
    const [entries, creation] = await Promise.all([
      agendaService.listAppointments(filter),
      agendaService.appointmentCreation(),
    ]);
    response.json(appointmentCollectionRepresentation(filter, entries, creation));
  });

  router.get("/appointments/:reference", async (request, response) => {
    const reference = resourceReferenceSchema.parse(routeParameter(request.params.reference));
    response.json(appointmentRepresentation(await agendaService.openAppointment(reference)));
  });

  return router;
}
