import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { Copy, Trash2 } from "lucide-react";
import type { Box, Stroke } from "./model";
import { PAGE_H, PAGE_W } from "./ink";
import { INK_NAMES, INK_PALETTE } from "./palette";
import { IconButton } from "./ui";

const GAP = 8;

/** What can be done with the circled ink, right next to it. */
export function SelectionBar({
  box,
  strokes,
  onColor,
  onCopy,
  onRemove,
}: {
  box: Box;
  strokes: Stroke[];
  onColor: (color: string) => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const place = () => {
    const el = bar.current,
      paper = el?.parentElement?.getBoundingClientRect(),
      scroller = el?.closest(".paper-scroll");
    if (!el || !paper || !scroller) return;
    // Below the ink, where a page is usually still empty; else above it. Always
    // in the part of the page that is on the screen.
    const view = scroller.getBoundingClientRect();
    const top =
      view.top + parseFloat(window.getComputedStyle(scroller).paddingTop) + GAP;
    const bottom = Math.min(view.bottom, paper.bottom) - el.offsetHeight - GAP;
    const below = paper.top + (box.y1 / PAGE_H) * paper.height + GAP;
    const above =
      paper.top + (box.y0 / PAGE_H) * paper.height - el.offsetHeight - GAP;
    const y =
      below <= bottom
        ? Math.max(top, below)
        : Math.max(top, Math.min(bottom, above));
    const middle = paper.left + ((box.x0 + box.x1) / 2 / PAGE_W) * paper.width;
    const x = Math.max(
      view.left + GAP,
      Math.min(view.right - el.offsetWidth - GAP, middle - el.offsetWidth / 2),
    );
    el.style.left = `${x - paper.left}px`;
    el.style.top = `${y - paper.top}px`;
  };
  useLayoutEffect(place);
  const latest = useRef(place);
  latest.current = place;
  useEffect(() => {
    const reposition = () => latest.current();
    const scroller = bar.current?.closest(".paper-scroll");
    scroller?.addEventListener("scroll", reposition, { passive: true });
    window.addEventListener("resize", reposition);
    return () => {
      scroller?.removeEventListener("scroll", reposition);
      window.removeEventListener("resize", reposition);
    };
  }, []);
  return (
    <div
      className="selection-bar"
      role="toolbar"
      aria-label="Auswahl"
      ref={bar}
    >
      {INK_PALETTE.map((color, i) => {
        const current = strokes.every((s) => s.color === color);
        return (
          <button
            key={color}
            className={`swatch-choice ${current ? "selected" : ""}`}
            aria-label={`Auswahl ${INK_NAMES[i]}`}
            aria-pressed={current}
            style={{ "--ink": color } as CSSProperties}
            onClick={() => onColor(color)}
          />
        );
      })}
      <span className="capsule-divider" aria-hidden="true" />
      <IconButton label="Auswahl duplizieren" onClick={onCopy}>
        <Copy />
      </IconButton>
      <IconButton label="Auswahl löschen" onClick={onRemove}>
        <Trash2 />
      </IconButton>
    </div>
  );
}
