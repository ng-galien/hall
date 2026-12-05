import { capture, expect, test, waitForPageEntrance } from "./fixtures";

test.setTimeout(3 * 60_000);
test.use({ seedScenario: "fresh" });

// @verifies-requirement HALL-FR-CAL-290
test("tâches partagées de l’agenda : vue Programme, création, fiche détail et thème sombre", async ({
  docsPage: page,
}) => {
  const journey = "taches";
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.goto("/app/calendar?view=programme");
  await expect(page.getByTestId("calendar-programme")).toBeVisible();
  await waitForPageEntrance(page);

  await page.getByTestId("calendar-new").click();
  await page.getByTestId("calendar-new-todo").click();
  await expect(page.getByTestId("todo-create-sheet")).toBeVisible();
  await page.getByTestId("todo-title").fill("Relancer la préfecture sur la dotation de voirie");
  await page.getByTestId("todo-shortcut-tomorrow").click();
  await capture(page, `${journey}/02-nouvelle-tache`);

  const createdResponse = page.waitForResponse(
    (response) => response.url().endsWith("/api/todos") && response.request().method() === "POST",
  );
  await page.getByTestId("todo-create-submit").click();
  const created = (await (await createdResponse).json()).properties as { id: string };
  await expect(page.getByTestId(`calendar-todos-row-${created.id}`)).toBeVisible();
  await capture(page, `${journey}/01-programme-agenda`);

  await page.getByTestId(`calendar-todos-open-${created.id}`).click();
  await expect(page.getByTestId("todo-sheet")).toBeVisible();
  await capture(page, `${journey}/03-fiche-tache`);

  await page.getByTestId("todo-sheet-close").click();
  await expect(page.getByTestId("todo-sheet")).toHaveCount(0);

  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await capture(page, `${journey}/04-programme-sombre`);
  await page.evaluate(() => document.documentElement.removeAttribute("data-theme"));
});
