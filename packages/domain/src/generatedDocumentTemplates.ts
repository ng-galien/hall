import { jinjaBody } from "./jinjaDocumentTemplates.js";
import type { ContentTemplate } from "./model.js";

export const generatedDocumentTypes = [
  "document-print",
  "meeting-dossier-cover",
  "meeting-dossier-point",
  "event-invitation",
] as const;
export type GeneratedDocumentType = (typeof generatedDocumentTypes)[number];

type DefaultTemplate = Omit<ContentTemplate, "id" | "createdAt" | "updatedAt">;

const families: ReadonlyArray<Pick<DefaultTemplate, "documentType" | "name" | "kind">> = [
  { documentType: "meeting-notice", name: "Convocation au conseil municipal", kind: "pdf" },
  { documentType: "meeting-notice-message", name: "Message de convocation", kind: "message" },
  { documentType: "minutes", name: "Procès-verbal du conseil", kind: "pdf" },
  { documentType: "council-decision", name: "Délibération du conseil municipal", kind: "pdf" },
  { documentType: "deliberation-list", name: "Liste des délibérations examinées", kind: "pdf" },
  { documentType: "attendance-sheet", name: "Feuille d’émargement", kind: "pdf" },
  { documentType: "proxy-form", name: "Pouvoir", kind: "pdf" },
  { documentType: "document-print", name: "Impression de document", kind: "pdf" },
  { documentType: "meeting-dossier-cover", name: "Dossier de séance - couverture", kind: "pdf" },
  { documentType: "meeting-dossier-point", name: "Dossier de séance - point", kind: "pdf" },
  { documentType: "event-invitation", name: "Invitation et annulation d’événement", kind: "message" },
];

const pdfStylesheet =
  "h1, h2, h3, h4 { break-after: avoid; } p:has(+ blockquote) { break-after: avoid; } p, li { orphans: 3; widows: 3; } table { break-inside: avoid; }";

/**
 * Administrative signature block (`.hall-signatures`, written in the body): no border nor grid,
 * a single signatory in the right half of the page, two signatories side by side, at least 25 mm
 * left blank under each name for the handwritten signature, never split across two pages.
 */
const signatureStylesheet =
  " .hall-signatures { margin-top: 2rem; break-inside: avoid; page-break-inside: avoid; break-before: avoid; } .hall-document-body > :has(+ .hall-signatures) { break-after: avoid; } .hall-signatures p { margin: 0; } .hall-signatures > p { margin: 0 0 1rem 50%; } .hall-signatures:has(.hall-signature + .hall-signature) > p { margin-left: 0; } .hall-signatories { display: flex; justify-content: flex-end; } .hall-signature { box-sizing: border-box; width: 50%; padding-bottom: 25mm; } .hall-signature + .hall-signature { padding-left: 1rem; } .hall-signature p + p { margin-top: 0.25rem; } .hall-signatures-handwritten > p { margin: 1.5rem 0 2rem 0; line-height: 2; } .hall-fill { display: inline-block; border-bottom: 1px dotted #000; height: 1em; vertical-align: baseline; } .hall-fill-place { width: 60mm; } .hall-fill-date { width: 45mm; } .hall-fill-holder { width: 75mm; }";

const signedDocumentTypes: readonly string[] = [
  "meeting-notice",
  "minutes",
  "council-decision",
  "deliberation-list",
  "proxy-form",
];

/** One row per member with room for a signature; the signature column is the widest. */
const attendanceSheetStylesheet =
  " .hall-document-body table { width: 100%; table-layout: fixed; border-collapse: collapse; break-inside: auto; } .hall-document-body th, .hall-document-body td { border: 1px solid #000; padding: 1.5mm 2mm; font-size: 10pt; text-align: left; vertical-align: middle; overflow-wrap: break-word; } .hall-document-body td { height: 12mm; } .hall-document-body tr { break-inside: avoid; } .hall-document-body th:nth-child(1) { width: 45%; } .hall-document-body th:nth-child(2) { width: 55%; }";

/**
 * Minutes: the name of the municipality heads the first page (`.hall-commune`, written in the body), the
 * "Fait à …, le …" line leaves room enough to write the place and the date by hand, the text is set
 * compact, each point (`.hall-point`) is kept on one page, and the last point stays with the signatures
 * in the closing block (`.hall-closing`), which is never split across two pages.
 */
