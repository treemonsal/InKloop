import type { AppData, Notebook, Page, Submission } from "./model";
import { findPage, mapNotebook, mapPage } from "./updates";

// Every change to notebooks and pages as a pure function of the latest data.
// A delayed caller (a toast action, an answer from the chat) therefore never
// writes back an old state.

/** The page a notebook opens with: where it was left, else the first one. */
const firstShown = (n?: Notebook) =>
  n?.pages.find((p) => p.id === n.lastPageId)?.id ?? n?.pages[0].id ?? "";

export function addNotebook(d: AppData, n: Notebook): AppData {
  return {
    ...d,
    notebooks: [...d.notebooks, n],
    activeNotebook: n.id,
    activePage: firstShown(n),
  };
}

export function openNotebook(d: AppData, id: string): AppData {
  const n = d.notebooks.find((n) => n.id === id);
  if (!n || d.activeNotebook === id) return d;
  return { ...d, activeNotebook: id, activePage: firstShown(n) };
}

export function removeNotebook(d: AppData, id: string): AppData {
  const notebooks = d.notebooks.filter((n) => n.id !== id);
  if (d.activeNotebook !== id) return { ...d, notebooks };
  return {
    ...d,
    notebooks,
    activeNotebook: notebooks[0]?.id ?? "",
    activePage: firstShown(notebooks[0]),
  };
}

/** Undoes `removeNotebook`. `before` is the state it was removed from. */
export function restoreNotebook(
  d: AppData,
  id: string,
  before: AppData,
): AppData {
  const index = before.notebooks.findIndex((n) => n.id === id);
  if (index < 0 || d.notebooks.some((n) => n.id === id)) return d;
  const notebooks = [...d.notebooks];
  notebooks.splice(index, 0, before.notebooks[index]);
  const next = { ...d, notebooks };
  return before.activeNotebook === id || !d.activeNotebook
    ? { ...next, activeNotebook: id, activePage: before.activePage }
    : next;
}

/** Opens a page, in whichever notebook it is. */
export function openPage(d: AppData, pageId: string): AppData {
  const home = findPage(d, pageId)?.notebook;
  if (!home) return d;
  return {
    ...mapNotebook(d, home.id, (n) => ({ ...n, lastPageId: pageId })),
    activeNotebook: home.id,
    activePage: pageId,
  };
}

/** Adds a page after `after`, or as the last one, and opens it. */
export function addPage(
  d: AppData,
  notebookId: string,
  page: Page,
  after?: string,
): AppData {
  return openPage(
    mapNotebook(d, notebookId, (n) => {
      const pages = [...n.pages];
      const index = pages.findIndex((p) => p.id === after);
      pages.splice(index < 0 ? pages.length : index + 1, 0, page);
      return { ...n, pages };
    }),
    page.id,
  );
}

/** Removes a page. A notebook never stays empty: `blank` takes the last place. */
export function removePage(d: AppData, pageId: string, blank: Page): AppData {
  const home = findPage(d, pageId)?.notebook;
  if (!home) return d;
  const index = home.pages.findIndex((p) => p.id === pageId);
  const pages = home.pages.filter((p) => p.id !== pageId);
  if (!pages.length) pages.push(blank);
  const next = pages[Math.max(0, index - 1)].id;
  return {
    ...mapNotebook(d, home.id, (n) => ({
      ...n,
      pages,
      lastPageId: n.lastPageId === pageId ? next : n.lastPageId,
    })),
    activePage: d.activePage === pageId ? next : d.activePage,
  };
}

/** Undoes `removePage` in the notebook it was removed from. */
export function restorePage(
  d: AppData,
  notebookId: string,
  page: Page,
  index: number,
  blankId: string,
): AppData {
  const home = d.notebooks.find((n) => n.id === notebookId);
  if (!home || home.pages.some((p) => p.id === page.id)) return d;
  // The stand-in for the last page goes again if it is unused.
  const pages = home.pages.filter(
    (p) =>
      p.id !== blankId || p.strokes.length || p.task || p.submissions.length,
  );
  pages.splice(Math.min(index, pages.length), 0, page);
  return {
    ...mapNotebook(d, home.id, (n) => ({
      ...n,
      pages,
      lastPageId: page.id,
    })),
    activePage: d.activeNotebook === home.id ? page.id : d.activePage,
  };
}

/** Changes a page and marks it as edited now. */
export function editPage(
  d: AppData,
  pageId: string,
  patch: Partial<Page>,
): AppData {
  const home = findPage(d, pageId)?.notebook;
  if (!home) return d;
  return mapPage(d, home.id, pageId, (p) => ({
    ...p,
    ...patch,
    updatedAt: Date.now(),
  }));
}

export function addSubmission(
  d: AppData,
  pageId: string,
  s: Submission,
): AppData {
  const page = findPage(d, pageId)?.page;
  return page
    ? editPage(d, pageId, { submissions: [...page.submissions, s] })
    : d;
}
