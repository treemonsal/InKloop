import assert from "node:assert/strict";
import test from "node:test";
import {
  window,
  act,
  initialData,
  newPage,
  saveData,
  loadData,
  readStoredData,
  mapPage,
  delay,
  openApp,
  openNotebookApp,
} from "./setup";

test("storage migrates the old single record and stays consistent with two writers", async () => {
  await loadData(); // creates the database
  const legacy = initialData();
  legacy.notebooks[0].pages[0].task = "Legacy task";
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("inkloop-v1", 2);
    open.onsuccess = () => {
      const tx = open.result.transaction("data", "readwrite");
      tx.objectStore("data").put(legacy, "legacy-ws");
      tx.oncomplete = () => {
        open.result.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  });
  const migrated = (await loadData("legacy-ws"))!;
  assert.equal(migrated.notebooks[0].pages[0].task, "Legacy task");
  const raw = (await readStoredData("legacy-ws")) as typeof legacy;
  assert.equal(raw.notebooks[0].pages[0].task, "Legacy task");

  // Window A loaded `migrated`. Window B replaces every page meanwhile.
  const other = initialData();
  await saveData(other, "legacy-ws", null);
  const edited = {
    ...migrated,
    notebooks: migrated.notebooks.map((n, i) =>
      i ? n : { ...n, pages: [...n.pages, newPage("Neu")] },
    ),
  };
  await saveData(edited, "legacy-ws", migrated);
  const result = (await loadData("legacy-ws"))!;
  // What A changed stays, what it left alone went with B's replacement.
  assert.deepEqual(
    result.notebooks.map((n) => n.id),
    [migrated.notebooks[0].id, ...other.notebooks.map((n) => n.id)],
  );
  assert.equal(result.notebooks[0].pages.length, 2);

  // An unchanged page is not rewritten on a trusted incremental save.
  const next = { ...result, activePage: result.activePage };
  await saveData(next, "legacy-ws", result);
  assert.equal(
    (await loadData("legacy-ws"))!.notebooks[0].pages[1].title,
    "Neu",
  );
});

test("saving reconnects after Safari dropped the database connection", async () => {
  const d = initialData();
  const original = IDBDatabase.prototype.transaction;
  let live: IDBDatabase | undefined;
  IDBDatabase.prototype.transaction = function (...args) {
    live = this;
    return original.apply(this, args);
  };
  try {
    await saveData(d, "dropped");
    live!.close();
    const next = { ...d, bridgeCursor: "after-drop" };
    await saveData(next, "dropped", d);
    live!.close();
    assert.equal((await loadData("dropped"))!.bridgeCursor, "after-drop");
  } finally {
    IDBDatabase.prototype.transaction = original;
  }
});

test("a failed save is repeated without another edit", async () => {
  const app = await openNotebookApp();
  const original = IDBDatabase.prototype.transaction;
  try {
    await act(async () => {
      await delay(400);
    });
    IDBDatabase.prototype.transaction = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    await app.stroke(150);
    await act(async () => {
      await delay(1700);
    });
    assert.ok(document.body.textContent?.includes("Nicht gespeichert"));
    IDBDatabase.prototype.transaction = original;
    await act(async () => {
      await delay(3300);
    });
    assert.equal((await loadData())!.notebooks[0].pages[0].strokes.length, 1);
    assert.ok(!document.body.textContent?.includes("Nicht gespeichert"));
  } finally {
    IDBDatabase.prototype.transaction = original;
    await app.close();
  }
});

test("writing without a pause is still saved every few seconds", async () => {
  const app = await openNotebookApp();
  try {
    for (let i = 0; i < 18; i++) {
      await app.stroke(100 + i * 20, i + 1);
      await act(async () => {
        await delay(320);
      });
    }
    const saved = (await loadData())!.notebooks[0].pages[0].strokes.length;
    assert.ok(saved >= 10, `${saved} of 18 strokes saved while writing`);
  } finally {
    await app.close();
  }
});

test("a stroke in progress is saved when the app goes to the background", async () => {
  const app = await openNotebookApp();
  const visibility = (value: string) => {
    Object.defineProperty(document, "visibilityState", {
      value,
      configurable: true,
    });
    document.dispatchEvent(
      new window.Event("visibilitychange", {
        bubbles: true,
      }),
    );
  };
  try {
    await act(async () => {
      app.pen("pointerdown", 80, 150);
      app.pen("pointermove", 120, 160);
      app.pen("pointermove", 170, 150);
      visibility("hidden");
      await delay(80);
    });
    const strokes = async () =>
      (await loadData())!.notebooks[0].pages[0].strokes;
    assert.equal((await strokes()).length, 1);
    assert.equal((await strokes())[0].points.length, 3);
    await act(async () => {
      visibility("visible");
      app.pen("pointermove", 200, 150);
      app.pen("pointerup", 200, 150);
      await delay(1700);
    });
    assert.equal((await strokes()).length, 1, "no second copy after returning");
  } finally {
    visibility("visible");
    await app.close();
  }
});

test("a second window neither overwrites nor discards handwriting", async () => {
  const ink = (id: string) => ({
    id,
    tool: "pen" as const,
    color: "#f4f5f7",
    width: 2.5,
    points: [{ x: 5, y: 5, p: 0.5 }],
  });
  const channels: { onmessage: ((e: unknown) => void) | null }[] = [];
  Object.defineProperty(globalThis, "BroadcastChannel", {
    value: class {
      onmessage = null;
      constructor() {
        channels.push(this);
      }
      postMessage() {}
      close() {}
    },
    configurable: true,
  });
  const app = await openNotebookApp();
  try {
    await act(async () => {
      await delay(450);
    });
    // The other window opens now and writes on the second notebook.
    const theirs = (await loadData())!;
    await app.stroke(150);
    await act(async () => {
      app.pen("pointerdown", 80, 300);
      app.pen("pointermove", 120, 310);
      const [, book] = theirs.notebooks;
      await saveData(
        mapPage(theirs, book.id, book.pages[0].id, (p) => ({
          ...p,
          strokes: [ink("from-the-other-window")],
        })),
        "workspace",
        theirs,
      );
      for (const channel of channels) channel.onmessage?.({});
      await delay(20);
    });
    assert.ok(document.body.textContent?.includes("anderen Fenster geändert"));
    await act(async () => {
      await delay(1700);
    });
    const saved = (await loadData())!;
    assert.equal(
      saved.notebooks[1].pages[0].strokes[0]?.id,
      "from-the-other-window",
    );
    assert.equal(saved.notebooks[0].pages[0].strokes.length, 2);
  } finally {
    Object.defineProperty(globalThis, "BroadcastChannel", {
      value: undefined,
      configurable: true,
    });
    await app.close();
  }
});

test("the first save of a fresh window keeps what another window stored", async () => {
  await loadData();
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("inkloop-v1", 2);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("data", "readwrite");
      tx.objectStore("data").delete("workspace");
      tx.oncomplete = () => {
        open.result.close();
        resolve();
      };
    };
  });
  const app = await openApp();
  try {
    const theirs = initialData();
    await saveData(theirs);
    await act(async () => {
      await delay(600);
    });
    const ids = (await loadData())!.notebooks.map((n) => n.id);
    assert.ok(theirs.notebooks.every((n) => ids.includes(n.id)));
  } finally {
    await app.close();
  }
});
