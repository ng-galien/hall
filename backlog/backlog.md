# Hall backlog

This file contains unresolved work only. Completed behavior belongs in the requirement catalogue, code, and tests.

Tags identify the main scope: `[FRONT]`, `[BACK]`, `[FULL]`, or `[OPS]`. Requirement markers connect a task to `requirements/catalog.json`; they do not redefine the behavior.

The user decides business rules, data-model changes, product behavior, UI design, and ergonomics. Stop at a precise unresolved choice before changing dependent behavior.

## Council meetings

- [ ] `[BACK]` Replay opening, attendance, quorum, proxy, ballot, and closing invariants on the demonstration database.
- [ ] `[FRONT]` Review the complete journey manually, from attendance call to meeting closure, including scrolling and navigation.
- [ ] `[FULL]` Fix blockers that prevent the complete demonstration journey.
- [ ] `[OPS]` Document one short, repeatable demonstration recipe.
- [ ] `[FULL]` Define how a late arrival changes attendance and quorum before implementing it.
- [ ] `[FULL]` Verify the established previous-minutes workflow (approval, rejection, unanimous abstention and postponement); any extension requires a new decision.
- [ ] `[FRONT]` Keep meeting context when navigating between screens and links.
- [ ] `[FRONT]` Improve the conducted-meeting and projector layouts at the target resolutions.
- [ ] `[FRONT]` Hold one dedicated interface session with the user on the responsive layouts (phone and tablet sizes) across the application, and collect the interface details noted during the meeting of 2026-11-06. Requested by the user on 2026-11-07. Known: at 800 px the action bar of the meeting preparation overflows and cuts the general properties button.
- [ ] `[BACK]` Revalidate summons dates, clear-day calculation, and timezone handling.
- [x] `[FULL]` Decide which clock dates meeting-conduct observations before changing it. At the meeting of 2026-11-06 a server clock 33 seconds late refused two auxiliary-attendance declarations and the meeting opening (`HV143`, `conduct_chronology_invalid`).
  Decided by the user on 2026-11-07: the server clock dates each observation at reception; the browser sends no instant (`HALL-FR-MTG-370`).
- [x] `[BACK]` Date the four agenda-item functions of `packages/postgres/sql/workspace/030-council-agenda-api.sql` (start, completion and adjournment of an item, recusal) with `hall.meeting_reception_time` instead of `clock_timestamp()`, as the other conduct observations are, so that a server clock set back cannot refuse them. They no longer take an instant from the browser. Done: the meeting is locked before the item; pgTAP `49-agenda-item-notes.test.sql` starts and completes items after an observation dated one hour ahead. @tracks-requirement HALL-FR-MTG-370
- [x] `[FULL]` Keep the discussion notes of an agenda item when two conduct views of the same meeting are open. At the meeting of 2026-11-06, under one account, two conduct views saved two different texts for the same item alternately every three seconds, also after the item was completed; a view with an empty editor erased the notes (six items lost their notes, two definitively). Decided by the user on 2026-11-07: concurrent editing is not handled. Done: a conduct view sends its notes only after the user typed in its editor or left the field, adopts the server text while nothing typed is unsaved, and stops saving when the item is completed or another item is selected (`useAgendaItemNotesAutosave`); the server refuses an empty text over recorded notes without `clearConfirmed` (`HV237`, `agenda_item_notes_clear_unconfirmed`). Two-view browser scenarios in `meeting-notes-two-views.spec.ts` (`HALL-FR-MTG-380`).
- [x] `[BACK]` **Urgent, decided by the user on 2026-11-07.** A meeting snapshot holds data only and references each document by its resource identity and, for a file or an editor image, its binary object identity; it never holds file bytes or names. A binary object referenced by a snapshot stays immutable, a referenced resource cannot be deleted, and a referenced editor image stays attached to its text. Data migration `004-meeting-snapshot-document-references.sql` reduces existing snapshots to this form. Closed-meeting readers (agenda, business agenda history, conduct, meeting documents, document content, minutes facts, decision recovery) read the closing snapshot once per list and no file content. Context: on 2026-11-06 the municipal snapshots copied every document of the meeting (75 MB per snapshot, 332 MB of a 527 MB database); `list_council_agenda` took 3.6 s and `meeting_documents` never finished.
- [x] `[BACK]` Bound every API read with a statement timeout so that a runaway query cannot fill the server disk; `meeting_documents` ran for five minutes and wrote 8.9 GB of temporary files before a manual `pg_cancel_backend`. Done: `HALL_STATEMENT_TIMEOUT_MS` (15 s) and `HALL_DOCUMENT_STATEMENT_TIMEOUT_MS` (2 min), answered as `database_statement_timeout` (`HALL-TR-DST-040`).
- [x] `[BACK]` Keep a ballot result preview valid while the notes of its agenda item are saved. `hall.ballot_preview_context` included the whole agenda item row, `discussion_summary` included, so a notes save between the preview and its confirmation made it stale (`HV422`, `ballot_preview_stale`), probable cause of the confirmations refused at items 4 and 5 on 2026-11-06. Done: the fingerprint excludes `discussion_summary` and keeps the item, meeting, attendance, conduct evidence and recusals (`HALL-FR-BAL-350`).
- [ ] `[BACK]` Model evidence of delivery and publication.

