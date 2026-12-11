import {
  calibrateCemeteryPlanSchema,
  cancelCemeteryReclaimSchema,
  cemeterySearchQuerySchema,
  cemeterySurveyFileSchema,
  cemeteryVersionSchema,
  grantCemeteryConcessionSchema,
  linkCemeteryDocumentSchema,
  openAbandonmentReclaimSchema,
  reclaimAfterExpirySchema,
  reclaimCommonGroundSchema,
  recordCemeteryBurialSchema,
  recordCemeteryReclaimStepSchema,
  relinquishCemeteryConcessionSchema,
  renewCemeteryConcessionSchema,
  saveCemeteryPlotSchema,
  updateCemeteryBurialSchema,
  updateCemeteryConcessionSchema,
} from "@hall/api-contract";
import { readCemeterySurvey } from "@hall/domain";
import { Router } from "express";
import { z } from "zod";
import type { Cradle } from "../../core/container.js";
import { DomainError } from "../../services/errors.js";
import { requireActionPermission } from "../apiCommandAuthorization.js";
import {
  cemeteryExpiryCollectionRepresentation,
  cemeteryMapFeatures,
  cemeteryPlanRepresentation,
  cemeteryPlotCollectionRepresentation,
  cemeteryPlotRepresentation,
  cemeteryReclaimCollectionRepresentation,
  cemeteryRootRepresentation,
  cemeterySearchRepresentation,
} from "../cemeteryRepresentation.js";
import { sendProblem } from "../problemDetails.js";
import { routeParameter } from "../routeParameter.js";
import { singleFileUpload } from "../singleFileUpload.js";

const param = (value: string | string[] | undefined) => z.uuid().parse(routeParameter(value)).toLowerCase();
const today = (value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

// @implements-requirement HALL-FR-CEM-130
// @implements-requirement HALL-FR-CEM-140
// @implements-requirement HALL-FR-CEM-150
// @implements-requirement HALL-FR-CEM-160
// @implements-requirement HALL-FR-CEM-170
// @implements-requirement HALL-FR-CEM-180
// @implements-requirement HALL-FR-CEM-190
export function createCemeteryRouter({ cemeteryService, requestContext }: Cradle): Router {
  const router = Router();
  const uploadFile = singleFileUpload(requestContext);

  router.get("/", (request, response) => {
    response.json(cemeteryRootRepresentation(request));
  });

  router.get("/plan", async (request, response) => {
    response.json(cemeteryPlanRepresentation(request, await cemeteryService.openPlan()));
  });

  router.get("/plan/map-features", async (_request, response) => {
    const [plan, plots] = await Promise.all([cemeteryService.openPlan(), cemeteryService.listPlots({})]);
    response.json(cemeteryMapFeatures(plan, plots));
  });

  router.put("/plan/calibration", requireActionPermission("cemetery.calibrate-plan"), async (request, response) => {
    const input = calibrateCemeteryPlanSchema.parse(request.body);
    response.json(cemeteryPlanRepresentation(request, await cemeteryService.calibratePlan(input)));
  });

  router.post("/plan/survey", requireActionPermission("cemetery.import-survey"), async (request, response) => {
    const file = cemeterySurveyFileSchema.safeParse(request.body);
    if (!file.success) {
      sendProblem(request, response, 422, "cemetery_survey_invalid", { errors: file.error.issues });
      return;
    }
    const reading = readCemeterySurvey(file.data);
    if (!reading.ok) {
      sendProblem(request, response, 422, "cemetery_survey_invalid", { errors: [...reading.issues] });
      return;
    }
    response.json(await cemeteryService.importSurvey(reading.survey));
  });

  router.get("/search", async (request, response) => {
    const { q } = cemeterySearchQuerySchema.parse({ q: request.query.q });
    response.json(
      cemeterySearchRepresentation(q, await cemeteryService.searchPlots(q, { today: today(request.query.today) })),
    );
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

  router.post(
    "/plots/:id/common-ground-reclaim",
    requireActionPermission("cemetery.reclaim-common-ground"),
    async (request, response) => {
      const { expectedVersion, ...input } = reclaimCommonGroundSchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.reclaimCommonGround(param(request.params.id), expectedVersion, input),
        ),
      );
    },
  );

  router.post(
    "/plots/:id/documents",
    requireActionPermission("cemetery.attach-document"),
    uploadFile,
    async (request, response) => {
      if (!request.file) throw new DomainError("invalid_request");
      const plot = await cemeteryService.attachDocument(param(request.params.id), {
        name: request.file.originalname,
        mediaType: request.file.mimetype || "application/octet-stream",
        content: request.file.buffer,
      });
      response.status(201).json(cemeteryPlotRepresentation(plot));
    },
  );

  router.post(
    "/plots/:id/document-links",
    requireActionPermission("cemetery.link-document"),
    async (request, response) => {
      const { resourceId } = linkCemeteryDocumentSchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(await cemeteryService.linkDocument(param(request.params.id), resourceId)),
      );
    },
  );

  router.delete(
    "/plots/:id/documents/:resourceId",
    requireActionPermission("cemetery.detach-document"),
    async (request, response) => {
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.detachDocument(param(request.params.id), param(request.params.resourceId)),
        ),
      );
    },
  );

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
      const { expectedVersion, ...input } = openAbandonmentReclaimSchema.parse(request.body);
      response.json(
        cemeteryPlotRepresentation(
          await cemeteryService.openAbandonmentReclaim(param(request.params.id), expectedVersion, input),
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
