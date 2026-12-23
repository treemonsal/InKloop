import assert from "node:assert/strict";
import test from "node:test";
import {
  window,
  act,
  initialData,
  saveData,
  loadData,
  delay,
  click,
  openApp,
} from "./setup";

test("plugin responses arrive automatically and new tasks preserve an existing handwritten page", async () => {
  const d = initialData();
  const book = d.notebooks[0],
    page = book.pages[0];
  page.strokes = [
    {
      id: "ink-1",
      tool: "pen",
      color: "#eee9df",
      width: 2.5,
      points: [{ x: 100, y: 100, p: 0.5 }],
    },
  ];
  page.submissions = [
    {
      id: "shared-1",
      createdAt: Date.now(),
      strokes: structuredClone(page.strokes),
      task: "Task",
      transcription: "",
      feedback: "",
      nextTask: "",
    },
  ];
  await saveData(d);
  const originalFetch = globalThis.fetch;
  let phase = 0;
  globalThis.fetch = (async (input) => {
    const path = String(input);
    if (!path.startsWith("/api/bridge"))
      throw new Error("Unexpected network request");
    if (path.includes("workspace"))
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      });
    const responseEvent = {
      id: "event-one",
      createdAt: Date.now(),
      type: "response",
      notebookId: book.id,
      pageId: page.id,
      submissionId: "shared-1",
      transcription: "x = 3",
      feedback: "Berücksichtige auch −3.",
      nextTask: "",
    };
    const taskEvent = {
      id: "event-two",
      createdAt: Date.now(),
      type: "task",
      notebookId: book.id,
      task: "Solve x² = 16.",
      language: "en",
    };
    const events =
      phase === 0 ? [responseEvent] : phase === 1 ? [taskEvent] : [];
    const cursor = phase === 0 ? "cursor-one" : "cursor-two";
    phase++;
    return new Response(JSON.stringify({ ok: true, events, cursor }), {
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  const app = await openApp();
  try {
    await act(async () => {
      await delay(500);
    });
    let saved = (await loadData())!;
    assert.equal(
      saved.notebooks[0].pages[0].submissions[0].transcription,
      "x = 3",
    );
    assert.equal(saved.bridgeCursor, "cursor-one");
    assert.ok(
      document.body.textContent?.includes(
        "Neues Feedback aus dem Chat ist da.",
      ),
    );
    await click("Mathematik");
    await click("Lernbereich");
    assert.ok(document.body.textContent?.includes("Berücksichtige auch −3."));
    await act(async () => {
      window.dispatchEvent(new window.Event("focus"));
      await delay(100);
    });
    await act(async () => {
      await delay(450);
    });
    saved = (await loadData())!;
    assert.equal(saved.notebooks[0].pages.length, 2);
    assert.equal(saved.notebooks[0].pages[1].task, "Solve x² = 16.");
    assert.equal(saved.activePage, page.id);
    assert.equal(saved.notebooks[0].pages[0].strokes.length, 1);
    assert.equal(saved.notebooks[0].language, "en");
    assert.equal(saved.bridgeCursor, "cursor-two");
    assert.ok(
      document.body.textContent?.includes("Neue Aufgabe aus dem Chat ist da."),
    );
  } finally {
    await app.close();
    globalThis.fetch = originalFetch;
  }
});

test("an offline submission can be sent later without creating a duplicate", async () => {
  const d = initialData();
  const book = d.notebooks[1];
  const page = book.pages[0];
  d.activeNotebook = book.id;
  d.activePage = page.id;
  page.task = "Büromaterial für CHF 120 auf Rechnung kaufen.";
  page.strokes = [
    {
      id: "ink-retry",
      tool: "pen",
      color: "#eee9df",
      width: 2.5,
      points: [{ x: 5, y: 5, p: 0.5 }],
    },
  ];
  await saveData(d);
  const originalFetch = globalThis.fetch;
  const originalFormData = globalThis.FormData;
  globalThis.FormData = window.FormData as unknown as typeof FormData;
  let uploadedId: string | undefined;
  let online = false;
  let returnFeedback = false;
  globalThis.fetch = (async (input, init) => {
    if (!online) throw new Error("offline");
    const path = String(input);
    if (path.endsWith("/submission")) {
      uploadedId = JSON.parse(
        String((init?.body as FormData).get("metadata")),
      ).id;
    }
    const events =
      returnFeedback && path.endsWith("after=")
        ? [
            {
              type: "response",
              id: "feedback-event",
              createdAt: 1,
              notebookId: book.id,
              pageId: page.id,
              submissionId: uploadedId,
              transcription:
                "| Soll | Haben | Betrag |\n| --- | --- | --- |\n| Büromaterial | Kreditoren | 120 |",
              feedback: "Soll und Haben stimmen.",
            },
          ]
        : [];
    return Response.json({
      ok: true,
      events,
      cursor: events.length ? "feedback-cursor" : "",
    });
  }) as typeof fetch;
  const app = await openApp();
  try {
    await click("Finanz- & Rechnungswesen");
    await click("Antwort abgeben");
    await act(async () => {
      await delay(400);
    });
    const local = (await loadData())!.notebooks[1].pages[0].submissions[0];
    assert.equal(uploadedId, undefined);
    await click("Schliessen");
    online = true;
    await click("Lernbereich");
    await click("An ChatGPT senden");
    await act(async () => {
      await delay(400);
    });
    const submissions = (await loadData())!.notebooks[1].pages[0].submissions;
    assert.equal(uploadedId, local.id);
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0].handoff?.sent, true);
    assert.equal(submissions[0].handoff?.subject, "FRW");
    assert.ok(!document.querySelector("dialog"));
    returnFeedback = true;
    await act(async () => {
      window.dispatchEvent(new window.Event("focus"));
      await delay(30);
    });
    await act(async () => {
      await delay(450);
    });
    const updated = (await loadData())!.notebooks[1].pages[0].submissions;
    assert.equal(updated.length, 1);
    assert.equal(updated[0].id, local.id);
    assert.equal(updated[0].feedback, "Soll und Haben stimmen.");
    assert.match(updated[0].transcription, /Kreditoren/);
  } finally {
    await app.close();
    globalThis.fetch = originalFetch;
    globalThis.FormData = originalFormData;
  }
});

