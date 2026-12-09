import { describe, expect, it } from "vitest";
import {
  defaultDocumentTemplates,
  generatedDocumentTemplates,
  generatedDocumentTypes,
} from "../src/generatedDocumentTemplates.js";
import { jinjaBody } from "../src/jinjaDocumentTemplates.js";

const families = [
  ["meeting-notice", "pdf", "Convocation au conseil municipal"],
  ["meeting-notice-message", "message", "Le PDF de la convocation est joint"],
  ["minutes", "pdf", "Procès-verbal du conseil"],
  ["council-decision", "pdf", "Extrait du registre des délibérations"],
  ["deliberation-list", "pdf", "Liste des délibérations examinées"],
  ["attendance-sheet", "pdf", "Feuille d’émargement"],
  ["proxy-form", "pdf", "donne pouvoir à"],
  ["document-print", "pdf", "{{ generated.bodyMarkdown | markdown }}"],
  ["meeting-dossier-cover", "pdf", "Dossier de séance"],
  ["meeting-dossier-point", "pdf", "{{ dossier.point.title | text }}"],
  ["event-invitation", "message", "{{ event.name | text }}"],
] as const;

// @verifies-requirement HALL-FR-CFG-020
// @verifies-requirement HALL-FR-MIN-290
describe("canonical document template catalogue", () => {
  it("offers exactly the eleven distinct editable document families", () => {
    expect(defaultDocumentTemplates.map((template) => template.documentType)).toEqual(families.map(([type]) => type));
    expect(new Set(defaultDocumentTemplates.map((template) => template.name)).size).toBe(11);
  });

  it.each(families)("publishes a readable %s source with its %s presentation", (type, kind, content) => {
    const template = defaultDocumentTemplates.find((entry) => entry.documentType === type)!;
    expect(template.kind).toBe(kind);
    expect(template.name.length).toBeGreaterThan(0);
    expect(template.bodyMarkdown).toContain(content);
    expect(jinjaBody(type)).toContain(content);
    expect(template.bodyMarkdown).toMatch(/^\{# hall:jinja #\}\n/);
    expect(template.bodyMarkdown).not.toMatch(/::(?:meeting-notice|minutes|council-decision)|:field\{/);
    if (kind === "pdf") {
      expect(template.subject).toBeNull();
      expect(template.stylesheet).toContain("break-after: avoid");
      if (type === "proxy-form") {
        expect(template.headerHtml).toBe("");
        expect(template.bodyMarkdown).toMatch(/^Commune .*\{\{ commune \| text \}\}/m);
      } else if (type === "minutes") {
        expect(template.headerHtml).toBe("");
      } else {
        expect(template.headerHtml).toContain("{{ hall.name | text }}");
      }
      expect(template.footerHtml).toContain(":page-number / :page-count");
    } else {
      expect(template.stylesheet).toBe("");
      expect(template.headerHtml).toBe("");
      expect(template.footerHtml).toBe("");
      expect(template.subject).toContain(
        type === "event-invitation" ? "generated.subject" : "notice.meeting.scheduledAt",
      );
    }
  });

  it("gives the minutes the municipality at the head of the first page and a footer without page header", () => {
    const minutes = defaultDocumentTemplates.find((entry) => entry.documentType === "minutes")!;
    expect(minutes.bodyMarkdown).toMatch(
      /^\{# hall:jinja #\}\n<div class="hall-commune">\n\n\{\{ hall\.name \| text \}\}\n\n<\/div>\n\n# Procès-verbal du conseil/,
    );
    expect(minutes.bodyMarkdown).not.toContain("Sujet présenté");
    expect(minutes.bodyMarkdown).not.toContain("Discussion");
    expect(minutes.bodyMarkdown).toContain('<div class="hall-point">');
    expect(minutes.bodyMarkdown).toContain('<div class="hall-closing">');
    expect(minutes.headerHtml).toBe("");
    expect(minutes.footerHtml).toBe(
      "{{ hall.name | text }} · Procès-verbal du conseil · Séance du {{ minutes.meeting.startedAt | date }} · Page :page-number / :page-count",
    );
    expect(minutes.stylesheet).toContain(".hall-commune { font-size: 16pt; font-weight: bold; text-align: center;");
    expect(minutes.stylesheet).toContain(".hall-signatures-handwritten > p { margin: 3mm 0 5mm 0; line-height: 2.6; }");
    expect(minutes.stylesheet).toContain(".hall-point { break-inside: avoid; }");
    expect(minutes.stylesheet).toContain(".hall-closing { break-inside: avoid; }");
    expect(minutes.stylesheet).toContain(".hall-fill-place { width: 70mm; } .hall-fill-date { width: 60mm; }");
    const proxy = defaultDocumentTemplates.find((entry) => entry.documentType === "proxy-form")!;
    expect(proxy.stylesheet).not.toContain("hall-commune");
    expect(proxy.stylesheet).not.toContain("width: 70mm");
    expect(proxy.stylesheet).not.toContain("hall-closing");
  });

  it("gives the meeting dossier point no business report block", () => {
    expect(jinjaBody("meeting-dossier-point")).not.toContain("dossier.point.report");
    expect(jinjaBody("meeting-dossier-point")).not.toContain("Rapport");
  });

  it("initializes the four generated families with the same full canonical presentation", () => {
    const types = ["document-print", "meeting-dossier-cover", "meeting-dossier-point", "event-invitation"];
    expect(generatedDocumentTypes).toEqual(types);
    expect(generatedDocumentTemplates.map((template) => template.documentType)).toEqual(types);
    for (const template of generatedDocumentTemplates)
      expect(template).toEqual(defaultDocumentTemplates.find((entry) => entry.documentType === template.documentType));
  });
});
