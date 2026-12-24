import {
  strokeBox,
  strokePath,
  type Box,
  type Notebook,
  type Point,
  type Sample,
  type Stroke,
  type Submission,
} from "./model";
export const PAGE_W = 900,
  PAGE_H = 1200;
/** Ink for the white paper of a submission; on screen the page is always dark. */
const ON_WHITE: Record<string, string> = {
  "#f4f5f7": "#222329",
  "#a9abb2": "#5c6069",
  "#a7c4ff": "#30518f",
  "#3976e8": "#2458ac",
  "#eee9df": "#242622",
  "#bfcaaf": "#4b633c",
  "#dfb18a": "#965724",
  "#a9bed7": "#315b88",
  "#c1acd6": "#704d91",
};
const onWhite = (stroke: Stroke) => ON_WHITE[stroke.color] ?? stroke.color;

type PathWriter = Pick<
  CanvasRenderingContext2D,
  "moveTo" | "lineTo" | "quadraticCurveTo" | "closePath"
> & {
  circle(x: number, y: number, radius: number): void;
};

function traceCurve(ctx: PathWriter, points: Point[]) {
  if (points.length > 2) {
    const [first, second] = points;
    ctx.lineTo((first.x + second.x) / 2, (first.y + second.y) / 2);
  }
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1];
    ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  const end = points.at(-1)!;
  ctx.lineTo(end.x, end.y);
}

function penRadius(point: Point, width: number) {
  return (width * (0.7 + 0.65 * point.p)) / 2;
}

function fillPenStroke(ctx: PathWriter, points: Point[], width: number) {
  // Rounded discs and the connections between them share the same winding.
  // Even a tight curl can then overlap itself without cutting a hole in the ink.
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const radius = penRadius(point, width);
    ctx.circle(point.x, point.y, radius);

    const next = points[i + 1];
    if (!next) break;
    const dx = next.x - point.x,
      dy = next.y - point.y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const nx = -dy / length,
      ny = dx / length;
    const nextRadius = penRadius(next, width);
    ctx.moveTo(point.x + nx * radius, point.y + ny * radius);
    ctx.lineTo(point.x - nx * radius, point.y - ny * radius);
    ctx.lineTo(next.x - nx * nextRadius, next.y - ny * nextRadius);
    ctx.lineTo(next.x + nx * nextRadius, next.y + ny * nextRadius);
    ctx.closePath();
  }
}

function traceStroke(path: PathWriter, stroke: Stroke, preview = false) {
  const points =
    stroke.tool === "pen" && !preview ? strokePath(stroke) : stroke.points;
  if (!points.length || (stroke.tool === "marker" && points.length < 2)) return;
  const first = points[0];
  if (points.length === 1) {
    path.circle(
      first.x,
      first.y,
      stroke.tool === "pen" ? penRadius(first, stroke.width) : stroke.width / 2,
    );
    return "fill";
  }
  if (stroke.tool === "pen") {
    fillPenStroke(path, points, stroke.width);
    return "fill";
  }
  path.moveTo(first.x, first.y);
  if (stroke.tool === "marker" && !stroke.flattened) {
    traceCurve(path, stroke.points);
  } else {
    for (const point of points.slice(1)) path.lineTo(point.x, point.y);
  }
  return "stroke";
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  color = stroke.color,
  preview = false,
) {
  ctx.save();
  ctx.lineCap = stroke.tool === "marker" ? "butt" : "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.globalAlpha = stroke.tool === "marker" ? 0.28 : 1;
  ctx.lineWidth = stroke.width;
  ctx.beginPath();
  const paint = traceStroke(
    {
      moveTo: (x, y) => ctx.moveTo(x, y),
      lineTo: (x, y) => ctx.lineTo(x, y),
      quadraticCurveTo: (x, y, endX, endY) =>
        ctx.quadraticCurveTo(x, y, endX, endY),
      closePath: () => ctx.closePath(),
      circle: (x, y, radius) => {
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      },
    },
    stroke,
    preview,
  );
  if (paint) ctx[paint]();
  ctx.restore();
}

/** Everything a stroke can colour: half its widest line and a soft edge. */
export function inkBox(stroke: Stroke): Box {
  const box = strokeBox(stroke);
  const edge = stroke.width * 0.7 + 1;
  return {
    x0: box.x0 - edge,
    y0: box.y0 - edge,
    x1: box.x1 + edge,
    y1: box.y1 + edge,
  };
}

/**
 * Redraws only the area around `changed`. Erasing and smoothing then cost as
 * much as the ink nearby, not as much as the whole page. The area is cut at
 * whole device pixels, so no seam remains; only edge smoothing varies slightly.
 */