Observed on 2026-12-04 during a complete rehearsal of meeting 9 on a local copy of release 1.5.1 loaded with the municipal database of that day (attendance call, opening, public and secret ballots, recusal, closed session, secretary handover, question added during the meeting, closure, minutes, freezing of one deliberation). The rehearsal met no error; majority, quorum after recusal, blank ballot and the president's casting vote on a 4-4 tie were computed correctly. Recorded at the user's request; no item below is decided.

- [x] `[FULL]` Keep the attendance call entered before the meeting is opened. Attendance, excuses and a proxy entered before "Ouvrir la séance" are not recorded: reloading the page erases all of them. Done in the source, not released: `rollCallDraft.ts` persists the roll-call draft in `localStorage` and restores it on reload (`rollcall-draft.test.mjs`).
- [ ] `[FULL]` Decide whether a proxy can be recorded without its file. A proxy is accepted only with an uploaded file (photo or scan of the written proxy).
- [x] `[FRONT]` Make the selection of the written proxy visible in the proxy dialog. "Valider le pouvoir" stays disabled until a holder and a document are selected (`RollCallView.tsx`, `disabled={submitting || !holderId || !documentId}`). A document uploaded in the dialog is selected at once; when the dialog is opened again, the document already uploaded is listed but not selected, and nothing says that it must be clicked. Met by the user on 2026-12-04 on the local copy. Done in the source, not released: when exactly one written proxy of the meeting is not attached to another member, the dialog selects it (`onlyUnassignedDocumentId`); with several unattached documents the choice stays manual. Client typecheck and lint pass; the proxy browser tests were not run.
- [x] `[FULL]` Choose the written proxy among the documents already in Hall. Asked by the user on 2026-12-04: the proxy dialog only uploads a file from the computer. Done in the source, not released: `RollCallView.tsx` adds `ResourceSearchField` to pick an existing Hall document in place alongside upload and drag-and-drop.
- [ ] `[FULL]` Decide whether a meeting can be opened before its scheduled time. The opening is refused before that time.
- [ ] `[FULL]` Decide whether the text of a deliberation proposal can be changed or amended during the meeting before the ballot. During the meeting the text is read-only and only the discussion notes are written; amounts left blank are completed after the meeting in the deliberation editor, before the document is frozen.
- [ ] `[FULL]` Decide whether an open question can be put to a vote during the meeting. An open question has no ballot stage (scheduled, discussion, completed); an agreement in principle asked under an open question cannot be voted.
- [x] `[FULL]` Report arrivals and departures in the minutes and in each deliberation. Done in the source, not released: `minutesTemplateData` and `jinjaMinutesFacts` render in-meeting attendance movements (« Mouvements en cours de séance ») from `conduct.attendanceEvents`, and `jinjaDecisionFacts` / `renderCouncilDecisionFacts` show « Présents au scrutin » and « Mouvements avant ce scrutin » whenever attendance at ballot time differs from opening.
- [x] `[FULL]` Name the same meeting secretary everywhere after a handover. Done in the source, not released: deliberation facts (`050-council-decision-facts.sql`) record `current_meeting_officer` for chair and secretary at ballot time, and the meeting page (`liveMeeting.ts`) derives `chairMemberId` and `secretaryMemberId` from the latest `officerChanges`.
- [x] `[BACK]` State the president's casting vote in the minutes. On a tie the ballot confirmation states it; the generated minutes give the counts only. Done in the source, not released: `061-minutes.sql`, `templateData.ts` and `jinjaDocumentTemplates.ts` surface `tieBreakApplied` (« Voix prépondérante du président »).
- [ ] `[FULL]` Decide whether the minutes carry the text of the deliberations. The generated minutes carry titles and results only.
- [ ] `[FULL]` Decide the numbering order of deliberations and whether a rejected deliberation takes a number. The number is assigned when the document is frozen, in freezing order and not in agenda order; before freezing every draft shows the same next number; a rejected deliberation is listed with a number.
- [x] `[FULL]` Keep preparation content out of the deliberation document. Done in the source, not released: `jinjaDecisionFacts` and `councilDecisionStylesheet` compact the deliberation header and attendance block so the deliberation body flows continuously on page 1 without breaking after one line (verified on an 11-member Chromium PDF test), omit `Date de convocation` / `Date d’affichage` when not established instead of printing « Non renseignée », and `CouncilDecisionDetailPage` warns when a draft still carries task checkboxes or « Il est proposé au conseil municipal » before freezing.
- [ ] `[FULL]` Decide what the conducted meeting shows as "Rapport présenté au conseil". It shows the report of the business, which can be unrelated to the item or outdated (2026 budget report for a write-off of unrecoverable debts, a 2021 meeting report for the village safety item, a previous tariff for the water price).
- [x] `[FRONT]` Show the item title under "Texte soumis au vote" in the ballot confirmation; it shows the business name. Done in the source, not released (`ConductView.tsx` passes `selectedTitle`).
- [x] `[FRONT]` Title the member pickers of recusal and of the meeting officers; they are titled "Explorer les dossiers". Done in the source, not released (`ResourceSearch.tsx` shows the single scope type label when no folder applies).
- [x] `[FRONT]` Count adjourned items in the agenda progress counter (13/15 at the end of a meeting with two adjourned items) and name them adjourned in the closing confirmation, which says "non examinés". Done in the source, not released (`ConductView.tsx`, `live.confirmCloseAdjourned`).
- [ ] `[FRONT]` Decide what the screen shows while a secret ballot is counted: the pointing stays nominative on screen. (Blank ballots are now shown in the secret-ballot summary of the meeting page in `MeetingProceedings.tsx` and `liveMeeting.ts`.)
- [x] `[BACK]` Correct generated wording: "réuni à salle du châlet" in the deliberation extract, "pour les points 5." in the minutes. Done in the source, not released (`jinjaDocumentTemplates.ts`).
- [ ] `[BACK]` Add population and urgency variants only after legal validation.

