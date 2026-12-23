import { useCallback, useEffect, useRef, useState } from "react";
import { deleteSharedPage, type BridgeEvent } from "./bridge";
import InkCanvas from "./Canvas";
import { DeskSheets } from "./DeskSheets";
import { EditorBar } from "./EditorBar";
import {
  addNotebook,
  addPage,
  addSubmission,
  editPage,
  openNotebook,
  openPage,
  removeNotebook,
  removePage,
  restoreNotebook,
  restorePage,
} from "./edits";
import { handOver, pluginRequest } from "./handoff";
import { imageName, submissionImage } from "./ink";
import { InkTools } from "./InkTools";
import { LearningPanel, type PanelTab } from "./LearningPanel";
import { Library } from "./Library";
import {
  isUnread,
  newPage,
  newSubmission,
  nextPageTitle,
  pageTitle,
  uid,
  type AppData,
  type Handoff,
  type Notebook,
  type Page,
  type Submission,
} from "./model";
import { PagesDrawer } from "./PagesDrawer";
import { SaveBanner, SaveStatus } from "./SaveState";
import { download } from "./storage";
import { Toast, useCompact, useDrawerDrag } from "./ui";
import { applyBridgeEvents, bridgeNews, mapSubmission } from "./updates";
import { useBridgeSync } from "./useBridgeSync";
import { useInk } from "./useInk";
import type { usePersistence } from "./usePersistence";
import { useSheet } from "./useSheet";
import { useToast } from "./useToast";

