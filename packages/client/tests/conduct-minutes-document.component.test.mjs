// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, test, vi } from "vitest";

vi.mock("../src/i18n/I18nProvider", () => ({
  useI18n: () => ({
    t: (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key),
    formatFullDate: () => "7 novembre 2026",
  }),
}));
vi.mock("../src/services/minutesApi", async (importOriginal) => ({
  ...(await importOriginal()),
  openMinutes: vi.fn(async () => ({ data: { meetingNumber: 2, scheduledAt: "2026-11-07T17:30:00.000Z" } })),
}));
vi.mock("../src/shell/usePhoneLayout", () => ({ usePhoneLayout: () => false }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

import { TooltipProvider } from "../src/components/ui/tooltip.tsx";
import { ConductMinutesDocument } from "../src/pages/council-meetings/live/ConductMinutesDocument.tsx";

let root;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

const byTestId = (testId) => document.querySelector(`[data-testid="${testId}"]`);

async function mount(props) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(h(MemoryRouter, null, h(TooltipProvider, null, h(ConductMinutesDocument, props)))));
}

async function click(element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  });
}

// @verifies-requirement HALL-FR-MTG-360
test("shows the minutes PDF in the item and opens it full screen until it is closed", async () => {
  await mount({ minutesId: "minutes-8", documentId: "document-8" });

  assert.ok(byTestId("live-minutes-document"));
  assert.equal(
    byTestId("live-minutes-document").querySelector("h2").textContent,
    'live.minutesReference {"number":"2","date":"7 novembre 2026"}',
  );
  assert.equal(byTestId("live-minutes-link"), null);
  assert.match(byTestId("live-minutes-frame").getAttribute("src"), /^\/api\/minutes\/minutes-8\/content#/);

  await click(byTestId("live-minutes-expand"));
  assert.ok(byTestId("document-object-viewer"));
  assert.match(byTestId("document-object-frame").getAttribute("src"), /^\/api\/minutes\/minutes-8\/content#/);

  await click(byTestId("document-object-viewer-close"));
  assert.equal(byTestId("document-object-viewer"), null);
  assert.ok(byTestId("live-minutes-frame"));
});

// @verifies-requirement HALL-FR-MTG-360
test("keeps the link to the minutes page when the minutes have no PDF document", async () => {
  await mount({ minutesId: "minutes-8", documentId: null });

  assert.equal(byTestId("live-minutes-link").getAttribute("href"), "/minutes/minutes-8");
  assert.equal(byTestId("live-minutes-document"), null);
  assert.equal(byTestId("live-minutes-expand"), null);
});
