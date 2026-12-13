import { expect, test } from "../fixtures/application";

function formatLocalDay(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// @verifies-requirement HALL-FR-CAL-250
// @verifies-requirement HALL-FR-CAL-260
// @verifies-requirement HALL-FR-CAL-270
// @verifies-requirement HALL-FR-CAL-280
test("shared agenda todos work end-to-end across calendar Programme, grid views, Home, business and meeting sheets", async ({
  appPage: page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });

  await page.getByTestId("navigation-calendar").click();
  await expect(page.getByTestId("calendar-page")).toBeVisible();

  await page.getByTestId("calendar-view-list").click();
  await expect(page.getByTestId("calendar-programme")).toBeVisible();
  await expect(page.getByTestId("calendar-programme")).toHaveAttribute("data-layout", "stacked");

  await page.getByTestId("programme-layout-split").click();
  await expect(page.getByTestId("calendar-programme")).toHaveAttribute("data-layout", "split");
  await page.getByTestId("programme-layout-stacked").click();
  await expect(page.getByTestId("calendar-programme")).toHaveAttribute("data-layout", "stacked");

  await page.getByTestId("calendar-new").click();
  await page.getByTestId("calendar-new-event").click();
  await expect(page.getByTestId("calendar-create-sheet")).toBeVisible();
  await page.getByTestId("create-kind-todo").click();
  await expect(page.getByTestId("todo-create-sheet")).toBeVisible();
  await page.getByTestId("create-kind-event").click();
  await expect(page.getByTestId("calendar-create-sheet")).toBeVisible();
  await page.getByTestId("create-kind-todo").click();
  await expect(page.getByTestId("todo-create-sheet")).toBeVisible();

  const mainTitle = `Relancer la préfecture ${Date.now()}`;
  await page.getByTestId("todo-title").fill(mainTitle);
  await page.getByTestId("todo-shortcut-today").click();
  const createdResponse = page.waitForResponse(
    (response) => response.url().endsWith("/api/todos") && response.request().method() === "POST",
  );
  await page.getByTestId("todo-create-submit").click();
  const created = (await (await createdResponse).json()).properties as { id: string; dueDate: string };
  expect(created.dueDate).toBe(formatLocalDay(0));

  await expect(page.getByTestId(`calendar-todos-row-${created.id}`)).toContainText(mainTitle);

  await page.getByTestId("calendar-view-timeGridDay").click();
  await expect(page.getByTestId(`calendar-event-todo-${created.id}`)).toBeVisible();
  await page.getByTestId("calendar-view-timeGridWeek").click();
  await expect(page.getByTestId(`calendar-event-todo-${created.id}`)).toBeVisible();
  await page.getByTestId("calendar-view-dayGridMonth").click();
  await expect(page.getByTestId(`calendar-event-todo-${created.id}`)).toBeVisible();
  await page.getByTestId(`calendar-event-todo-${created.id}`).click();
  await expect(page.getByTestId("todo-sheet")).toBeVisible();

  const updatedTitle = `${mainTitle} (modifiée)`;
  await page.getByTestId("todo-title").fill(updatedTitle);
  const saved = page.waitForResponse(
    (response) => response.url().endsWith(`/api/todos/${created.id}`) && response.request().method() === "PUT",
  );
  await page.getByTestId("todo-save").click();
  expect((await saved).status()).toBe(200);

  const completed = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/todos/${created.id}/complete`) && response.request().method() === "POST",
  );
  await page.getByTestId("todo-toggle-status").click();
  expect((await completed).status()).toBe(200);
  await expect(page.getByTestId("todo-completed-banner")).toBeVisible();

  const reopened = page.waitForResponse(
    (response) => response.url().endsWith(`/api/todos/${created.id}/reopen`) && response.request().method() === "POST",
  );
  await page.getByTestId("todo-banner-reopen").click();
  expect((await reopened).status()).toBe(200);
  await expect(page.getByTestId("todo-completed-banner")).toHaveCount(0);

  await page.getByTestId("todo-sheet").press("Escape");
  await expect(page.getByTestId("todo-sheet")).toHaveCount(0);

  await page.getByTestId("navigation-overview").click();
  await expect(page.getByTestId("home-todos")).toBeVisible();
  await expect(page.getByTestId(`home-todo-row-${created.id}`)).toContainText(updatedTitle);
  await page.getByTestId("home-todos-all").click();
  await expect(page.getByTestId("calendar-programme")).toBeVisible();

  await page.getByTestId(`calendar-todos-open-${created.id}`).click();
  await expect(page.getByTestId("todo-sheet")).toBeVisible();
  await page.getByTestId("todo-delete-start").click();
  await expect(page.getByTestId("todo-delete-confirm-box")).toBeVisible();
  const deleted = page.waitForResponse(
    (response) => response.url().endsWith(`/api/todos/${created.id}/delete`) && response.request().method() === "POST",
  );
  await page.getByTestId("todo-delete-confirm").click();
  expect((await deleted).status()).toBe(204);
  await expect(page.getByTestId(`calendar-todos-row-${created.id}`)).toHaveCount(0);

  const businesses = (await (await page.request.get("/api/council-business")).json()).entities as Array<{
    properties: { id: string };
  }>;
  expect(businesses.length).toBeGreaterThan(0);
  const businessId = businesses[0].properties.id;
  await page.goto(`/app/workspace?councilBusiness=${businessId}`);
  await expect(page.getByTestId("business-todos")).toBeVisible();
  await page.getByTestId("business-todos-add").click();
  await expect(page.getByTestId("todo-create-sheet")).toBeVisible();
  const businessTodoTitle = `Tâche affaire ${Date.now()}`;
  await page.getByTestId("todo-title").fill(businessTodoTitle);
  const businessTodoCreated = page.waitForResponse(
    (response) => response.url().endsWith("/api/todos") && response.request().method() === "POST",
  );
  await page.getByTestId("todo-create-submit").click();
  const businessTodo = (await (await businessTodoCreated).json()).properties as {
    id: string;
    councilBusinessId: string | null;
  };
  expect(businessTodo.councilBusinessId).toBe(businessId);
  await expect(page.getByTestId(`business-todos-row-${businessTodo.id}`)).toContainText(businessTodoTitle);

  const meetings = (await (await page.request.get("/api/council-meetings")).json()).entities as Array<{
    properties: { id: string };
  }>;
  expect(meetings.length).toBeGreaterThan(0);
  const meetingId = meetings[0].properties.id;
  await page.goto(`/app/meetings/${meetingId}`);
  await expect(page.getByTestId("meeting-todos")).toBeVisible();
  await page.getByTestId("meeting-todos-add").click();
  await expect(page.getByTestId("todo-create-sheet")).toBeVisible();
  const meetingTodoTitle = `Tâche séance ${Date.now()}`;
  await page.getByTestId("todo-title").fill(meetingTodoTitle);
  const meetingTodoCreated = page.waitForResponse(
    (response) => response.url().endsWith("/api/todos") && response.request().method() === "POST",
  );
  await page.getByTestId("todo-create-submit").click();
  const meetingTodo = (await (await meetingTodoCreated).json()).properties as {
    id: string;
    councilMeetingId: string | null;
  };
  expect(meetingTodo.councilMeetingId).toBe(meetingId);
  await expect(page.getByTestId(`meeting-todos-row-${meetingTodo.id}`)).toContainText(meetingTodoTitle);

  await page.request.post(`/api/todos/${businessTodo.id}/delete`, { data: { expectedVersion: 1 } });
  await page.request.post(`/api/todos/${meetingTodo.id}/delete`, { data: { expectedVersion: 1 } });
});

// @verifies-requirement HALL-FR-CAL-280
test("a task checked today stays in place, checked and struck through, and one more click reopens it", async ({
  appPage: page,
}) => {
  const stamp = Date.now();
  const ids: string[] = [];
  for (const [index, dueDate] of [formatLocalDay(1), formatLocalDay(2), formatLocalDay(3)].entries()) {
    const response = await page.request.post("/api/todos", {
      data: { title: `Ordered task ${index} ${stamp}`, dueDate },
    });
    expect(response.status(), await response.text()).toBe(201);
    ids.push((await response.json()).properties.id as string);
  }
  const rowOrder = async (prefix: string) =>
    (await page.locator(`[data-testid^="${prefix}-row-"]`).evaluateAll((rows) => rows.map((row) => row.dataset.testid)))
      .map((testId) => testId?.slice(prefix.length + 5))
      .filter((id): id is string => Boolean(id && ids.includes(id)));

  await page.reload();
  await page.getByTestId("navigation-calendar").click();
  await page.getByTestId("calendar-view-list").click();
  await expect(page.getByTestId(`calendar-todos-row-${ids[2]}`)).toBeVisible();
  const openCount = Number(await page.getByTestId("calendar-todos-count").textContent());
  const completed = page.waitForResponse(
    (response) => response.url().endsWith(`/api/todos/${ids[1]}/complete`) && response.request().method() === "POST",
  );
  await page.getByTestId(`calendar-todos-check-${ids[1]}`).click();
  expect((await completed).status()).toBe(200);
  await expect(page.getByTestId(`calendar-todos-check-${ids[1]}`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId(`calendar-todos-row-${ids[1]}`)).toHaveClass(/todo-row-completed/);
  await expect(page.getByTestId("calendar-todos-count")).toHaveText(String(openCount - 1));
  expect(await rowOrder("calendar-todos")).toEqual(ids);
  await expect(page.getByTestId("calendar-todos-completed-toggle")).toHaveCount(0);

  await page.getByTestId("navigation-overview").click();
  await expect(page.getByTestId(`home-todo-row-${ids[1]}`)).toHaveClass(/todo-row-completed/);
  await expect(page.getByTestId("home-todos-count")).toHaveText(String(openCount - 1));
  await page.getByTestId("home-todos-all").click();

  const reopened = page.waitForResponse(
    (response) => response.url().endsWith(`/api/todos/${ids[1]}/reopen`) && response.request().method() === "POST",
  );
  await page.getByTestId(`calendar-todos-check-${ids[1]}`).click();
  expect((await reopened).status()).toBe(200);
  await expect(page.getByTestId(`calendar-todos-check-${ids[1]}`)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("calendar-todos-count")).toHaveText(String(openCount));
  expect(await rowOrder("calendar-todos")).toEqual(ids);
});
