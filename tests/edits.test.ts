import assert from "node:assert/strict";
import test from "node:test";
import {
  addPage,
  openNotebook,
  openPage,
  removeNotebook,
  removePage,
  restoreNotebook,
  restorePage,
} from "../src/edits";
import { imageName } from "../src/ink";
import { initialData, newPage, type AppData } from "../src/model";
import { mapNotebook, mergeWindows } from "../src/updates";

const titles = (d: AppData, book = 0) =>
  d.notebooks[book].pages.map((p) => p.title);
const withPages = (...names: string[]) => {
  const d = initialData();
  const pages = names.map((name) => newPage(name));
  d.notebooks[0].pages = pages;
  return { d: { ...d, activePage: pages[0].id }, pages };
};

test("a deleted notebook comes back to its place, also after other changes", () => {
  const before = initialData();
  const [first, second, third] = before.notebooks;
  const opened = openNotebook(before, second.id);
  const without = removeNotebook(opened, second.id);
  assert.equal(without.activeNotebook, first.id);
  assert.equal(without.activePage, first.pages[0].id);
  const renamed = mapNotebook(without, third.id, (n) => ({
    ...n,
    name: "Neu",
  }));
  const back = restoreNotebook(renamed, second.id, opened);
  assert.deepEqual(
    back.notebooks.map((n) => n.id),
    [first.id, second.id, third.id],
  );
  assert.equal(back.notebooks[2].name, "Neu");
  assert.equal(back.activeNotebook, second.id);
  assert.equal(restoreNotebook(back, second.id, opened), back);
});

test("a deleted page comes back, and an unused stand-in goes", () => {
  const { d, pages } = withPages("Einzige");
  const home = d.notebooks[0].id;
  const blank = newPage("Seite 1");
  const without = removePage(d, pages[0].id, blank);
  assert.deepEqual(titles(without), ["Seite 1"]);
  assert.equal(without.activePage, blank.id);
  const back = restorePage(without, home, pages[0], 0, blank.id);
  assert.deepEqual(titles(back), ["Einzige"]);
  assert.equal(back.activePage, pages[0].id);

  const written = mapNotebook(without, home, (n) => ({
    ...n,
    pages: n.pages.map((p) => ({ ...p, task: "Neue Aufgabe" })),
  }));
  assert.deepEqual(titles(restorePage(written, home, pages[0], 0, blank.id)), [
    "Einzige",
    "Seite 1",
  ]);
});

test("deleting a page opens its neighbour only if it was the open one", () => {
  const { d, pages } = withPages("A", "B", "C");
  const open = openPage(d, pages[1].id);
  assert.equal(
    removePage(open, pages[1].id, newPage()).activePage,
    pages[0].id,
  );
  assert.equal(
    removePage(open, pages[2].id, newPage()).activePage,
    pages[1].id,
  );
});

test("a new page goes where it belongs and is open afterwards", () => {
  const { d, pages } = withPages("A", "B");
  const home = d.notebooks[0].id;
  const copy = newPage("A (Kopie)");
  const next = addPage(d, home, copy, pages[0].id);
  assert.deepEqual(titles(next), ["A", "A (Kopie)", "B"]);
  assert.equal(next.activePage, copy.id);
  assert.equal(next.notebooks[0].lastPageId, copy.id);
});

test("a notebook deleted in the other window stays deleted unless written in here", () => {
  const base = initialData();
  const [first, second] = base.notebooks;
  const theirs = removeNotebook(removeNotebook(base, first.id), second.id);
  const mine = mapNotebook(base, second.id, (n) => ({ ...n, name: "Hier" }));
  assert.deepEqual(
    mergeWindows(mine, base, theirs).notebooks.map((n) => n.name),
    ["Hier", base.notebooks[2].name],
  );
});

test("the image gets a file name every system accepts", () => {
  assert.equal(imageName("Französisch"), "inkloop-franzoesisch.png");
  assert.equal(
    imageName("Finanz- & Rechnungswesen"),
    "inkloop-finanz-rechnungswesen.png",
  );
  assert.equal(imageName("数学"), "inkloop-antwort.png");
});
