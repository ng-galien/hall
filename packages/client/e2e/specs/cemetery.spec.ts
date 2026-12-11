import { expect, test } from "../fixtures/application";

function isoDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// @verifies-requirement HALL-FR-CEM-010
// @verifies-requirement HALL-FR-CEM-020
// @verifies-requirement HALL-FR-CEM-030
// @verifies-requirement HALL-FR-CEM-080
// @verifies-requirement HALL-FR-CEM-090
// @verifies-requirement HALL-FR-CEM-140
test("records a plot, its outline on the plan, a concession and a deceased person", async ({ appPage: page }) => {
  test.setTimeout(90_000);
  await page.route(/^https:\/\/data\.geopf\.fr\/wmts\?/, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#9bb88a"/></svg>',
    }),
  );
  const holderResponse = await page.request.post("/api/contacts", {
    data: { firstName: "Jeanne", lastName: `Martin ${crypto.randomUUID().slice(0, 6)}`, notes: "" },
  });
  expect(holderResponse.ok()).toBe(true);
  const holder = (await holderResponse.json()).properties as { id: string };

  await page.reload();
  await expect(page.getByTestId("application-sync-status")).toHaveAttribute("data-sync-state", "synchronized", {
    timeout: 30_000,
  });
  await page.getByTestId("navigation-cemetery").click();
  await expect(page.getByTestId("cemetery-tab-plan")).toHaveAttribute("data-state", "active");
  await page.getByTestId("cemetery-tab-plots").click();
  await page.getByTestId("cemetery-plot-add").click();
  await page.getByTestId("cemetery-plot-reference").fill("A-12");
  await page.getByTestId("cemetery-plot-section").fill("Carré A");
  await page.getByTestId("cemetery-plot-create-submit").click();
  await expect(page.getByTestId("cemetery-plot")).toHaveAttribute("data-status", "free");
  const plotId = page.url().split("/").pop() ?? "";

  const granted = new Date();
  granted.setFullYear(granted.getFullYear() - 15, granted.getMonth() + 3);
  await page.getByTestId("cemetery-concession-grant-open").click();
  await page.getByTestId("cemetery-concession-grant-holder").click();
  await page
    .getByTestId("cemetery-concession-grant-holder-search-result")
    .and(page.locator(`[data-reference-id="${holder.id}"]`))
    .click();
  await page.getByTestId("cemetery-concession-grant-granted-on").fill(isoDay(granted));
  await page.getByTestId("cemetery-concession-grant-amount").fill("350,50");
  const grantResponse = page.waitForResponse((response) =>
    response.url().endsWith(`/api/cemetery/plots/${plotId}/concessions`),
  );
  await page.getByTestId("cemetery-concession-grant-submit").click();
  expect((await grantResponse).status()).toBe(201);
  await expect(page.getByTestId("cemetery-plot")).toHaveAttribute("data-status", "conceded");
  await expect(page.getByTestId("cemetery-current-concession-status")).toHaveText("Expires within a year");
  await expect(page.getByTestId("cemetery-concession-renew-open")).toBeVisible();
  await expect(page.getByTestId("cemetery-plot-archive")).toHaveCount(0);

  await page.getByTestId("cemetery-burial-record-open").click();
  await page.getByTestId("cemetery-burial-record-last-name").fill("Martin");
  await page.getByTestId("cemetery-burial-record-first-name").fill("Louis");
  await page.getByTestId("cemetery-burial-record-died-on").fill("2010-05-02");
  await page.getByTestId("cemetery-burial-record-buried-on").fill("2010-04-30");
  await page.getByTestId("cemetery-burial-record-submit").click();
  await expect(page.getByText("The dates must follow one another")).toBeVisible();
  await page.getByTestId("cemetery-burial-record-buried-on").fill("2010-05-06");
  await page.getByTestId("cemetery-burial-record-submit").click();
  await expect(page.getByTestId("cemetery-burial-record")).toHaveCount(0);
  await expect(page.locator('[data-testid^="cemetery-burial-update-open-"]')).toHaveCount(1);

  await page.getByTestId("cemetery-outline-draw").click();
  const map = page.getByTestId("cemetery-plot-map");
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  if (!box) throw new Error("The plot map has no box");
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  for (const [x, y] of [
    [0.4, 0.4],
    [0.6, 0.4],
    [0.6, 0.6],
  ] as const) {
    const point = at(x, y);
    await page.mouse.click(point.x, point.y);
  }
  const outlineResponse = page.waitForResponse(
    (response) => response.url().endsWith(`/api/cemetery/plots/${plotId}`) && response.request().method() === "PUT",
  );
  const last = at(0.4, 0.6);
  await page.mouse.dblclick(last.x, last.y);
  expect((await outlineResponse).status()).toBe(200);
  await expect(page.getByTestId("cemetery-outline-clear")).toBeVisible();

  const plot = (await (await page.request.get(`/api/cemetery/plots/${plotId}`)).json()).properties as {
    outline: { coordinates: number[][][] } | null;
    burials: unknown[];
    currentConcession: { amountPaid: string | null } | null;
  };
  expect(plot.outline?.coordinates[0]?.length).toBeGreaterThanOrEqual(4);
  expect(plot.burials).toHaveLength(1);
  expect(plot.currentConcession?.amountPaid).toBe("350.50");

  await page.getByTestId("navigation-cemetery").click();
  await expect(page.getByTestId("cemetery-plan-empty")).toHaveCount(0);
  await expect(page.getByTestId("cemetery-map")).toBeVisible();
  await page.getByTestId("cemetery-tab-expiries").click();
  await expect(page.locator('[data-testid^="cemetery-expiry-status-"]').first()).toHaveText("Expires within a year");
  await page.getByTestId("cemetery-tab-plots").click();
  await expect(page.getByTestId(`cemetery-plot-status-${plotId}`)).toHaveText("Conceded");
});

