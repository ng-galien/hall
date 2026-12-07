// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, test, vi } from "vitest";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";

const submitMock = vi.fn();
const previewMock = vi.fn();

vi.mock("../src/i18n/I18nProvider", () => ({
  useI18n: () => ({
    t: (key, params) => {
      let text = fr[key] ?? key;
      if (params) for (const [k, v] of Object.entries(params)) text = text.replace(`{${k}}`, String(v));
      return text;
    },
    formatDateTime: (value) => String(value),
    formatNumber: (value) => String(value),
  }),
}));
vi.mock("../src/shell/usePhoneLayout", () => ({
  usePhoneLayout: () => false,
  useNarrowLayout: () => false,
}));
vi.mock("../src/shell/headerTrail", () => ({
  ScreenTitle: ({ children }) => h("h1", null, children),
  ScreenTitleFacts: ({ children }) => h("div", null, children),
  ScreenTitleCommands: ({ children }) => h("div", null, children),
}));
vi.mock("../src/hooks/useReferenceMentionables", () => ({
  useReferenceMentionables: () => [],
}));
vi.mock("../src/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }) => h("div", null, children),
  DropdownMenuTrigger: ({ children }) => h("div", null, children),
  DropdownMenuContent: ({ children }) => h("div", null, children),
  DropdownMenuItem: ({ children, onSelect, ...rest }) =>
    h("button", { type: "button", ...rest, onClick: () => onSelect?.() }, children),
}));
vi.mock("../src/components/search/ResourceSearch", () => ({
  ResourceSearch: ({ onPick }) =>
    h(
      "button",
      {
        type: "button",
        "data-testid": "mock-pick-doc",
        onClick: () => onPick({ id: "doc-1", name: "Rapport.pdf" }),
      },
      "Pick",
    ),
}));
vi.mock("../src/services/apiClient", () => ({
  apiErrorCode: (error) => (error instanceof Error ? error.message : "request_failed"),
  apiSirenRequest: vi.fn(),
  submitSirenAction: (...args) => submitMock(...args),
}));
vi.mock("../src/services/mailApi", () => ({
  previewMail: (...args) => previewMock(...args),
}));

import { MarkdownEditor } from "../src/components/editor/MarkdownEditor.tsx";
import { errorTranslationKeys } from "../src/components/Ui.tsx";
import { TooltipProvider } from "../src/components/ui/tooltip.tsx";
import { MailEditor } from "../src/features/mail/MailEditor.tsx";
import { MailReader } from "../src/features/mail/MailReader.tsx";
import { MailReview } from "../src/features/mail/MailReview.tsx";

const noop = () => undefined;

beforeAll(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (!window.matchMedia) {
    window.matchMedia = () => ({
      matches: false,
      media: "",
      onchange: null,
      addListener: noop,
      removeListener: noop,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: () => false,
    });
  }
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe = noop;
      unobserve = noop;
      disconnect = noop;
    };
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = noop;
  }
  if (!document.elementFromPoint) {
    document.elementFromPoint = () => null;
  }
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
  }
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      toJSON: () => ({}),
    });
  }
});

function makeDraft(overrides = {}) {
  const data = {
    id: "mail-1",
    revision: 1,
    subject: "Rapport Viaduc",
    bodyMarkdown: "Texte original A",
    recipients: [{ kind: "to", name: "Dest", address: "dest@example.org", contactId: null }],
    attachments: [],
    submissions: [],
    source: { kind: "free" },
    createdBy: "u1",
    updatedBy: "u1",
    createdAt: "2026-12-07T16:00:00Z",
    updatedAt: "2026-12-07T16:00:00Z",
    ...overrides,
  };
  return {
    data,
    representation: {
      class: ["mail-message"],
      properties: data,
      actions: [
        { name: "mail.update", method: "PUT", href: "/api/mail/mail-1" },
        { name: "mail.attach", method: "POST", href: "/api/mail/mail-1/attachments" },
        { name: "mail.upload-attachment", method: "POST", href: "/api/mail/mail-1/attachments/upload" },
        { name: "mail.delete", method: "POST", href: "/api/mail/mail-1/delete" },
      ],
      entities: [],
      links: [],
    },
  };
}

