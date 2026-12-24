import { PAGE_H, PAGE_W, bounds } from "./ink";
import {
  interpolate,
  strokeBox,
  uid,
  type Box,
  type Point,
  type Stroke,
} from "./model";

// What the lasso does with ink, as pure functions of the page's strokes.

type Ids = ReadonlySet<string>;

/** Winding number: a loop that crosses itself still holds what it circles. */
function encloses(loop: Point[], p: Point) {
  let winding = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i],
      b = loop[(i + 1) % loop.length];
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y && b.y > p.y && side > 0) winding++;
    else if (a.y > p.y && b.y <= p.y && side < 0) winding--;
  }
  return winding !== 0;
}

/** Only its two ends are stored; in between, a line has to be sampled. */
const samples = ({ tool, points }: Stroke) =>
  tool === "line" && points.length > 1
    ? Array.from({ length: 9 }, (_, i) =>
        interpolate(points[0], points.at(-1)!, i / 8),
      )
    : points;

/** Strokes with at least half of their ink inside the loop. */
export function strokesInside(strokes: Stroke[], loop: Point[]): Ids {
  const area = bounds([{ points: loop }]);
  return new Set(
    strokes
      .filter((stroke) => {
        const box = strokeBox(stroke);
        if (
          box.x1 < area.x0 ||
          box.x0 > area.x1 ||
          box.y1 < area.y0 ||
          box.y0 > area.y1
        )
          return false;
        const points = samples(stroke);
        const inside = points.filter((p) => encloses(loop, p)).length;
        return inside * 2 >= points.length;
      })
      .map((stroke) => stroke.id),
  );
}

/** The part of a move that keeps `box` on the page. */
export const moveWithin = (box: Box, dx: number, dy: number) => ({
  dx: Math.max(-box.x0, Math.min(PAGE_W - box.x1, dx)),
  dy: Math.max(-box.y0, Math.min(PAGE_H - box.y1, dy)),
});

const moved = (stroke: Stroke, dx: number, dy: number): Stroke => ({
  ...stroke,
  points: stroke.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
});

export const moveStrokes = (
  strokes: Stroke[],
  ids: Ids,
  dx: number,
  dy: number,
) => strokes.map((s) => (ids.has(s.id) ? moved(s, dx, dy) : s));

export const recolorStrokes = (strokes: Stroke[], ids: Ids, color: string) =>
  strokes.map((s) => (ids.has(s.id) ? { ...s, color } : s));

export const removeStrokes = (strokes: Stroke[], ids: Ids) =>
  strokes.filter((s) => !ids.has(s.id));

const COPY_GAP = 24;
/** Copies on top, below their originals or wherever else there is room. */
export function copyStrokes(strokes: Stroke[], ids: Ids): Stroke[] {
  const originals = strokes.filter((s) => ids.has(s.id));
  const box = bounds(originals);
  const line = box.y1 - box.y0 + COPY_GAP;
  let step = { dx: 0, dy: line };
  if (box.y1 + line > PAGE_H) {
    if (box.y0 >= line) step = { dx: 0, dy: -line };
    else {
      // A nearly full page can have less than one gap on every side.
      // Move the entire group together, even if it can only shift a little.
      const right = PAGE_W - box.x1,
        below = PAGE_H - box.y1;
      const horizontal = right >= box.x0 ? COPY_GAP : -COPY_GAP;
      const vertical = below >= box.y0 ? COPY_GAP : -COPY_GAP;
      step =
        Math.max(right, box.x0) >= COPY_GAP ||
        Math.max(right, box.x0) >= Math.max(below, box.y0)
          ? moveWithin(box, horizontal, 0)
          : moveWithin(box, 0, vertical);
    }
  }
  return originals.map((s) => ({ ...moved(s, step.dx, step.dy), id: uid() }));
}
