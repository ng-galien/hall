import { generatedDocumentTemplates, jinjaBody, jinjaDocumentBodies } from "@hall/domain";
import { parse, renderHtml } from "@hall/templating";
import { renderJinja, validateJinja } from "@hall/templating/jinja";
import { describe, expect, it, vi } from "vitest";
import { createContentTemplateService } from "../src/services/contentTemplateService.js";

const member = { id: "one", name: "Élue <Une>" };
const meeting = {
  number: 7,
  startedAt: "2026-10-09T18:00:00Z",
  scheduledAt: "2026-10-09T18:00:00Z",
  closedAt: "2026-10-09T20:00:00Z",
  location: "Mairie",
  chair: member,
  secretary: member,
  chairRole: "mayor",
  reconvenedFrom: null,
};
const totals = { approve: 8, reject: 1, abstain: 2, blank: 0, invalid: 0, nonParticipation: 0 };
const quorum = { memberCount: 11, presentCount: 11, denominator: 11, requiredPresent: 6, verdict: "met" };
const point = {
  id: "point",
  number: 1,
  agendaNumber: 1,
  title: "Sujet précis",
  kind: "councilDecisionProposal",
  introducedAt: null,
  adjournedAt: null,
  completedAt: meeting.closedAt,
  subjectText: "Texte du sujet",
  narrative: "Rédaction du conseil",
  closedSession: false,
  quorumObservations: [],
  recusals: [],
  ballot: { mode: "public", result: "approve", completedAt: meeting.closedAt, totals },
};
const context = {
  hall: { name: "Commune", postalCode: "", city: "", timeZone: "Europe/Paris" },
  mayor: { name: "Maire <Un>" },
  meeting,
  notice: { hall: { name: "Commune" }, issuedOn: null, meeting: { ...meeting, agenda: [point] } },
  minutes: {
    meeting,
    attendance: [{ member, status: "present", proxyHolder: null }],
    conduct: {
      quorumObservations: [],
      reconvocations: [],
      auxiliaryAttendances: [],
      officerChanges: [],
      closedSessions: [],
    },
    signatories: {
      chair: { name: "Présidente <Une>", role: "deputyMayor" },
      secretary: { name: "Secrétaire <Un>", role: "councillor" },
    },
    points: [point],
  },
  decision: {
    number: "2026-01",
    documentDate: null,
    title: "Titre décision",
    content: "Décision rédigée",
    totals,
    facts: {
      hall: { name: "Commune" },
      meeting,
      opening: null,
      attendance: [{ member, status: "present", proxyHolder: null }],
      quorum,
      noticeDate: null,
      recusals: [],
      ballot: { mode: "public", result: "approve" },
    },
  },
  deliberations: [{ agendaNumber: 1, title: point.title, outcome: "adopted" }],
  dossier: {
    meeting: { ...meeting, agenda: [point] },
    point: { ...point, report: null, pieces: [{ name: "Pièce A", attached: true }] },
  },
  event: {
    name: "Réunion",
    method: "cancel",
    schedule: { kind: "timed", start: meeting.startedAt, end: meeting.closedAt },
    location: "Mairie",
    content: "Invitation rédigée",
    participants: [],
  },
  generated: { bodyMarkdown: "Document rédigé", subject: "Invitation" },
  attendanceSheet: {
    meeting: { number: 7, startsAt: meeting.startedAt, location: "Mairie" },
    members: [{ name: "Maire <Un>" }, { name: "Adjointe | Deux" }, { name: "Conseiller Trois" }],
  },
  proxy: {
    meeting: { number: 7, startsAt: meeting.startedAt, location: "Mairie" },
    grantor: { id: "m3", name: "Conseiller Trois", role: "councillor" },
    holder: { id: "m2", name: "Adjointe Deux", role: "deputyMayor" },
  },
};

