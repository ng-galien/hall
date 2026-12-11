import type { CemeteryPlotOutline, CemeteryRecordedState, CemeterySurvey, CemeterySurveyFile } from "@hall/contracts";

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