## Council businesses and workspace

- [ ] `[BACK]` Define and implement business merging without assuming the fate of resources, subjects, or agenda occurrences.
- [ ] `[BACK]` Add an optional deadline to `CouncilMatter` and expose it through Siren.
- [ ] `[FRONT]` Improve navigation between folders, resources, subjects, decisions, and meeting occurrences.
- [ ] `[FRONT]` Preserve workspace context and reduce page changes.
- [ ] `[FRONT]` Prefer nearby resources during association without making proximity mandatory.
- [ ] `[FRONT]` Make tags, filters, pins, business references, and badges actionable and consistent.
- [ ] `[FULL]` Pass the current folder context to reference searches.
- [ ] `[FRONT]` Use the shared search engine for meetings, decisions, and members where it improves the journey.

## Resources, editing, and history

- [ ] `[FULL]` Review every resource kind, its editing journey, accessibility, and available operations.
- [ ] `[FULL]` Define the intended add and remove journeys before changing their behavior.
- [ ] `[FRONT]` Improve text presentation and editor dimensions.
- [ ] `[FULL]` Separate activity audit from content versions and verify which successful changes are currently missing from the activity view.
- [ ] `[FULL]` Define retained Markdown versions, authorship, dates, comparison, and autosave presentation.
- [ ] `[FULL]` Define document replacement history and reversible deletion before changing retention.
- [ ] `[FULL]` Define resource-change notifications, recipients, channels, and autosave grouping.
- [ ] `[FRONT]` Improve search and inline insertion from both the search button and typed input.
- [ ] `[FRONT]` Position suggestions according to the editor, cursor, and available space.
- [ ] `[FULL]` Inventory every resource kind that can be inserted into an editor.
- [ ] `[FULL]` Assess inline creation and direct file import for each applicable resource kind.
- [ ] `[FRONT]` Make image opening visible and accessible in the compact editor.
- [ ] `[FRONT]` Adjust Markdown editor density and height. @tracks-requirement HALL-FR-DOC-270
- [ ] `[FULL]` Verify consistent images, tables, line breaks, pagination, headers, and footers across the editor, HTML preview, and PDF.
- [ ] `[FULL]` Let the user compress PDF documents. Asked by the user on 2026-12-04: « permettre de compresser les pdf ».
- [ ] `[FRONT]` Length of links. Noted by the user on 2026-12-04: « longueur des liens ». To clarify with the user: which links and where they are too long.