/** Text of the administrative signature block, in reading order, from the rendered HTML. */
function signatureBlock(markdown: string): string {
  const html = renderHtml(parse(markdown));
  const start = html.indexOf('<div class="hall-signatures');
  expect(start, "signature block").toBeGreaterThanOrEqual(0);
  return html
    .slice(start)
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** Text of a rendered Markdown output, without markup, in reading order. */
const plainText = (markdown: string) =>
  renderHtml(parse(markdown))
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

/** The signature block, and the municipality, point and closing blocks of the minutes, are the only HTML written in the default sources. */
const withoutSignatureMarkup = (value: string) =>
  value.replaceAll(
    /<div class="hall-(?:commune|point|closing|signature|signatures|signatories)(?: hall-signatures-handwritten)?">|<\/div>|<span class="hall-fill hall-fill-(?:place|date)"><\/span>/g,
    "",
  );

// @verifies-requirement HALL-FR-DOC-580
// @verifies-requirement HALL-FR-CFG-020
describe("editable Markdown/Jinja default models", () => {
  it.each(Object.keys(jinjaDocumentBodies))("renders the actual default %s with structured data", (type) => {
    const source = jinjaBody(type);
    expect(() => validateJinja(source)).not.toThrow();
    const output = renderJinja(source, context);
    expect(output.trim()).not.toBe("");
    expect(output).not.toContain("[object Object]");
    expect(source).not.toMatch(/::(?:minutes|council-decision|meeting-notice|generated-content)/);
    expect(withoutSignatureMarkup(source)).not.toMatch(/<\/?(?:h[1-6]|p|div|section|table|ul|li)\b/);
    expect(withoutSignatureMarkup(output)).not.toMatch(/<\/?(?:h[1-6]|p|div|section|table|ul|li)\b/);
    if (type === "deliberation-list") {
      const html = renderHtml(parse(output));
      expect(html.match(/<tr>/g)).toHaveLength(2);
      expect(html).toContain("<td>Sujet précis</td>");
    }
    if (type === "minutes") {
      expect(output).not.toContain("Texte du sujet");
      expect(output).not.toContain("Sujet présenté");
      expect(output).not.toContain("Discussion");
      expect(output).toMatch(/### 1\. Sujet précis\n+Rédaction du conseil/);
      expect(output.trimStart()).toMatch(
        /^<div class="hall-commune">\n\nCommune\n\n<\/div>\n\n# Procès-verbal du conseil/,
      );
      expect(output).toContain("Pour : 8");
      expect(output.match(/Élue/g)).toHaveLength(3);
      expect(output).toContain("### 1. Sujet précis");
    }
  });
  // @verifies-requirement HALL-FR-MIN-280
  // @verifies-requirement HALL-FR-MIN-290
  it("closes the default minutes with the secretary on the left and the chair on the right, without a table", () => {
    const output = renderJinja(jinjaBody("minutes"), context);
    expect(signatureBlock(output)).toBe(
      "Fait à , le Le secrétaire de séance Secrétaire &#x3C;Un> membre du conseil municipal Le président de séance Présidente &#x3C;Une> adjoint au maire",
    );
    expect(output).toContain(
      '<div class="hall-signature">\n\nLe président de séance\n\nPrésidente \\<Une\\>\n\nadjoint au maire\n\n</div>',
    );
    expect(output).toContain(
      '<div class="hall-signatures hall-signatures-handwritten">\n\nFait à <span class="hall-fill hall-fill-place"></span>, le <span class="hall-fill hall-fill-date"></span>',
    );
    const html = renderHtml(parse(output));
    expect(html.indexOf("hall-signatures")).toBeGreaterThan(html.indexOf("Rédaction du conseil"));
    expect(html.slice(html.indexOf("hall-signatures"))).not.toContain("<table");
    expect(html.match(/class="hall-signature"/g)).toHaveLength(2);
  });

  // @verifies-requirement HALL-FR-MIN-280
  it("keeps the minutes signature offices without inventing a missing officer or mandate role", () => {
    const unnamed = {
      ...context,
      minutes: {
        ...context.minutes,
        meeting: { ...meeting, location: null },
        signatories: { chair: { name: "Présidente", role: null }, secretary: null },
      },
    };
    expect(signatureBlock(renderJinja(jinjaBody("minutes"), unnamed))).toBe(
      "Fait à , le Le secrétaire de séance Le président de séance Présidente",
    );
    const mayor = {
      ...context,
      minutes: {
        ...context.minutes,
        signatories: { ...context.minutes.signatories, chair: { name: "Maire", role: "mayor" } },
      },
    };
    expect(signatureBlock(renderJinja(jinjaBody("minutes"), mayor))).toBe(
      "Fait à , le Le secrétaire de séance Secrétaire &#x3C;Un> membre du conseil municipal Le président de séance Maire maire",
    );
  });

  // @verifies-requirement HALL-FR-MIN-240
  it("names the meeting chair and secretary at the opening of the minutes", () => {
    const output = renderJinja(jinjaBody("minutes"), context);
    expect(plainText(output)).toContain(
      "Séance n° 7 · Ouverture : 9 octobre 2026 à 20:00 · Clôture : 9 octobre 2026 à 22:00 · Lieu : Mairie Président de séance : Élue &#x3C;Une> · Secrétaire de séance : Élue &#x3C;Une>",
    );
    expect(output).toMatch(/· Lieu : Mairie {2}\nPrésident de séance : .+ · Secrétaire de séance : .+\n/);
    const unrecorded = {
      ...context,
      minutes: { ...context.minutes, meeting: { ...meeting, chair: null, secretary: null } },
    };
    expect(plainText(renderJinja(jinjaBody("minutes"), unrecorded))).toContain(
      "Président de séance : Non renseigné · Secrétaire de séance : Non renseigné",
    );
  });

  // @verifies-requirement HALL-FR-AGI-410
  it("prints the questions added during the meeting in their own section after the convened points", () => {
    const added = {
      ...point,
      id: "added",
      number: 3,
      title: "Question du public",
      kind: "openQuestion",
      introducedAt: "2026-10-09T19:30:00Z",
      narrative: "Réponse du maire",
      ballot: null,
    };
    const second = { ...point, id: "second", number: 2, title: "Second point", narrative: "Deuxième rédaction" };
    const output = renderJinja(jinjaBody("minutes"), {
      ...context,
      minutes: { ...context.minutes, points: [point, added, second] },
    });
    const html = renderHtml(parse(output));
    const positions = [
      "<h2>Délibérations</h2>",
      "<h3>1. Sujet précis</h3>",
      "<h3>2. Second point</h3>",
      "<h2>Question ajoutée en séance</h2>",
      "<h3>3. Question du public</h3>",
      "<p>Question ajoutée en séance le 9 octobre 2026 à 21:30.</p>",
      "Réponse du maire",
      'class="hall-signatures',
    ].map((fragment) => html.indexOf(fragment));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual(positions.toSorted((left, right) => left - right));
    expect(html.match(/Question du public/g)).toHaveLength(1);

    const convened = renderHtml(parse(renderJinja(jinjaBody("minutes"), context)));
    expect(convened).not.toContain("Questions ajoutées en séance");
    expect(convened).not.toContain("Question ajoutée en séance");
  });

  // @verifies-requirement HALL-FR-MIN-290
  // @verifies-requirement HALL-FR-AGI-410
  it("prints the convened points under « Délibérations » then « Questions ouvertes », in agenda order, without « Examen des points »", () => {
    const at = "2026-10-09T19:30:00Z";
    const of = (id: string, number: number, kind: string, introducedAt: string | null = null) => ({
      ...point,
      id,
      number,
      title: `Point ${number}`,
      kind,
      introducedAt,
      ballot: kind === "openQuestion" ? null : point.ballot,
    });
    const html = (points: unknown[]) =>
      renderHtml(parse(renderJinja(jinjaBody("minutes"), { ...context, minutes: { ...context.minutes, points } })));
    const titles = (rendered: string) => [...rendered.matchAll(/<h[23]>([^<]+)<\/h[23]>/g)].map((match) => match[1]);

    const mixed = html([
      of("p1", 1, "minutesApproval"),
      of("p2", 2, "openQuestion"),
      of("p3", 3, "councilDecisionProposal"),
      of("p4", 4, "openQuestion"),
      of("p5", 5, "councilDecisionProposal"),
      of("p6", 6, "openQuestion"),
      of("p7", 7, "openQuestion", at),
      of("p8", 8, "openQuestion", at),
    ]);
    expect(titles(mixed)).toEqual([
      "Séance, présences et pouvoirs",
      "Délibérations",
      "1. Point 1",
      "3. Point 3",
      "5. Point 5",
      "Questions ouvertes",
      "2. Point 2",
      "4. Point 4",
      "6. Point 6",
      "Questions ajoutées en séance",
      "7. Point 7",
      "8. Point 8",
    ]);
    expect(mixed.indexOf("<h3>8. Point 8</h3>")).toBeGreaterThan(mixed.indexOf('<div class="hall-closing">'));
    expect(mixed.match(/class="hall-point"/g)).toHaveLength(8);

    const withoutQuestion = html([of("p1", 1, "minutesApproval"), of("p2", 2, "councilDecisionProposal")]);
    expect(withoutQuestion).toContain("<h2>Délibérations</h2>");
    expect(withoutQuestion).not.toContain("Questions ouvertes");
    const withoutDeliberation = html([of("p1", 1, "openQuestion"), of("p2", 2, "openQuestion")]);
    expect(withoutDeliberation).toContain("<h2>Questions ouvertes</h2>");
    expect(withoutDeliberation).not.toContain("Délibérations");
    const empty = html([]);
    for (const title of ["Délibérations", "Questions ouvertes", "ajoutée"]) expect(empty).not.toContain(title);

    expect(jinjaBody("minutes")).not.toContain("Examen des points");
    for (const rendered of [mixed, withoutQuestion, withoutDeliberation, empty])
      expect(rendered).not.toContain("Examen des points");
  });

  // @verifies-requirement HALL-FR-MIN-290
  it("agrees each formula of the minutes in the singular when a single person or element is concerned", () => {
    const members = ["Une", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept", "Huit"].map((name, index) => ({
      id: `m${index}`,
      name,
    }));
    const statuses = ["present", "represented", "excused", "absent"];
    const recusal = (memberName: string) => ({
      memberName,
      legalBasis: "personalInterest",
      declaredAt: meeting.closedAt,
    });
    const change = { observedAt: meeting.closedAt, office: "chair", memberName: "Une", basis: "mayor" };
    const quorumOf = (count: number) => ({
      verdict: "notMet",
      presentCount: count,
      denominator: count,
      requiredPresent: 3,
    });
    const minutesWith = (count: 1 | 2) =>
      plainText(
        renderJinja(jinjaBody("minutes"), {
          ...context,
          minutes: {
            ...context.minutes,
            attendance: statuses.flatMap((status, index) =>
              members.slice(index * 2, index * 2 + count).map((entry) => ({
                member: entry,
                status,
                proxyHolder: status === "represented" ? members[0] : null,
              })),
            ),
            conduct: {
              ...context.minutes.conduct,
              quorumObservations: [{ agendaItemId: null, facts: { ...quorumOf(count), verdict: "met" } }],
              auxiliaryAttendances: [
                { name: "Aux Un", quality: null },
                { name: "Aux Deux", quality: null },
              ].slice(0, count),
              officerChanges: [change, change].slice(0, count),
            },
            points: [
              {
                ...point,
                quorumObservations: [{ observedAt: meeting.closedAt, facts: quorumOf(count) }],
                recusals: [recusal("Une"), recusal("Deux")].slice(0, count),
              },
              ...[3, 4]
                .slice(0, count)
                .map((number) => ({
                  ...point,
                  id: `a${number}`,
                  number,
                  kind: "openQuestion",
                  introducedAt: meeting.closedAt,
                })),
            ],
          },
        }),
      );
    const one = minutesWith(1);
    for (const fragment of [
      "Présent(e) (1) : Une.",
      "Représenté(e) (1) : Trois (pouvoir à Une).",
      "Excusé(e) (1) : Cinq.",
      "Absent(e) (1) : Sept.",
      "atteint, 1 présent sur 3 requis.",
      "Assistait également : Aux Un.",
      "Passation en séance :",
      "1 présent sur 1 membre pris en compte",
      "Déport déclaré Une",
      "Question ajoutée en séance 3.",
    ])
      expect(one).toContain(fragment);
    const many = minutesWith(2);
    for (const fragment of [
      "Présents (2) : Une, Deux.",
      "Représentés (2) : Trois (pouvoir à Une), Quatre (pouvoir à Une).",
      "Excusés (2) : Cinq, Six.",
      "Absents (2) : Sept, Huit.",
      "atteint, 2 présents sur 3 requis.",
      "Assistaient également : Aux Un, Aux Deux.",
      "Passations en séance :",
      "2 présents sur 2 membres pris en compte",
      "Déports déclarés Une",
      "Questions ajoutées en séance 3.",
    ])
      expect(many).toContain(fragment);
  });

  // @verifies-requirement HALL-FR-MIN-260
  // @verifies-requirement HALL-FR-ATT-140
  // @verifies-requirement HALL-FR-MTG-350
  it("mentions the persons attending, the officer handovers and the closed sessions", () => {
    const output = renderJinja(jinjaBody("minutes"), {
      ...context,
      minutes: {
        ...context.minutes,
        conduct: {
          ...context.minutes.conduct,
          auxiliaryAttendances: [
            { name: "Claire <Martin>", quality: "secrétaire de mairie" },
            { name: "Jean Libre", quality: null },
          ],
          officerChanges: [
            {
              observedAt: "2026-10-09T18:30:00Z",
              office: "chair",
              memberName: "Paul Adjoint",
              basis: "deputyInNominationOrder",
            },
            {
              observedAt: "2026-10-09T18:31:00Z",
              office: "secretary",
              memberName: "Lise Conseillère",
              basis: "councilNomination",
            },
          ],
          closedSessions: [
            {
              observedAt: "2026-10-09T18:40:00Z",
              requesters: [{ name: "Maire" }],
              approvals: 5,
              presentOrRepresented: 9,
              wholeMeeting: false,
              agendaItemIds: ["point"],
            },
          ],
        },
        points: [{ ...point, closedSession: true }],
      },
    });
    const text = plainText(output);
    expect(text).toContain("Assistaient également : Claire &#x3C;Martin> (secrétaire de mairie), Jean Libre.");
    expect(output).not.toMatch(/^- Claire/m);
    expect(text).toContain("présidence confiée à Paul Adjoint (adjoint dans l’ordre des nominations)");
    expect(text).toContain("secrétariat confié à Lise Conseillère (nomination par le conseil)");
    expect(text).toContain(
      "huis clos décidé sans débat sur demande de Maire, par 5 voix sur 9 membres présents ou représentés, pour le point 1.",
    );
    expect(text).toContain("1. Sujet précis Point examiné à huis clos.");
  });

  // @verifies-requirement HALL-FR-MIN-290
  it("prints one line per attendance status and the vote of a point on one line, with every fact of the minutes", () => {
    const members = ["Une", "Deux", "Trois", "Quatre", "Cinq"].map((name, index) => ({ id: `m${index}`, name }));
    const output = renderJinja(jinjaBody("minutes"), {
      ...context,
      minutes: {
        ...context.minutes,
        meeting: { ...meeting, reconvenedFrom: { number: 6, scheduledAt: "2026-10-02T18:00:00Z" } },
        attendance: [
          { member: members[0], status: "present", proxyHolder: null },
          { member: members[1], status: "present", proxyHolder: null },
          { member: members[2], status: "represented", proxyHolder: members[0] },
          { member: members[3], status: "excused", proxyHolder: null },
        ],
        attendanceMovements: [
          { observedAt: "2026-10-09T19:00:00Z", member: members[1], status: "absent", proxyHolder: null },
        ],
        conduct: {
          ...context.minutes.conduct,
          quorumObservations: [
            { agendaItemId: null, facts: { verdict: "met", presentCount: 2, requiredPresent: 2 } },
            {
              agendaItemId: "point",
              observedAt: "2026-10-09T19:10:00Z",
              facts: { verdict: "notMet", presentCount: 1, denominator: 5, requiredPresent: 3 },
            },
          ],
          reconvocations: [{ sentAt: "2026-10-03T08:00:00Z", scheduledAt: "2026-10-09T18:00:00Z" }],
        },
        points: [
          {
            ...point,
            quorumObservations: [
              {
                observedAt: "2026-10-09T19:10:00Z",
                facts: { verdict: "notMet", presentCount: 1, denominator: 5, requiredPresent: 3 },
              },
            ],
            recusals: [{ memberName: "Deux", legalBasis: "personalInterest", declaredAt: "2026-10-09T18:50:00Z" }],
            ballot: {
              mode: "secret",
              result: "approve",
              completedAt: meeting.closedAt,
              tieBreakApplied: true,
              totals: { approve: 2, reject: 2, abstain: 0, blank: 1, invalid: 0, nonParticipation: 0 },
            },
          },
          { ...point, id: "adjourned", number: 2, title: "Ajourné", adjournedAt: meeting.closedAt, ballot: null },
          { ...point, id: "open", number: 3, title: "Ouvert", completedAt: null, narrative: "", ballot: null },
        ],
      },
    });
    const text = plainText(output);
    expect(text).toContain(
      "Présents (2) : Une, Deux. Représenté(e) (1) : Trois (pouvoir à Une). Excusé(e) (1) : Quatre.",
    );
    expect(text).not.toContain("Absents (");
    expect(output).not.toContain(": Présent(e)");
    expect(text).toContain("Mouvements en cours de séance : 9 octobre 2026 à 21:00, Deux : Absent(e).");
    expect(text).toContain("Quorum à l’ouverture : atteint, 2 présents sur 2 requis.");
    expect(text).toContain("Seconde convocation après la séance n° 6 du 2 octobre 2026 à 20:00.");
    expect(text).toContain("Seconde convocation envoyée le 3 octobre 2026 à 10:00 pour le 9 octobre 2026 à 20:00.");
    expect(text).toContain(
      "Quorum constaté le 9 octobre 2026 à 21:10 : 1 présent sur 5 membres pris en compte, seuil 3 : non atteint.",
    );
    expect(text).toContain("Déport déclaré Deux : Intérêt personnel, déport déclaré le 9 octobre 2026 à 20:50.");
    expect(output).toContain(
      "> **Scrutin secret : Adopté** · Pour : 2 · Contre : 2 · Abstentions : 0 · Blancs : 1 · Nuls : 0 · Non-participations : 0 · Voix prépondérante du président\n",
    );
    expect(output).not.toMatch(/>\n> Pour/);
    expect(text).toContain("2. Ajourné Ajourné.");
    expect(text).toContain("3. Ouvert Non examiné.");
  });

  // @verifies-requirement HALL-FR-MIN-280
  // @verifies-requirement HALL-FR-AGI-410
  it("keeps the last printed point, and the title of its section when it is the only point of it, in the closing block of the signatures", () => {
    const html = (points: unknown[]) =>
      renderHtml(parse(renderJinja(jinjaBody("minutes"), { ...context, minutes: { ...context.minutes, points } })));
    const closing = (rendered: string) => rendered.slice(rendered.indexOf('<div class="hall-closing">'));
    const added = (id: string, number: number) => ({
      ...point,
      id,
      number,
      title: `Question ${number}`,
      kind: "openQuestion",
      introducedAt: "2026-10-09T19:30:00Z",
      ballot: null,
    });
    const second = { ...point, id: "second", number: 2, title: "Second point" };

    const none = html([]);
    expect(closing(none)).toContain('class="hall-signatures');
    expect(none).not.toContain("hall-point");

    const single = html([point]);
    expect(single.match(/class="hall-point"/g)).toHaveLength(1);
    expect(closing(single)).toMatch(/<h2>Délibérations<\/h2>[\s\S]*<h3>1. Sujet précis<\/h3>/);
    expect(single.match(/Délibérations/g)).toHaveLength(1);

    const convened = html([point, second]);
    expect(convened.indexOf("<h2>Délibérations</h2>")).toBeLessThan(convened.indexOf("<h3>1. Sujet précis</h3>"));
    expect(convened.indexOf("<h3>1. Sujet précis</h3>")).toBeLessThan(convened.indexOf('<div class="hall-closing">'));
    expect(closing(convened)).toContain("<h3>2. Second point</h3>");
    expect(closing(convened)).not.toContain("<h2>");
    expect(convened).not.toContain("ajoutée");

    const question = html([point, second, { ...added("q3", 3), introducedAt: null }]);
    expect(closing(question)).toMatch(/<h2>Questions ouvertes<\/h2>[\s\S]*<h3>3. Question 3<\/h3>/);
    expect(question.match(/Questions ouvertes/g)).toHaveLength(1);

    const one = html([point, added("a3", 3), second]);
    expect(closing(one)).toMatch(/<h2>Question ajoutée en séance<\/h2>[\s\S]*<h3>3. Question 3<\/h3>/);
    expect(one.match(/Question ajoutée en séance</g)).toHaveLength(1);
    expect(one).not.toContain("Questions ajoutées en séance");

    const many = html([point, added("a3", 3), added("a4", 4)]);
    const section = many.indexOf("<h2>Questions ajoutées en séance</h2>");
    expect(section).toBeGreaterThan(many.indexOf("<h3>1. Sujet précis</h3>"));
    expect(section).toBeLessThan(many.indexOf("<h3>3. Question 3</h3>"));
    expect(many.indexOf("<h3>3. Question 3</h3>")).toBeLessThan(many.indexOf('<div class="hall-closing">'));
    expect(closing(many)).toContain("<h3>4. Question 4</h3>");
    expect(closing(many)).not.toContain("Questions ajoutées en séance");
  });

  // @verifies-requirement HALL-FR-NOT-080
  // @verifies-requirement HALL-FR-MIN-270
  it("signs the notice and the examined deliberations list by the mayor in office, or by the office alone", () => {
    const issued = { ...context, notice: { ...context.notice, issuedOn: "2026-10-01" } };
    expect(signatureBlock(renderJinja(jinjaBody("meeting-notice"), issued))).toBe(
      "Fait à Commune, le 1 octobre 2026 Le maire Maire &#x3C;Un>",
    );
    expect(signatureBlock(renderJinja(jinjaBody("meeting-notice"), { ...context, mayor: null }))).toBe(
      "Fait à Commune, le …… Le maire",
    );
    expect(signatureBlock(renderJinja(jinjaBody("deliberation-list"), context))).toBe(
      "Fait à Commune, le 9 octobre 2026 Le maire Maire &#x3C;Un>",
    );
    const message = renderJinja(jinjaBody("meeting-notice-message"), context);
    expect(message).toContain("Le maire  \nMaire \\<Un\\>");
    expect(message).not.toContain("hall-signature");
  });

  // @verifies-requirement HALL-FR-DEC-080
  it("signs the decision by the meeting secretary and the mayor without naming a chair who is not the mayor", () => {
    expect(signatureBlock(renderJinja(jinjaBody("council-decision"), context))).toBe(
      "Fait à Commune, le 9 octobre 2026 Le secrétaire de séance Élue &#x3C;Une> Le maire Élue &#x3C;Une>",
    );
    const deputy = {
      ...context,
      decision: {
        ...context.decision,
        facts: { ...context.decision.facts, meeting: { ...meeting, chairRole: "deputyMayor" } },
      },
    };
    expect(signatureBlock(renderJinja(jinjaBody("council-decision"), deputy))).toBe(
      "Fait à Commune, le 9 octobre 2026 Le secrétaire de séance Élue &#x3C;Une> Le maire",
    );
  });

  // @verifies-requirement HALL-FR-ATT-170
  it("lists every member on the attendance sheet with a blank signature column only", () => {
    const html = renderHtml(parse(renderJinja(jinjaBody("attendance-sheet"), context)));
    expect(html).toContain("<h1>Feuille d’émargement</h1>");
    expect(html).toContain("Séance du conseil municipal n° 7 du vendredi 9 octobre 2026 à 20:00");
    expect(html).toContain("<th>Nom et prénom</th><th>Signature</th>");
    expect(html.match(/<th>/g)).toHaveLength(2);
    expect(html).toContain("<td>Maire &#x3C;Un></td><td></td>");
    expect(html).toContain("<td>Adjointe | Deux</td><td></td>");
    expect(html).toContain("<td>Conseiller Trois</td><td></td>");
    expect(html).not.toMatch(/Qualité|Pouvoir|Présent|hall-signatures/);
    const unscheduled = renderJinja(jinjaBody("attendance-sheet"), {
      ...context,
      attendanceSheet: { ...context.attendanceSheet, meeting: { number: 8, startsAt: null, location: null } },
    });
    expect(unscheduled).toContain("Séance du conseil municipal n° 8  \nLieu : Non renseigné");
  });

  // @verifies-requirement HALL-FR-ATT-180
  it("writes the proxy form with the grantor, the holder, the legal reminder and the grantor signature", () => {
    const output = renderJinja(jinjaBody("proxy-form"), context);
    const text = renderHtml(parse(output))
      .replaceAll(/<[^>]+>/g, " ")
      .replaceAll(/\s+/g, " ");
    expect(text).toContain(
      "Je soussigné(e) Conseiller Trois , membre du conseil municipal de la commune de Commune, donne pouvoir à Adjointe Deux , adjoint au maire, pour me représenter et prendre part en mon nom à tous les votes lors de la séance du conseil municipal du 9 octobre 2026.",
    );
    expect(text).toContain("ne peut être porteur que d’un seul pouvoir");
    expect(text).toContain("congé de maternité");
    expect(signatureBlock(output)).toBe("Fait à , le Le mandant Conseiller Trois");
    expect(renderHtml(parse(output))).toContain(
      'Fait à <span class="hall-fill hall-fill-place"></span>, le <span class="hall-fill hall-fill-date"></span>',
    );
    expect(renderHtml(parse(output))).toContain("<h1>Pouvoir</h1>");
    const elided = renderJinja(jinjaBody("proxy-form"), { ...context, hall: { ...context.hall, name: "Alésia" } });
    expect(elided).toContain("de la commune d’Alésia");
  });

  // @verifies-requirement HALL-FR-ATT-180
  it("leaves an unset meeting date to be filled in by hand with both councillors identified", () => {
    const blank = renderJinja(jinjaBody("proxy-form"), {
      ...context,
      proxy: { ...context.proxy, meeting: { number: 8, startsAt: null, location: null } },
    });
    const html = renderHtml(parse(blank));
    expect(html).toContain("donne pouvoir à <strong>Adjointe Deux</strong>, adjoint au maire");
    expect(html).toContain('séance du conseil municipal du <span class="hall-fill hall-fill-date"></span>');
    expect(html).not.toContain("hall-fill-holder");
  });

  it("saves exact Jinja whitespace and rejects broken syntax before persistence", async () => {
    const create = vi.fn(async (input) => input);
    const service = createContentTemplateService({
      contentTemplateRepository: { create },
      unitOfWork: { execute: async (operation: () => unknown) => operation() },
    } as never);
    const input = {
      ...generatedDocumentTemplates[0]!,
      bodyMarkdown: "{# hall:jinja #}\n{% for p in minutes.points %}\n  {{ p.title }}\n{% endfor %}\n",
      subject: null,
    };
    await service.create(input);
    expect(create).toHaveBeenLastCalledWith(input);
    await expect(service.create({ ...input, bodyMarkdown: "{% for broken %}" })).rejects.toMatchObject({
      code: "template_invalid",
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
