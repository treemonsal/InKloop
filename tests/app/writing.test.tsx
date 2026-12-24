import assert from "node:assert/strict";
import test from "node:test";
import {
  ctx,
  window,
  act,
  initialData,
  newPage,
  saveData,
  loadData,
  delay,
  click,
  setInput,
  openApp,
  openNotebookApp,
} from "./setup";

test("complete notebook flow: draw, undo/redo, persist and save the original submission snapshot", async () => {
  const d = initialData();
  await saveData(d);
  const app = await openApp();
  assert.ok(
    document.body.textContent?.includes("Mathematik"),
    document.body.textContent || "empty",
  );
  await click("Mathematik");
  await click("Lernbereich");
  await click("Aufgabe einfügen");
  const task = document.querySelector("dialog textarea") as HTMLTextAreaElement;
  await setInput(task, "Solve x² = 9.");
  await click("Aufgabe speichern");
  assert.ok(document.body.textContent?.includes("Solve x² = 9."));
  const canvas = document.querySelector('[data-testid="ink-canvas"]')!;
  const send = (type: string, x: number, y: number, pointerType = "pen") =>
    canvas.dispatchEvent(
      new window.PointerEvent(type, {
        pointerId: 1,
        pointerType,
        button: 0,
        clientX: x,
        clientY: y,
        pressure: 0.6,
        bubbles: true,
      }),
    );
  const finger = (type: string, id: number, x: number, y: number) =>
    canvas.dispatchEvent(
      new window.PointerEvent(type, {
        pointerId: id,
        pointerType: "touch",
        button: 0,
        clientX: x,
        clientY: y,
        pressure: 0.5,
        bubbles: true,
      }),
    );
  const paperScroll = canvas.closest<HTMLElement>(".paper-scroll")!;
  assert.equal((canvas as HTMLCanvasElement).style.touchAction, "none");
  await act(async () => {
    finger("pointerdown", 5, 100, 180);
    finger("pointermove", 5, 100, 176);
    finger("pointerdown", 6, 160, 180);
    finger("pointermove", 5, 100, 140);
    finger("pointermove", 6, 160, 140);
    finger("pointerup", 5, 100, 140);
    finger("pointermove", 6, 160, 130);
    finger("pointerup", 6, 160, 130);
    await delay(1650);
  });
  assert.ok(paperScroll.scrollTop > 0);
  assert.equal((await loadData())!.notebooks[0].pages[0].strokes.length, 0);
  await act(async () => {
    finger("pointerdown", 5, 100, 180);
    finger("pointermove", 5, 106, 184);
    finger("pointerup", 5, 112, 187);
    await delay(1650);
  });
  assert.equal((await loadData())!.notebooks[0].pages[0].strokes.length, 1);
  await click("Rückgängig");
  await click("Textmarker");
  await act(async () => {
    send("pointerdown", 60, 100);
    send("pointerup", 60, 100);
    await delay(1650);
  });
  assert.equal((await loadData())!.notebooks[0].pages[0].strokes.length, 0);
  await click("Stift");
  const livePoints: number[] = [];
  const originalArc = ctx.arc;
  ctx.arc = ((x: number) => livePoints.push(x)) as typeof ctx.arc;
  try {
    await act(async () => {
      send("pointerdown", 80, 150);
      send("pointermove", 130, 170);
      send("pointermove", 160, 150);
      assert.ok(
        livePoints.includes(160),
        "raw position appears before pointerup",
      );
      assert.ok(
        !livePoints.includes(145),
        "no interpolated midpoint during input",
      );
      send("pointerup", 190, 145);
      await delay(500);
      assert.ok(!livePoints.includes(145), "short pause keeps raw ink");
      await delay(1150);
      assert.ok(livePoints.includes(145), "smoothing starts after the pause");
    });
  } finally {
    ctx.arc = originalArc;
  }
  let stored = (await loadData())!;
  assert.equal(stored.notebooks[0].pages[0].strokes.length, 1);
  assert.equal(stored.notebooks[0].pages[0].strokes[0].points.at(-1)?.x, 190);
  assert.equal(stored.notebooks[0].pages[0].task, "Solve x² = 9.");
  await click("Rückgängig");
  await act(async () => {
    await delay(1650);
  });
  assert.equal((await loadData())!.notebooks[0].pages[0].strokes.length, 0);
  await click("Wiederholen");
  await act(async () => {
    await delay(1650);
  });
  assert.equal((await loadData())!.notebooks[0].pages[0].strokes.length, 1);
  await act(async () => {
    send("pointerdown", 105, 151);
    send("pointermove", 165, 153);
    send("pointermove", 107, 156);
    send("pointermove", 164, 160);
    send("pointerup", 109, 162);
    await delay(1650);
  });
  const crossed = (await loadData())!.notebooks[0].pages[0].strokes;
  assert.equal(crossed.length, 2);
  assert.deepEqual(crossed[0], stored.notebooks[0].pages[0].strokes[0]);
  await click("Rückgängig");
  await click("Antwort abgeben");
  await act(async () => {
    await delay(450);
  });
  stored = (await loadData())!;
  assert.equal(stored.notebooks[0].pages[0].submissions.length, 1);
  assert.equal(stored.notebooks[0].pages[0].submissions[0].strokes.length, 1);
  await click("Schliessen");
  await click("Feedback");
  assert.ok(document.body.textContent?.includes("Noch kein Feedback"));
  await click("Antwort übernehmen");
  await setInput(
    document.querySelector("dialog textarea") as HTMLTextAreaElement,
    '```json\n{"transcription":"x = 3","feedback":"Prüfe −3.","next_task":"Löse x² = 16."}\n```',
  );
  await click("Im Lernheft speichern");
  assert.ok(document.body.textContent?.includes("Prüfe −3."));
  assert.ok(document.body.textContent?.includes("Löse x² = 16."));
  await click("Abschrift");
  assert.ok(document.body.textContent?.includes("x = 3"));
  await click("Aufgabe");
  await click("Seiten");
  await click("Neue Seite");
  // Finger contact cannot create ink in Pencil-only mode.
  const fresh = document.querySelector('[data-testid="ink-canvas"]')!;
  await act(async () => {
    fresh.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        pointerId: 2,
        pointerType: "touch",
        button: 0,
        clientX: 40,
        clientY: 50,
        bubbles: true,
      }),
    );
    fresh.dispatchEvent(
      new window.PointerEvent("pointerup", {
        pointerId: 2,
        pointerType: "touch",
        button: 0,
        clientX: 40,
        clientY: 50,
        bubbles: true,
      }),
    );
    await delay(1650);
  });
  assert.equal((await loadData())!.notebooks[0].pages[1].strokes.length, 0);
  await app.close();
});

