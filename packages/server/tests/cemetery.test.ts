import type {
  CemeteryExpiry,
  CemeteryMapFeatureCollection,
  CemeteryPlan,
  CemeteryPlot,
  CemeteryPlotSummary,
  CemeterySearchResult,
  SirenEntity,
} from "@hall/api-contract";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createPostgresHttpTestServer, domainBody } from "../src/__tests__/testServer.js";

const password = "Cemetery-test-2026!";

type PlotEntity = Omit<SirenEntity<CemeteryPlot>, "entities"> & {
  entities?: Array<{ rel: string[]; properties?: { id: string }; actions?: Array<{ name: string; href: string }> }>;
};

const plotFields = {
  handwrittenNumber: "",
  planName: "",
  mention: "",
  section: "",
  kind: null,
  places: null,
  recordedState: "unidentified",
  notes: "",
  outline: null,
};
const concessionFields = {
  holderContactId: null,
  holderName: "",
  kind: "family",
  beneficiaries: "",
  term: "fixed",
  durationYears: 30,
  grantedOn: null,
  amountPaid: null,
  deedNumber: "",
  maintainedByBequest: false,
};
const burialFields = {
  firstName: "",
  birthName: "",
  bornOn: null,
  diedOn: null,
  buriedOn: null,
  exhumedOn: null,
  diedForFrance: false,
  notes: "",
};

const actionNames = (entity: { actions?: Array<{ name: string }> }) =>
  (entity.actions ?? []).map((entry) => entry.name);
const subEntity = (plot: PlotEntity, rel: string, id: string) =>
  plot.entities?.find((entry) => entry.rel.includes(rel) && entry.properties?.id === id);

