import type { AgendaItem } from "@hall/api-contract";
import type { MeetingNoticeMeetingFacts } from "@hall/contracts";
import { jinjaBody } from "@hall/domain";
import { renderJinja } from "@hall/templating/jinja";
import { describe, expect, it } from "vitest";
import { dossierTemplateData, pointMarkdown } from "../src/services/meetingDossierService.js";

const businessId = "00000000-0000-4000-8000-0000000000b1";
const proposalId = "00000000-0000-4000-8000-0000000000a1";
const questionId = "00000000-0000-4000-8000-0000000000a2";

const facts: MeetingNoticeMeetingFacts = {
  id: "00000000-0000-4000-8000-000000000001",
  number: 9,
  scheduledAt: "2026-12-04T18:00:00Z",
  location: "Mairie",
  agendaFrozenAt: "2026-11-27T10:00:00Z",
  agenda: [
    { id: proposalId, position: 1, agendaNumber: 1, title: "Admission en non-valeur", kind: "councilDecisionProposal" },
    { id: questionId, position: 2, agendaNumber: 2, title: "Bouches à clés", kind: "openQuestion" },
  ],
};

function agendaItem(id: string, subject: AgendaItem["subject"], position: number): AgendaItem {
  return {
    id,
    title: "",
    councilBusinessId: businessId,
    discussionSummary: "",
    canStartDiscussion: false,
    canReviewBallot: false,
    conductBlockers: { startDiscussion: [], reviewBallot: [], adjourn: [], complete: [], updateNotes: [] },
    agendaNumber: position,
    introducedAt: null,
    councilMeetingId: facts.id,
    position,
    subject,
    startedAt: null,
    completedAt: null,
    adjournedAt: null,
  };
}

const proposal = agendaItem(
  proposalId,
  {
    kind: "councilDecisionProposal",
    id: proposalId,
    textResourceId: proposalId,
    content: "Texte du projet de délibération.",
  },
  1,
);
const question = agendaItem(
  questionId,
  { kind: "openQuestion", id: questionId, textResourceId: questionId, content: "Texte de la question ouverte." },
  2,
);

/** Customized dossier point body that prints the business report without testing it first. */
const customizedBody = `{# hall:jinja #}
## Point {{ dossier.point.number }}

{{ dossier.point.report | markdown }}

{{ dossier.point.subjectText | markdown }}`;

const hall = { name: "Commune", postalCode: "", city: "", timeZone: "Europe/Paris" };

// @verifies-requirement HALL-FR-NOT-120
describe("meeting dossier point", () => {
  it("prints under each point the text of its own subject and no business report", () => {
    const first = pointMarkdown(facts.agenda[0]!, proposal, []);
    const second = pointMarkdown(facts.agenda[1]!, question, []);
    expect(first).toContain("### Projet de délibération\n\nTexte du projet de délibération.");
    expect(first).not.toContain("Texte de la question ouverte.");
    expect(second).toContain("### Question\n\nTexte de la question ouverte.");
    expect(second).not.toContain("Texte du projet de délibération.");
    for (const markdown of [first, second]) expect(markdown).not.toContain("Rapport");
  });

  it("gives dossier templates the subject text and never the business report", () => {
    const data = dossierTemplateData(facts, facts.agenda[1], question, []);
    expect(data.dossier).toMatchObject({ point: { subjectText: "Texte de la question ouverte.", report: null } });
    const output = renderJinja(jinjaBody("meeting-dossier-point"), { hall, ...data });
    expect(output).toContain("Texte de la question ouverte.");
    expect(output).not.toContain("Rapport");
  });

  it("renders an installed template that still refers to the business report without printing it", () => {
    expect(jinjaBody("meeting-dossier-point")).toContain("{% if dossier.point.report %}");
    for (const [frozen, item, text] of [
      [facts.agenda[0]!, proposal, "Texte du projet de délibération."],
      [facts.agenda[1]!, question, "Texte de la question ouverte."],
    ] as const) {
      const data = { hall, ...dossierTemplateData(facts, frozen, item, []) };
      for (const body of [jinjaBody("meeting-dossier-point"), customizedBody]) {
        const output = renderJinja(body, data);
        expect(output).toContain(text);
        expect(output).not.toContain("Rapport");
      }
    }
  });
});