test("four handwriting references replace the profile only after completion and survive reopening", async () => {
  const d = initialData();
  d.samples = [
    {
      id: "old-reference",
      label: "previous",
      strokes: [
        {
          id: "old-stroke",
          tool: "pen",
          color: "#eee9df",
          width: 2.5,
          points: [{ x: 1, y: 1, p: 0.5 }],
        },
      ],
    },
  ];
  await saveData(d);
  const app = await openApp();
  await click("Deine Handschrift");
  await click("Schliessen");
  assert.equal((await loadData())!.samples[0].id, "old-reference");
  await click("Deine Handschrift");
  for (let step = 0; step < 4; step++) {
    const canvas = document.querySelector<HTMLCanvasElement>(
      'dialog [data-testid="ink-canvas"]',
    )!;
    assert.equal(canvas.style.touchAction, "none");
    assert.equal(
      canvas.parentElement
        ?.querySelector("svg.paper-ink")
        ?.getAttribute("viewBox"),
      "0 0 900 1200",
    );
    const selection = new window.Event("selectstart", {
      bubbles: true,
      cancelable: true,
    });
    canvas.dispatchEvent(selection);
    assert.equal(selection.defaultPrevented, true);
    const stylus = new window.Event("touchstart", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(stylus, "changedTouches", {
      value: [{ identifier: 31, target: canvas, touchType: "stylus" }],
    });
    canvas.dispatchEvent(stylus);
    assert.equal(stylus.defaultPrevented, true);
    const stylusMove = new window.Event("touchmove", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(stylusMove, "changedTouches", {
      value: [{ identifier: 31, target: canvas, touchType: "stylus" }],
    });
    canvas.dispatchEvent(stylusMove);
    assert.equal(stylusMove.defaultPrevented, true);
    await act(async () => {
      for (const [type, x, pointerType] of [
        ["pointerdown", 80, "touch"],
        ["pointerdown", 60, "pen"],
        ["pointermove", 90, "touch"],
        ["pointermove", 60.2, "pen"],
        ["pointerup", 60.3, "pen"],
        ["pointerup", 91, "touch"],
      ] as const)
        canvas.dispatchEvent(
          new window.PointerEvent(type, {
            pointerId: pointerType === "pen" ? 3 : 4,
            pointerType,
            button: 0,
            clientX: x,
            clientY: 70 + step * 2,
            pressure: 0.5,
            bubbles: true,
          }),
        );
    });
    assert.ok(canvas.parentElement?.querySelector("canvas.paper-ink"));
    await click(step === 3 ? "Speichern" : "Weiter");
  }
  await act(async () => {
    await delay(450);
  });
  const saved = (await loadData())!;
  assert.equal(saved.samples.length, 4);
  assert.ok(
    saved.samples.every(
      (s) => s.strokes.length === 1 && s.strokes[0].points.length >= 2,
    ),
  );
  assert.notEqual(saved.samples[0].id, "old-reference");
  assert.equal(saved.notebooks[0].pages[0].strokes.length, 0);
  await app.close();
});

test("the library opens first and each notebook remembers its last page", async () => {
  const d = initialData();
  await saveData(d);
  const app = await openApp();
  try {
    assert.equal(document.querySelector("main h1")?.textContent, "Lernhefte");
    assert.equal(document.querySelector('[data-testid="ink-canvas"]'), null);
    await click("Mathematik");
    await click("Seiten");
    await click("Neue Seite");
    const swipe = async (dx: number, withPalm = false) => {
      const canvas = document.querySelector('[data-testid="ink-canvas"]')!;
      const send = (
        type: string,
        id: number,
        x: number,
        pointerType = "touch",
      ) =>
        canvas.dispatchEvent(
          new window.PointerEvent(type, {
            pointerId: id,
            pointerType,
            button: 0,
            clientX: x,
            clientY: 160,
            bubbles: true,
          }),
        );
      await act(async () => {
        if (withPalm) {
          send("pointerdown", 7, 480);
          send("pointerdown", 8, 450, "pen");
          send("pointerup", 8, 450, "pen");
        }
        send("pointerdown", 5, 200);
        send("pointerdown", 6, 250);
        send("pointermove", 5, 200 + dx);
        send("pointermove", 6, 250 + dx);
        send("pointerup", 5, 200 + dx);
        send("pointerup", 6, 250 + dx);
        if (withPalm) send("pointerup", 7, 480);
        await delay(withPalm ? 1650 : 400);
      });
    };
    await swipe(-90);
    assert.ok(document.body.textContent?.includes("Letzte Seite"));
    await swipe(90, true);
    const afterSwipe = (await loadData())!;
    assert.equal(afterSwipe.activePage, afterSwipe.notebooks[0].pages[0].id);
    assert.equal(afterSwipe.notebooks[0].pages[0].strokes.length, 0);
    // Every page has its own surface, so it is looked up again each time.
    const surface = () => document.querySelector(".paper-scroll")!;
    const makeTouch = (
      identifier: number,
      clientX: number,
      clientY: number,
      touchType = "direct",
    ) => ({ identifier, clientX, clientY, touchType, target: surface() });
    const sendTouches = (
      type: string,
      changedTouches: ReturnType<typeof makeTouch>[],
    ) => {
      const event = new window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "changedTouches", { value: changedTouches });
      surface().dispatchEvent(event);
    };
    await act(async () => {
      sendTouches("touchstart", [
        makeTouch(5, 200, 160),
        makeTouch(6, 250, 160),
        makeTouch(7, 410, 175),
      ]);
      sendTouches("touchmove", [
        makeTouch(5, 201, 166),
        makeTouch(6, 250, 166),
      ]);
      sendTouches("touchmove", [
        makeTouch(5, 130, 170),
        makeTouch(6, 180, 168),
      ]);
      sendTouches("touchend", [makeTouch(5, 129, 170), makeTouch(6, 179, 168)]);
      await delay(400);
    });
    await click("Seitenoptionen");
    assert.equal(
      document.querySelector<HTMLInputElement>(".page-title")?.value,
      "Seite 2",
    );
    await click("Schliessen");
    await click("Alle Lernhefte");
    await click("Finanz- & Rechnungswesen");
    await click("Alle Lernhefte");
    await click("Mathematik");
    await click("Seitenoptionen");
    assert.equal(
      document.querySelector<HTMLInputElement>(".page-title")?.value,
      "Seite 2",
    );
    assert.ok(
      document.querySelector('.topbar [aria-label="Schreibwerkzeuge"]'),
    );
    assert.equal(document.querySelector(".writing-bottom"), null);
    const language = document.querySelector<HTMLSelectElement>(
      'select[aria-label="Seitensprache"]',
    )!;
    assert.equal(language.value, "de");
    await act(async () => {
      language.value = "en";
      language.dispatchEvent(new window.Event("change", { bubbles: true }));
      await delay(400);
    });
    const updated = (await loadData())!.notebooks[0];
    assert.equal(updated.pages[1].language, "en");
    assert.equal(updated.pages[0].language ?? updated.language, "de");
    await click("Schliessen");
    await click("Alle Lernhefte");
    for (const name of [
      "Mathematik",
      "Finanz- & Rechnungswesen",
      "Wirtschaft & Recht",
    ]) {
      await click("Optionen für " + name);
      await click("Lernheft löschen");
      await click("Abbrechen");
      assert.ok(document.querySelector(`[aria-label="${name}"]`));
      await click("Optionen für " + name);
      await click("Lernheft löschen");
      await click("Lernheft löschen");
    }
    await act(async () => {
      await delay(400);
    });
    assert.deepEqual((await loadData())!.notebooks, []);
    assert.ok(document.body.textContent?.includes("Keine Lernhefte"));
  } finally {
    await app.close();
  }
});

test("a contact whose end was swallowed does not block later strokes", async () => {
  const app = await openNotebookApp();
  const finger = (type: string, pointerId: number, x: number, y: number) =>
    app.canvas().dispatchEvent(
      new window.PointerEvent(type, {
        pointerId,
        pointerType: "touch",
        isPrimary: true,
        button: 0,
        clientX: x,
        clientY: y,
        pressure: 0.5,
        bubbles: true,
      }),
    );
  const count = async () => {
    await act(async () => {
      await delay(1700);
    });
    return (await loadData())!.notebooks[0].pages[0].strokes.length;
  };
  try {
    await act(async () => {
      app.pen("pointerdown", 80, 150, 1);
      app.pen("pointermove", 120, 160, 1);
    });
    await app.stroke(300, 2);
    await app.stroke(400, 3);
    assert.equal(await count(), 3, "pen");
    await act(async () => {
      finger("pointerdown", 11, 80, 600);
      finger("pointermove", 11, 120, 610);
      finger("pointerdown", 12, 80, 700);
      finger("pointermove", 12, 120, 710);
      finger("pointerup", 12, 150, 720);
    });
    assert.equal(await count(), 5, "finger");
  } finally {
    await app.close();
  }
});

test("a toast acts on the page it was about, and notebooks can be renamed", async () => {
  const d = initialData();
  const ink = (x: number) => ({
    id: crypto.randomUUID(),
    tool: "pen" as const,
    color: "#f4f5f7",
    width: 2.5,
    points: [
      { x, y: 100, p: 0.5 },
      { x: x + 80, y: 140, p: 0.5 },
    ],
  });
  d.notebooks[0].pages[0].strokes = [ink(100)];
  d.notebooks[0].pages.push({ ...newPage("Seite 2"), strokes: [ink(300)] });
  Object.assign(d.notebooks[0], { name: "Geometrie", subject: "Geometrie" });
  const bookId = d.notebooks[0].id;
  await saveData(d);
  const app = await openApp();
  const stored = async () => {
    await act(async () => {
      await delay(1000);
    });
    return (await loadData())!.notebooks.find((n) => n.id === bookId)!;
  };
  try {
    await click("Geometrie");
    await click("Seitenoptionen");
    await click("Handschrift leeren");
    assert.equal((await stored()).pages[0].strokes.length, 0);
    await click("Seiten");
    const second = [
      ...document.querySelectorAll<HTMLButtonElement>(".page-row"),
    ].find((b) => b.textContent?.includes("Seite 2"))!;
    await act(async () => {
      second.click();
      await delay(20);
    });
    await click("Rückgängig");
    let book = await stored();
    assert.deepEqual(
      book.pages.map((p) => p.strokes.length),
      [1, 1],
    );
    await click("Seitenoptionen");
    await click("Seite duplizieren");
    book = await stored();
    assert.deepEqual(
      book.pages.map((p) => p.title),
      ["Seite 1", "Seite 2", "Seite 2 (Kopie)"],
    );
    await click("Alle Lernhefte");
    await click("Optionen für Geometrie");
    const field = document.querySelector<HTMLInputElement>(
      '[aria-label="Name des Lernhefts"]',
    )!;
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value",
        )!.set!.call(field, value);
        field.dispatchEvent(new window.Event("input", { bubbles: true }));
        await delay(20);
      });
    await type("");
    assert.equal((await stored()).name, "Geometrie");
    await type("Mathe BM");
    book = await stored();
    assert.equal(book.name, "Mathe BM");
    assert.equal(book.subject, "Mathe BM");
  } finally {
    await app.close();
  }
});

