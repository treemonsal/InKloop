import type { BridgeEvent } from "./bridge";
import {
  receiveTask,
  type AppData,
  type Notebook,
  type Page,
  type Submission,
} from "./model";

// Immutable helpers. Untouched notebooks and pages keep their identity, which
// lets storage write only the pages that actually changed.
export function mapNotebook(
  d: AppData,
  id: string,
  fn: (n: Notebook) => Notebook,
): AppData {
  return {
    ...d,
    notebooks: d.notebooks.map((n) => (n.id === id ? fn(n) : n)),
  };
}

export function mapPage(
  d: AppData,
  notebookId: string,
  pageId: string,
  fn: (p: Page) => Page,
): AppData {
  return mapNotebook(d, notebookId, (n) => ({
    ...n,
    pages: n.pages.map((p) => (p.id === pageId ? fn(p) : p)),
  }));
}

function findPage(d: AppData, pageId: string) {
  for (const n of d.notebooks)
    for (const p of n.pages)
      if (p.id === pageId) return { notebook: n, page: p };
}

export function mapSubmission(
  d: AppData,
  pageId: string,
  submissionId: string,
  fn: (s: Submission) => Submission,
): AppData {
  const hit = findPage(d, pageId);
  if (!hit || !hit.page.submissions.some((s) => s.id === submissionId))
    return d;
  return mapPage(d, hit.notebook.id, pageId, (p) => ({
    ...p,
    submissions: p.submissions.map((s) => (s.id === submissionId ? fn(s) : s)),
  }));
}

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);
/** The own change wins; what this window left alone comes from the other. */
const pick = <T>(mine: T, base: T | undefined, theirs: T) =>
  same(mine, base) ? theirs : mine;

/**
 * Three-way merge by id. An entry only disappears if one window removed it and
 * the other one left it alone.
 */
function mergeList<T extends { id: string }>(
  mine: T[],
  base: T[],
  theirs: T[],
  both: (mine: T, base: T | undefined, theirs: T) => T,
) {
  const before = new Map(base.map((x) => [x.id, x]));
  const other = new Map(theirs.map((x) => [x.id, x]));
  const own = new Set(mine.map((x) => x.id));
  const touched = (x: T) =>
    !before.has(x.id) || !same(x, before.get(x.id) as T);
  return [
    ...mine.flatMap((x) => {
      const there = other.get(x.id);
      if (!there) return touched(x) ? [x] : [];
      return [touched(x) ? both(x, before.get(x.id), there) : there];
    }),
    ...theirs.filter((x) => !own.has(x.id) && touched(x)),
  ];
}

const mergeSubmission = (
  mine: Submission,
  base: Submission | undefined,
  theirs: Submission,
): Submission => ({
  ...mine,
  transcription: pick(
    mine.transcription,
    base?.transcription,
    theirs.transcription,
  ),
  feedback: pick(mine.feedback, base?.feedback, theirs.feedback),
  nextTask: pick(mine.nextTask, base?.nextTask, theirs.nextTask),
  handoff: pick(mine.handoff, base?.handoff, theirs.handoff),
});

const mergePage = (mine: Page, base: Page | undefined, theirs: Page): Page => ({
  ...mine,
  title: pick(mine.title, base?.title, theirs.title),
  task: pick(mine.task, base?.task, theirs.task),
  paper: pick(mine.paper, base?.paper, theirs.paper),
  language: pick(mine.language, base?.language, theirs.language),
  strokes: mergeList(
    mine.strokes,
    base?.strokes ?? [],
    theirs.strokes,
    (stroke) => stroke,
  ),
  submissions: mergeList(
    mine.submissions,
    base?.submissions ?? [],
    theirs.submissions,
    mergeSubmission,
  ),
  updatedAt: Math.max(mine.updatedAt, theirs.updatedAt),
});

function mergeNotebook(
  mine: Notebook,
  base: Notebook | undefined,
  theirs: Notebook,
): Notebook {
  const pages = mergeList(
    mine.pages,
    base?.pages ?? [],
    theirs.pages,
    mergePage,
  );
  return {
    ...mine,
    name: pick(mine.name, base?.name, theirs.name),
    subject: pick(mine.subject, base?.subject, theirs.subject),
    language: pick(mine.language, base?.language, theirs.language),
    chatUrl: pick(mine.chatUrl, base?.chatUrl, theirs.chatUrl),
    claudeUrl: pick(mine.claudeUrl, base?.claudeUrl, theirs.claudeUrl),
    pages: pages.length ? pages : mine.pages,
  };
}

