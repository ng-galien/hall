import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { iconFingerprints } from "../engine/icon-fingerprints.mjs";
import { screenPatterns } from "./explanations.mjs";

/*
 * Hall settings of the width sweep. The widths are not written here: the sweep reads the width thresholds of the style
 * sheets the application loads, adds the thresholds of its scripts (read below from the sources), and measures both
 * ends of every interval between two thresholds.
 */

const clientDirectory = resolve(import.meta.dirname, "../../..");
const sourceDirectory = resolve(clientDirectory, "src");

/** Width thresholds written in scripts (`matchMedia`, `useMediaQuery`): `[{ breakpoint, query, source }]`. */
function scriptBreakpoints() {
  const found = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) visit(path);
      else if (/\.tsx?$/.test(entry)) {
        const source = readFileSync(path, "utf8");
        for (const match of source.matchAll(/["'`]\(\s*(max|min)-width:\s*(\d+)px\s*\)/g)) {
          const value = Number(match[2]);
          found.push({
            kind: "script",
            breakpoint: match[1] === "max" ? value + 1 : value,
            query: match[0].slice(1),
            source: relative(clientDirectory, path),
            container: null,
          });
        }
      }
    }
  };
  visit(sourceDirectory);
  return found;
}

const scripts = scriptBreakpoints();

/** Every source file under src, read once, for the attribution of a threshold read in the browser. */
const sources = [];
(function read(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) read(path);
    else if (/\.(css|tsx?)$/.test(entry))
      sources.push({ path: relative(clientDirectory, path), text: readFileSync(path, "utf8") });
  }
})(sourceDirectory);
const tailwindScreens = { 40: "sm", 48: "md", 64: "lg", 80: "xl", 96: "2xl" };

/**
 * Files that write a threshold read in the loaded style sheets. Vite serves the imported style sheets in one sheet, so
 * the sheet does not name its file: the query is looked for in the sources. A `width >= Nrem` query comes from a
 * Tailwind variant (`sm:` for 40rem…), looked for in the class names.
 */
export function sourcesOf(entry) {
  if (entry.kind === "script") return [entry.source];
  const tailwind = entry.query.match(/width\s*(>=|<)\s*([\d.]+)rem/);
  if (tailwind) {
    const variant = tailwindScreens[Number(tailwind[2])];
    const pattern = new RegExp(`(?:^|[\\s"'\`])${tailwind[1] === "<" ? "max-" : ""}${variant}:[a-z]`);
    const files = sources
      .filter((file) => /\.tsx?$/.test(file.path) && pattern.test(file.text))
      .map((file) => file.path);
    return [
      `Tailwind ${tailwind[1] === "<" ? "max-" : ""}${variant}:${files.length ? ` (${files.join(", ")})` : " (classe d'une dépendance)"}`,
    ];
  }
  const query = entry.query.match(/\((min|max)-width:\s*([\d.]+)(px|rem|em)\)/);
  if (!query) return [entry.source];
  const pattern = new RegExp(
    `@${entry.kind}[^{]*\\(${query[1]}-width:\\s*${query[2].replace(".", "\\.")}${query[3]}\\)`,
  );
  const files = sources
    .filter((file) => file.path.endsWith(".css") && pattern.test(file.text))
    .map((file) => file.path);
  return files.length ? files : [entry.source];
}
/** First width of the computer layout: above the phone query of `shell/usePhoneLayout.ts`, the menu and the module pane exist. */
const phoneQuery = scripts.find((entry) => entry.source.endsWith("shell/usePhoneLayout.ts"));
if (!phoneQuery) throw new Error("The phone query of shell/usePhoneLayout.ts was not found");

/** Screens that show one opened element: no search or filter of its folder belongs on them. */
const itemScreens = new Set([
  "seance-preparation",
  "seance-close",
  "point-vote",
  "proces-verbal",
  "deliberation",
  "document-texte",
  "document-titre-long",
  "tableur",
  "fenetre-document",
  "affaire",
  "affaire-sujets",
  "carte",
  "contact",
  "membre",
  "commission",
  "representation",
  "modele",
  "utilisateur",
]);

/**
 * The map canvas and the spreadsheet library draw their own content: its grid and the menus and pop-ups it opens over
 * the page; the sync status is a transient indicator.
 */
const ignoreSelectors = [
  ".ol-viewport",
  ".univer-spreadsheet",
  '[class*="univer-"]',
  "[data-testid=application-sync-status]",
];