test("the resting hand never turns the page, two fingers of the other one do", async () => {
  const d = initialData();
  d.notebooks[0].pages.push(newPage("Seite 2"));
  d.notebooks[0].lastPageId = d.activePage = d.notebooks[0].pages[1].id;
  const app = await openNotebookApp(d);
  const title = () => document.querySelector(".title small")?.textContent;
  const touch = (
    type: string,
    ...contacts: [id: number, x: number, y: number][]
  ) => {
    const target = document.querySelector(".paper-scroll")!;
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "changedTouches", {
      value: contacts.map(([identifier, clientX, clientY]) => ({
        identifier,
        clientX,
        clientY,
        touchType: "direct",
        target,
      })),
    });
    target.dispatchEvent(event);
  };
  const gesture = (steps: () => void) =>
    act(async () => {
      steps();
      await delay(400);
    });
  try {
    assert.equal(title(), "Seite 2 von 2");
    await gesture(() => {
      touch("touchstart", [20, 400, 300]);
      app.pen("pointerdown", 300, 200);
      touch("touchstart", [21, 450, 320]);
      app.pen("pointerup", 300, 200);
      touch("touchmove", [20, 520, 302], [21, 570, 322]);
      touch("touchend", [21, 570, 322]);
    });
    assert.equal(title(), "Seite 2 von 2");
    await gesture(() => {
      touch("touchstart", [22, 100, 160]);
      touch("touchstart", [23, 150, 160]);
      touch("touchmove", [22, 200, 162], [23, 250, 162]);
      touch("touchend", [22, 200, 162], [23, 250, 162]);
    });
    assert.equal(title(), "Seite 1 von 2");
  } finally {
    await app.close();
  }
});

