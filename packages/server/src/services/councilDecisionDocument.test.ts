import type { CouncilDecisionDetail, CouncilDecisionFacts } from "@hall/contracts";
import { defaultDocumentTemplates } from "@hall/domain";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import {
  renderCouncilDecisionContent,
  renderCouncilDecisionFacts,
  renderCouncilDecisionResult,
} from "./councilDecisionDocument.js";
import { createDocumentRenderer } from "./documentRenderer.js";
import { createTemplateRenderingService } from "./templateRendering.js";

const noDirectory = { listCouncilMembers: async () => [], openCouncilMember: async () => null };

const member = { id: "member", name: "Marie <Martin>" };
const facts: CouncilDecisionFacts = {
  noticeDate: null,
  hall: { name: "Alésia", timeZone: "Europe/Paris" },
  opening: null,
  proposal: { id: "proposal", title: "Objet", submittedText: "Texte voté" },
  agendaItemId: "item",
  agendaNumber: 7,
  decisionNumber: 2,
  confirmedAt: "2026-06-26T19:00:00Z",
  meeting: {
    id: "meeting",
    number: 2,
    scheduledAt: null,
    startedAt: "2026-06-26T17:00:00Z",
    location: null,
    chair: member,
    chairRole: null,
    secretary: null,
  },
  attendance: [{ member, status: "present", proxyHolder: null }],
  quorum: { memberCount: 11, denominator: 11, requiredPresent: 6, presentCount: 9, regime: "ordinary", verdict: "met" },
  recusals: [],
  ballot: {
    id: "ballot",
    mode: "public",
    result: "approve",
    votes: [{ member, choice: "approve" }],
    nonParticipations: [],
  },
};

describe("council decision documentary facts", () => {
  it("presents confirmed facts with French dates and escaped names", () => {
    const html = renderCouncilDecisionFacts(facts);
    expect(html).toContain("26 juin 2026");
    expect(html).not.toContain("Ordre de la délibération dans la séance");
    expect(html).toContain("19 heures 00");
    expect(html).toContain("L’an deux mille vingt-six");
    expect(html).toContain("Extrait du registre des délibérations du conseil municipal");
    expect(html).not.toContain("légalement convoqué");
    expect(html).not.toContain("nombre prescrit par la loi");
    expect(html).toContain("Marie &lt;Martin&gt;");
    expect(html).not.toContain("Pour : 1");
    expect(renderCouncilDecisionResult(facts)).toContain("Pour : 1");
    expect(html).not.toContain("Texte voté");
    expect(html).not.toContain("signé");
    expect(html).not.toContain("Date de convocation");
    expect(html).not.toContain("Non renseignée");
    const dated = renderCouncilDecisionFacts({ ...facts, noticeDate: "2026-06-19" }, "2026-06-27");
    expect(dated).toContain("Date de convocation");
    expect(dated).toContain("19/06/2026");
    expect(dated).toContain("Date d’affichage");
    expect(dated).toContain("27/06/2026");
  });
  it("keeps opening attendance separate from voting and never substitutes a mayor", () => {
    const html = renderCouncilDecisionFacts({
      ...facts,
      opening: {
        attendance: [{ member: { id: "opening", name: "Présente au début" }, status: "present", proxyHolder: null }],
        quorum: { ...facts.quorum, verdict: "notMet" },
      },
    });
    expect(html).toContain("Présente au début");
    expect(html).toContain("Le quorum n’était pas atteint à l’ouverture");
    expect(html).not.toContain("Le quorum a été constaté");
    expect(html).toContain("Présents au scrutin");
    expect(html).toContain("Mouvements avant ce scrutin");
    expect(html).toContain("Marie &lt;Martin&gt; (présent(e))");
    const signatures = renderCouncilDecisionResult(facts);
    expect(signatures).toContain("Le maire");
    expect(signatures).not.toContain("Marie &lt;Martin&gt;");
    expect(signatures).not.toContain("Pour extrait conforme");
  });
  it("makes unavailable historical context explicit without a freeze blocker", () => {
    const html = renderCouncilDecisionFacts({
      ...facts,
      hall: null,
      meeting: { ...facts.meeting, startedAt: "1999-06-26T17:00:00Z" },
    });
    expect(html).toContain("mille neuf cent quatre-vingt-dix-neuf");
    expect(html).toContain("17 heures 00 UTC");
    expect(html).toContain("Commune non renseignée");
  });
  it("names the chair role, the second-convocation opening and the recused members", () => {
    const opening = { attendance: facts.attendance, quorum: { ...facts.quorum, verdict: "exempt" as const } };
    const recusal = {
      id: "recusal",
      member: { id: "recused", name: "Paul <Déporté>" },
      declaredAt: "2026-06-26T17:05:00Z",
      legalBasis: "personalInterest" as const,
    };
    const rendered = (chairRole: "mayor" | "deputyMayor" | "councillor") =>
      renderCouncilDecisionFacts({ ...facts, opening, recusals: [recusal], meeting: { ...facts.meeting, chairRole } });
    expect(rendered("mayor")).toContain("Marie &lt;Martin&gt;, maire");
    expect(rendered("deputyMayor")).toContain("Marie &lt;Martin&gt;, adjoint au maire");
    const html = rendered("councillor");
    expect(html).toContain("Marie &lt;Martin&gt;, membre du conseil municipal");
    expect(html).toContain("L’ouverture relève du régime de seconde convocation.");
    expect(html).toContain("<strong>Déports pour cette délibération :</strong> Paul &lt;Déporté&gt;");
  });
  it("uses only aggregate choices for the secret ballot", () => {
    const html = renderCouncilDecisionResult({
      ...facts,
      ballot: {
        id: "secret",
        mode: "secret",
        result: "reject",
        totals: { approve: 2, reject: 5, abstain: 1, blank: 1, invalid: 1, nonParticipation: 1 },
      },
    });
    expect(html).toContain("Rejetée");
    expect(html).toContain("Contre : 5");
    expect(html).toContain("Blancs : 1");
    expect(html).not.toContain("Marie &lt;Martin&gt; :");
  });
  it("renders the separate documentary writing without altering or repeating the submitted text", () => {
    const html = renderCouncilDecisionContent({
      id: "decision",
      councilMeetingId: "meeting",
      proposalId: "proposal",
      ballotId: "ballot",
      title: "Objet <test>",
      number: "2026-06-04",
      documentDate: "2026-09-07",
      state: "draft",
      version: 1,
      createdAt: facts.confirmedAt,
      updatedAt: facts.confirmedAt,
      frozenAt: null,
      documentId: null,
      content: "Rédaction **fidèle**. <script>alert(1)</script>",
      facts,
    });
    expect(html).toContain("Objet &lt;test&gt;");
    expect(html).toContain("<strong>fidèle</strong>");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("Texte voté");
    expect(html).toContain("Délibération n° 2026-06-04");
    expect(html).not.toContain("Pour :");
  });
});

