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