## Specialized resources

- [ ] `[FULL]` Review spreadsheet creation, editing, recalculation, reload, and classification on PostgreSQL.
- [ ] `[FULL]` Review geographic-resource creation, movement, rename, reload, recentering, and association.
- [ ] `[FULL]` Review the complete Légifrance journey with a production PISTE application and define refresh expiry.
- [ ] `[FRONT]` Add a slash command menu and block drag handle.
- [ ] `[FULL]` Add `:::note` blocks to the shared grammar and all three renderers.
- [ ] `[FRONT]` Complete French typography and localized table totals without adding scattered locale logic.
- [ ] `[BACK]` Produce a frozen attributed PNG from a geographic resource.
- [ ] `[FULL]` Insert the frozen map into the editor and PDF without contacting IGN during rendering.

## Outgoing mail

Local implementation includes the shared mailbox, composer, saved groups, attachment copies, transport boundary, Outlook adapter and MCP commands. Automated verification covers the mailbox, permissions, HTTP/MCP and responsive composer. The compiled Node adapter was tested on the municipal Windows machine from the S4U execution mode used by Hall, with Gmail receipt verified. No production feature deployment has been performed.

- [x] `[BACK]` Implement the [outgoing-mail design](../docs/outbound-mail.md); ordinary technical choices are delegated. Mandatory Outlook verification after an uncertain outcome is accepted. Submission history has no deletion action.
- [x] `[FULL]` Implement the shared mailbox. @tracks-requirement HALL-FR-EML-010
- [x] `[FRONT]` Implement the compact responsive composer using existing primitives and Markdown editing. @tracks-requirement HALL-FR-EML-020
- [x] `[FULL]` Implement recipient selection and saved custom groups with visible expanded addresses. @tracks-requirement HALL-FR-EML-030
- [x] `[FULL]` Reuse documentary generation and ordinary attachments; preserve sent content through the existing binary store. @tracks-requirement HALL-FR-EML-040
- [x] `[BACK]` Integrate separate preparation and send accesses with the existing authorization catalogue and Siren. @tracks-requirement HALL-FR-EML-050
- [x] `[BACK]` Implement the submission record and explicit failure/uncertainty handling. @tracks-requirement HALL-FR-EML-060
- [x] `[BACK]` Implement the injected transport and verify the Outlook adapter in the Hall Windows execution session, including account selection and attachments. @tracks-requirement HALL-FR-EML-070
- [x] `[FULL]` Deliver MCP discovery, reading, preparation, groups, preview and explicit send with shared authentication and permission checks. @tracks-requirement HALL-FR-EML-080
- [x] `[FULL]` Replace existing email-download entry points with the common composer; preserve notice eligibility and iCalendar behavior. @tracks-requirement HALL-FR-EML-090
  @tracks-requirement HALL-FR-CAL-180
  @tracks-requirement HALL-FR-MTG-390
  @tracks-requirement HALL-FR-NOT-120
  @tracks-requirement HALL-FR-USR-050