/**
 * Combines this window's data with what another window saved since `base`, the
 * last state both had in common. Handwriting of either side is never dropped.
 */
export function mergeWindows(
  mine: AppData,
  base: AppData,
  theirs: AppData,
): AppData {
  const before = new Map(base.notebooks.map((n) => [n.id, n]));
  const other = new Map(theirs.notebooks.map((n) => [n.id, n]));
  const own = new Set(mine.notebooks.map((n) => n.id));
  const notebooks = [
    ...mine.notebooks.map((n) => {
      const there = other.get(n.id);
      if (!there) return n;
      return n === before.get(n.id)
        ? there
        : mergeNotebook(n, before.get(n.id), there);
    }),
    ...theirs.notebooks.filter(
      (n) => !own.has(n.id) && !same(n, before.get(n.id)),
    ),
  ];
  // Cursors start with the time, so the later one covers both windows.
  const bridgeCursor = [mine.bridgeCursor, theirs.bridgeCursor]
    .filter((cursor) => cursor !== undefined)
    .sort()
    .at(-1);
  const active =
    notebooks.find((n) => n.id === mine.activeNotebook) ?? notebooks[0];
  const page =
    active?.pages.find((p) => p.id === mine.activePage) ?? active?.pages[0];
  return {
    ...mine,
    ...(bridgeCursor === undefined ? {} : { bridgeCursor }),
    samples: pick(mine.samples, base.samples, theirs.samples),
    settings: pick(mine.settings, base.settings, theirs.settings),
    notebooks,
    activeNotebook: active?.id ?? "",
    activePage: page?.id ?? "",
  };
}

type BridgeNews = {
  responses: BridgeEvent[];
  tasks: BridgeEvent[];
};

/** Events that will visibly change this device's notebooks. */
export function bridgeNews(d: AppData, events: BridgeEvent[]): BridgeNews {
  return {
    responses: events.filter(
      (e) =>
        e.type === "response" &&
        !!e.pageId &&
        !!e.submissionId &&
        !!findPage(d, e.pageId)?.page.submissions.some(
          (s) => s.id === e.submissionId,
        ),
    ),
    tasks: events.filter(
      (e) =>
        e.type === "task" &&
        !!e.task &&
        d.notebooks.some(
          (n) => n.id === e.notebookId && !n.pages.some((p) => p.id === e.id),
        ),
    ),
  };
}

export function applyBridgeEvents(
  d: AppData,
  events: BridgeEvent[],
  cursor: string,
): AppData {
  if (d.bridgeCursor === cursor) return d;
  let next = d;
  for (const event of events) {
    if (event.type === "response" && event.pageId && event.submissionId)
      next = mapSubmission(next, event.pageId, event.submissionId, (s) => ({
        ...s,
        transcription: event.transcription || "",
        feedback: event.feedback || "",
        nextTask: event.nextTask || "",
        seen: false,
      }));
    if (event.type === "task" && event.task)
      next = receiveTask(
        next,
        event.notebookId,
        event.id,
        event.task,
        event.language,
      );
  }
  return { ...next, bridgeCursor: cursor };
}

/** "Heute", "Gestern" or a short Swiss date for the last edit of a notebook. */
export function lastEdited(n: Notebook, now = Date.now()) {
  const last = Math.max(...n.pages.map((p) => p.updatedAt));
  if (!Number.isFinite(last)) return "";
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const diff = Math.round((day(now) - day(last)) / 86400000);
  if (diff <= 0) return "Heute";
  if (diff === 1) return "Gestern";
  return new Date(last).toLocaleDateString("de-CH", {
    day: "numeric",
    month: "short",
  });
}

/** Time for today, date and time for anything older. */
export function shortTime(t: number, now = Date.now()) {
  const clock = new Date(t).toLocaleTimeString("de-CH", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (new Date(t).toDateString() === new Date(now).toDateString()) return clock;
  const day = new Date(t).toLocaleDateString("de-CH", {
    day: "numeric",
    month: "short",
  });
  return `${day}, ${clock}`;
}
