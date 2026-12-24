import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { eraseAlong, uid, type Point, type Stroke, type Paper } from "./model";
import {
  PAGE_H,
  PAGE_W,
  bounds,
  drawStroke,
  paintSvgStroke,
  repaintAround,
} from "./ink";
import {
  copyStrokes,
  moveStrokes,
  moveWithin,
  recolorStrokes,
  removeStrokes,
  strokesInside,
} from "./selection";
import { SelectionBar } from "./SelectionBar";
export const WRITING_PAUSE_MS = 1500;

/** Wider contacts are the side of the hand, not a fingertip. */
const PALM_PX = 42;
/** Right after the pen left the paper, a new contact is still the writing hand. */
const HAND_REST_MS = 350;
/** Room between circled ink and its frame, in page units. */
const FRAME_PAD = 10;
/** Even a single circled digit has to be easy to grab. */
const GRAB_PX = 44;
const NOTHING: ReadonlySet<string> = new Set();

type PaperTouch = Touch & { touchType?: "direct" | "stylus" };
type Contact = {
  x: number;
  y: number;
  startX: number;
  startY: number;
  palm: boolean;
};
export type Tool = "pen" | "marker" | "eraser" | "line" | "lasso";
type Props = {
  strokes: Stroke[];
  onChange: (s: Stroke[]) => void;
  onStrokeActive?: (active: boolean) => void;
  tool: Tool;
  color: string;
  width: number;
  onPageSwipe?: (direction: -1 | 1) => void;
  paper: Paper;
  zoom?: number;
  label?: string;
  disabled?: boolean;
};
export default function InkCanvas({
  strokes,
  onChange,
  onStrokeActive,
  tool,
  color,
  width,
  onPageSwipe,
  paper,
  zoom = 1,
  label = "Schreibfläche",
  disabled = false,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null),
    committedLayer = useRef<HTMLCanvasElement>(null),
    penLayer = useRef<HTMLCanvasElement>(null),
    penPreview = useRef({ id: "", count: 0 }),
    previewPath = useRef<SVGPathElement>(null),
    loopPath = useRef<SVGPathElement>(null),
    frameRect = useRef<SVGRectElement>(null),
    painted = useRef<Stroke[] | null>(null),
    live = useRef<Stroke | null>(null),
    eraserPoint = useRef<Point | null>(null),
    loop = useRef<Point[] | null>(null),
    held = useRef<{ from: Point; dx: number; dy: number } | null>(null),
    base = useRef(strokes),
    pointer = useRef<number | null>(null),
    pointerType = useRef(""),
    penBounds = useRef<DOMRect | null>(null),
    touches = useRef(new Map<number, Contact>()),
    nativeContacts = useRef(new Map<number, Contact>()),
    touchLocked = useRef(false),
    nativeHandledPointers = useRef(false),
    nativePairActive = useRef(false),
    pointerScroll = useRef({ x: 0, y: 0 }),
    lastPenUp = useRef(-Infinity),
    frame = useRef(0),
    pendingInk = useRef(new Set<string>()),
    unsmoothed = useRef<Stroke[]>([]),
    smoothingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    ),
    working = useRef<Stroke[]>(strokes);
  const change = useRef(onChange);
  change.current = onChange;
  const strokeActivity = useRef(onStrokeActive);
  strokeActivity.current = onStrokeActive;
  // Circled strokes by id, so the frame follows them through undo and redo.
  const [picked, setPicked] = useState(NOTHING),
    [moving, setMoving] = useState(false);
  const selected =
    tool === "lasso" && picked.size && !disabled
      ? strokes.filter((stroke) => picked.has(stroke.id))
      : [];
  const box = selected.length ? bounds(selected) : null;
  const outline = box && {
    x0: box.x0 - FRAME_PAD,
    y0: box.y0 - FRAME_PAD,
    x1: box.x1 + FRAME_PAD,
    y1: box.y1 + FRAME_PAD,
  };
  useEffect(() => {
    if (tool !== "lasso") setPicked(NOTHING);
  }, [tool]);
  /** The upper canvas at the size of the lower one, in page units. */
  const overlayContext = () => {
    const layer = committedLayer.current;
    const overlay = penLayer.current;
    const ctx = overlay?.getContext("2d");
    if (overlay && ctx && layer) {
      if (overlay.width !== layer.width || overlay.height !== layer.height) {
        overlay.width = layer.width;
        overlay.height = layer.height;
        penPreview.current = { id: "", count: 0 };
      }
      ctx.setTransform(
        overlay.width / PAGE_W,
        0,
        0,
        overlay.height / PAGE_H,
        0,
        0,
      );
      return ctx;
    }
  };
  const paintPenPreview = () => {
    // The ink held by the lasso lies on the same canvas.
    if (held.current) return;
    const active = live.current;
    const ctx = overlayContext();
    if (ctx) {
      const id = active?.tool === "pen" ? active.id : "";
      if (penPreview.current.id !== id) {
        ctx.clearRect(0, 0, PAGE_W, PAGE_H);
        penPreview.current = { id, count: 0 };
      }
      if (
        active?.tool === "pen" &&
        active.points.length > penPreview.current.count
      ) {
        const start = Math.max(0, penPreview.current.count - 1);
        drawStroke(
          ctx,
          { ...active, points: active.points.slice(start) },
          active.color,
          true,
        );
        penPreview.current.count = active.points.length;
      }
    }
  };
  const paint = () => {
    const layer = committedLayer.current;
    const previous = painted.current;
    const strokes = working.current;
    if (layer && (previous !== strokes || unsmoothed.current.length)) {
      const ctx = layer.getContext("2d");
      if (ctx) {
        ctx.setTransform(
          layer.width / PAGE_W,
          0,
          0,
          layer.height / PAGE_H,
          0,
          0,
        );
        const draw = (stroke: Stroke) =>
          drawStroke(
            ctx,
            stroke,
            stroke.color,
            pendingInk.current.has(stroke.id),
          );
        if (!previous) {
          ctx.clearRect(0, 0, PAGE_W, PAGE_H);
          strokes.forEach(draw);
        } else {
          const appended =
            previous.length <= strokes.length &&
            previous.every((stroke, index) => strokes[index] === stroke);
          if (appended && !unsmoothed.current.length)
            for (let i = previous.length; i < strokes.length; i++)
              draw(strokes[i]);
          else {
            const old = new Set(previous),
              now = new Set(strokes);
            repaintAround(
              ctx,
              [
                ...previous.filter((stroke) => !now.has(stroke)),
                ...strokes.filter((stroke) => !old.has(stroke)),
                ...unsmoothed.current,
              ],
              strokes,
              draw,
            );
          }
        }
        unsmoothed.current = [];
        painted.current = strokes;
      }
    }
    paintPenPreview();
    loopPath.current?.setAttribute(
      "d",
      loop.current
        ? "M" + loop.current.map((p) => `${p.x} ${p.y}`).join("L") + "Z"
        : "",
    );
    const active = live.current;
    if (previewPath.current) {
      if (active && active.tool !== "pen")
        paintSvgStroke(previewPath.current, active);
      else previewPath.current.removeAttribute("d");
    }
  };
  useLayoutEffect(() => {
    base.current = strokes;
    working.current = strokes;
    paint();
  }, [strokes]);
  useEffect(() => () => clearTimeout(smoothingTimer.current), []);
  const draw = useRef(paint);
  draw.current = paint;
  useLayoutEffect(() => {
    const layer = committedLayer.current;
    if (!layer) return;
    const resize = () => {
      const width = layer.getBoundingClientRect().width;
      if (!width) return;
      // Keep one Retina backing store with a fixed upper memory bound.
      const density = Math.min(
        2.25,
        Math.max(1, (width * window.devicePixelRatio) / PAGE_W),
      );
      const pixels = Math.round(PAGE_W * density);
      if (layer.width === pixels) return;
      layer.width = pixels;
      layer.height = Math.round(PAGE_H * density);
      painted.current = null;
      draw.current();
    };
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    const restoreContext = () => {
      painted.current = null;
      draw.current();
    };
    observer?.observe(layer);
    layer.addEventListener("contextrestored", restoreContext);
    window.addEventListener("resize", resize);
    resize();
    return () => {
      observer?.disconnect();
      layer.removeEventListener("contextrestored", restoreContext);
      window.removeEventListener("resize", resize);
    };
  }, []);
  /** Moves the circled ink onto the upper canvas, which then only shifts. */
  const lift = (from: Point) => {
    held.current = { from, dx: 0, dy: 0 };
    setMoving(true);
    working.current = removeStrokes(base.current, picked);
    paint();
    const ctx = overlayContext();
    if (!ctx) return;
    ctx.clearRect(0, 0, PAGE_W, PAGE_H);
    for (const stroke of selected)
      drawStroke(ctx, stroke, stroke.color, pendingInk.current.has(stroke.id));
    // Anything but the id of the next stroke has the canvas cleared for it.
    penPreview.current = { id: "held", count: 0 };
  };
  const drag = (p: Point) => {
    if (!held.current || !box) return;
    const { from } = held.current;
    const { dx, dy } = moveWithin(box, p.x - from.x, p.y - from.y);
    held.current = { from, dx, dy };
    if (penLayer.current)
      penLayer.current.style.transform = `translate(${(dx / PAGE_W) * 100}%, ${(dy / PAGE_H) * 100}%)`;
    frameRect.current?.setAttribute("transform", `translate(${dx} ${dy})`);
  };
  /** Lets go of the lasso and returns the strokes with the ink where it is. */
  const release = () => {
    const move = held.current;
    if (loop.current) setPicked(strokesInside(base.current, loop.current));
    loop.current = null;
    if (!move) return working.current;
    held.current = null;
    setMoving(false);
    if (penLayer.current) penLayer.current.style.transform = "";
    frameRect.current?.removeAttribute("transform");
    return move.dx || move.dy
      ? moveStrokes(base.current, picked, move.dx, move.dy)
      : base.current;
  };
  /** Ends the running contact and keeps everything written so far. */
  const settle = () => {
    const draft = live.current;
    const stroke =
      draft?.tool === "marker" && draft.points.length < 2 ? null : draft;
    const strokes = release();
    const result = stroke ? [...strokes, stroke] : strokes;
    const changed = result !== base.current;
    pointer.current = null;
    penBounds.current = null;
    strokeActivity.current?.(false);
    live.current = null;
    eraserPoint.current = null;
    if (stroke?.tool === "pen") pendingInk.current.add(stroke.id);
    base.current = result;
    working.current = result;
    paint();
    if (changed) change.current(result);
  };
  const settleOpen = useRef(settle);
  settleOpen.current = settle;
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      if (pointer.current !== null) settleOpen.current();
    },
    [],
  );
  useEffect(() => {
    // A hidden app can be frozen or ended without another pointer event. The
    // capture phase puts the stroke into the data before persistence saves it.
    const hide = () => {
      if (document.visibilityState === "hidden" && pointer.current !== null)
        flushSync(() => settleOpen.current());
    };
    window.addEventListener("visibilitychange", hide, true);
    return () => window.removeEventListener("visibilitychange", hide, true);
  }, []);
  useEffect(() => {
    if (disabled && pointer.current !== null) settleOpen.current();
  }, [disabled]);
  const redraw = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      paint();
    });
  };
  const point = (
    e: { clientX: number; clientY: number; pressure: number },
    rect: DOMRect,
    fallbackPressure = 0.5,
  ): Point => {
    return {
      x: Math.max(
        0,
        Math.min(PAGE_W, ((e.clientX - rect.left) / rect.width) * PAGE_W),
      ),
      y: Math.max(
        0,
        Math.min(PAGE_H, ((e.clientY - rect.top) / rect.height) * PAGE_H),
      ),
      p: e.pressure > 0 ? Math.min(1, e.pressure) : fallbackPressure,
    };
  };
  const erase = (p: Point) => {
    working.current = eraseAlong(
      working.current,
      eraserPoint.current ?? p,
      p,
      15,
    );
    eraserPoint.current = p;
  };
  const appendPoint = (p: Point) => {
    if (held.current) return drag(p);
    if (loop.current) {
      const last = loop.current.at(-1)!;
      if (Math.hypot(last.x - p.x, last.y - p.y) > 3) loop.current.push(p);
      return;
    }
    const stroke = live.current;
    if (!stroke) {
      erase(p);
      return;
    }
    const last = stroke.points.at(-1)!;
    const minimum =
      stroke.tool === "marker" && stroke.points.length === 1
        ? 2
        : stroke.tool === "pen"
          ? 0.12
          : 0.4;
    if (Math.hypot(last.x - p.x, last.y - p.y) <= minimum) return;
    if (stroke.tool === "line") stroke.points = [stroke.points[0], p];
    else stroke.points.push(p);
  };
  const scheduleSmoothing = () => {
    if (pendingInk.current.size) {
      clearTimeout(smoothingTimer.current);
      smoothingTimer.current = setTimeout(() => {
        if (pointer.current !== null) return;
        unsmoothed.current = working.current.filter((stroke) =>
          pendingInk.current.has(stroke.id),
        );
        pendingInk.current.clear();
        draw.current();
      }, WRITING_PAUSE_MS);
    }
  };
  const onSelection = (p: Point, rect: DOMRect) => {
    if (!box) return false;
    const unit = PAGE_W / rect.width;
    const reach = (from: number, to: number) =>
      Math.max(FRAME_PAD, (GRAB_PX * unit - (to - from)) / 2);
    const x = reach(box.x0, box.x1),
      y = reach(box.y0, box.y1);
    return (
      p.x >= box.x0 - x &&
      p.x <= box.x1 + x &&
      p.y >= box.y0 - y &&
      p.y <= box.y1 + y
    );
  };
  const begin = (e: PointerEvent<HTMLCanvasElement>, p: Point) => {
    clearTimeout(smoothingTimer.current);
    pointer.current = e.pointerId;
    pointerType.current = e.pointerType;
    penBounds.current =
      e.pointerType === "pen" ? e.currentTarget.getBoundingClientRect() : null;
    strokeActivity.current?.(true);
    working.current = base.current;
    if (tool === "lasso") {
      if (onSelection(p, e.currentTarget.getBoundingClientRect())) lift(p);
      else {
        setPicked(NOTHING);
        loop.current = [p];
      }
    } else if (tool === "eraser") erase(p);
    else
      live.current = {
        id: uid(),
        tool,
        color,
        width: tool === "marker" ? width * 7 : width,
        points: [p],
      };
    redraw();
  };
  const cancelFingerInk = () => {
    if (pointer.current === null || pointerType.current !== "touch") return;
    pointer.current = null;
    strokeActivity.current?.(false);
    live.current = null;
    eraserPoint.current = null;
    loop.current = null;
    release();
    working.current = base.current;
    scheduleSmoothing();
    redraw();
  };
  const fingers = () =>
    [...touches.current.values()].filter((touch) => !touch.palm);
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || e.button > 0) return;
    if (e.pointerType === "touch") {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      // The first finger on the glass: earlier ones ended without an event.
      if (e.isPrimary && touches.current.size) {
        if (pointerType.current === "touch" && pointer.current !== null)
          settle();
        touches.current.clear();
        touchLocked.current = false;
      }
      touches.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        palm:
          Math.min(e.width, e.height) > PALM_PX ||
          (pointer.current !== null && pointerType.current !== "touch"),
      });
      if (nativePairActive.current) nativeHandledPointers.current = true;
      const pair = fingers();
      if (pair.length >= 2) {
        cancelFingerInk();
        touchLocked.current = true;
        pointerScroll.current = { x: 0, y: 0 };
        for (const contact of pair) {
          contact.startX = contact.x;
          contact.startY = contact.y;
        }
      }
      return;
    }
    if (e.pointerType === "pen") {
      cancelFingerInk();
      for (const contacts of [touches.current, nativeContacts.current])
        for (const contact of contacts.values()) contact.palm = true;
      nativePairActive.current = false;
      pointerScroll.current = { x: 0, y: 0 };
      // There is only one Pencil. A new contact means Safari swallowed the end
      // of the last one; keep that stroke instead of ignoring all later ones.
      if (pointer.current !== null) settle();
    }
    if (pointer.current !== null) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    begin(e, point(e, e.currentTarget.getBoundingClientRect()));
  };
  const canTurnPage = Boolean(onPageSwipe) && zoom <= 1.01;
  const travel = ([first, second]: Contact[]) => {
    const ax = first.x - first.startX,
      ay = first.y - first.startY;
    const bx = second.x - second.startX,
      by = second.y - second.startY;
    return { ax, ay, bx, by, x: (ax + bx) / 2, y: (ay + by) / 2 };
  };
  const scrollWithFingers = (
    pair: Contact[],
    scroller: HTMLElement,
    previous: { x: number; y: number },
  ) => {
    const { ax, ay, bx, by, x, y } = travel(pair);
    if (
      Math.hypot(ax, ay) < 3 ||
      Math.hypot(bx, by) < 3 ||
      ax * bx + ay * by <= 0
    )
      return;
    if (canTurnPage && Math.abs(x) > Math.abs(y)) return;
    if (!canTurnPage) scroller.scrollLeft -= x - previous.x;
    scroller.scrollTop -= y - previous.y;
    previous.x = x;
    previous.y = y;
  };
  const turnPage = (pair: Contact[]) => {
    if (!canTurnPage) return;
    const { ax, bx, x, y } = travel(pair);
    if (
      Math.abs(x) >= 45 &&
      Math.abs(x) > Math.abs(y) * 1.25 &&
      Math.min(Math.abs(ax), Math.abs(bx)) >= 24 &&
      ax * bx > 0
    ) {
      onPageSwipe?.(x < 0 ? 1 : -1);
    }
  };

  const nativeGestures = useRef({
    cancelFingerInk,
    scrollWithFingers,
    turnPage,
    disabled,
  });
  nativeGestures.current = {
    cancelFingerInk,
    scrollWithFingers,
    turnPage,
    disabled,
  };

  useEffect(() => {
    const scroller = canvas.current?.closest<HTMLElement>(
      ".paper-scroll, .sample-surface",
    );
    if (!scroller) return;

    const contacts = nativeContacts.current;
    let previous = { x: 0, y: 0 };
    const fingertips = () =>
      [...contacts.entries()].filter(([, contact]) => !contact.palm);
    const movingPair = () =>
      fingertips()
        .sort(
          ([, a], [, b]) =>
            Math.hypot(b.x - b.startX, b.y - b.startY) -
            Math.hypot(a.x - a.startX, a.y - a.startY),
        )
        .slice(0, 2);
    const track = (event: TouchEvent) => {
      if (nativeGestures.current.disabled) return;
      const localTouches = Array.from(
        event.changedTouches as ArrayLike<PaperTouch>,
      ).filter(
        ({ target }) =>
          target instanceof window.Element &&
          scroller.contains(target) &&
          // Buttons on the page need the click Safari makes from the touch.
          !target.closest("button"),
      );
      if (!localTouches.length) return;
      // Suppress Safari's selection gesture even for native Pencil touches.
      // Pointer events still provide the ink; only fingers enter gesture tracking.
      if (
        (event.type === "touchstart" || event.type === "touchmove") &&
        event.cancelable
      )
        event.preventDefault();
      const changes = localTouches.filter(
        (touch) => touch.touchType !== "stylus",
      );
      if (!changes.length) return;
      const finished =
        event.type === "touchend" || event.type === "touchcancel";
      const penActive =
        pointer.current !== null && pointerType.current === "pen";
      for (const { identifier: id, clientX: x, clientY: y } of changes) {
        // What lies on the glass while the pen writes is the writing hand, and
        // stays it until it is lifted.
        if (event.type === "touchstart")
          contacts.set(id, { x, y, startX: x, startY: y, palm: penActive });
        const contact = contacts.get(id);
        if (contact) {
          contact.x = x;
          contact.y = y;
        }
      }
      if (finished) {
        const pair = movingPair();
        if (
          event.type === "touchend" &&
          nativePairActive.current &&
          pair.length === 2 &&
          changes.some((t) => pair.some(([id]) => id === t.identifier))
        ) {
          nativeGestures.current.turnPage(pair.map(([, contact]) => contact));
        }
        for (const { identifier } of changes) contacts.delete(identifier);
        if (!fingertips().length) nativePairActive.current = false;
        return;
      }

      if (
        event.type === "touchstart" &&
        !nativePairActive.current &&
        fingertips().length >= 2
      ) {
        nativePairActive.current = true;
        nativeHandledPointers.current = touches.current.size > 0;
        nativeGestures.current.cancelFingerInk();
        for (const contact of contacts.values()) {
          contact.startX = contact.x;
          contact.startY = contact.y;
        }
        previous = { x: 0, y: 0 };
      }
      const pair = movingPair();
      if (event.type === "touchmove" && pair.length === 2)
        nativeGestures.current.scrollWithFingers(
          pair.map(([, contact]) => contact),
          scroller,
          previous,
        );
    };
    const preventSelection = (event: Event) => event.preventDefault();
    const suppress = ["selectstart", "contextmenu", "dragstart"];
    for (const name of suppress)
      scroller.addEventListener(name, preventSelection);
    for (const name of [
      "touchstart",
      "touchmove",
      "touchend",
      "touchcancel",
    ] as const)
      scroller.addEventListener(name, track, { passive: false });
    return () => {
      for (const name of suppress)
        scroller.removeEventListener(name, preventSelection);
      for (const name of [
        "touchstart",
        "touchmove",
        "touchend",
        "touchcancel",
      ] as const)
        scroller.removeEventListener(name, track);
    };
  }, []);

  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      const contact = touches.current.get(e.pointerId);
      if (!contact || contact.palm || nativePairActive.current) return;
      e.preventDefault();
      contact.x = e.clientX;
      contact.y = e.clientY;
      if (pointer.current !== null && pointerType.current !== "touch") return;
      const pair = fingers();
      if (pair.length === 2) {
        const scroller = e.currentTarget.closest<HTMLElement>(
          ".paper-scroll, .sample-surface",
        );
        if (scroller && !nativeHandledPointers.current)
          scrollWithFingers(pair, scroller, pointerScroll.current);
        return;
      }
      if (
        pair.length !== 1 ||
        touchLocked.current ||
        e.timeStamp - lastPenUp.current < HAND_REST_MS
      )
        return;
      if (pointer.current === null) {
        if (
          Math.hypot(contact.x - contact.startX, contact.y - contact.startY) < 2
        )
          return;
        begin(
          e,
          point(
            {
              clientX: contact.startX,
              clientY: contact.startY,
              pressure: e.pressure,
            },
            e.currentTarget.getBoundingClientRect(),
          ),
        );
      }
    }
    if (pointer.current !== e.pointerId) return;
    e.preventDefault();
    const coalesced = e.nativeEvent.getCoalescedEvents?.();
    const rect = penBounds.current ?? e.currentTarget.getBoundingClientRect();
    for (const event of coalesced?.length ? coalesced : [e]) {
      appendPoint(point(event, rect));
    }
    if (live.current?.tool === "pen") paintPenPreview();
    else redraw();
  };
  const finish = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      const released = touches.current.get(e.pointerId);
      if (released && e.type === "pointerup") {
        released.x = e.clientX;
        released.y = e.clientY;
      }
      const pair = fingers();
      touches.current.delete(e.pointerId);
      const nativeOwnsGesture =
        nativePairActive.current || nativeHandledPointers.current;
      if (!touches.current.size) nativeHandledPointers.current = false;
      if (!fingers().length) touchLocked.current = false;
      if (
        !nativeOwnsGesture &&
        e.type === "pointerup" &&
        released &&
        !released.palm &&
        pair.length === 2
      )
        turnPage(pair);
      // A tap next to the selection lets go of it.
      if (
        box &&
        pair.length === 1 &&
        !released?.palm &&
        pointer.current === null &&
        e.type === "pointerup" &&
        e.timeStamp - lastPenUp.current >= HAND_REST_MS &&
        !nativeOwnsGesture
      ) {
        const rect = e.currentTarget.getBoundingClientRect();
        if (!onSelection(point(e, rect), rect)) setPicked(NOTHING);
      }
      if (
        (nativeOwnsGesture || e.type !== "pointerup") &&
        pointer.current === e.pointerId
      )
        cancelFingerInk();
    }
    if (pointer.current !== e.pointerId) return;
    if (pointerType.current === "pen") lastPenUp.current = e.timeStamp;
    if (e.type === "pointerup") {
      appendPoint(
        point(
          e,
          e.currentTarget.getBoundingClientRect(),
          live.current?.points.at(-1)?.p,
        ),
      );
    }
    settle();
    scheduleSmoothing();
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const removeSelection = () => onChange(removeStrokes(strokes, picked));
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if ((e.target as Element).closest?.("input, textarea, dialog")) return;
    if (e.key === "Escape") setPicked(NOTHING);
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      removeSelection();
    }
  };
  const hasSelection = Boolean(box) && !moving;
  useEffect(() => {
    if (!hasSelection) return;
    const key = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [hasSelection]);
  return (
    <div
      className={`paper paper-${paper} ${disabled ? "paper-disabled" : ""}`}
      style={{ width: `${zoom * 100}%` }}
    >
      <div className="paper-margin" />
      <canvas
        ref={committedLayer}
        className="paper-ink"
        width={PAGE_W}
        height={PAGE_H}
        aria-hidden="true"
      />
      <canvas
        ref={penLayer}
        className="paper-ink"
        width={PAGE_W}
        height={PAGE_H}
        aria-hidden="true"
      />
      <svg
        className="paper-ink"
        viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path ref={previewPath} />
        <path ref={loopPath} className="lasso-loop" />
        {outline && (
          <rect
            ref={frameRect}
            className="lasso-frame"
            x={outline.x0}
            y={outline.y0}
            width={outline.x1 - outline.x0}
            height={outline.y1 - outline.y0}
            rx={8}
          />
        )}
      </svg>
      <canvas
        ref={canvas}
        width={1}
        height={1}
        draggable={false}
        aria-label={label}
        role="img"
        data-testid="ink-canvas"
        style={{ touchAction: "none" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      />
      {outline && !moving && (
        <SelectionBar
          box={outline}
          strokes={selected}
          onColor={(color) => onChange(recolorStrokes(strokes, picked, color))}
          onCopy={() => {
            const copies = copyStrokes(strokes, picked);
            onChange([...strokes, ...copies]);
            setPicked(new Set(copies.map((stroke) => stroke.id)));
          }}
          onRemove={removeSelection}
        />
      )}
    </div>
  );
}
