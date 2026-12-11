# Document templates

Settings → Documents contains the templates for Hall's eleven document families.
A human edits **Markdown with Jinja**: readable headings, paragraphs, lists and tables,
with Jinja expressions to choose, order and repeat data. Jinja produces Markdown.
Hall then renders that Markdown into PDF pages; HTML is an internal rendering step.
Changing the template changes future previews and output without changing council records.

`{{ value | text }}` displays a plain value with Markdown punctuation protected. `{% for … %}` repeats a section and
`{% if … %}` conditionally includes it. The editor preserves the source exactly.
The server supplies these read-only values:

| Document | Main data |
| --- | --- |
| All | `hall`, `mayor`, and `meeting` when a meeting is available |
| Meeting notice and message | `notice.hall`, `notice.meeting.agenda`, `notice.issuedOn` |
| Minutes | `minutes.meeting`, `minutes.attendance`, `minutes.conduct`, `minutes.points`, `minutes.signatories` |
| Council decision | `decision.title`, `decision.content`, `decision.facts`, `decision.totals` |
| Deliberation list | `deliberations`: `agendaNumber`, `title`, `outcome` |
| Attendance sheet | `attendanceSheet.meeting` (`number`, `startsAt`, `location`), `attendanceSheet.members`: `name` |
| Proxy (« Pouvoir ») | `proxy.meeting`, `proxy.grantor` and, when chosen, `proxy.holder`: `name`, `role` |
| Meeting dossier | `dossier.meeting`, `dossier.point`: `title`, `subjectText`, `pieces` |
| Invitation | `event.name`, `event.content`, `event.schedule`, `event.location`, `event.method` |
| Printing an authored document | `generated.bodyMarkdown` |

For example, this custom minutes template places each subject before the council's narrative and totals:

```jinja
{% for point in minutes.points %}
## {{ point.number }}. {{ point.title | text }}

{% if point.subjectText %}
### Sujet présenté

{{ point.subjectText | markdown }}
{% endif %}

### Discussion

{{ point.narrative | markdown }}

{% if point.ballot %}
Pour : {{ point.ballot.totals.approve }} · Contre : {{ point.ballot.totals.reject }} · Abstentions : {{ point.ballot.totals.abstain }}
{% endif %}
{% endfor %}
```

Moving the subject block below the discussion changes their order in the PDF. Removing
that block omits the subject from the output while retaining the title, narrative and totals.
Neither operation modifies the municipal text itself.

The `markdown` filter inserts existing authored Markdown without evaluating it as Jinja.
The `text` filter protects plain values from Markdown punctuation. `date` and `datetime`
format dates in the municipality's time zone. Separate paragraphs with a blank line;
two trailing spaces create a line break. `::page-break` starts a new page. CSS controls
spacing and grouping, for example `h2 { break-after: avoid; }`.
Headers and footers also accept Markdown and Jinja; `Page :page-number / :page-count`
displays the PDF page counts.

PDF previews in the editor show the actual pages, headers and footers without saving a
municipal document. Message previews show the generated HTML. Syntax errors prevent saving;
missing data is reported during preview and prevents generation. Frozen documents retain
their original files.

## Signature blocks

Two values feed the signature blocks:

- `mayor.name` is the name of the mayor in office when the document is rendered. `mayor` is
  null when the directory has no active mandate with the mayor role, or more than one.
- `minutes.signatories.chair` and `minutes.signatories.secretary` give the `name` of the meeting
  chair and secretary recorded at closure, and the `role` of their mandate (`mayor`,
  `deputyMayor` or `councillor`), read from the directory when the document is rendered.
  `role` is null when the mandate cannot be read; an officer that was not recorded is null.

The roles and the mayor are not part of the facts frozen at closure: a later change of a
mandate role changes the next rendering, not a stored PDF.

The signature block, and the block that heads the minutes with the name of the municipality
(`<div class="hall-commune">`), are the only HTML written in a default body. The signature block
is laid out by the stylesheet of the template, without a table or border:

```html
<div class="hall-signatures hall-signatures-handwritten">

Fait à <span class="hall-fill hall-fill-place"></span>, le <span class="hall-fill hall-fill-date"></span>

<div class="hall-signatories">
<div class="hall-signature">

Le président de séance

{{ minutes.signatories.chair.name | text }}

{{ {'mayor': 'maire', 'deputyMayor': 'adjoint au maire', 'councillor': 'membre du conseil municipal'}[minutes.signatories.chair.role] }}

</div>
</div>
</div>
```

