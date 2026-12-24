import assert from "node:assert/strict";
import test from "node:test";
import type { Stroke } from "../src/model";
import {
  copyStrokes,
  moveStrokes,
  moveWithin,
  recolorStrokes,
  removeStrokes,
  strokesInside,
} from "../src/selection";

const stroke = (
  id: string,
  points: [number, number][],
  more: Partial<Stroke> = {},
): Stroke => ({
  id,
  tool: "pen",
  color: "#f4f5f7",
  width: 2.5,
  points: points.map(([x, y]) => ({ x, y, p: 0.5 })),
  ...more,
});
const loop = (...points: [number, number][]) =>
  points.map(([x, y]) => ({ x, y, p: 0.5 }));
const square = loop([100, 100], [300, 100], [300, 300], [100, 300]);

test("the lasso takes what lies mostly inside, whatever way it is drawn", () => {
  const strokes = [
    stroke("in", [
      [150, 150],
      [200, 200],
    ]),
    stroke("mostly", [
      [150, 250],
      [250, 250],
      [350, 250],
    ]),
    stroke("barely", [
      [280, 120],
      [320, 120],
      [360, 120],
    ]),
    stroke("out", [[400, 400]]),
    // The box of the loop holds it, the loop itself does not.
    stroke("corner", [[290, 290]]),
  ];
  const triangle = loop([100, 100], [300, 100], [100, 300]);
  assert.deepEqual([...strokesInside(strokes, triangle)], ["in"]);
  for (const way of [square, [...square].reverse()])
    assert.deepEqual(
      [...strokesInside(strokes, way)],
      ["in", "mostly", "corner"],
    );
});

test("a ruled line is judged along its length, not by its two ends", () => {
  const line = (x: number) =>
    stroke(
      "line",
      [
        [50, 200],
        [x, 200],
      ],
      { tool: "line" },
    );
  // Both ends stick out, most of the line is inside.
  assert.equal(strokesInside([line(340)], square).size, 1);
  assert.equal(strokesInside([line(800)], square).size, 0);
});

test("a loop that crosses itself still holds what it circles", () => {
  const twice = [...square, ...square];
  assert.equal(strokesInside([stroke("in", [[200, 200]])], twice).size, 1);
});

test("a tap selects nothing", () => {
  const dot = [stroke("dot", [[200, 200]])];
  assert.equal(strokesInside(dot, loop([200, 200])).size, 0);
});

test("moving stops at the edge of the page and leaves the originals alone", () => {
  const box = { x0: 100, y0: 100, x1: 300, y1: 200 };
  assert.deepEqual(moveWithin(box, 50, -60), { dx: 50, dy: -60 });
  assert.deepEqual(moveWithin(box, -500, 5000), { dx: -100, dy: 1000 });
  const strokes = [stroke("a", [[100, 100]]), stroke("b", [[200, 200]])];
  const next = moveStrokes(strokes, new Set(["a"]), 10, 20);
  assert.deepEqual(next[0].points, [{ x: 110, y: 120, p: 0.5 }]);
  assert.equal(next[1], strokes[1]);
  assert.equal(strokes[0].points[0].x, 100);
});

test("recolouring and removing touch only the selection", () => {
  const strokes = [stroke("a", [[1, 1]]), stroke("b", [[2, 2]])];
  const blue = recolorStrokes(strokes, new Set(["b"]), "#3976e8");
  assert.deepEqual(
    blue.map((s) => s.color),
    ["#f4f5f7", "#3976e8"],
  );
  assert.deepEqual(
    removeStrokes(strokes, new Set(["a"])).map((s) => s.id),
    ["b"],
  );
});

test("copies get their own ids and find room on the page", () => {
  const at = (y0: number, y1: number) => [
    stroke("a", [
      [100, y0],
      [200, y1],
    ]),
  ];
  const all = new Set(["a"]);
  const tops = (y0: number, y1: number) => {
    const [copy] = copyStrokes(at(y0, y1), all);
    assert.notEqual(copy.id, "a");
    for (const { x, y } of copy.points)
      assert.ok(x >= 0 && x <= 900 && y >= 0 && y <= 1200);
    return copy.points[0].y;
  };
  assert.ok(tops(100, 150) > 150, "below");
  assert.ok(tops(1100, 1190) < 1100 - 90, "above at the lower edge");
  assert.equal(tops(20, 1180), 20, "beside, when it fills the page");
});

test("a near-page-sized copy stays on the sheet without distorting the selection", () => {
  for (const [left, top, right, bottom] of [
    [2, 4, 898, 1199],
    [0, 0, 899, 1200],
    [1, 0, 900, 1200],
    [0, 0, 900, 1200],
  ]) {
    const originals = [
      stroke("a", [[left, top]]),
      stroke("b", [[right, bottom]]),
    ];
    const [a, b] = copyStrokes(originals, new Set(["a", "b"])).map(
      (s) => s.points[0],
    );
    assert.ok(a.x >= 0 && a.y >= 0 && b.x <= 900 && b.y <= 1200);
    assert.equal(b.x - a.x, right - left);
    assert.equal(b.y - a.y, bottom - top);
    if (right - left < 900 || bottom - top < 1200)
      assert.ok(a.x !== left || a.y !== top);
  }
});