## Templates and exports

- [ ] `[BACK]` Select the first reference portrait template, with the summons as the current recommendation.
- [ ] `[BACK]` Define headers, footers, styles, municipal data, export naming, and folder templates without hard-coding them in a document template.
- [ ] `[BACK]` Generate meeting export trees atomically with traceability and regeneration support.
- [ ] `[BACK]` Link each output to its meeting, template, and generation event.
- [ ] `[FRONT]` Provide preview and generation actions through Siren capabilities.
- [x] `[FULL]` Lay out the signature blocks of the generated documents as administrative documents do (place and date, signatory quality, name, blank space; no table), using HTML blocks in the template body. Requested by the user on 2026-11-07 after reading the 1.0.4 PDFs.
- [x] `[FULL]` Generate the attendance sheet of a meeting: council members in table order with name, quality, a blank proxy column and a wide signature column; signed on arrival, so nothing recorded in Hall is pre-filled, and available at any meeting state. Requested and corrected by the user on 2026-11-07.
- [x] `[FULL]` Generate the proxy form of a meeting: the user picks the council member giving the proxy and the one receiving it; CGCT L2121-20 wording. Requested by the user on 2026-11-07.
- [ ] `[FULL]` Once council members have a personal access, let a signed-in member produce their own proxy form with the grantor preset. Follows the personal access work.
- [ ] `[FULL]` Study with the user whether the refusal to open a meeting before its convened time (HALL-FR-MTG-210, second criterion, `packages/postgres/sql/council/005-council-meetings.sql`) stays a blocking rule or becomes a visible notice; the user suspects an unnecessary block (2026-11-07). Element for the study: a meeting opened before the convened time can vitiate its deliberations when a member was thereby absent.
- [ ] `[FULL]` Add the remaining subject-report template after the reference template is stable.
- [ ] `[FULL]` Identify each template that needs visual refinement and define the expected result before changing it.
- [x] `[FULL]` Put the names and signature blocks in the generated documents: the minutes carry the name of the meeting chair and of the meeting secretary with their signature lines; review the other templates for the same names and signatures. Requested by the user after the meeting of 2026-11-06.

## Municipality, directory, terms, and access

