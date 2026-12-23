import { useState, type ReactNode } from "react";

/**
 * Klecks, a drop of ink whose tip writes a loop. Drawn on a 96 grid, moved in
 * klecks.css, still with reduced motion. He never sits on the writing surface
 * and never pretends that an AI is thinking.
 */
export const KLECKS_SCENES = [
  "write",
  "wave",
  "read",
  "cheer",
  "look",
  "sleep",
] as const;
export type KlecksScene = (typeof KLECKS_SCENES)[number] | "sad";

/** What he does on the shelf says something true about it. */
export function shelfScene({
  hour,
  unread,
  trouble,
  notebooks,
  started,
}: {
  hour: number;
  unread: number;
  trouble: boolean;
  notebooks: number;
  started: boolean;
}): KlecksScene {
  if (trouble) return "sad";
  if (unread) return "cheer";
  if (!notebooks) return "wave";
  if (hour >= 23 || hour < 5) return "sleep";
  return started ? "write" : "wave";
}

const INK = "#0b1220";
type Eyes = "open" | "happy" | "closed" | "down" | "up" | "sad";
type Pose = {
  eyes: Eyes;
  mouth: string;
  left: [number, number];
  right: [number, number];
  limp?: boolean;
  held?: ReactNode;
  front?: ReactNode;
};
const SMILE = "M44.4 68q3.6 3.1 7.2 0";
const drop = (x: number, y: number, size: number, className: string) => (
  <path
    className={className}
    d={`M${x} ${y - size * 1.6}c${size * 0.7} ${size} ${size} ${size * 1.2} ${size} ${size * 1.7}a${size} ${size} 0 0 1 ${-2 * size} 0c0 ${-size * 0.5} ${size * 0.3} ${-size * 0.7} ${size} ${-size * 1.7}z`}
  />
);
const letterZ = (x: number, y: number, size: number, className: string) => (
  <path
    className={className}
    d={`M${x} ${y}h${size}l${-size} ${size}h${size}`}
  />
);

const poses: Record<KlecksScene, Pose> = {
  write: { eyes: "up", mouth: SMILE, left: [18.5, 68], right: [77.5, 68] },
  wave: { eyes: "happy", mouth: SMILE, left: [18.5, 69], right: [80, 53] },
  read: {
    eyes: "down",
    mouth: SMILE,
    left: [25, 80],
    right: [71, 80],
    held: (
      <g>
        <path
          fill="#1f4fae"
          d="M22 72q13-3 26 2 13-5 26-2v19q-13-3-26 2-13-5-26-2z"
        />
        <path
          fill="#f4f2ec"
          d="M25 70q12-2 23 3 11-5 23-3v18q-12-2-23 3-11-5-23-3z"
        />
        <path
          className="kl-rule"
          d="M30 76q7-.5 13 1.5M30 82q7-.5 13 1.5M66 76q-7-.5-13 1.5M66 82q-7-.5-13 1.5"
        />
      </g>
    ),
  },
  cheer: {
    eyes: "happy",
    mouth: "open",
    left: [16, 51],
    right: [80, 51],
    front: (
      <g className="kl-splash">
        {drop(10, 32, 2.6, "kl-pink")}
        {drop(87, 32, 2.6, "kl-pink")}
        {drop(20, 18, 2, "kl-pale")}
        {drop(80, 17, 2, "kl-pale")}
      </g>
    ),
  },
  look: { eyes: "open", mouth: SMILE, left: [18.5, 68], right: [77.5, 68] },
  sleep: {
    eyes: "closed",
    mouth: "M46 68.5h4",
    left: [24, 80],
    right: [72, 80],
    limp: true,
    front: (
      <>
        {letterZ(82, 34, 6, "kl-z")}
        {letterZ(86, 19, 8, "kl-z kl-late")}
      </>
    ),
  },
  sad: {
    eyes: "sad",
    mouth: "M44 71q4-4 8 0",
    left: [21, 78],
    right: [75, 78],
    limp: true,
    front: drop(34, 71, 2.4, "kl-tear"),
  },
};

