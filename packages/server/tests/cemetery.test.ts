import type { CemeteryExpiry, CemeteryPlot, CemeteryPlotSummary, SirenEntity } from "@hall/api-contract";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createPostgresHttpTestServer, domainBody } from "../src/__tests__/testServer.js";

const password = "Cemetery-test-2026!";

type PlotEntity = Omit<SirenEntity<CemeteryPlot>, "entities"> & {
  entities?: Array<{ rel: string[]; properties?: { id: string }; actions?: Array<{ name: string; href: string }> }>;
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
      await admin.post("/api/contacts").send({ firstName: "Jeanne", lastName: "Martin" }).expect(201),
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
      .send({ reference: "A-1", section: "A", kind: "inGround", notes: "", outline: null })
      .expect(403);
    await clerk
      .post("/api/cemetery/plots")
      .send({ reference: "A-1", section: "A", kind: "columbarium", notes: "", outline: null })
      .expect(400);

    const created = (
      await clerk
        .post("/api/cemetery/plots")
        .send({
          reference: "A-1",
          section: "A",
          kind: "inGround",
          notes: "",
          outline: {
            type: "Polygon",
            coordinates: [
              [
                [5.9, 46.6],
                [5.91, 46.6],
                [5.91, 46.61],
                [5.9, 46.6],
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
    ]);
    await clerk
      .post("/api/cemetery/plots")
      .send({ reference: "a-1", section: "", kind: "vault", notes: "", outline: null })
      .expect(409);

    await clerk
      .post(`/api/cemetery/plots/${plotId}/concessions`)
      .send({
        holderContactId: holder.id,
        kind: "family",
        beneficiaries: "",
        durationYears: 20,
        grantedOn: "2012-03-01",
        amountPaid: null,
        deedNumber: "",
      })
      .expect(400);
    const conceded = (
      await clerk
        .post(`/api/cemetery/plots/${plotId}/concessions`)
        .send({
          holderContactId: holder.id,
          kind: "family",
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
      holder: { name: "Jeanne Martin" },
      amountPaid: "350.00",
    });
    expect(actionNames(conceded)).toEqual(["cemetery.update-plot", "cemetery.record-burial"]);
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
          expectedVersion: concession?.version,
          holderContactId: holder.id,
          kind: "family",
          beneficiaries: "Les enfants",
          durationYears: 30,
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
          lastName: "Martin",
          firstName: "Louis",
          birthName: "",
          bornOn: "1930-02-01",
          diedOn: "2010-05-02",
          buriedOn: "2010-05-06",
          exhumedOn: null,
          notes: "",
        })
        .expect(201)
    ).body as PlotEntity;
    expect(withBurial.properties?.burials).toHaveLength(1);
    await clerk
      .post(`/api/cemetery/plots/${plotId}/burials`)
      .send({
        lastName: "Martin",
        firstName: "",
        birthName: "",
        bornOn: null,
        diedOn: "2010-05-02",
        buriedOn: "2010-05-01",
        exhumedOn: null,
        notes: "",
      })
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
      await admin.post("/api/contacts").send({ firstName: "Paul", lastName: "Durand" }).expect(201),
    );
    const terms = { holderContactId: holder.id, kind: "family", beneficiaries: "", amountPaid: null, deedNumber: "" };
    const plotBody = (reference: string) => ({ reference, section: "B", kind: "vault", notes: "", outline: null });
    const plot = async (reference: string) =>
      ((await admin.post("/api/cemetery/plots").send(plotBody(reference)).expect(201)).body as PlotEntity).properties;

    await admin.get("/api/cemetery/plots/6f1e1b8e-1d1a-4c6b-9a43-2b8f7a1f0999").expect(404);

    const old = await plot("B-1");
    let view = (
      await admin
        .post(`/api/cemetery/plots/${old?.id}/concessions`)
        .send({ ...terms, durationYears: 30, grantedOn: "1990-01-01" })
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
          lastName: "Durand",
          firstName: "Marie",
          birthName: "",
          bornOn: null,
          diedOn: "2000-02-01",
          buriedOn: "2000-02-04",
          exhumedOn: null,
          notes: "",
        })
        .expect(201)
    ).body as PlotEntity;
    const burial = view.properties?.burials[0];
    view = (
      await admin
        .put(`/api/cemetery/burials/${burial?.id}`)
        .send({
          lastName: "Durand",
          firstName: "Marie Louise",
          birthName: "Petit",
          bornOn: null,
          diedOn: "2000-02-01",
          buriedOn: "2000-02-04",
          exhumedOn: null,
          notes: "",
          expectedVersion: burial?.version,
        })
        .expect(200)
    ).body as PlotEntity;
    expect(view.properties?.burials[0]?.birthName).toBe("Petit");

    view = (
      await admin
        .post(`/api/cemetery/concessions/${oldConcession?.id}/abandonment-reclaim`)
        .send({ expectedVersion: oldConcession?.version, firstReportOn: "2026-01-10" })
        .expect(200)
    ).body as PlotEntity;
    const reclaim = view.properties?.reclaims[0];
    expect(reclaim?.step).toBe("secondReportPending");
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
    expect(view.properties?.status).toBe("free");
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
});