/** Exceptions to the decision rules, each with the reason that makes it conform to the decision. */
/* Meeting mode brought back as it was laid out after the mock-up (owner's decision of 12 November 2026, c97b4f3f). */
const liveMeeting = {
  selector: "[data-testid=live-meeting-page]",
  reason: "Mode séance rétabli tel qu'il était après la maquette, décision du propriétaire du 12 novembre.",
};
/*
 * A document, spreadsheet or map that fills the screen opens with the reduced header line: the trail, the title, the
 * facts and the commands of the item on the first line, the title passing under the place when the line lacks room
 * (be212dd3, scenario item-title-line).
 */
const reducedItemLine = {
  selector: "[data-testid=screen-header][data-item-line=true]",
  reason:
    "Élément qui remplit l'écran (document, tableur, carte) : ligne réduite du bandeau avec titre, faits et commandes, le titre passant sous le chemin faute de place (be212dd3).",
};
/* Page 10, choice C: the exceptions decided to the square « + / − ». */
const notDisclosures = [
  {
    selector:
      "[data-testid=phone-navigation-more], [data-testid=workspace-create-menu], [data-testid=business-create-subject], [data-testid$=-add-filter]",
    reason: "Menus (« Plus », « Nouveau », « Ajouter un filtre ») : hors du carré, décision de la page 10.",
  },
  {
    selector: "[data-testid^=workspace-folder-expand-], [data-testid^=workspace-folder-open-]",
    reason: "Dossiers : l'icône du dossier s'ouvre, décision de la page 10.",
  },
];
const exceptions = {
  "local-list": [
    {
      selector: ".docs-area, [data-testid=docs-article], .docs-toc",
      reason:
        "Sommaire et listes des articles de l'aide : contenu rédactionnel, pas une liste d'objets (décision du coordinateur).",
    },
    liveMeeting,
  ],
  "disclosure-mark": notDisclosures,
  "font-family": [
    liveMeeting,
    {
      selector:
        "[data-testid=template-body-editor], [data-testid=template-header-source], [data-testid=template-footer-source], [data-testid=template-stylesheet]",
      reason: "Sources d'un modèle de document en chasse fixe, à la demande du propriétaire.",
    },
  ],
  "header-first-line": [reducedItemLine],
  "header-line-height": [reducedItemLine],
  "lone-wrap": [
    reducedItemLine,
    {
      selector: "[data-testid=live-item-progress] li",
      reason:
        "Étapes du point en cours en mode séance : chaque étape passe entière à la ligne suivante au lieu d'être coupée dans un mot (7b683e6b).",
    },
  ],
  "button-form": [liveMeeting],
  "button-icon-unity": [liveMeeting],
  "state-pill": [liveMeeting],
  "text-size": [liveMeeting],
  "plus-not-add": [
    {
      selector: "[data-testid=agenda-question-create]",
      reason:
        "« + Question ouverte » ajoute une question ouverte à l'ordre du jour : le libellé nomme ce qu'on ajoute.",
    },
  ],
  "unlabelled-create": [
    {
      selector: "[data-testid=editor-table-add-column], [data-testid=editor-table-add-row]",
      reason: "Poignées d'ajout de colonne et de rangée d'un tableau dans l'éditeur, posées sur le bord du tableau.",
    },
    {
      selector: ".conduct-rail-tool",
      reason: "Rail replié du mode séance : la commande garde son libellé en infobulle et le reprend rail déplié.",
    },
    {
      selector: ".create-fab[data-reduced=true]",
      reason: "Choix 6B-2 : « + Nouveau » se réduit à « + » dès que le contenu défile.",
    },
  ],
};

/**
 * Shared components held to one visual unity: the same text, icon, height, inner margins and gaps on every screen and
 * at every width, except between the declared variants (the touch variant of the phone, the named sizes).
 */