// @verifies-requirement HALL-FR-EML-020
// @verifies-requirement HALL-FR-EML-100
test("MarkdownEditor enriched preserves edited text when readOnly toggles false -> true -> false", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const changes = [];
  let setReadOnlyExternal;
  let setMarkdownExternal;

  function Harness() {
    const [markdown, setMarkdown] = useState("Texte original A");
    const [readOnly, setReadOnly] = useState(false);
    setReadOnlyExternal = setReadOnly;
    setMarkdownExternal = setMarkdown;
    return h(MarkdownEditor, {
      testId: "test-editor",
      variant: "enriched",
      autoFocus: false,
      markdown,
      readOnly,
      onChange: (next) => {
        changes.push(next);
        setMarkdown(next);
      },
    });
  }

  await act(async () => {
    root.render(h(TooltipProvider, null, h(Harness)));
  });
  await act(async () => new Promise((r) => setTimeout(r, 20)));

  // Simulate user editing text to B via ProseMirror / external controlled change
  await act(async () => {
    setMarkdownExternal("Texte modifié B");
  });
  await act(async () => new Promise((r) => setTimeout(r, 20)));

  const areaBefore = host.querySelector('[data-testid="editor-writing-area"]');
  assert.ok(areaBefore.textContent.includes("Texte modifié B"));
  const changesBeforeToggle = changes.length;

  // Toggle readOnly true then false (as MailEditor does during attach / send)
  await act(async () => setReadOnlyExternal(true));
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  await act(async () => setReadOnlyExternal(false));
  await act(async () => new Promise((r) => setTimeout(r, 20)));

  // Must NOT have reverted to "Texte original A" or emitted a stale onChange
  assert.equal(changes.length, changesBeforeToggle);
  const areaAfter = host.querySelector('[data-testid="editor-writing-area"]');
  assert.ok(areaAfter.textContent.includes("Texte modifié B"));
  assert.ok(!areaAfter.textContent.includes("Texte original A"));

  await act(async () => root.unmount());
  host.remove();
});