test("the lasso circles ink, moves, recolours, copies and removes it, each step undoable", async () => {
  const app = await openNotebookApp();
  const strokes = async () => {
    await act(async () => {
      await delay(1700);
    });
    return (await loadData())!.notebooks[0].pages[0].strokes;
  };
  const draw = (...points: [number, number][]) =>
    act(async () => {
      app.pen("pointerdown", ...points[0]);
      for (const point of points.slice(1)) app.pen("pointermove", ...point);
      app.pen("pointerup", ...points.at(-1)!);
    });
  const circle = () => draw([60, 270], [180, 270], [180, 340], [60, 340]);
  const frame = () => document.querySelector(".lasso-frame");
  const bar = () => document.querySelector(".selection-bar");
  try {
    await app.stroke(150, 1);
    await app.stroke(300, 2);
    await click("Auswählen");
    await circle();
    assert.ok(frame() && bar(), "the circled word is framed");
    assert.equal(frame()!.getAttribute("y"), "290");

    const toolbar = bar() as HTMLElement;
    const scroller = toolbar.closest<HTMLElement>(".paper-scroll")!;
    scroller.style.paddingTop = "0px";
    scroller.getBoundingClientRect = () => new window.DOMRect(0, 0, 900, 600);
    const paper = toolbar.parentElement!;
    paper.getBoundingClientRect = () => new window.DOMRect(0, -400, 900, 1200);
    scroller.dispatchEvent(new window.Event("scroll"));
    assert.equal(
      toolbar.style.top,
      "408px",
      "the toolbar stays in view when the page scrolls",
    );

    await act(async () => {
      app.pen("pointerdown", 120, 300);
      app.pen("pointermove", 140, 400);
    });
    assert.equal(bar(), null, "nothing covers the ink on its way");
    await act(async () => {
      app.pen("pointerup", 170, 500);
    });
    assert.equal(frame()!.getAttribute("y"), "490");
    let now = await strokes();
    assert.deepEqual(
      now.map((s) => [s.points[0].x, s.points[0].y]),
      [
        [80, 150],
        [130, 500],
      ],
    );

    await click("Auswahl Blau");
    await click("Auswahl duplizieren");
    now = await strokes();
    assert.equal(now.length, 3);
    assert.deepEqual(
      now.map((s) => s.color),
      ["#f4f5f7", "#3976e8", "#3976e8"],
    );
    assert.ok(now[2].points[0].y > 500, "the copy lies below");
    await click("Auswahl löschen");
    assert.equal((await strokes()).length, 2, "only the copy goes");
    assert.equal(frame(), null);

    for (let i = 0; i < 4; i++) await click("Rückgängig");
    now = await strokes();
    assert.deepEqual([now[1].points[0].y, now[1].color], [300, "#f4f5f7"]);

    await circle();
    assert.ok(frame());
    await draw([600, 800]);
    assert.equal(frame(), null, "a tap elsewhere lets go");
    await circle();
    await click("Stift");
    assert.equal(frame(), null, "so does another tool");
    assert.equal((await strokes()).length, 2, "the lasso leaves no ink");
  } finally {
    await app.close();
  }
});