// @verifies-requirement HALL-FR-CEM-010
// @verifies-requirement HALL-FR-CEM-030
// @verifies-requirement HALL-FR-CEM-060
// @verifies-requirement HALL-FR-CEM-080
// @verifies-requirement HALL-FR-CEM-090
// @verifies-requirement HALL-FR-CEM-130
// @verifies-requirement HALL-FR-CEM-140
describe("cemetery HTTP, Siren and access", () => {
  it("lets the clerk manage plots, concessions and deceased persons while councillors only read", async () => {
    const { agent: admin, url } = await createPostgresHttpTestServer({ devAutoLogin: false });
    await admin
      .post("/api/auth/bootstrap")
      .send({ email: "admin@example.test", displayName: "Admin Mairie", password })
      .expect(201);
    await admin.put("/api/council-terms").send({ expectedMemberCount: 3 }).expect(200);
    const holder = domainBody<{ id: string }>(
      await admin.post("/api/contacts").send({ firstName: "Jeanne", lastName: "Exemple" }).expect(201),
    );
    const councillorContact = domainBody<{ id: string }>(
      await admin.post("/api/contacts").send({ firstName: "Alice", lastName: "Conseil" }).expect(201),
    );
    await admin
      .post("/api/council-members")
      .send({ contactId: councillorContact.id, role: "councillor", termStartedOn: "2026-03-01" })
      .expect(201);
    await admin
      .post("/api/users")
      .send({
        email: "alice@example.test",
        displayName: "Alice Conseil",
        password,
        roles: ["councillor"],
        contactId: councillorContact.id,
      })
      .expect(201);
    await admin
      .post("/api/users")
      .send({ email: "clerk@example.test", displayName: "Secrétariat", password, roles: ["clerk"] })
      .expect(201);
    const councillor = request.agent(url);
    await councillor.post("/api/auth/login").send({ email: "alice@example.test", password }).expect(200);
    const clerk = request.agent(url);
    await clerk.post("/api/auth/login").send({ email: "clerk@example.test", password }).expect(200);

    const root = (await clerk.get("/api").expect(200)).body as SirenEntity;
    expect(root.links.map((entry) => entry.rel[0])).toContain("cemetery");
    expect(actionNames((await clerk.get("/api/cemetery").expect(200)).body)).toEqual(["cemetery.create-plot"]);
    expect(actionNames((await councillor.get("/api/cemetery").expect(200)).body)).toEqual([]);

    await councillor
      .post("/api/cemetery/plots")
      .send({ ...plotFields, reference: "A-1", section: "A", kind: "inGround" })
      .expect(403);
    await clerk
      .post("/api/cemetery/plots")
      .send({ ...plotFields, reference: "A-1", section: "A", kind: "columbarium" })
      .expect(400);

    const created = (
      await clerk
        .post("/api/cemetery/plots")
        .send({
          ...plotFields,
          reference: "A-1",
          section: "A",
          kind: "inGround",
          recordedState: "free",
          outline: {
            type: "Polygon",
            coordinates: [
              [
                [100, 400],
                [180, 400],
                [180, 520],
                [100, 400],
              ],
            ],
          },
        })
        .expect(201)
    ).body as PlotEntity;
    const plotId = created.properties?.id ?? "";
    expect(created.properties?.status).toBe("free");
    expect(actionNames(created)).toEqual([
      "cemetery.update-plot",
      "cemetery.archive-plot",
      "cemetery.grant-concession",
      "cemetery.record-burial",
      "cemetery.attach-document",
      "cemetery.link-document",
    ]);
    await clerk
      .post("/api/cemetery/plots")
      .send({ ...plotFields, reference: "a-1", kind: "vault" })
      .expect(409);

    await clerk
      .post(`/api/cemetery/plots/${plotId}/concessions`)
      .send({ ...concessionFields, holderContactId: holder.id, durationYears: 20, grantedOn: "2012-03-01" })
      .expect(400);
    const conceded = (
      await clerk
        .post(`/api/cemetery/plots/${plotId}/concessions`)
        .send({
          ...concessionFields,
          holderContactId: holder.id,
          beneficiaries: "Les enfants",
          durationYears: 15,
          grantedOn: "2012-03-01",
          amountPaid: "350.00",
          deedNumber: "2012-07",
        })
        .expect(201)
    ).body as PlotEntity;
    const concession = conceded.properties?.currentConcession;
    expect(concession).toMatchObject({
      expiresOn: "2027-03-01",
      holder: { contactId: holder.id, name: "Jeanne Exemple" },
      amountPaid: "350.00",
    });
    expect(actionNames(conceded)).toEqual([
      "cemetery.update-plot",
      "cemetery.record-burial",
      "cemetery.attach-document",
      "cemetery.link-document",
    ]);
    expect(actionNames(subEntity(conceded, "concession", concession?.id ?? "") ?? {})).toEqual([
      "cemetery.update-concession",
      "cemetery.renew-concession",
      "cemetery.relinquish-concession",
      "cemetery.open-abandonment-reclaim",
    ]);

    const expiries = domainBody<CemeteryExpiry[]>(
      await councillor.get("/api/cemetery/expiries?today=2026-12-11").expect(200),
    );
    expect(expiries.map((entry) => [entry.plot.reference, entry.expiryStatus])).toEqual([["A-1", "expiringSoon"]]);

    const renewed = (
      await clerk
        .post(`/api/cemetery/concessions/${concession?.id}/renew`)
        .send({
          ...concessionFields,
          expectedVersion: concession?.version,
          holderContactId: holder.id,
          beneficiaries: "Les enfants",
          durationYears: 30,
          renewedOn: "2026-04-02",
          grantedOn: null,
          amountPaid: "900.00",
          deedNumber: "2026-41",
        })
        .expect(200)
    ).body as PlotEntity;
    expect(renewed.properties?.currentConcession).toMatchObject({
      grantedOn: "2027-03-01",
      renewsConcessionId: concession?.id,
    });
    expect(renewed.properties?.concessions.map((entry) => entry.endReason)).toEqual([null, "renewed"]);

    const withBurial = (
      await clerk
        .post(`/api/cemetery/plots/${plotId}/burials`)
        .send({
          ...burialFields,
          lastName: "Exemple",
          firstName: "Louis",
          bornOn: "1930-02-01",
          diedOn: "2010-05-02",
          buriedOn: "2010-05-06",
        })
        .expect(201)
    ).body as PlotEntity;
    expect(withBurial.properties?.burials).toHaveLength(1);
    await clerk
      .post(`/api/cemetery/plots/${plotId}/burials`)
      .send({ ...burialFields, lastName: "Exemple", diedOn: "2010-05-02", buriedOn: "2010-05-01" })
      .expect(400);

    const councillorView = (await councillor.get(`/api/cemetery/plots/${plotId}`).expect(200)).body as PlotEntity;
    expect(actionNames(councillorView)).toEqual([]);
    expect(councillorView.entities?.flatMap((entry) => entry.actions ?? [])).toEqual([]);
    const plots = domainBody<CemeteryPlotSummary[]>(await councillor.get("/api/cemetery/plots").expect(200));
    expect(plots.map((plot) => [plot.reference, plot.status, plot.burialCount])).toEqual([["A-1", "conceded", 1]]);

    const journal = JSON.stringify((await admin.get("/api/audit-events").expect(200)).body);
    expect(journal).toContain("cemetery.create-plot");
    expect(journal).toContain("cemetery.renew-concession");
  });
  // @verifies-requirement HALL-FR-CEM-070
  // @verifies-requirement HALL-FR-CEM-100
  // @verifies-requirement HALL-FR-CEM-110
  // @verifies-requirement HALL-FR-CEM-120
  it("corrects, relinquishes, reclaims and archives through the advertised actions", async () => {
    const { agent: admin } = await createPostgresHttpTestServer({ devAutoLogin: false });
    await admin
      .post("/api/auth/bootstrap")
      .send({ email: "admin@example.test", displayName: "Admin Mairie", password })
      .expect(201);
    const holder = domainBody<{ id: string }>(
      await admin.post("/api/contacts").send({ firstName: "Paul", lastName: "Exemple" }).expect(201),
    );
    const terms = { ...concessionFields, holderContactId: holder.id };
    const plotBody = (reference: string) => ({ ...plotFields, reference, section: "B", kind: "vault" });
    const plot = async (reference: string) =>
      ((await admin.post("/api/cemetery/plots").send(plotBody(reference)).expect(201)).body as PlotEntity).properties;

    await admin.get("/api/cemetery/plots/6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0999").expect(404);

    const old = await plot("B-1");
    let view = (
      await admin
        .post(`/api/cemetery/plots/${old?.id}/concessions`)
        .send({ ...terms, durationYears: 30, grantedOn: "1960-01-01" })
        .expect(201)
    ).body as PlotEntity;
    const oldConcession = view.properties?.currentConcession;
    expect(oldConcession?.expiryStatus).toBe("reclaimable");
    expect(actionNames(subEntity(view, "concession", oldConcession?.id ?? "") ?? {})).toContain(
      "cemetery.reclaim-after-expiry",
    );
    view = (
      await admin
        .post(`/api/cemetery/plots/${old?.id}/burials`)
        .send({
          ...burialFields,
          lastName: "Exemple",
          firstName: "Marie",
          diedOn: "1980-02-01",
          buriedOn: "1980-02-04",
        })
        .expect(201)
    ).body as PlotEntity;
    const burial = view.properties?.burials[0];
    view = (
      await admin
        .put(`/api/cemetery/burials/${burial?.id}`)
        .send({
          ...burialFields,
          lastName: "Exemple",
          firstName: "Marie Louise",
          birthName: "Petit",
          diedOn: "1980-02-01",
          buriedOn: "1980-02-04",
          expectedVersion: burial?.version,
        })
        .expect(200)
    ).body as PlotEntity;
    expect(view.properties?.burials[0]?.birthName).toBe("Petit");

    view = (
      await admin
        .post(`/api/cemetery/concessions/${oldConcession?.id}/abandonment-reclaim`)
        .send({
          expectedVersion: oldConcession?.version,
          firstReportOn: "2026-01-10",
          notorietyActOn: null,
          burialDelayAttested: false,
        })
        .expect(200)
    ).body as PlotEntity;
    const reclaim = view.properties?.reclaims[0];
    expect(reclaim?.step).toBe("postingPending");
    expect(actionNames(subEntity(view, "reclaim", reclaim?.id ?? "") ?? {})).toEqual([
      "cemetery.record-reclaim-step",
      "cemetery.cancel-reclaim",
    ]);
    await admin
      .post(`/api/cemetery/reclaims/${reclaim?.id}/steps`)
      .send({ expectedVersion: reclaim?.version, step: "secondReport", date: "2026-06-01" })
      .expect(409);
    const reclaims = domainBody<Array<{ id: string }>>(await admin.get("/api/cemetery/reclaims").expect(200));
    expect(reclaims.map((entry) => entry.id)).toEqual([reclaim?.id]);
    view = (
      await admin
        .post(`/api/cemetery/reclaims/${reclaim?.id}/cancel`)
        .send({ expectedVersion: reclaim?.version, cancelledOn: "2026-02-01", reason: "Famille retrouvée" })
        .expect(200)
    ).body as PlotEntity;
    const reopened = view.properties?.currentConcession;
    view = (
      await admin
        .post(`/api/cemetery/concessions/${reopened?.id}/reclaim-after-expiry`)
        .send({ expectedVersion: reopened?.version, orderOn: "2026-06-01" })
        .expect(200)
    ).body as PlotEntity;
    expect(view.properties?.status).toBe("reclaimed");
    expect(view.properties?.concessions[0]?.endReason).toBe("reclaimedAfterExpiry");

    const recent = await plot("B-2");
    view = (
      await admin
        .post(`/api/cemetery/plots/${recent?.id}/concessions`)
        .send({ ...terms, durationYears: 15, grantedOn: "2020-01-01" })
        .expect(201)
    ).body as PlotEntity;
    let concession = view.properties?.currentConcession;
    view = (
      await admin
        .put(`/api/cemetery/concessions/${concession?.id}`)
        .send({
          ...terms,
          durationYears: 50,
          grantedOn: "2020-01-01",
          deedNumber: "2020-03",
          expectedVersion: concession?.version,
        })
        .expect(200)
    ).body as PlotEntity;
    concession = view.properties?.currentConcession;
    expect(concession).toMatchObject({ expiresOn: "2070-01-01", deedNumber: "2020-03" });
    await admin
      .post(`/api/cemetery/plots/${recent?.id}/archive`)
      .send({ expectedVersion: view.properties?.version })
      .expect(409);
    view = (
      await admin
        .post(`/api/cemetery/concessions/${concession?.id}/relinquish`)
        .send({ expectedVersion: concession?.version, relinquishedOn: "2026-03-01" })
        .expect(200)
    ).body as PlotEntity;
    expect(view.properties?.concessions[0]?.endReason).toBe("relinquished");
    expect(view.properties?.status).toBe("free");
    view = (
      await admin
        .put(`/api/cemetery/plots/${recent?.id}`)
        .send({ ...plotBody("B-2 bis"), expectedVersion: view.properties?.version })
        .expect(200)
    ).body as PlotEntity;
    expect(view.properties?.reference).toBe("B-2 bis");
    view = (
      await admin
        .post(`/api/cemetery/plots/${recent?.id}/archive`)
        .send({ expectedVersion: view.properties?.version })
        .expect(200)
    ).body as PlotEntity;
    expect(view.properties?.archived).toBe(true);
    expect(actionNames(view)).toEqual([]);
    const listed = domainBody<CemeteryPlotSummary[]>(await admin.get("/api/cemetery/plots").expect(200));
    expect(listed.map((entry) => entry.reference)).toEqual(["B-1"]);
  });

  // @verifies-requirement HALL-FR-CEM-150
  // @verifies-requirement HALL-FR-CEM-160
  // @verifies-requirement HALL-FR-CEM-170
  // @verifies-requirement HALL-FR-CEM-180
  it("imports the survey, calibrates the plan, finds a grave and keeps its documents", async () => {
    const { agent: admin, url } = await createPostgresHttpTestServer({ devAutoLogin: false });
    await admin
      .post("/api/auth/bootstrap")
      .send({ email: "admin@example.test", displayName: "Admin Mairie", password })
      .expect(201);
    await admin
      .post("/api/users")
      .send({ email: "clerk@example.test", displayName: "Secrétariat", password, roles: ["clerk"] })
      .expect(201);
    const clerk = request.agent(url);
    await clerk.post("/api/auth/login").send({ email: "clerk@example.test", password }).expect(200);
    const square = (x: number, y: number) => [
      [x, y],
      [x + 80, y],
      [x + 80, y + 120],
      [x, y + 120],
    ];
    const survey = [
      { number: "60-E", handwritten: "", name: "Famille Châtaignier", source_note: "", polygon: square(100, 400) },
      { number: "60-M", handwritten: "", name: "Sans nom indiqué", source_note: "", polygon: square(190, 400) },
      {
        number: "73",
        handwritten: "60",
        name: "",
        source_note: "Mention imprimée « LIBRE ».",
        polygon: square(280, 400),
      },
    ];

    const planEntity = (await clerk.get("/api/cemetery/plan").expect(200)).body as SirenEntity<CemeteryPlan>;
    expect(actionNames(planEntity)).toEqual(["cemetery.calibrate-plan", "cemetery.import-survey"]);
    const refused = await clerk
      .post("/api/cemetery/plan/survey")
      .send([...survey, { ...survey[0], polygon: square(400, 400) }])
      .expect(422);
    expect(refused.body.code).toBe("cemetery_survey_invalid");
    expect(refused.body.errors).toEqual([
      { part: "plot", line: 4, number: "60-E", reason: "duplicateNumber", previousLine: 1 },
    ]);
    const unreadable = await clerk
      .post("/api/cemetery/plan/survey")
      .send([
        survey[0],
        { number: "", polygon: [] },
        {
          name: "x",
          polygon: [
            [0, 0],
            [1, 1],
          ],
        },
      ])
      .expect(422);
    expect(unreadable.body.errors).toEqual([
      { part: "plot", line: 2, number: null, reason: "missingNumber", previousLine: null },
      { part: "plot", line: 2, number: null, reason: "invalidOutline", previousLine: null },
      { part: "plot", line: 3, number: null, reason: "missingNumber", previousLine: null },
      { part: "plot", line: 3, number: null, reason: "invalidOutline", previousLine: null },
    ]);
    expect(
      domainBody(
        await clerk
          .post("/api/cemetery/plan/survey")
          .send({ plots: survey, landmarks: [{ kind: "building", name: "Église", polygon: square(600, 300) }] })
          .expect(200),
      ),
    ).toEqual({ created: 3, updated: 0, unchanged: 0, landmarks: 1 });
    expect(domainBody(await clerk.post("/api/cemetery/plan/survey").send(survey).expect(200))).toEqual({
      created: 0,
      updated: 0,
      unchanged: 3,
      landmarks: null,
    });

    const found = domainBody<CemeterySearchResult[]>(await clerk.get("/api/cemetery/search?q=60").expect(200));
    expect(found.map((entry) => entry.reference)).toEqual(["73", "60-E", "60-M"]);
    expect(found[0]?.handwrittenNumber).toBe("60");
    const byName = domainBody<CemeterySearchResult[]>(
      await clerk.get(`/api/cemetery/search?q=${encodeURIComponent("chataignier")}`).expect(200),
    );
    expect(byName.map((entry) => [entry.reference, entry.matches[0]?.field])).toEqual([["60-E", "planName"]]);

    expect(
      domainBody<CemeteryMapFeatureCollection>(await clerk.get("/api/cemetery/plan/map-features").expect(200)).features,
    ).toEqual([]);
    const calibrated = (
      await clerk
        .put("/api/cemetery/plan/calibration")
        .send({
          expectedVersion: 0,
          controlPoints: [
            { plan: [100, 400], map: [6.0, 46.7] },
            { plan: [1100, 400], map: [6.001, 46.7] },
          ],
        })
        .expect(200)
    ).body as SirenEntity<CemeteryPlan>;
    expect(calibrated.properties?.calibration.version).toBe(1);
    await clerk.put("/api/cemetery/plan/calibration").send({ expectedVersion: 0, controlPoints: [] }).expect(409);
    const features = domainBody<CemeteryMapFeatureCollection>(
      await clerk.get("/api/cemetery/plan/map-features").expect(200),
    );
    expect(features.features).toHaveLength(3);
    expect(features.features[0]?.geometry.coordinates[0]?.[0]?.[0]).toBeCloseTo(6.0, 6);

    const plotId = found[1]?.id ?? "";
    const attached = (
      await clerk
        .post(`/api/cemetery/plots/${plotId}/documents`)
        .attach("file", Buffer.from("%PDF-1.4 acte"), { filename: "acte.pdf", contentType: "application/pdf" })
        .expect(201)
    ).body as PlotEntity;
    const document = attached.properties?.documents[0];
    expect(document?.fullPath).toBe("Cimetière/Emplacement 60-E/acte.pdf");
    const otherId = found[2]?.id ?? "";
    const linked = (
      await clerk
        .post(`/api/cemetery/plots/${otherId}/document-links`)
        .send({ resourceId: document?.resourceId })
        .expect(200)
    ).body as PlotEntity;
    expect(linked.properties?.documents.map((entry) => entry.name)).toEqual(["acte.pdf"]);
    const detached = (
      await clerk.delete(`/api/cemetery/plots/${otherId}/documents/${document?.resourceId}`).expect(200)
    ).body as PlotEntity;
    expect(detached.properties?.documents).toEqual([]);
    const reopened = (await clerk.get(`/api/cemetery/plots/${plotId}`).expect(200)).body as PlotEntity;
    expect(reopened.properties?.documents).toHaveLength(1);
  });
});