// @verifies-requirement HALL-FR-EML-020
// @verifies-requirement HALL-FR-EML-100
test("MailEditor saves edited text and preserves it when attaching a Hall document", async () => {
  submitMock.mockReset();
  previewMock.mockReset();
  const calls = [];
  submitMock.mockImplementation(async (_entity, actionName, payload) => {
    calls.push({ actionName, payload });
    if (actionName === "mail.update") {
      return makeDraft({ revision: 2, bodyMarkdown: payload.bodyMarkdown, subject: payload.subject });
    }
    if (actionName === "mail.attach") {
      return makeDraft({
        revision: 3,
        bodyMarkdown: calls.find((c) => c.actionName === "mail.update")?.payload.bodyMarkdown ?? "Texte original A",
        attachments: [
          {
            id: "att-1",
            fileName: "Rapport.pdf",
            binaryObjectId: "bin-1",
            mediaType: "application/pdf",
            byteSize: 12000,
            resourceId: "doc-1",
          },
        ],
      });
    }
    return makeDraft({ revision: 2 });
  });

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);

  await act(async () => {
    root.render(
      h(
        TooltipProvider,
        null,
        h(MailEditor, {
          initial: makeDraft(),
          groups: [],
          contacts: [],
          onChanged: noop,
          onDeleted: noop,
          onSent: noop,
          onManageGroups: noop,
        }),
      ),
    );
  });
  await act(async () => new Promise((r) => setTimeout(r, 30)));

  // Edit the text inside the TipTap enriched editor writing area
  const area = host.querySelector('[data-testid="editor-writing-area"]');
  assert.ok(area);
  assert.ok(area.textContent.includes("Texte original A"));
  await act(async () => {
    const p = area.querySelector("p");
    p.textContent = "Texte modifié par Alexandre";
    area.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  // Wait briefly (well under the 800ms autosave debounce) so afterSave -> flush() handles the unsaved edit
  await act(async () => new Promise((r) => setTimeout(r, 50)));

  // Click "Document de Hall" -> pick mocked document (exercises flush() + mail.attach + readOnly toggle)
  await act(async () => {
    host.querySelector('[data-testid="mail-attach-document"]').click();
  });
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  const pickDoc = document.querySelector('[data-testid="mock-pick-doc"]');
  assert.ok(pickDoc, "document picker modal opened");
  await act(async () => {
    pickDoc.click();
  });
  await act(async () => new Promise((r) => setTimeout(r, 900)));

  const updateCall = calls.find((c) => c.actionName === "mail.update");
  assert.ok(updateCall, "flush saved edited draft before attaching");
  assert.ok(updateCall.payload.bodyMarkdown.includes("Texte modifié par Alexandre"));
  const attachCall = calls.find((c) => c.actionName === "mail.attach");
  assert.ok(attachCall, "mail.attach executed after flush");
  assert.equal(attachCall.payload.resourceId, "doc-1");
  assert.equal(attachCall.payload.expectedRevision, 2);
  assert.ok(host.querySelector('[data-testid="mail-attachment-att-1"]'), "attached file is rendered");

  // Now also open preview (triggers busy -> readOnly=true -> readOnly=false again)
  previewMock.mockResolvedValue({
    data: {
      messageId: "mail-1",
      revision: 3,
      senderAddress: "mairie@foncine-le-bas.fr",
      replyToAddress: null,
      subject: "Rapport Viaduc",
      html: "<p>Texte modifié par Alexandre</p>",
      text: "Texte modifié par Alexandre",
      recipients: [{ kind: "to", name: "Dest", address: "dest@example.org", contactId: null }],
      attachments: [],
      issues: [],
      fingerprint: "fp-1",
    },
    representation: { class: ["mail-preview"], properties: {}, actions: [], entities: [] },
  });

  await act(async () => {
    host.querySelector('[data-testid="mail-send"]').click();
  });
  await act(async () => new Promise((r) => setTimeout(r, 900)));

  // Must NOT have triggered any mail.update reverting to "Texte original A"
  const updates = calls.filter((c) => c.actionName === "mail.update");
  for (const call of updates) {
    assert.ok(
      !call.payload.bodyMarkdown.includes("Texte original A"),
      `must never revert to old text, got: ${call.payload.bodyMarkdown}`,
    );
  }
  const areaAfter = host.querySelector('[data-testid="editor-writing-area"]');
  assert.ok(areaAfter.textContent.includes("Texte modifié par Alexandre"));

  await act(async () => root.unmount());
  host.remove();
});

// @verifies-requirement HALL-FR-EML-060
test("MailReader shows the uncertain submission alert at the top and mail HTTP error codes have translations", async () => {
  for (const code of [
    "mail_draft_changed",
    "mail_review_changed",
    "mail_submission_blocks_changes",
    "mail_attachments_too_large",
  ]) {
    const key = errorTranslationKeys[code];
    assert.ok(key, `${code} is registered in errorTranslationKeys`);
    assert.ok(fr[key], `${code} has a French message`);
    assert.ok(en[key], `${code} has an English message`);
  }

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const opened = makeDraft({
    revision: 4,
    submissions: [
      {
        id: "sub-unknown",
        requestKey: "req-2",
        status: "unknown",
        errorCode: "outlook_worker_interrupted",
        startedAt: "2026-12-07T17:10:00Z",
        finishedAt: "2026-12-07T17:10:30Z",
        verification: null,
      },
    ],
  });

  await act(async () => {
    root.render(
      h(
        TooltipProvider,
        null,
        h(MailReader, {
          opened,
          groups: [],
          contacts: [],
          onAdopt: noop,
          onCopied: noop,
        }),
      ),
    );
  });
  await act(async () => new Promise((r) => setTimeout(r, 20)));

  const topAlert = host.querySelector('[data-testid="mail-latest-failure"]');
  assert.ok(topAlert, "top alert is rendered for uncertain submission in MailReader");
  assert.ok(topAlert.textContent.includes(fr["users.accountMailCause.outlookInterrupted"]));
  assert.ok(topAlert.textContent.includes(fr["mail.unknownHelp"]));

  await act(async () => root.unmount());
  host.remove();
});

// @verifies-requirement HALL-FR-EML-020
// @verifies-requirement HALL-FR-EML-060
test("MailEditor displays the failure cause immediately when a draft has a failed submission", async () => {
  submitMock.mockReset();
  previewMock.mockReset();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);

  const initial = makeDraft({
    revision: 2,
    submissions: [
      {
        id: "sub-1",
        requestKey: "req-1",
        status: "failed",
        errorCode: "outlook_interactive_session_unavailable",
        startedAt: "2026-12-07T17:00:00Z",
        finishedAt: "2026-12-07T17:00:05Z",
        verification: null,
      },
    ],
  });

  await act(async () => {
    root.render(
      h(
        TooltipProvider,
        null,
        h(MailEditor, {
          initial,
          groups: [],
          contacts: [],
          onChanged: noop,
          onDeleted: noop,
          onSent: noop,
          onManageGroups: noop,
        }),
      ),
    );
  });
  await act(async () => new Promise((r) => setTimeout(r, 20)));

  const alert = host.querySelector('[data-testid="mail-latest-failure"]');
  assert.ok(alert, "top failure alert is visible in MailEditor");
  assert.ok(alert.textContent.includes(fr["users.accountMailCause.outlookInteractiveSessionUnavailable"]));
  assert.ok(alert.textContent.includes(fr["mail.failedHelp"]));
  assert.ok(host.querySelector('[data-testid="mail-submission-sub-1"]'), "submission history is visible");

  await act(async () => root.unmount());
  host.remove();
});