Blank lines inside the `div` elements keep the lines in Markdown, so `| text` and `| date`
apply. Each `hall-signature` gives an office, a name, in the minutes the quality of the mandate,
and at least 25 mm of blank space for the handwritten signature. A single signatory occupies the
right half of the page; two signatories stand side by side, the first one on the left. The block is
not split across two pages. The minutes are signed by « Le secrétaire de séance » on the left and
« Le président de séance » on the right, under a line « Fait à …, le … » whose place and date are
written by hand; under each name, the quality is « maire », « adjoint au maire » or « membre du
conseil municipal », so a mayor who chairs signs as « Le président de séance » with the quality
« maire ». The opening of the minutes names the « Président de séance » and the « Secrétaire de
séance ». The default minutes print the discussion of each point, not the text of its subject.
The points are printed in three sections, each in agenda order and each point with its agenda
number: « Délibérations », the convened points of kind `minutesApproval` or
`councilDecisionProposal`; « Questions ouvertes », the convened points of kind `openQuestion`;
« Questions ajoutées en séance » (« Question ajoutée en séance » for a single one), the points with
`introducedAt`, each with the date it was added. A section without point has no title. The name
of the municipality heads the first page, the pages have no header, and the footer gives the municipality, « Procès-verbal du conseil », the
date of the meeting and the page number.

The default minutes are compact. The meeting number, opening, closing and place form one line,
the meeting chair and secretary the next. Attendance is grouped by status with
`selectattr('status', 'equalto', …)`: one line per status present, « Présents (n) »,
« Représentés (n) » with the proxy holder, « Excusés (n) », « Absents (n) », and « Présent(e) (1) »,
« Représenté(e) (1) », « Excusé(e) (1) », « Absent(e) (1) » for a single member. The persons attending
form one line. A formula about a single person or element is in the singular: « 1 présent »,
« 1 membre pris en compte », « Assistait également », « Passation en séance », « Déport déclaré ».
Under the title of a point, the discussion follows directly, and the ballot result is one quoted
line. The macro `minutes_point` wraps each point in `<div class="hall-point">`;
the sections are built from `convened` (`rejectattr('introducedAt')`), `deliberations`,
`questions` and `added`. The last printed point (`closing`: the last added question, or else the
last convened open question, or else the last deliberation) is written after the other points, in
`<div class="hall-closing">` together with the signature block, and with the title of its section
(`closingTitle`) when it is the only point of that section. The stylesheet
sets `break-inside: avoid` on `.hall-point` and `.hall-closing`: a point that fits on one page is
not split, and the last point and the signatures stay on one page. Chromium does not apply
`break-inside: avoid` to `.hall-signatures` alone reliably, so a custom minutes template keeps the
signature block inside such a closing block.
The meeting notice, dated by its issue date, and the examined deliberations list end with « Le
maire »; the council decision ends with « Le secrétaire de séance » on the left and « Le maire »
on the right, where the mayor is named only when the confirmed facts show that the mayor chaired. The proxy ends
with « Le mandant » under a line « Fait à …, le … » whose two zones
(`<span class="hall-fill hall-fill-place"></span>`, `hall-fill-date`) are filled in by hand.

## Attendance sheet and proxy form

The attendance sheet is signed by the members as they arrive, before anything is recorded in
Hall; it can be generated from the meeting page in every state of the meeting, including a
draft. It lists every member in mandate in council table order: recorded rank, then the mayor,
the deputies and the councillors; the minutes list attendance in the same order. `name` is the
first name then the last name, as in the directory. The sheet has two columns, « Nom et
prénom » and « Signature », left blank for the members present to sign; it carries no quality,
proxy or recorded attendance. The proxy form is a separate document.
The proxy (« Pouvoir ») names the member giving it; the member receiving it is optional,
and without one the document leaves a line to fill in by hand (`hall-fill-holder`), as it does
for an unset meeting date. It records nothing. Any reader of the meeting generates the sheet
from the meeting page in every state, and the proxy from the page of a meeting in preparation.

## Default models

The eleven generic defaults are shared by the creation screen and the demonstration seed.
They use the municipality and meeting data supplied by Hall, without an embedded place name,
person or meeting identifier. A municipality changes and saves its own template source.
The API field `bodyMarkdown` stores Markdown/Jinja; no database format field is introduced.
There is no automatic conversion of old template sources. Replacing the configured defaults
is an explicit deployment operation, after backup, preserving their existing identifiers:
an installed template receives the signature blocks only when its body and stylesheet are
replaced by those of the current default, in Settings → Documents or with the
`template.update` action.

Current open-question text has `subjectSource: currentResource`; proposals captured in
minutes retain `closureSnapshot`. Missing historical text is not reconstructed. Templates
control presentation and never update facts, dates, votes or narratives.