- [ ] `[FULL]` Confirm the municipality fields to expose and implement the screen using authenticated reading and administrator-only updates. @tracks-requirement HALL-FR-COM-010
- [ ] `[FULL]` Clarify whether predefined rooms belong in municipal settings before changing the model.
- [ ] `[FULL]` Audit and rationalize RBAC, permissions, and roles; define the actions that need separate read, update, and delete rights.
- [x] `[FULL]` **Due Monday 2026-11-09 evening (user training and installation).** The Hall MCP server must work with user authentication from the municipal local network and through Tailscale, in particular authentication through Tailscale; the user expects the authentication to be shared with the front-end rather than a second mechanism. Requested by the user on 2026-11-07. Done in the source, not released: HTTP `/mcp` now implements standard MCP OAuth 2.1 + PKCE (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/authorize` using Hall accounts, `/oauth/token` with sliding 30-day rotating refresh tokens and reuse detection, `/oauth/revoke`, and `Authorization: Bearer` on `/mcp` with immediate revocation on password change or account disable), and `hall-workspace-mcp` supports `--oauth` automatic token refresh as well as Cloudflare Access Service Token headers (`HALL_CF_ACCESS_CLIENT_ID` / `HALL_CF_ACCESS_CLIENT_SECRET`).
- [ ] `[FULL]` Assess Microsoft account and Active Directory authentication options before selecting a provider.
- [ ] `[FULL]` Decide how SSO-derived authorizations map to Hall permissions.
- [ ] `[FULL]` Define the membership rule for a personalized “my businesses” view and distinguish personalization from access control.
- [ ] `[FULL]` Define privacy, sharing, and lifecycle rules for personal documents and notes.
- [ ] `[BACK]` Model council-election date, installation meeting, and effective term end separately.
- [ ] `[BACK]` Attach members, committees, memberships, and meetings to their council term and enforce consistency.
- [ ] `[FRONT]` Add current and previous council-term views.

## Interface consistency

- [ ] `[FRONT]` Complete authentication localization and replace visible technical error codes.
- [ ] `[FRONT]` Restore a stable page-title hierarchy and remove dead or hard-coded visible strings.
- [ ] `[FRONT]` Centralize locale and `Intl` helpers, number and date formatting, plurals, and separators.
- [ ] `[FRONT]` Align screens with shared CSS tokens and keep image and table controls small, accessible, and consistent.
- [ ] `[OPS]` Keep static i18n-parity and token-resolution checks.
- [ ] `[FRONT]` Clarify document sections, information hierarchy, functional zones, and temporal states.
- [ ] `[FRONT]` Define the intended colors and visual differentiation with the user before changing them.
- [x] `[FRONT]` A form that records while typing checks its fields before sending anything: a value the form can refuse by itself, such as a malformed email address, is refused in the form, shown beside the field, and no save request leaves. Observed on the user page on 2026-11-13. Done on the user page: `useUserIdentity` names the refused fields and the page writes the refusal under the display name or the email address; `user-identity-refused-field.component.test.mjs`.
- [x] `[FRONT]` When the server refuses a recorded field, say why beside that field. On the user page, an address already held by another account answers 409 (`conflict`, constraint `app_user_email_key`) and the page gave no reason; observed on 2026-11-13 on the municipal installation. Done on the user page: the server answers `user_email_conflict` and the page writes the cause under the email address; a contact already linked keeps the general conflict message. @tracks-requirement HALL-FR-USR-100

## Performance and local distribution

- [ ] `[OPS]` Verify the standalone installation and update on the chosen municipal target; local artifact checks do not establish target acceptance. @tracks-requirement HALL-TR-DST-010
- [x] `[OPS]` Make `packages/server/tests/distribution/mcp.test.mjs` deterministic: on 2026-11-07 the terminal login step failed once with "Password was echoed by the login terminal" inside `npm run test:distribution`, then passed alone; the pseudo-terminal echo check races with the prompt. Done: the login command writes its prompt before it switches terminal echo off; the test types the password once the pseudo-terminal reports echo off (at most five seconds after the prompt) and still refuses any echoed password.
- [ ] `[OPS]` Make Hall reachable from the municipal local network (town-hall laptop in the meeting room), not only through Tailscale. On 2026-11-06 the attempt failed twice: a non-loopback `SERVER_HOST` requires `HALL_BOOTSTRAP_TOKEN` (`packages/server/src/core/config.ts:100-106`), and with `HALL_BEHIND_TLS_PROXY=true` the session cookie is `Secure`, so no login succeeds over plain HTTP on the LAN; the exposure was reverted the same night. The user asks for it to work. Options to decide with the user: Tailscale on each municipal device, or a local TLS endpoint on the secretariat PC with a certificate the laptops trust; plain HTTP on the LAN is not an option for a session cookie.

- [ ] `[FULL]` Define the local dump-loading and restore journey; no synchronization or database merge is currently decided.
- [ ] `[FULL]` Measure transferred volumes and aggregation size before introducing selective loading.
- [ ] `[FULL]` Measure memory during prolonged use with many documents and PDFs; inspect stores, caches, and release after navigation before declaring a leak.
- [ ] `[OPS]` Package the application with the approved snapshot or dump format for local use.
- [ ] `[FULL]` Define the user-facing load and restore journey.

## Product documentation and review

- [ ] `[FRONT]` Complete product-documentation drafts and validate them with the product owner.
- [ ] `[OPS]` Automate seeded application screenshots with a dedicated Playwright project across light, dark, French, and English variants.
- [ ] `[FRONT]` Add captioned screenshots and contextual help linked by screen metadata.
- [ ] `[FRONT]` Translate product help to English after the French source is stable.
- [ ] `[FULL]` Review domains, features, intended user actions, actual accessibility, and gaps against the product documentation.

## Shared resource search