// @verifies-requirement HALL-FR-CFG-020
it("uses configured identity only when decision facts have no municipality and never rewrites those facts", async () => {
  const renderer = createTemplateRenderingService({
    hallSettingsRepository: { get: async () => ({ name: "Current municipality", timeZone: "Europe/Paris" }) },
    directoryClient: noDirectory,
  } as unknown as Parameters<typeof createTemplateRenderingService>[0]);
  const template = {
    bodyMarkdown: "# Commune de {{ decision.facts.hall.name | text }}",
    subject: null,
    stylesheet: "",
    headerHtml: "",
    footerHtml: "",
  };
  const historicalFacts = { ...facts, hall: null };
  const decision = { facts: historicalFacts, documentDate: null } as unknown as CouncilDecisionDetail;
  const missing = await renderer.preview(template, {}, undefined, decision);
  expect(missing.html).toContain("<h1>Commune de Current municipality</h1>");
  expect(missing.html).not.toContain("Commune non renseignée");
  expect(historicalFacts.hall).toBeNull();
  const preserved = await renderer.preview(template, {}, undefined, { ...decision, facts });
  expect(preserved.html).toContain("<h1>Commune de Alésia</h1>");
  expect(preserved.html).not.toContain("Current municipality");
});

async function pdfText(bytes: Uint8Array): Promise<string> {
  const loading = getDocument({ data: bytes, useSystemFonts: true });
  try {
    const pdf = await loading.promise;
    const pages: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const content = await (await pdf.getPage(number)).getTextContent();
      pages.push(content.items.map((item) => ("str" in item ? item.str + (item.hasEOL ? " " : "") : "")).join(""));
    }
    return pages.join(" ").replace(/\s+/g, " ").trim();
  } finally {
    await loading.destroy();
  }
}