export function repaintAround(
  ctx: CanvasRenderingContext2D,
  changed: Stroke[],
  strokes: Stroke[],
  draw: (stroke: Stroke) => void,
) {
  if (!changed.length) return;
  const { width, height } = ctx.canvas;
  const sx = width / PAGE_W,
    sy = height / PAGE_H;
  const area = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const stroke of changed) {
    const box = inkBox(stroke);
    area.x0 = Math.min(area.x0, box.x0);
    area.y0 = Math.min(area.y0, box.y0);
    area.x1 = Math.max(area.x1, box.x1);
    area.y1 = Math.max(area.y1, box.y1);
  }
  const left = Math.max(0, Math.floor(area.x0 * sx)),
    top = Math.max(0, Math.floor(area.y0 * sy)),
    right = Math.min(width, Math.ceil(area.x1 * sx)),
    bottom = Math.min(height, Math.ceil(area.y1 * sy));
  if (right <= left || bottom <= top) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  ctx.clearRect(left, top, right - left, bottom - top);
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  for (const stroke of strokes) {
    const box = inkBox(stroke);
    if (
      box.x1 * sx >= left &&
      box.x0 * sx <= right &&
      box.y1 * sy >= top &&
      box.y0 * sy <= bottom
    )
      draw(stroke);
  }
  ctx.restore();
}

export function paintSvgStroke(path: SVGPathElement, stroke: Stroke) {
  const commands: string[] = [];
  const point = (...values: number[]) =>
    values.map((n) => Math.round(n * 1000) / 1000).join(" ");
  const paint = traceStroke(
    {
      moveTo: (x, y) => commands.push("M" + point(x, y)),
      lineTo: (x, y) => commands.push("L" + point(x, y)),
      quadraticCurveTo: (x, y, endX, endY) =>
        commands.push("Q" + point(x, y, endX, endY)),
      closePath: () => commands.push("Z"),
      circle: (x, y, r) => {
        const radius = point(r, r);
        commands.push(
          "M" + point(x + r, y),
          "A" + radius + " 0 1 1 " + point(x - r, y),
          "A" + radius + " 0 1 1 " + point(x + r, y),
          "Z",
        );
      },
    },
    stroke,
    true,
  );
  path.setAttribute("d", commands.join(""));
  path.setAttribute("fill", paint === "fill" ? stroke.color : "none");
  path.setAttribute("stroke", paint === "stroke" ? stroke.color : "none");
  path.setAttribute("stroke-width", String(stroke.width));
  path.setAttribute(
    "stroke-linecap",
    stroke.tool === "marker" ? "butt" : "round",
  );
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("opacity", stroke.tool === "marker" ? "0.28" : "1");
}

function wrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  line = 26,
) {
  let top = y;
  for (const paragraph of text.split("\n")) {
    let row = "";
    for (const word of paragraph.split(" ")) {
      const test = row ? row + " " + word : word;
      if (ctx.measureText(test).width > maxWidth && row) {
        ctx.fillText(row, x, top);
        top += line;
        row = word;
      } else row = test;
    }
    ctx.fillText(row, x, top);
    top += line;
  }
  return top;
}
/** A file name every system accepts: "Französisch" becomes "franzoesisch". */
export function imageName(subject: string) {
  const slug = subject
    .toLowerCase()
    .replace(/[äöü]/g, (c) => ({ ä: "ae", ö: "oe", ü: "ue" })[c] ?? c)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `inkloop-${slug || "antwort"}.png`;
}

export async function submissionImage(
  n: Notebook,
  s: Submission,
  samples: Sample[],
): Promise<Blob> {
  const height = 1360 + samples.length * 240;
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Das Seitenbild konnte nicht erstellt werden.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 1000, height);
  ctx.fillStyle = "#252923";
  ctx.font = "600 22px system-ui";
  ctx.fillText(`INKLOOP · ${n.subject}`, 50, 48);
  ctx.font = "15px system-ui";
  ctx.fillStyle = "#666";
  ctx.fillText("MEINE ANTWORT · Handschrift unverändert", 50, 78);
  ctx.save();
  ctx.translate(50, 110);
  for (const st of s.strokes) drawStroke(ctx, st, onWhite(st));
  ctx.restore();
  let y = 1360;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    ctx.fillStyle = "#f3f3ef";
    ctx.fillRect(0, y, 1000, 240);
    ctx.fillStyle = "#444";
    ctx.font = "600 17px system-ui";
    wrappedText(
      ctx,
      `REFERENZ ${i + 1} · Vorgabe: ${sample.label}`,
      35,
      y + 30,
      930,
      24,
    );
    if (sample.strokes.length) {
      const { x0: minX, y0: minY, x1: maxX, y1: maxY } = bounds(sample.strokes);
      const scale = Math.min(
        930 / Math.max(100, maxX - minX),
        130 / Math.max(50, maxY - minY),
      );
      ctx.save();
      ctx.translate(35, y + 86);
      ctx.scale(scale, scale);
      ctx.translate(-minX + 10, -minY + 10);
      for (const st of sample.strokes) drawStroke(ctx, st, onWhite(st));
      ctx.restore();
    }
    y += 240;
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Bildexport fehlgeschlagen."))),
      "image/png",
    ),
  );
}
export function bounds(strokes: Pick<Stroke, "points">[]): Box {
  let x0 = PAGE_W,
    y0 = PAGE_H,
    x1 = 0,
    y1 = 0;
  for (const s of strokes)
    for (const p of s.points) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  return { x0, y0, x1, y1 };
}
export function thumbnail(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  canvas.width = 180;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(0.2, 0.2);
  for (const s of strokes) drawStroke(ctx, s);
}