/** The shelf with all notebooks and the open page with its tools. */
export function Desk({
  store,
  data,
  onAccountChanged,
}: {
  store: ReturnType<typeof usePersistence>;
  data: AppData;
  onAccountChanged: () => void;
}) {
  const { setData, current, externalEdit, saving } = store;
  const { toast, notify, dismiss } = useToast();
  const sheets = useSheet();
  const compact = useCompact();
  const [inLibrary, setInLibrary] = useState(true),
    [pagesOpen, setPagesOpen] = useState(false),
    [panelOpen, setPanelOpen] = useState(false),
    [tab, setTab] = useState<PanelTab>("task"),
    [selected, setSelected] = useState<string | null>(null),
    [zoom, setZoom] = useState(1),
    [turn, setTurn] = useState<-1 | 0 | 1>(0),
    [busy, setBusy] = useState(false);
  const panel = useRef<HTMLElement>(null),
    panelToggle = useRef<HTMLButtonElement>(null);

  const update = useCallback(
    (fn: (d: AppData) => AppData) => setData((d) => d && fn(d)),
    [setData],
  );
  const ink = useInk(current, update);

  const notebook = data.notebooks.find((n) => n.id === data.activeNotebook),
    page = notebook?.pages.find((p) => p.id === data.activePage),
    submission =
      page?.submissions.find((s) => s.id === selected) ??
      page?.submissions.at(-1);
  const chatUrl =
    (data.settings.provider === "chatgpt"
      ? notebook?.chatUrl
      : notebook?.claudeUrl) ?? "";

  // --- Moving around -------------------------------------------------------

  const resetPageView = useCallback(() => {
    setSelected(null);
    setTab("task");
    setZoom(1);
  }, []);
  const closePanel = () => {
    setPanelOpen(false);
    panelToggle.current?.focus();
  };
  // Portrait covers the page with the panel, so it never opens by turning.
  useEffect(() => setPanelOpen(false), [compact]);
  useDrawerDrag(panel, "right", compact && panelOpen, () =>
    setPanelOpen(false),
  );

  const showNotebook = (n: Notebook) => {
    update((d) => openNotebook(d, n.id));
    if (data.activeNotebook !== n.id) resetPageView();
    setTurn(0);
    setPagesOpen(false);
    setPanelOpen(false);
    setInLibrary(false);
  };
  const showPage = (id: string, direction: -1 | 1) => {
    update((d) => openPage(d, id));
    resetPageView();
    setTurn(direction);
  };
  /** Opens what came from the chat, wherever the reader happens to be by then. */
  const showNews = useCallback(
    (pageId: string, submissionId?: string) => {
      update((d) => openPage(d, pageId));
      setTurn(0);
      setZoom(1);
      setPagesOpen(false);
      setSelected(submissionId ?? null);
      setTab(submissionId ? "feedback" : "task");
      setInLibrary(false);
      setPanelOpen(true);
    },
    [update],
  );
  const startPage = (home: Notebook, task = "") => {
    const next = { ...newPage(nextPageTitle(home.pages)), task };
    update((d) => addPage(d, home.id, next));
    resetPageView();
    setTurn(1);
    setPagesOpen(false);
    setInLibrary(false);
  };
  const turnPage = (direction: -1 | 1) => {
    if (!notebook || !page) return;
    const next = notebook.pages[notebook.pages.indexOf(page) + direction];
    if (next) showPage(next.id, direction);
    else if (direction < 0) notify("Erste Seite", "info");
    else
      notify("Letzte Seite", "info", {
        label: "Neue Seite",
        run: () => {
          const home = current.current?.notebooks.find(
            (n) => n.id === notebook.id,
          );
          if (home) startPage(home);
        },
      });
  };

  // --- The chat ------------------------------------------------------------

  const onBridgeEvents = useCallback(
    (events: BridgeEvent[], cursor: string) => {
      const known = current.current;
      if (!known || known.bridgeCursor === cursor) return;
      const { responses, tasks } = bridgeNews(known, events);
      update((d) => applyBridgeEvents(d, events, cursor));
      const here = responses.find((e) => e.pageId === known.activePage);
      if (here) {
        setSelected(here.submissionId ?? null);
        setTab("feedback");
      }
      const answer = here ?? responses.at(-1),
        task = tasks.at(-1);
      if (answer?.pageId) {
        const { pageId, submissionId } = answer;
        notify(
          responses.length === 1
            ? "Neues Feedback aus dem Chat ist da."
            : `${responses.length} neue Feedbacks aus dem Chat sind da.`,
          "info",
          { label: "Ansehen", run: () => showNews(pageId, submissionId) },
        );
      } else if (task)
        notify(
          tasks.length === 1
            ? "Neue Aufgabe aus dem Chat ist da."
            : `${tasks.length} neue Aufgaben aus dem Chat sind da.`,
          "info",
          { label: "Ansehen", run: () => showNews(task.id) },
        );
    },
    [current, update, notify, showNews],
  );
  const bridgeReady = useBridgeSync({
    data,
    paused: externalEdit,
    onEvents: onBridgeEvents,
    onAccountChanged,
  });
  const plugin = bridgeReady && data.settings.provider === "chatgpt";

  // Whatever answer is on screen counts as read.
  const reading =
    panelOpen && !inLibrary && tab !== "task" && submission
      ? isUnread(submission)
      : false;
  useEffect(() => {
    if (!reading || !page || !submission) return;
    update((d) =>
      mapSubmission(d, page.id, submission.id, (s) => ({ ...s, seen: true })),
    );
  }, [reading, page, submission, update]);

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify("Kopiert.");
      return true;
    } catch {
      notify("Kopieren geht hier nicht. Text markieren.", "error");
      return false;
    }
  };

  /** One slow job at a time: handing in, drawing an image, deleting copies. */
  const work = async (job: () => Promise<void>) => {
    if (busy || externalEdit) return;
    setBusy(true);
    try {
      await job();
    } finally {
      setBusy(false);
    }
  };
  const send = (
    home: Notebook,
    pageId: string,
    s: Submission,
    handoff: Handoff,
    upload: boolean,
  ) =>
    work(async () => {
      try {
        const prepared = await handOver(home, pageId, s, handoff, upload);
        if (upload)
          update((d) =>
            mapSubmission(d, pageId, s.id, (x) => ({
              ...x,
              handoff: {
                ...handoff,
                sent: prepared.shared,
                failed: prepared.failed || undefined,
              },
            })),
          );
        if (upload && prepared.shared)
          notify("Abgegeben.", "success", {
            label: "Auftrag kopieren",
            run: () => void copyText(pluginRequest(s.id)),
          });
        else if (current.current?.activePage === pageId) {
          setSelected(s.id);
          sheets.open({ name: "submit", prepared });
        } else if (prepared.failed)
          notify("Übertragung fehlgeschlagen.", "error");
      } catch (e) {
        notify(
          e instanceof Error ? e.message : "Bild konnte nicht erstellt werden.",
          "error",
        );
      }
    });
  const handoffOf = (home: Notebook, p: Page, more?: Partial<Handoff>) => ({
    subject: home.subject,
    language: p.language ?? home.language,
    samples: [],
    sent: false,
    ...more,
  });
  const submit = () => {
    if (!notebook || !page?.strokes.length || busy || externalEdit) return;
    const handoff = handoffOf(notebook, page, {
      samples: data.settings.includeProfile ? data.samples : [],
    });
    const s = newSubmission(page, { handoff });
    update((d) => addSubmission(d, page.id, s));
    setSelected(s.id);
    void send(notebook, page.id, s, handoff, plugin);
  };
  const applyAnswer = (
    answer: Pick<Submission, "transcription" | "feedback" | "nextTask">,
  ) => {
    if (!page) return;
    if (submission)
      update((d) =>
        mapSubmission(d, page.id, submission.id, (s) => ({ ...s, ...answer })),
      );
    else {
      const s = newSubmission(page, answer);
      update((d) => addSubmission(d, page.id, s));
      setSelected(s.id);
    }
    setTab(answer.feedback ? "feedback" : "text");
    setPanelOpen(true);
    sheets.close();
    notify("Antwort übernommen.");
  };

  // --- Notebooks, pages and backups ----------------------------------------

  const createNotebook = (n: Notebook) => {
    update((d) => addNotebook(d, n));
    resetPageView();
    setPanelOpen(false);
    setInLibrary(false);
    sheets.close();
  };
  const deleteNotebook = (n: Notebook) => {
    if (externalEdit) return;
    const before = data;
    update((d) => removeNotebook(d, n.id));
    sheets.close();
    notify(`«${n.name}» gelöscht.`, "success", {
      label: "Rückgängig",
      run: () => update((d) => restoreNotebook(d, n.id, before)),
    });
  };
  const duplicatePage = (home: Notebook, p: Page) => {
    const copy = {
      ...structuredClone(p),
      id: uid(),
      title: p.title.slice(0, 142) + " (Kopie)",
      submissions: [],
      updatedAt: Date.now(),
    };
    update((d) => addPage(d, home.id, copy, p.id));
    resetPageView();
    setTurn(1);
    sheets.close();
  };
  const savePageImage = (home: Notebook, p: Page) =>
    work(async () => {
      const image = await submissionImage(home, newSubmission(p), []);
      download(image, imageName(home.subject));
      sheets.close();
    });
  const clearPage = (p: Page) => {
    ink.write(p.id, []);
    sheets.close();
    notify("Seite geleert.", "success", {
      label: "Rückgängig",
      run: () => ink.step(p.id, "undo"),
    });
  };
  const deletePage = (home: Notebook, p: Page, everywhere: boolean) =>
    work(async () => {
      if (everywhere)
        await deleteSharedPage(
          p.id,
          p.submissions.map((s) => s.id),
        );
      const index = home.pages.indexOf(p),
        blank = newPage(pageTitle(1));
      update((d) => removePage(d, p.id, blank));
      resetPageView();
      sheets.close();
      if (everywhere) {
        ink.forget(p.id);
        notify("Seite und Serverkopien gelöscht.");
      } else
        notify("Seite gelöscht.", "success", {
          label: "Rückgängig",
          run: () => update((d) => restorePage(d, home.id, p, index, blank.id)),
        });
    });
  const saveBackup = () => {
    download(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
      `inkloop-sicherung-${new Date().toLocaleDateString("sv-SE")}.json`,
    );
    notify("Sicherung wird heruntergeladen.");
  };
  const restoreBackup = (backup: AppData) => {
    setData(backup);
    ink.forget();
    resetPageView();
    sheets.close();
    notify("Sicherung geladen.");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheets.sheet) return;
      if (e.key === "Escape") {
        if (pagesOpen) setPagesOpen(false);
        else if (compact && panelOpen) closePanel();
      }
      const typing =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement;
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        page &&
        !inLibrary &&
        !typing
      ) {
        e.preventDefault();
        ink.step(page.id, e.shiftKey ? "redo" : "undo");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const banner = (saving === "error" || externalEdit) && (
    <SaveBanner
      otherWindow={externalEdit}
      full={store.storageFull}
      onReload={() => void store.saveNow().then(() => location.reload())}
      onBackup={saveBackup}
    />
  );
  const steps = page && ink.history.get(page.id);

  return (
    <>
      {inLibrary || !notebook || !page ? (
        <Library
          data={data}
          notebook={notebook}
          page={page}
          banner={banner}
          locked={externalEdit}
          onOpen={showNotebook}
          onCreate={() => sheets.open({ name: "newNotebook" })}
          onOptions={(n) => sheets.open({ name: "notebook", id: n.id })}
          onProfile={() => sheets.open({ name: "profile" })}
          onSettings={() => sheets.open({ name: "settings" })}
        />
      ) : (
        <main className="editor">
          <EditorBar
            notebook={notebook}
            page={page}
            tools={
              <InkTools
                tool={ink.tool}
                color={ink.color}
                width={ink.width}
                inert={externalEdit}
                canUndo={!!steps?.past.length}
                canRedo={!!steps?.future.length}
                onTool={ink.setTool}
                onColor={ink.setColor}
                onWidth={ink.setWidth}
                onUndo={() => ink.step(page.id, "undo")}
                onRedo={() => ink.step(page.id, "redo")}
              />
            }
            status={<SaveStatus saving={saving} onBackup={saveBackup} />}
            pagesOpen={pagesOpen}
            panelOpen={panelOpen}
            panelToggle={panelToggle}
            busy={busy}
            locked={externalEdit}
            onLibrary={() => {
              setPagesOpen(false);
              setInLibrary(true);
            }}
            onPages={() => setPagesOpen(!pagesOpen)}
            onPageMenu={() => sheets.open({ name: "pageMenu" })}
            onPanel={() => (panelOpen ? closePanel() : setPanelOpen(true))}
            onSubmit={submit}
          />
          {banner}
          <div
            className={`workspace ${panelOpen ? "panel-open" : ""}`}
            inert={externalEdit}
          >
            <section
              className="writing-area"
              aria-label="Lernheft"
              inert={pagesOpen || (compact && panelOpen)}
            >
              <div
                className={`paper-scroll ${turn ? `turn-${turn > 0 ? "next" : "previous"}` : ""}`}
                key={page.id}
              >
                <div className="paper-holder">
                  <InkCanvas
                    strokes={page.strokes}
                    onChange={(strokes) => {
                      store.strokeEnded();
                      ink.write(page.id, strokes);
                    }}
                    onStrokeActive={store.strokeActivity}
                    tool={ink.tool}
                    color={ink.color}
                    width={ink.width}
                    onPageSwipe={turnPage}
                    paper={page.paper}
                    zoom={zoom}
                    disabled={externalEdit}
                  />
                </div>
              </div>
            </section>
            {compact && (
              <button
                className={`scrim panel-scrim ${panelOpen ? "visible" : ""}`}
                aria-label="Lernbereich schliessen"
                tabIndex={-1}
                aria-hidden={!panelOpen}
                onClick={closePanel}
              />
            )}
            {(compact || panelOpen) && (
              <LearningPanel
                panelRef={panel}
                data={data}
                page={page}
                submission={submission}
                tab={tab}
                open={panelOpen}
                inert={pagesOpen || !panelOpen}
                busy={busy}
                chatUrl={chatUrl}
                connected={plugin}
                onTab={setTab}
                onEditTask={() => sheets.open({ name: "task" })}
                onImport={() => sheets.open({ name: "import" })}
                onCopy={(text) => void copyText(text)}
                onEditSubmission={(patch) =>
                  submission &&
                  update((d) =>
                    mapSubmission(d, page.id, submission.id, (s) => ({
                      ...s,
                      ...patch,
                    })),
                  )
                }
                onSolveNext={(task) => startPage(notebook, task)}
                onSelectSubmission={setSelected}
                onHandoff={(s) =>
                  void send(
                    notebook,
                    page.id,
                    s,
                    s.handoff ?? handoffOf(notebook, page),
                    !s.handoff?.sent,
                  )
                }
                onProvider={(provider) =>
                  update((d) => ({
                    ...d,
                    settings: { ...d.settings, provider },
                  }))
                }
                onLinkChat={() => sheets.open({ name: "settings" })}
              />
            )}
          </div>
          <PagesDrawer
            notebook={notebook}
            page={page}
            open={pagesOpen}
            onOpen={showPage}
            onAdd={() => startPage(notebook)}
            onClose={() => setPagesOpen(false)}
          />
        </main>
      )}
      <DeskSheets
        sheets={sheets}
        data={data}
        notebook={notebook}
        page={page}
        submission={submission}
        chatUrl={chatUrl}
        zoom={zoom}
        busy={busy}
        locked={externalEdit}
        bridgeReady={bridgeReady}
        notify={notify}
        copyText={copyText}
        update={update}
        onZoom={setZoom}
        onSaveTask={(p, task) => {
          update((d) => editPage(d, p.id, { task }));
          setTab("task");
          sheets.close();
        }}
        onAnswer={applyAnswer}
        onCreateNotebook={createNotebook}
        onDeleteNotebook={deleteNotebook}
        onDuplicatePage={duplicatePage}
        onSavePageImage={savePageImage}
        onClearPage={clearPage}
        onDeletePage={deletePage}
        onBackup={saveBackup}
        onRestore={restoreBackup}
      />
      <Toast toast={toast} onDismiss={dismiss} />
    </>
  );
}