// @verifies-requirement HALL-FR-EML-020
test("MailReview hides empty Cc and Bcc lines and shows attachments with size", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);

  const review = {
    data: {
      messageId: "mail-1",
      revision: 3,
      senderAddress: "mairie@foncine-le-bas.fr",
      replyToAddress: null,
      subject: "Rapport Viaduc",
      html: "<p>Bonjour</p>",
      text: "Bonjour",
      recipients: [{ kind: "to", name: "Jean Dupont", address: "jean@example.org", contactId: null }],
      attachments: [
        {
          id: "att-1",
          fileName: "viaduc.pdf",
          binaryObjectId: "bin-1",
          mediaType: "application/pdf",
          byteSize: 204800,
          resourceId: null,
        },
      ],
      issues: [],
      fingerprint: "abc",
    },
    representation: {
      class: ["mail-preview"],
      properties: {},
      actions: [{ name: "mail.send", method: "POST", href: "/api/mail/mail-1/send" }],
      entities: [
        {
          properties: { id: "att-1" },
          links: [{ rel: ["content"], href: "/api/mail/mail-1/attachments/att-1/content" }],
        },
      ],
    },
  };

  await act(async () => {
    root.render(h(MailReview, { review, onClose: noop, onSent: noop }));
  });
  await act(async () => new Promise((r) => setTimeout(r, 20)));

  const dialog = document.querySelector('[data-testid="mail-review-dialog"]');
  assert.ok(dialog);
  const dts = [...dialog.querySelectorAll(".mail-review-meta dt")].map((el) => el.textContent);
  assert.deepEqual(dts, ["De", "À"]);
  assert.ok(dialog.textContent.includes("Jean Dupont <jean@example.org>"));
  assert.ok(dialog.querySelector('[data-testid="mail-review-attachment-att-1"]'));
  assert.ok(dialog.textContent.includes("200 Ko"));

  await act(async () => root.unmount());
  host.remove();
});
