import {
  cancelCemeteryReclaimSchema,
  cemeteryVersionSchema,
  grantCemeteryConcessionSchema,
  openAbandonmentReclaimSchema,
  reclaimAfterExpirySchema,
  recordCemeteryBurialSchema,
  recordCemeteryReclaimStepSchema,
  relinquishCemeteryConcessionSchema,
  renewCemeteryConcessionSchema,
  saveCemeteryPlotSchema,
  updateCemeteryBurialSchema,
  updateCemeteryConcessionSchema,
} from "@hall/api-contract";
import { Router } from "express";
import { z } from "zod";
import type { Cradle } from "../../core/container.js";
import { requireActionPermission } from "../apiCommandAuthorization.js";
import {
  cemeteryExpiryCollectionRepresentation,
  cemeteryPlotCollectionRepresentation,
  cemeteryPlotRepresentation,
  cemeteryReclaimCollectionRepresentation,
  cemeteryRootRepresentation,
} from "../cemeteryRepresentation.js";
import { routeParameter } from "../routeParameter.js";

const param = (value: string | string[] | undefined) => z.uuid().parse(routeParameter(value)).toLowerCase();
const today = (value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

// @implements-requirement HALL-FR-CEM-130
// @implements-requirement HALL-FR-CEM-140
export function createCemeteryRouter({ cemeteryService }: Cradle): Router {
  const router = Router();

  router.get("/", (request, response) => {
    response.json(cemeteryRootRepresentation(request));
  });

  router.get("/plots", async (request, response) => {
    const plots = await cemeteryService.listPlots({
      today: today(request.query.today),
      includeArchived: request.query.includeArchived === "true",
    });
    response.json(cemeteryPlotCollectionRepresentation(request, plots));
  });

  router.post("/plots", requireActionPermission("cemetery.create-plot"), async (request, response) => {
    const created = await cemeteryService.createPlot(saveCemeteryPlotSchema.parse(request.body));
    response.status(201).json(cemeteryPlotRepresentation(created));
  });

  router.get("/plots/:id", async (request, response) => {
    const plot = await cemeteryService.openPlot(param(request.params.id), { today: today(request.query.today) });
    response.json(cemeteryPlotRepresentation(plot));
  });

  router.put("/plots/:id", requireActionPermission("cemetery.update-plot"), async (request, response) => {
    const { expectedVersion, ...input } = saveCemeteryPlotSchema
      .extend(cemeteryVersionSchema.shape)
      .parse(request.body);
    response.json(
      cemeteryPlotRepresentation(await cemeteryService.updatePlot(param(request.params.id), expectedVersion, input)),
    );
  });

  router.post("/plots/:id/archive", requireActionPermission("cemetery.archive-plot"), async (request, response) => {
    const { expectedVersion } = cemeteryVersionSchema.parse(request.body);
    response.json(
      cemeteryPlotRepresentation(await cemeteryService.archivePlot(param(request.params.id), expectedVersion)),
    );
  });

  router.post(
    "/plots/:id/concessions",
    requireActionPermission("cemetery.grant-concession"),
    async (request, response) => {
      const input = grantCemeteryConcessionSchema.parse(request.body);
      response
        .status(201)
        .json(cemeteryPlotRepresentation(await cemeteryService.grantConcession(param(request.params.id), input)));
    },
  );

  router.post("/plots/:id/burials", requireActionPermission("cemetery.record-burial"), async (request, response) => {
    const input = recordCemeteryBurialSchema.parse(request.body);
    response
      .status(201)
      .json(cemeteryPlotRepresentation(await cemeteryService.recordBurial(param(request.params.id), input)));
  });

  router.get("/expiries", async (request, response) => {
    response.json(
      cemeteryExpiryCollectionRepresentation(await cemeteryService.listExpiries({ today: today(request.query.today) })),
    );
  });

  router.get("/reclaims", async (_request, response) => {
    response.json(cemeteryReclaimCollectionRepresentation(await cemeteryService.listReclaims()));
  });

  router.put("/concessions/:id", requireActionPermission("cemetery.update-concession"), async (request, response) => {
    const { expectedVersion, ...input } = updateCemeteryConcessionSchema.parse(request.body);
    response.json(
      cemeteryPlotRepresentation(
        await cemeteryService.updateConcession(param(request.params.id), expectedVersion, input),
      ),
    );
  });

  router.post(
    "/concessions/:id/renew",
    requireActionPermission("cemetery.renew-concession"),
    async (request, response) => {
      const { expectedVersion, ...input } = renewCemeteryConcessionSchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.renewConcession(param(request.params.id), expectedVersion, input),
        ),
      );
    },
  );

  router.post(
    "/concessions/:id/relinquish",
    requireActionPermission("cemetery.relinquish-concession"),
    async (request, response) => {
      const { expectedVersion, relinquishedOn } = relinquishCemeteryConcessionSchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.relinquishConcession(param(request.params.id), expectedVersion, relinquishedOn),
        ),
      );
    },
  );

  router.post(
    "/concessions/:id/reclaim-after-expiry",
    requireActionPermission("cemetery.reclaim-after-expiry"),
    async (request, response) => {
      const { expectedVersion, orderOn } = reclaimAfterExpirySchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.reclaimAfterExpiry(param(request.params.id), expectedVersion, orderOn),
        ),
      );
    },
  );

  router.post(
    "/concessions/:id/abandonment-reclaim",
    requireActionPermission("cemetery.open-abandonment-reclaim"),
    async (request, response) => {
      const { expectedVersion, firstReportOn } = openAbandonmentReclaimSchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.openAbandonmentReclaim(param(request.params.id), expectedVersion, firstReportOn),
        ),
      );
    },
  );

  router.put("/burials/:id", requireActionPermission("cemetery.update-burial"), async (request, response) => {
    const { expectedVersion, ...input } = updateCemeteryBurialSchema.parse(request.body);
    response.json(
      cemeteryPlotRepresentation(await cemeteryService.updateBurial(param(request.params.id), expectedVersion, input)),
    );
  });

  router.post(
    "/reclaims/:id/steps",
    requireActionPermission("cemetery.record-reclaim-step"),
    async (request, response) => {
      const { expectedVersion, ...step } = recordCemeteryReclaimStepSchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.recordReclaimStep(param(request.params.id), expectedVersion, step),
        ),
      );
    },
  );

  router.post("/reclaims/:id/cancel", requireActionPermission("cemetery.cancel-reclaim"), async (request, response) => {
    const { expectedVersion, cancelledOn, reason } = cancelCemeteryReclaimSchema.parse(request.body);
    response.json(
      cemeteryPlotRepresentation(
        await cemeteryService.cancelReclaim(param(request.params.id), expectedVersion, cancelledOn, reason),
      ),
    );
  });

  return router;
}
