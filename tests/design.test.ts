import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkProject,
  colourRule,
  describe,
  findIn,
} from "../scripts/design-check.ts";

const rules = (source: string) =>
  findIn(source, "x.css").map((finding) => finding.rule);

test("the app keeps its fixed design rules", () => {
  const {
    findings,
    rules: { document },
  } = checkProject(
    fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, ""),
  );
  assert.deepEqual(findings.map(describe), [], `Verstösse gegen ${document}`);
});

test("the design check finds what makes an app look generated", () => {
  assert.deepEqual(
    rules("a { background: #f4ecdc; color: rgb(217 82 42 / 0.9) }"),
    ["Creme", "Ziegelrot"],
  );
  assert.deepEqual(
    rules("a { background: #3b2a1c; color: #8b5cf6; fill: #f7f5f0 }"),
    ["Braun", "Lila", "Creme"],
  );
  assert.deepEqual(
    rules("h3 { font-family: var(--missing, Georgia, serif) }"),
    ["Serifenschrift", "Serifenschrift"],
  );
  assert.deepEqual(
    rules(
      "a { border-left: 3px solid red; box-shadow: 0 4px 0 #000; text-transform: uppercase }",
    ),
    ["Farbstrich am Rand", "Gesperrte Grossbuchstaben", "3D-Kante"],
  );
  assert.deepEqual(
    rules("a { background:\n  radial-gradient(\n red, blue) }"),
    ["Radialverlauf"],
  );
  assert.deepEqual(
    rules("<Sparkles size={18} />\n<p>Geschafft \u{1f389}</p>"),
    ["Glitzerstern", "Emoji"],
  );
});

test("the design check leaves neutral greys, accents and comments alone", () => {
  const calm: [number, number, number][] = [
    [20, 20, 20],
    [28, 28, 30],
    [161, 161, 166],
    [255, 201, 77],
    [159, 196, 163],
    [10, 132, 255],
    [255, 143, 46],
  ];
  for (const colour of calm) {
    assert.equal(colourRule(...colour), null, colour.join(" "));
  }
  assert.deepEqual(
    rules(
      "/* Georgia, #f4ecdc */ a { font-family: system-ui, sans-serif; border-left: 1px solid; box-shadow: 0 2px 8px #000 }",
    ),
    [],
  );
});