test("a failed upload is shown as failed, not as local or sent, and can be retried", async () => {
  const d = initialData();
  const book = d.notebooks[0];
  book.pages[0].strokes = [
    {
      id: "ink-failed",
      tool: "pen",
      color: "#eee9df",
      width: 2.5,
      points: [{ x: 10, y: 10, p: 0.5 }],
    },
  ];
  await saveData(d);
  const originalFetch = globalThis.fetch;
  const originalFormData = globalThis.FormData;
  globalThis.FormData = window.FormData as unknown as typeof FormData;
  let uploadWorks = false;
  globalThis.fetch = (async (input) => {
    const path = String(input);
    if (path.endsWith("/submission") && !uploadWorks)
      throw new Error("network");
    return Response.json({ ok: true, events: [], cursor: "" });
  }) as typeof fetch;
  const app = await openApp();
  try {
    await click("Mathematik");
    await click("Antwort abgeben");
    await act(async () => {
      await delay(400);
    });
    const failed = (await loadData())!.notebooks[0].pages[0].submissions[0];
    assert.equal(failed.handoff?.failed, true);
    assert.equal(failed.handoff?.sent, false);
    assert.ok(
      document.body.textContent?.includes("Übertragung fehlgeschlagen"),
    );
    await click("Schliessen");
    await click("Lernbereich");
    assert.ok(
      document.body.textContent?.includes("Übertragung fehlgeschlagen"),
    );
    uploadWorks = true;
    await click("Erneut senden");
    await act(async () => {
      await delay(400);
    });
    const sent = (await loadData())!.notebooks[0].pages[0].submissions[0];
    assert.equal(sent.handoff?.sent, true);
    assert.equal(sent.handoff?.failed, undefined);
    assert.ok(document.body.textContent?.includes("Abgegeben"));
  } finally {
    await app.close();
    globalThis.fetch = originalFetch;
    globalThis.FormData = originalFormData;
  }
});
