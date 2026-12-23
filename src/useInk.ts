import { useRef, useState } from "react";
import type { Tool } from "./Canvas";
import { editPage } from "./edits";
import type { AppData, Stroke } from "./model";
import { INK_PALETTE } from "./palette";
import { findPage } from "./updates";

const MAX_STEPS = 60;
type Steps = { past: Stroke[][]; future: Stroke[][] };

/**
 * The pen in hand and, per page, the steps that can be undone. Lives above the
 * editor, so both survive a visit to the library.
 */
export function useInk(
  current: { current: AppData | null },
  update: (fn: (d: AppData) => AppData) => void,
) {
  const [tool, setTool] = useState<Tool>("pen"),
    [color, setColor] = useState(INK_PALETTE[0]),
    [width, setWidth] = useState(2.5),
    [history, setHistory] = useState<ReadonlyMap<string, Steps>>(new Map());
  // Delayed callers (a toast action) need the steps of now, not of their render.
  const steps = useRef(history);
  const remember = (next: ReadonlyMap<string, Steps>) => {
    steps.current = next;
    setHistory(next);
  };
  const of = (pageId: string) =>
    steps.current.get(pageId) ?? { past: [], future: [] };

  return {
    tool,
    setTool,
    color,
    setColor,
    width,
    setWidth,
    history,
    /** Takes over what the canvas has drawn. */
    write: (pageId: string, strokes: Stroke[]) => {
      const live = current.current && findPage(current.current, pageId)?.page;
      if (!live) return;
      const past = [...of(pageId).past, live.strokes].slice(-MAX_STEPS);
      remember(new Map(steps.current).set(pageId, { past, future: [] }));
      update((d) => editPage(d, pageId, { strokes }));
    },
    step: (pageId: string, direction: "undo" | "redo") => {
      const live = current.current && findPage(current.current, pageId)?.page;
      if (!live) return;
      const { past, future } = of(pageId);
      const strokes = (direction === "undo" ? past : future).at(-1);
      if (!strokes) return;
      remember(
        new Map(steps.current).set(
          pageId,
          direction === "undo"
            ? { past: past.slice(0, -1), future: [...future, live.strokes] }
            : { past: [...past, live.strokes], future: future.slice(0, -1) },
        ),
      );
      update((d) => editPage(d, pageId, { strokes }));
    },
    forget: (pageId?: string) => {
      const next = new Map(steps.current);
      if (pageId) next.delete(pageId);
      else next.clear();
      remember(next);
    },
  };
}