function Eye({ x, kind }: { x: number; kind: Eyes }) {
  if (kind === "happy")
    return <path className="kl-line" d={`M${x - 4} 62.5q4-5.5 8 0`} />;
  if (kind === "closed")
    return <path className="kl-line" d={`M${x - 4} 61q4 3.5 8 0`} />;
  const y = kind === "up" ? 58.5 : kind === "down" ? 63.5 : 61;
  return (
    <>
      {kind === "sad" && (
        <path
          className="kl-line"
          d={x < 48 ? `M${x - 5} 54.5l7-3.3` : `M${x + 5} 54.5l-7-3.3`}
        />
      )}
      <ellipse cx={x} cy={y} rx="3.6" ry={kind === "down" ? 4 : 5} fill={INK} />
      <circle cx={x + 1.1} cy={y - 2.1} r="1.25" fill="#fff" />
    </>
  );
}

export function Klecks({
  scene,
  size = 72,
}: {
  scene: KlecksScene;
  size?: number;
}) {
  const pose = poses[scene];
  return (
    <svg
      className="klecks"
      data-scene={scene}
      viewBox="0 0 96 96"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      {/* A new scene is a new group: a small squash instead of a hard cut. */}
      <g key={scene} className="kl-enter">
        <g className="kl-jump">
          <ellipse cx="37" cy="88" rx="7.5" ry="4.3" fill="#2c66d8" />
          <ellipse cx="59" cy="88" rx="7.5" ry="4.3" fill="#2c66d8" />
          <g className="kl-body">
            <g className="kl-tip">
              <path
                className="kl-loop"
                pathLength="1"
                d={
                  pose.limp
                    ? "M48.5 36C48 27 53 21 61 21C70 21 76 28 76 37C76 43 71 46 67.5 42.5"
                    : "M48.5 36C46 27 47 17 54 10.5C61 4 71 7 71 14.5C71 22 60 24 53 18.5C47 14 43 9 36 6.5"
                }
              />
              {!pose.limp && (
                <circle
                  className="kl-dot"
                  cx="27.5"
                  cy="7"
                  r="2.7"
                  fill="#a7c4ff"
                />
              )}
            </g>
            <ellipse
              cx={pose.left[0]}
              cy={pose.left[1]}
              rx="6"
              ry="5"
              fill="#2c66d8"
            />
            <path
              fill="#4c8dff"
              d="M48.5 28C52 40 76 45 76 66C76 80 64 89 48 89C32 89 20 80 20 66C20 45 45 40 48.5 28Z"
            />
            <path
              fill="#3476ee"
              d="M75.8 63C79 79 66 89 48 89C35 89 25 83.5 21.5 75C40 85 68 83 75.8 63Z"
            />
            <path className="kl-shine" d="M27.5 58.5C29.5 53 34 49.5 38.5 47" />
            <ellipse cx="29.5" cy="69.5" rx="4" ry="2.6" fill="#ff9db5" />
            <ellipse cx="66.5" cy="69.5" rx="4" ry="2.6" fill="#ff9db5" />
            <g className="kl-gaze">
              <g className="kl-eyes">
                <Eye x={38.5} kind={pose.eyes} />
                <Eye x={57.5} kind={pose.eyes} />
              </g>
            </g>
            {pose.mouth === "open" ? (
              <path fill={INK} d="M43.5 67h9a4.5 5 0 0 1-9 0z" />
            ) : (
              <path className="kl-line" d={pose.mouth} />
            )}
            {pose.held}
            {pose.held && (
              <ellipse
                cx={pose.left[0]}
                cy={pose.left[1]}
                rx="6"
                ry="5"
                fill="#2c66d8"
              />
            )}
            <ellipse
              className="kl-arm"
              cx={pose.right[0]}
              cy={pose.right[1]}
              rx="6"
              ry="5"
              fill="#2c66d8"
            />
          </g>
          {pose.front}
        </g>
      </g>
    </svg>
  );
}

/** Tapped, he does something else; the next visit starts with `scene` again. */
export function KlecksButton({
  scene,
  size,
}: {
  scene: KlecksScene;
  size?: number;
}) {
  const [played, setPlayed] = useState<KlecksScene | null>(null);
  const shown = played ?? scene;
  const list: readonly KlecksScene[] = KLECKS_SCENES;
  return (
    <button
      type="button"
      className="klecks-button"
      aria-label="Klecks antippen"
      onClick={() => setPlayed(list[(list.indexOf(shown) + 1) % list.length])}
    >
      <Klecks scene={shown} size={size} />
    </button>
  );
}
