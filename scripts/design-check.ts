/*
 * Checks the fixed design rules. Run: npm run design (also part of npm test).
 * Folders, mascot files and accepted exceptions are listed in design-rules.json.
 * The same file is used in Kalo, Inkloop and MyStyle: change it in all three.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type Finding = {
  file: string;
  line: number;
  rule: string;
  text: string;
};
type Exception = {
  file: string;
  rule: string;
  text: string;
  max: number;
  why: string;
};
type Rules = {
  document: string;
  paths: string[];
  mascots: string[];
  exceptions: Exception[];
};

const COLOUR =
  /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/gi;

const PATTERNS: [rule: string, pattern: RegExp][] = [
  [
    "Serifenschrift",
    /(?<!sans-|--)\bserif\b(?!-)|Georgia|Playfair|Fraunces|Source Serif|New York|\bLora\b/g,
  ],
  ["Schreibschrift", /\bcursive\b/g],
  [
    "Farbstrich am Rand",
    /border-(?:left|right|inline-start|inline-end):\s*(?:[2-9]|\d\d)(?:\.\d+)?px\s+solid/g,
  ],
  ["Gesperrte Grossbuchstaben", /text-transform:\s*uppercase/g],
  ["3D-Kante", /(?:box-shadow:|,)\s*0 [2-9]px 0 (?!0\b|-)[^\s;,]+/g],
  ["Radialverlauf", /radial-gradient\(/g],
  ["Verlaufstext", /background-clip:\s*text/g],
  [
    "Gestrichelte Trennlinie",
    /border-(?:top|bottom)[^;:{}]*:[^;{}]*\bdashed\b/g,
  ],
  ["Glitzerstern", /\b(?:Sparkles?|WandSparkles|Wand2?)\b|[✦✨✧★☆]/g],
  ["Emoji", /\p{Emoji_Presentation}/gu],
];

/** Which rule a colour breaks, or null. */
export function colourRule(
  red: number,
  green: number,
  blue: number,
): string | null {
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const spread = high - low;
  if (spread === 0) return null;
  const sector =
    high === red
      ? (green - blue) / spread
      : high === green
        ? (blue - red) / spread + 2
        : (red - green) / spread + 4;
  const hue = (sector * 60 + 360) % 360;
  const light = (high + low) / 510;
  const saturation = spread / (255 * (1 - Math.abs(2 * light - 1)));
  if (light > 0.8 && hue >= 20 && hue <= 75 && spread >= 7) return "Creme";
  if (light < 0.3 && hue >= 10 && hue <= 60 && spread >= 8 && saturation < 0.5)
    return "Braun";
  if (
    light >= 0.38 &&
    light <= 0.68 &&
    hue >= 5 &&
    hue <= 24 &&
    saturation >= 0.35 &&
    saturation <= 0.8
  )
    return "Ziegelrot";
  if (
    light > 0.3 &&
    light < 0.85 &&
    hue >= 245 &&
    hue <= 300 &&
    saturation > 0.35
  )
    return "Lila";
  if (spread >= 7 && spread <= 20) return "Getöntes Grau";
  return null;
}

function colourOf(match: RegExpMatchArray): [number, number, number] {
  if (!match[1]) return [Number(match[2]), Number(match[3]), Number(match[4])];
  const hex =
    match[1].length < 6
      ? [...match[1]].map((digit) => digit + digit).join("")
      : match[1];
  return [0, 2, 4].map((start) =>
    parseInt(hex.slice(start, start + 2), 16),
  ) as [number, number, number];
}

/** All breaches in one source text. Comments do not count. */
export function findIn(source: string, file: string): Finding[] {
  const blank = (comment: string) => comment.replace(/[^\n]/g, " ");
  const text = source
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(?<=^|\s)\/\/.*$/gm, blank);
  const found: Finding[] = [];
  const add = (rule: string, match: RegExpMatchArray) =>
    found.push({
      file,
      line: text.slice(0, match.index).split("\n").length,
      rule,
      text: match[0].replace(/\s+/g, " "),
    });
  for (const match of text.matchAll(COLOUR)) {
    const rule = colourRule(...colourOf(match));
    if (rule) add(rule, match);
  }
  for (const [rule, pattern] of PATTERNS)
    for (const match of text.matchAll(pattern)) add(rule, match);
  return found;
}

function filesIn(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name);
    return entry.isDirectory()
      ? filesIn(child)
      : /\.(css|tsx)$/.test(entry.name)
        ? [child]
        : [];
  });
}

/** Checks the project. An exception covers its text at most `max` times per file. */
export function checkProject(root: string): {
  findings: Finding[];
  rules: Rules;
} {
  const rules = JSON.parse(
    readFileSync(join(root, "scripts/design-rules.json"), "utf8"),
  ) as Rules;
  const left = rules.exceptions.map((exception) => exception.max);
  const findings = rules.paths
    .flatMap((path) => filesIn(join(root, path)))
    .map((path) => ({
      path,
      file: path.slice(root.length + 1).replaceAll("\\", "/"),
    }))
    .filter(({ file }) => !rules.mascots.includes(file))
    .flatMap(({ path, file }) => findIn(readFileSync(path, "utf8"), file))
    .filter((finding) => {
      const index = rules.exceptions.findIndex(
        (exception, position) =>
          left[position] > 0 &&
          exception.file === finding.file &&
          exception.rule === finding.rule &&
          exception.text.toLowerCase() === finding.text.toLowerCase(),
      );
      if (index < 0) return true;
      left[index] -= 1;
      return false;
    });
  return { findings, rules };
}

export const describe = ({ file, line, rule, text }: Finding) =>
  `${file}:${line}  ${rule}: ${text}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { findings, rules } = checkProject(
    dirname(dirname(fileURLToPath(import.meta.url))),
  );
  if (findings.length) {
    console.error(
      `${findings.map(describe).join("\n")}\n\n${findings.length} Verstoss/Verstösse gegen ${rules.document}`,
    );
    process.exitCode = 1;
  } else
    console.log(
      `Designregeln eingehalten (${rules.exceptions.length} Ausnahmen, siehe scripts/design-rules.json)`,
    );
}
