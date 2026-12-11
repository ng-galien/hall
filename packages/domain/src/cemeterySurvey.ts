import {
  type CemeteryPlotOutline,
  type CemeteryRecordedState,
  type CemeterySurvey,
  type CemeterySurveyFile,
  cemeterySurveyFileSchema,
} from "@hall/contracts";

export type CemeterySurveyIssue = Readonly<{ path: readonly (string | number)[]; message: string }>;
export type CemeterySurveyReading =
  | Readonly<{ ok: true; survey: CemeterySurvey }>
  | Readonly<{ ok: false; issues: readonly CemeterySurveyIssue[] }>;

const unnamed = /^sans nom indiqu[ée]$/i;
const free = /\blibre\b/i;
const reclaimed = /\breprise\b/i;
const places = /\b(\d{1,2})\s*places?\b/i;

/** A closed ring: the survey writes the corners once, GeoJSON repeats the first one at the end. */
function closedOutline(polygon: readonly (readonly [number, number])[]): CemeteryPlotOutline {
  const ring = polygon.map(([x, y]) => [x, y] as [number, number]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return { type: "Polygon", coordinates: [ring] };
}

// @implements-requirement HALL-FR-CEM-150
/** The recorded state and places a plot receives at creation, read from its mention. */
export function cemeterySurveyMentionReading(
  mention: string,
): Readonly<{ recordedState: CemeteryRecordedState; places: number | null }> {
  const count = places.exec(mention)?.[1];
  const placeCount = count === undefined ? null : Number(count);
  return {
    recordedState: free.test(mention) ? "free" : reclaimed.test(mention) ? "reclaimed" : "unidentified",
    places: placeCount !== null && placeCount >= 1 && placeCount <= 50 ? placeCount : null,
  };
}

// @implements-requirement HALL-FR-CEM-150
/** Reads the survey file as the importer stores it; the whole file is refused on any issue. */
export function readCemeterySurvey(file: CemeterySurveyFile): CemeterySurveyReading {
  const filePlots = Array.isArray(file) ? file : file.plots;
  const fileLandmarks = Array.isArray(file) ? undefined : file.landmarks;
  const issues: CemeterySurveyIssue[] = [];
  const seen = new Map<string, number>();
  const plots = filePlots.map((plot, index) => {
    const reference = plot.number.trim();
    const key = reference.toLowerCase();
    const previous = seen.get(key);
    if (previous !== undefined) {
      issues.push({ path: ["plots", index, "number"], message: `duplicate_number:${reference}:${previous}` });
    }
    seen.set(key, index);
    const mention = plot.source_note.trim();
    return {
      reference,
      handwrittenNumber: plot.handwritten,
      planName: unnamed.test(plot.name.trim()) ? "" : plot.name.trim(),
      mention,
      ...cemeterySurveyMentionReading(mention),
      outline: closedOutline(plot.polygon),
    };
  });
  if (plots.length === 0) issues.push({ path: ["plots"], message: "empty_survey" });
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    survey: {
      plots,
      landmarks:
        fileLandmarks === undefined
          ? null
          : fileLandmarks.map((landmark) => ({
              kind: landmark.kind,
              name: landmark.name.trim(),
              outline: closedOutline(landmark.polygon),
            })),
    },
  };
}

/** One refusal of a survey file, named by its line: the rank of the plot or landmark in the file, from 1. */
export type CemeterySurveyError = Readonly<{
  part: "plot" | "landmark" | "file";
  line: number | null;
  number: string | null;
  reason: "duplicateNumber" | "missingNumber" | "invalidOutline" | "invalidValue" | "emptySurvey" | "notASurvey";
  previousLine: number | null;
}>;
export type CemeterySurveyFileReading =
  | Readonly<{ ok: true; survey: CemeterySurvey }>
  | Readonly<{ ok: false; errors: readonly CemeterySurveyError[] }>;

const [plotListSchema, plotsWithLandmarksSchema] = cemeterySurveyFileSchema.options;

function lineNumber(entry: unknown): string | null {
  if (typeof entry !== "object" || entry === null || !("number" in entry)) return null;
  const value = (entry as { number: unknown }).number;
  return typeof value === "string" || typeof value === "number" ? String(value).trim() || null : null;
}

function itemsOf(body: unknown, part: "plots" | "landmarks"): readonly unknown[] {
  if (Array.isArray(body)) return part === "plots" ? body : [];
  if (typeof body !== "object" || body === null) return [];
  const items = (body as Record<string, unknown>)[part];
  return Array.isArray(items) ? items : [];
}

// @implements-requirement HALL-FR-CEM-150
/**
 * Reads a survey file as it was sent: the survey, or every refusal with its line, the number of that line and the
 * reason, so that the person corrects the file in one pass.
 */
export function readCemeterySurveyFile(body: unknown): CemeterySurveyFileReading {
  const bare = Array.isArray(body);
  const parsed = bare
    ? plotListSchema.safeParse(body)
    : typeof body === "object" && body !== null && "plots" in body
      ? plotsWithLandmarksSchema.safeParse(body)
      : null;
  if (parsed === null)
    return {
      ok: false,
      errors: [{ part: "file", line: null, number: null, reason: "notASurvey", previousLine: null }],
    };
  if (!parsed.success) {
    const errors = new Map<string, CemeterySurveyError>();
    for (const issue of parsed.error.issues) {
      const path = bare ? ["plots", ...issue.path] : issue.path;
      const [collection, index, field] = path;
      if ((collection !== "plots" && collection !== "landmarks") || typeof index !== "number") {
        errors.set(`file:${String(collection)}`, {
          part: "file",
          line: null,
          number: null,
          reason: "notASurvey",
          previousLine: null,
        });
        continue;
      }
      const part = collection === "plots" ? "plot" : "landmark";
      const number = part === "plot" ? lineNumber(itemsOf(body, "plots")[index]) : null;
      const reason =
        field === "polygon"
          ? "invalidOutline"
          : field === "number" && number === null
            ? "missingNumber"
            : "invalidValue";
      const key = `${part}:${index}:${reason}`;
      if (!errors.has(key)) errors.set(key, { part, line: index + 1, number, reason, previousLine: null });
    }
    return { ok: false, errors: [...errors.values()] };
  }
  const reading = readCemeterySurvey(parsed.data);
  if (reading.ok) return reading;
  return {
    ok: false,
    errors: reading.issues.map((issue) => {
      const [, index] = issue.path;
      if (issue.message.startsWith("duplicate_number:")) {
        const [, number = null, previous] = issue.message.split(":");
        return {
          part: "plot" as const,
          line: typeof index === "number" ? index + 1 : null,
          number,
          reason: "duplicateNumber" as const,
          previousLine: previous === undefined ? null : Number(previous) + 1,
        };
      }
      return { part: "file" as const, line: null, number: null, reason: "emptySurvey" as const, previousLine: null };
    }),
  };
}