/** A fictitious survey shaped like a real one: rows of quadrilaterals, a church, a wall, the mentions of the plan. */
function fictitiousSurvey() {
  const names = ["Famille Aubépine", "Sans nom indiqué", "Famille Châtaignier", "Famille Exemple", "Famille Bérard"];
  const notes = ["", "LIBRE", "Reprise", "2 places", ""];
  const plots = Array.from({ length: 10 }, (_, index) => {
    const x = 120 + (index % 5) * 40;
    const y = 200 + Math.floor(index / 5) * 80;
    return {
      number: String(index + 1),
      handwritten: index === 6 ? "60" : "",
      name: names[index % names.length] ?? "",
      source_note: notes[index % notes.length] ?? "",
      polygon: [
        [x, y],
        [x + 34, y],
        [x + 34, y + 70],
        [x, y + 70],
      ],
    };
  });
  for (const [index, number] of ["60-E", "60-M"].entries())
    plots.push({
      number,
      handwritten: "",
      name: "Sans nom indiqué",
      source_note: "",
      polygon: [
        [360 + index * 40, 200],
        [394 + index * 40, 200],
        [394 + index * 40, 270],
        [360 + index * 40, 270],
      ],
    });
  return {
    plots,
    landmarks: [
      {
        kind: "building",
        name: "Église",
        polygon: [
          [140, 40],
          [320, 40],
          [320, 140],
          [140, 140],
        ],
      },
      {
        kind: "wall",
        polygon: [
          [80, 20],
          [460, 20],
          [460, 400],
          [80, 400],
        ],
      },
    ],
  };
}