const unityComponents = {
  menu: {
    selector: ".app-sidebar .nav-row",
    part: "",
    text: ".nav-label",
    variants: ["data-compact"],
    kinds: [["[aria-current=page], .active", "entrée active"]],
  },
  "titre de groupe du menu": { selector: ".app-sidebar .nav-section-label", part: "", variants: ["data-compact"] },
  "ligne de liste": {
    selector: "[data-slot=list-row]",
    part: ":scope > .list-row-line",
    text: ".list-row-title",
    icon: ".list-row-head svg, .list-row-head-button svg",
    variants: ["data-size", "data-prominent"],
    kinds: [[":scope > .list-row-line :is(.list-row-detail, .list-row-overline, .list-row-fact)", "deux lignes"]],
    /* A large or prominent row, and a row of two lines, take the height of what they show. */
    contentHeight:
      "[data-size=large], [data-prominent=true], :has(> .list-row-line :is(.list-row-detail, .list-row-overline, .list-row-fact))",
  },
  /* The first line is compared by its own box, not by the text it happens to show first. */
  bandeau: { selector: ".screen-header-line", part: "", text: ":scope", icon: "none", variants: [] },
  /* A title takes the height of its lines. */
  "grand titre": { selector: "h1.screen-header-title", part: "", variants: [], contentHeight: "*" },
  bouton: {
    selector: "[data-slot=button]",
    part: "",
    variants: ["data-variant", "data-size"],
    /* The floating « + Nouveau » of a phone is the creation button of the design, a component of its own. */
    kinds: [[".create-fab", "bouton de création"]],
    /* The large cards of meeting mode take the height of what they show. */
    contentHeight:
      "[data-testid^=live-agenda-item-], [data-testid^=live-document-], [data-testid=live-opening], [data-testid=live-agenda-toggle]",
  },
  champ: {
    selector: "[data-slot=field]:not(:has(textarea)) .hall-field",
    part: "",
    text: ".hall-input, .hall-select-trigger",
    icon: "none",
    variants: [],
    kinds: [
      [".hall-select-trigger", "liste de choix"],
      [".tag-input", "étiquettes"],
    ],
  },
  état: { selector: ".record-state, .list-row-status", part: "", icon: "none", variants: [], contentHeight: "*" },
  "en-tête de section": {
    selector: ".collapsible-section-header, .admin-section-heading, [class*=section-heading]",
    part: "",
    text: "h2, h3",
    icon: "none",
    variants: [],
    commands: "button, a[href]",
  },
  "ligne de liste (action)": {
    selector: "[data-slot=list-row]:has(.list-row-action)",
    part: ":scope > .list-row-line",
    text: ".list-row-title",
    icon: "none",
    variants: ["data-size", "data-prominent"],
    contentHeight: "*",
    commands: ".list-row-action button, .list-row-action a[href]",
  },
};
/**
 * The retained form field, page 5 of « Hall 1.3 - Design de référence » (elements h72 to h80 and the classes f, foc,
 * err, ro, ph) and the red of page 6 (v49): no fill, a grey rule of 1 px at rest, blue of 2 px while writing, red of 2 px
 * in error, none read only;
 * the label in grey above the value; an empty field writes « Non renseigné » in grey italics.
 */
const formField = {
  rest: { color: "#B4BECB", width: 1 },
  focus: { color: "#2457D6", width: 2 },
  error: { color: "#B42323", width: 2 },
  empty: { text: "Non renseigné", color: "#8A94A3" },
  label: "#5B6472",
};

/** Values the design fixed, read from the Maket boards (`design-reference.json`). */
const designReference = JSON.parse(readFileSync(resolve(import.meta.dirname, "design-reference.json"), "utf8"));

export const sweepPlan = {
  /** The sentences of explanation of the catalogue, as the screen writes them (rule explanation-text). */
  explanations: screenPatterns(),
  from: 320,
  to: 1600,
  height: { pointer: 900, touch: 800 },
  /** First width with the menu and the module pane. */
  wideFrom: phoneQuery.breakpoint,
  /** Under a finger, the sweep covers phones and tablets: every interval that starts below this width. */
  touchBelow: 1280,
  scriptBreakpoints: scripts,
  /** Browser contexts that take the screens of one test from its queue. */
  pages: 6,
  ignoreSelectors,
  /** Only the drawings the rules look for: chevrons, triangles and « + » in every weight, and every drawing not regular. */
  fingerprints: Object.fromEntries(
    Object.entries(iconFingerprints(sourceDirectory, clientDirectory)).filter(([, icon]) =>
      /^(Caret|Triangle|\w*Plus)|:(fill|duotone|bold|light|thin)$/.test(icon),
    ),
  ),
  isItem: (screen) => itemScreens.has(screen.id),
  exceptions,
  unityComponents,
  designReference,
  formField,
};