// @verifies-requirement HALL-FR-DEC-080
it("signs the default decision PDF by the meeting secretary and the mayor who chaired", async () => {
  const renderer = createTemplateRenderingService({
    hallSettingsRepository: { get: async () => ({ name: "Alésia", timeZone: "Europe/Paris" }) },
    directoryClient: noDirectory,
  } as unknown as Parameters<typeof createTemplateRenderingService>[0]);
  const template = defaultDocumentTemplates.find((entry) => entry.documentType === "council-decision")!;
  const decision = (meeting: Partial<CouncilDecisionFacts["meeting"]>) =>
    ({
      title: "Objet",
      number: null,
      content: "Texte rédigé.",
      documentDate: null,
      facts: { ...facts, meeting: { ...facts.meeting, ...meeting } },
    }) as unknown as CouncilDecisionDetail;
  const signed = await renderer.preview(
    template,
    {},
    undefined,
    decision({ chairRole: "mayor", secretary: { id: "secretary", name: "Jean Dupont" } }),
  );
  expect(signed.diagnostics).toEqual([]);
  const bytes = await createDocumentRenderer().pdf({
    html: signed.printHtml,
    headerHtml: signed.headerHtml,
    footerHtml: signed.footerHtml,
  });
  expect(await pdfText(new Uint8Array(bytes))).toContain("Le secrétaire de séance Jean Dupont Le maire Marie <Martin>");
  expect(await pdfText(new Uint8Array(bytes))).not.toContain("Non renseignée");
  const deputy = await renderer.preview(template, {}, undefined, decision({ chairRole: "deputyMayor" }));
  expect(deputy.resolvedMarkdown).toContain("Le maire\n\n\n\n</div>");
  expect(deputy.resolvedMarkdown).not.toContain("Signature :");
}, 30_000);

it("renders a full council decision continuously on page 1 without breaking after one line or printing missing notice dates", async () => {
  const renderer = createTemplateRenderingService({
    hallSettingsRepository: { get: async () => ({ name: "Foncine-le-Bas", timeZone: "Europe/Paris" }) },
    directoryClient: noDirectory,
  } as unknown as Parameters<typeof createTemplateRenderingService>[0]);
  const template = defaultDocumentTemplates.find((entry) => entry.documentType === "council-decision")!;
  const members = Array.from({ length: 11 }, (_, i) => ({ id: `m${i}`, name: `Conseiller Nom${i + 1}` }));
  const fullFacts: CouncilDecisionFacts = {
    ...facts,
    noticeDate: null,
    hall: { name: "Foncine-le-Bas", timeZone: "Europe/Paris" },
    opening: {
      attendance: members.map((m, i) => ({
        member: m,
        status: i < 8 ? "present" : i === 8 ? "represented" : i === 9 ? "excused" : "absent",
        proxyHolder: i === 8 ? members[0]! : null,
      })),
      quorum: {
        memberCount: 11,
        denominator: 11,
        requiredPresent: 6,
        presentCount: 8,
        regime: "ordinary",
        verdict: "met",
      },
    },
    meeting: {
      ...facts.meeting,
      location: "Salle du chalet",
      chair: members[0]!,
      chairRole: "mayor",
      secretary: members[1]!,
    },
    attendance: members.map((m, i) => ({
      member: m,
      status: i < 8 ? "present" : i === 8 ? "represented" : i === 9 ? "excused" : "absent",
      proxyHolder: i === 8 ? members[0]! : null,
    })),
    ballot: {
      id: "b1",
      mode: "public",
      result: "approve",
      votes: members.slice(0, 9).map((m) => ({ member: m, choice: "approve" })),
      nonParticipations: [],
    },
  };
  const rendered = await renderer.preview(template, {}, undefined, {
    title: "Adoption du tarif de l’eau potable pour 2026",
    number: "2026-09-01",
    documentDate: "2026-12-05",
    content: [
      "Vu le code général des collectivités territoriales ;",
      "Considérant que le service d’eau potable doit équilibrer son budget en recettes et en dépenses ;",
      "Considérant la présentation faite par le maire ;",
      "Le conseil municipal, après en avoir délibéré, décide :",
      "- de fixer la part fixe annuelle à 65 € ;\n- de fixer le prix du mètre cube à 1,85 € ;\n- d’autoriser le maire à signer tout document relatif à la présente délibération.",
    ].join("\n\n"),
    facts: fullFacts,
  } as unknown as CouncilDecisionDetail);
  expect(rendered.diagnostics).toEqual([]);
  const bytes = await createDocumentRenderer().pdf({
    html: rendered.printHtml,
    headerHtml: rendered.headerHtml,
    footerHtml: rendered.footerHtml,
  });
  const loading = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  try {
    const pdf = await loading.promise;
    const page1 = (await (await pdf.getPage(1)).getTextContent()).items
      .map((item) => ("str" in item ? item.str + (item.hasEOL ? " " : "") : ""))
      .join("")
      .replace(/\s+/g, " ");
    expect(page1).not.toContain("Non renseignée");
    expect(page1).not.toContain("Date de convocation");
    expect(page1).toContain("Date d’affichage");
    expect(page1).toContain("Vu le code général des collectivités territoriales");
    expect(page1).toContain("Le conseil municipal, après en avoir délibéré, décide");
    expect(page1).toContain("fixer la part fixe annuelle");
    expect(pdf.numPages).toBe(1);
  } finally {
    await loading.destroy();
  }
}, 30_000);