// @verifies-requirement HALL-FR-CEM-030
// @verifies-requirement HALL-FR-CEM-080
// @verifies-requirement HALL-FR-CEM-150
// @verifies-requirement HALL-FR-CEM-170
// @verifies-requirement HALL-FR-CEM-200
test("imports a survey, holds a partially known grave and finds it by its deceased person", async ({
  appPage: page,
}) => {
  test.setTimeout(90_000);
  await page.getByTestId("navigation-cemetery").click();
  await expect(page.getByTestId("cemetery-tab-plan")).toHaveAttribute("data-state", "active");
  const square = [
    [0, 0],
    [10, 0],
    [10, 10],
  ];
  await page.getByTestId("cemetery-survey-file").setInputFiles({
    name: "releve-errone.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        { number: "X1", polygon: square },
        { number: "X1", polygon: square },
        { name: "sans numéro", polygon: square },
        { number: "X3", polygon: [[0, 0]] },
      ]),
    ),
  });
  const errors = page.getByTestId("cemetery-survey-errors");
  await expect(errors.locator("li")).toHaveCount(2);
  await expect(errors).toContainText("Line 3 · missing number");
  await expect(errors).toContainText("Line 4 · no. X3 · outline under three points");
  await page.getByTestId("cemetery-survey-file").setInputFiles({
    name: "releve-double.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        { number: "X1", polygon: square },
        { number: "X1", polygon: square },
      ]),
    ),
  });
  await expect(errors).toContainText("Line 2 · no. X1 · number already on line 1");
  await page.getByTestId("cemetery-survey-file").setInputFiles({
    name: "releve.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fictitiousSurvey())),
  });
  await expect(page.getByTestId("cemetery-survey-result")).toContainText("12 created");
  await expect(page.getByTestId("cemetery-survey-result")).toContainText("Plan landmarks imported: 2.");
  await expect(page.getByTestId("cemetery-survey-errors")).toHaveCount(0);
  await expect(page.getByTestId("cemetery-plan-empty")).toHaveCount(0);
  await expect(page.getByTestId("cemetery-map")).toBeVisible();

  await page.getByTestId("cemetery-tab-plots").click();
  await expect(page.locator('[data-testid^="cemetery-plot-status-"]')).toHaveCount(12);
  await page.getByTestId("collection-search").fill("Bérard");
  await expect(page.locator('[data-testid^="cemetery-plot-open-"]')).toHaveCount(2);
  await page.locator('[data-testid^="cemetery-plot-open-"]').first().click();
  await expect(page.getByTestId("cemetery-plot")).toHaveAttribute("data-status", "unidentified");
  await expect(page.getByTestId("cemetery-plot-plan-name")).toHaveValue("Famille Bérard");
  const plotId = page.url().split("/").pop() ?? "";

  await page.getByTestId("cemetery-burial-record-open").click();
  await page.getByTestId("cemetery-burial-record-last-name").fill("Bérard");
  await page.getByTestId("cemetery-burial-record-first-name").fill("Honorine");
  await page.getByTestId("cemetery-burial-record-submit").click();
  await expect(page.getByTestId("cemetery-burial-record")).toHaveCount(0);

  await page.getByTestId("cemetery-concession-grant-open").click();
  await expect(page.getByTestId("cemetery-concession-grant-submit")).not.toHaveAttribute("data-pending", "true");
  await page.getByTestId("cemetery-concession-grant-submit").click();
  await expect(page.getByTestId("cemetery-concession-grant-missing")).toHaveText("To fill in: Contact");
  await page.getByTestId("cemetery-concession-grant-holder-mode").click();
  await page.getByTestId("cemetery-concession-grant-holder-mode-name").click();
  await page.getByTestId("cemetery-concession-grant-holder-name").fill("Famille Bérard");
  await page.getByTestId("cemetery-concession-grant-duration").click();
  await page.getByTestId("cemetery-concession-grant-duration-unknown").click();
  await page.getByTestId("cemetery-concession-grant-submit").click();
  await expect(page.getByTestId("cemetery-plot")).toHaveAttribute("data-status", "conceded");
  await expect(page.getByTestId("cemetery-current-concession-status")).toHaveText("Unknown expiry");
  await expect(page.getByTestId("cemetery-current-concession")).toContainText("Grant date unknown");

  await page.getByTestId("navigation-cemetery").click();
  await page.getByTestId("cemetery-tab-plots").click();
  await page.getByTestId("collection-search").fill("honorine");
  await expect(page.locator('[data-testid^="cemetery-plot-open-"]')).toHaveCount(1);
  await expect(page.getByTestId(`cemetery-plot-open-${plotId}`)).toBeVisible();
  await page.getByTestId("collection-search").fill("");
  await page.getByTestId("cemetery-tab-plan").click();
  await page.getByTestId("cemetery-search").fill("honorine berard");
  await expect(page.locator('[data-testid^="cemetery-search-open-"]')).toHaveCount(1);
  await expect(page.getByTestId("cemetery-search-results")).toContainText("Deceased");
  await expect(page.getByTestId("cemetery-map")).toHaveAttribute("data-focus", plotId);

  await page.getByTestId("cemetery-search").fill("60");
  await expect(page.locator('[data-testid^="cemetery-search-open-"]')).toHaveCount(3);
  await expect(page.getByTestId("cemetery-search-results")).toContainText("handwritten 60");
});