const minutesStylesheet =
  " .hall-commune { font-size: 16pt; font-weight: bold; text-align: center; margin-bottom: 0; } .hall-commune p { margin: 0; } .hall-signatures { margin-top: 8mm; } .hall-signatures-handwritten > p { margin: 3mm 0 5mm 0; line-height: 2.6; } .hall-fill-place { width: 70mm; } .hall-fill-date { width: 60mm; } @page { margin: 15mm 17mm 17mm 17mm; } :root { font-size: 10.5pt; line-height: 1.35; } h1 { font-size: 13.5pt; text-align: center; margin: 0 0 5mm 0; } h2 { font-size: 11.5pt; margin: 6mm 0 2.5mm 0; padding-bottom: 0.8mm; border-bottom: 0.5pt solid #000; } h3 { font-size: 10.5pt; margin: 4.5mm 0 1.2mm 0; } p { margin: 0 0 1.6mm 0; } .hall-point { break-inside: avoid; } blockquote { margin: 1.2mm 0 0 0; padding-inline-start: 2mm; border-inline-start: 1.5pt solid #73777f; } blockquote p { margin: 0; } .hall-closing { break-inside: avoid; }";

/**
 * Council decision extract: compact administrative header and spacing so the decision body starts
 * continuously on page 1 instead of breaking after one line.
 */
const councilDecisionStylesheet =
  " .hall-document-body h1 { font-size: 13pt; margin: 0 0 0.2rem 0; line-height: 1.25; } .hall-document-body h1 + h1 { font-size: 12pt; margin-bottom: 0.35rem; } .hall-document-body h2 { font-size: 11pt; margin: 0.55rem 0 0.3rem 0; line-height: 1.3; } .hall-document-body p { margin: 0.3rem 0; line-height: 1.38; } .hall-document-body ul, .hall-document-body ol { margin: 0.3rem 0; padding-left: 1.3rem; } .hall-document-body li { margin: 0.12rem 0; } .hall-document-body table { width: auto; min-width: 55%; margin: 0.35rem 0; font-size: 9.5pt; } .hall-document-body th, .hall-document-body td { padding: 0.18rem 0.5rem; } .hall-signatures { margin-top: 1.25rem; }";

const familyStylesheet = (documentType: string): string =>
  pdfStylesheet +
  (signedDocumentTypes.includes(documentType) ? signatureStylesheet : "") +
  (documentType === "attendance-sheet" ? attendanceSheetStylesheet : "") +
  (documentType === "minutes" ? minutesStylesheet : "") +
  (documentType === "council-decision" ? councilDecisionStylesheet : "");

// @implements-requirement HALL-FR-MIN-290
/** The minutes carry no page header; their footer names the municipality, the document, the meeting and the page. */
const familyHeader = (documentType: string): string =>
  documentType === "proxy-form" || documentType === "minutes" ? "" : "{{ hall.name | text }}";
const familyFooter = (documentType: string): string =>
  documentType === "minutes"
    ? "{{ hall.name | text }} · Procès-verbal du conseil · Séance du {{ minutes.meeting.startedAt | date }} · Page :page-number / :page-count"
    : "Page :page-number / :page-count";

/** The same readable defaults are used by creation, demonstration seed and the explicit instance replacement. */
export const defaultDocumentTemplates: ReadonlyArray<DefaultTemplate> = families.map((family) => ({
  ...family,
  bodyMarkdown: jinjaBody(family.documentType),
  subject:
    family.kind === "pdf"
      ? null
      : family.documentType === "event-invitation"
        ? "{{ generated.subject | text }}"
        : "Convocation au conseil municipal du {{ notice.meeting.scheduledAt | date }}",
  stylesheet: family.kind === "pdf" ? familyStylesheet(family.documentType) : "",
  headerHtml: family.kind === "pdf" ? familyHeader(family.documentType) : "",
  footerHtml: family.kind === "pdf" ? familyFooter(family.documentType) : "",
}));

/** The four generated-content families also exist when the application schema is initialized. */
export const generatedDocumentTemplates = defaultDocumentTemplates.filter((template) =>
  (generatedDocumentTypes as readonly string[]).includes(template.documentType),
);
