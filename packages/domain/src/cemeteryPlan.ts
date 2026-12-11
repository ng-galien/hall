import type { CemeteryControlPoint, CemeteryPlotOutline } from "@hall/contracts";

type Point = readonly [number, number];

const earthRadius = 6378137;

function toMercator([longitude, latitude]: Point): Point {
  const lambda = (longitude * Math.PI) / 180;
  const phi = (latitude * Math.PI) / 180;
  return [earthRadius * lambda, earthRadius * Math.log(Math.tan(Math.PI / 4 + phi / 2))];
}

function fromMercator([x, y]: Point): Point {
  return [
    ((x / earthRadius) * 180) / Math.PI,
    ((2 * Math.atan(Math.exp(y / earthRadius)) - Math.PI / 2) * 180) / Math.PI,
  ];
}

/** The plan counts y downwards; the map counts it upwards. */
const planUp = ([x, y]: Point): Point => [x, -y];

export type CemeteryPlanTransform = Readonly<{
  /** Plan point to longitude and latitude. */
  toMap: (point: Point) => Point;
  /** Distance on the ground, in metres, between each control point and its transformed plan point. */
  residualsInMetres: readonly number[];
  /** Ground metres for one plan unit. */
  metresPerPlanUnit: number;
}>;

// @implements-requirement HALL-FR-CEM-160
/**
 * Similarity (scale, rotation, translation) from the plan to the map, fitted by least squares in
 * Web Mercator from two control points or more.
 */
export function cemeteryPlanTransform(controlPoints: readonly CemeteryControlPoint[]): CemeteryPlanTransform | null {
  if (controlPoints.length < 2) return null;
  const sources = controlPoints.map((point) => planUp(point.plan));
  const targets = controlPoints.map((point) => toMercator(point.map));
  const count = controlPoints.length;
  const mean = (points: readonly Point[], axis: 0 | 1) => points.reduce((sum, point) => sum + point[axis], 0) / count;
  const [sx, sy, tx, ty] = [mean(sources, 0), mean(sources, 1), mean(targets, 0), mean(targets, 1)];
  let norm = 0;
  let cosine = 0;
  let sine = 0;
  sources.forEach(([x, y], index) => {
    const [u, v] = targets[index] ?? [0, 0];
    const [px, py, qx, qy] = [x - sx, y - sy, u - tx, v - ty];
    norm += px * px + py * py;
    cosine += px * qx + py * qy;
    sine += px * qy - py * qx;
  });
  if (norm === 0) return null;
  const a = cosine / norm;
  const b = sine / norm;
  const project = ([x, y]: Point): Point => {
    const [px, py] = [x - sx, y - sy];
    return [tx + a * px - b * py, ty + b * px + a * py];
  };
  const latitude = controlPoints.reduce((sum, point) => sum + point.map[1], 0) / count;
  const groundFactor = Math.cos((latitude * Math.PI) / 180);
  return {
    toMap: (point) => fromMercator(project(planUp(point))),
    residualsInMetres: sources.map((source, index) => {
      const [x, y] = project(source);
      const [u, v] = targets[index] ?? [x, y];
      return Math.hypot(x - u, y - v) * groundFactor;
    }),
    metresPerPlanUnit: Math.hypot(a, b) * groundFactor,
  };
}

/** The outline of a plot on the map. */
export function cemeteryOutlineOnMap(outline: CemeteryPlotOutline, transform: CemeteryPlanTransform) {
  return {
    type: "Polygon" as const,
    coordinates: outline.coordinates.map((ring) => ring.map((point) => transform.toMap(point) as [number, number])),
  };
}
