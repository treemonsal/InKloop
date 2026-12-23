import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  CircleAlert,
  CloudOff,
  LoaderCircle,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Plus,
} from "lucide-react";
import {
  publishSubmission,
  deleteSharedPage,
  hostedWorkspace,
  type BridgeEvent,
} from "./bridge";
import InkCanvas, { type Tool } from "./Canvas";
import {
  type Notebook,
  type Page,
  type Stroke,
  type Submission,
  newNotebook,
  newPage,
  pageTitle,
  uid,
  buildPrompt,
  parseBackup,
  isUnread,
  nextPageTitle,
  type AppData,
} from "./model";
import { readStoredData, download } from "./storage";
import { submissionImage } from "./ink";
import {
  IconButton,
  Miniature,
  Toast,
  dismissModal,
  reviveModal,
  useDrawerDrag,
  useOnline,
  type ToastMessage,
} from "./ui";
import { usePersistence } from "./usePersistence";
import { useBridgeSync, workspaceKeyOf } from "./useBridgeSync";
import {
  applyBridgeEvents,
  bridgeNews,
  mapNotebook,
  mapPage,
  mapSubmission,
} from "./updates";
import { Library } from "./Library";
import { LearningPanel, type PanelTab } from "./LearningPanel";
import { InkTools } from "./InkTools";
import { Klecks } from "./Klecks";
import {
  DeleteNotebookSheet,
  HelpSheet,
  ImportSheet,
  INK_PALETTE,
  NewNotebookSheet,
  NotebookSheet,
  PageMenuSheet,
  ProfileSheet,
  SettingsSheet,
  SubmitSheet,
  TaskSheet,
  type Prepared,
} from "./Sheets";

const compactLayout =
  "(max-width: 720px), (orientation: portrait) and (max-width: 1180px)";
const prefersCompactLayout = () => window.matchMedia(compactLayout).matches;
type Sheet =
  | "profile"
  | "settings"
  | "newNotebook"
  | "task"
  | "submit"
  | "help"
  | "pageMenu"
  | "notebook"
  | "deleteNotebook"
  | "import"
  | null;

/** True once `active` has stayed true for `ms`, so quick work shows no spinner. */
function useDelayed(active: boolean, ms: number) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return shown;
}

export default function App() {
  const store = usePersistence();
  const { data, setData, current, externalEdit, saving } = store;
  const online = useOnline();
  const [accountChanged, setAccountChanged] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null),
    [inLibrary, setInLibrary] = useState(true),
    [sidebar, setSidebar] = useState(false),
    [compact, setCompact] = useState(prefersCompactLayout),
    [panelOpen, setPanelOpen] = useState(false),
    [tab, setTab] = useState<PanelTab>("task"),
    [tool, setTool] = useState<Tool>("pen"),
    [color, setColor] = useState(INK_PALETTE[0]),
    [width, setWidth] = useState(2.5),
    [zoom, setZoom] = useState(1),
    [turn, setTurn] = useState<-1 | 0 | 1>(0);
  const [toast, setToast] = useState<ToastMessage | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notebookInHand, setNotebookInHand] = useState<string | null>(null),
    [prepared, setPrepared] = useState<Prepared | null>(null),
    [selectedSubmission, setSelectedSubmission] = useState<string | null>(null),
    [restoring, setRestoring] = useState(false),
    [historyVersion, setHistoryVersion] = useState(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    ),
    history = useRef(
      new Map<string, { past: Stroke[][]; future: Stroke[][] }>(),
    ),
    importFile = useRef<HTMLInputElement>(null),
    restoreCandidate = useRef<AppData | null>(null),
    panelToggle = useRef<HTMLButtonElement>(null),
    learningPanel = useRef<HTMLElement>(null),
    pagesDrawer = useRef<HTMLElement>(null),
    sheetToken = useRef(0);

  const notify = useCallback(
    (
      message: string,
      kind: ToastMessage["kind"] = "success",
      action?: ToastMessage["action"],
    ) => {
      setToast({ id: Date.now(), message, kind, action });
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(
        () => setToast(null),
        action ? 7000 : kind === "error" ? 6000 : 3500,
      );
    },
    [],
  );
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const closeLearningPanel = () => {
    setPanelOpen(false);
    panelToggle.current?.focus();
  };
  useDrawerDrag(pagesDrawer, "left", sidebar, () => setSidebar(false));
  useDrawerDrag(learningPanel, "right", compact && panelOpen, () =>
    setPanelOpen(false),
  );
  useEffect(() => {
    const query = window.matchMedia(compactLayout);
    const update = () => {
      setCompact(query.matches);
      setPanelOpen(false);
    };
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!prepared) return;
    return () => URL.revokeObjectURL(prepared.url);
  }, [prepared]);

  /** Opens a page from anywhere, wherever the reader happens to be by then. */
  const showPage = useCallback(
    (pageId: string, submissionId?: string) => {
      const home = current.current?.notebooks.find((n) =>
        n.pages.some((p) => p.id === pageId),
      );
      if (!home) return;
      setData(
        (d) =>
          d && {
            ...mapNotebook(d, home.id, (n) => ({ ...n, lastPageId: pageId })),
            activeNotebook: home.id,
            activePage: pageId,
          },
      );
      setTurn(0);
      setZoom(1);
      setSidebar(false);
      setSelectedSubmission(submissionId ?? null);
      setTab(submissionId ? "feedback" : "task");
      setInLibrary(false);
      setPanelOpen(true);
    },
    [current, setData],
  );
  const onBridgeEvents = useCallback(
    (events: BridgeEvent[], cursor: string) => {
      const known = current.current;
      if (!known || known.bridgeCursor === cursor) return;
      const { responses, tasks } = bridgeNews(known, events);
      setData((old) => old && applyBridgeEvents(old, events, cursor));
      const active = responses.find((e) => e.pageId === known.activePage);
      if (active) {
        setSelectedSubmission(active.submissionId ?? null);
        setTab("feedback");
      }
      if (responses.length)
        notify(
          responses.length === 1
            ? "Neues Feedback aus dem Chat ist da."
            : `${responses.length} neue Feedbacks aus dem Chat sind da.`,
          "info",
          {
            label: "Ansehen",
            run: () => {
              const e = active ?? responses[responses.length - 1];
              if (e.pageId) showPage(e.pageId, e.submissionId);
            },
          },
        );
      else if (tasks.length)
        notify(
          tasks.length === 1
            ? "Neue Aufgabe aus dem Chat ist da."
            : `${tasks.length} neue Aufgaben aus dem Chat sind da.`,
          "info",
          {
            label: "Ansehen",
            run: () => showPage(tasks[tasks.length - 1].id),
          },
        );
    },
    [current, setData, notify, showPage],
  );
  const bridgeReady = useBridgeSync({
    current,
    loaded: !!data,
    paused: externalEdit || accountChanged,
    workspaceKey: workspaceKeyOf(data),
    onEvents: onBridgeEvents,
    onAccountChanged: () => setAccountChanged(true),
  });
  const showSpinner = useDelayed(saving === "saving", 900);

  const notebook = data?.notebooks.find((n) => n.id === data.activeNotebook),
    page = notebook?.pages.find((p) => p.id === data?.activePage);
  const submission =
    page?.submissions.find((s) => s.id === selectedSubmission) ||
    page?.submissions.at(-1);
  const plugin = bridgeReady && data?.settings.provider === "chatgpt";

  const update = (fn: (d: AppData) => AppData) =>
    setData((d) => (d ? fn(d) : d));
  const patchNotebook = (patch: Partial<Notebook>) =>
    update((d) =>
      mapNotebook(d, d.activeNotebook, (n) => ({ ...n, ...patch })),
    );
  const patchPage = (patch: Partial<Page>) =>
    update((d) =>
      mapPage(d, d.activeNotebook, d.activePage, (p) => ({
        ...p,
        ...patch,
        updatedAt: Date.now(),
      })),
    );
  const patchSettings = (patch: Partial<AppData["settings"]>) =>
    update((d) => ({ ...d, settings: { ...d.settings, ...patch } }));

  const changeInk = (strokes: Stroke[]) => {
    if (!page || !notebook) return;
    store.strokeEnded();
    const h = history.current.get(page.id) || { past: [], future: [] };
    h.past.push(page.strokes);
    if (h.past.length > 60) h.past.shift();
    h.future = [];
    history.current.set(page.id, h);
    setHistoryVersion((v) => v + 1);
    update((d) =>
      mapPage(d, notebook.id, page.id, (p) => ({
        ...p,
        strokes,
        updatedAt: Date.now(),
      })),
    );
  };
  const undo = (redo = false, pageId = current.current?.activePage) => {
    // Read the live page so delayed callers (a toast action) stay correct.
    const home = current.current?.notebooks.find((n) =>
      n.pages.some((p) => p.id === pageId),
    );
    const live = home?.pages.find((p) => p.id === pageId);
    if (!home || !live) return;
    const h = history.current.get(live.id);
    const strokes = (redo ? h?.future : h?.past)?.pop();
    if (!h || !strokes) return;
    (redo ? h.past : h.future).push(live.strokes);
    update((d) =>
      mapPage(d, home.id, live.id, (p) => ({
        ...p,
        strokes,
        updatedAt: Date.now(),
      })),
    );
    setHistoryVersion((v) => v + 1);
  };
  // Whatever answer is on screen counts as read.
  const reading =
    panelOpen && !inLibrary && tab !== "task" && submission
      ? isUnread(submission)
      : false;
  useEffect(() => {
    if (!reading || !page || !submission) return;
    setData(
      (d) =>
        d &&
        mapSubmission(d, page.id, submission.id, (s) => ({ ...s, seen: true })),
    );
  }, [reading, page, submission, setData]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sheet) {
        if (sidebar) setSidebar(false);
        else if (compact && panelOpen) closeLearningPanel();
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !sheet &&
        !inLibrary &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        undo(e.shiftKey);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const open = (s: Sheet) => {
    sheetToken.current++;
    reviveModal();
    setError("");
    setSheet(s);
  };
  /** Closes `which` (default: the open sheet) unless another one replaced it. */
  const closeSheet = (which: Sheet = sheet) => {
    const token = sheetToken.current;
    dismissModal(() =>
      setSheet((s) => {
        if (s !== which || sheetToken.current !== token) return s;
        if (which === "submit") setPrepared(null);
        if (which === "settings") {
          restoreCandidate.current = null;
          setRestoring(false);
        }
        setError("");
        return null;
      }),
    );
  };
  const close = () => {
    if (!busy) closeSheet();
  };
  const resetPageView = () => {
    setSelectedSubmission(null);
    setTab("task");
    setZoom(1);
  };
  const openNotebook = (n: Notebook) => {
    update((d) => {
      if (d.activeNotebook === n.id) return d;
      const last = n.pages.find((p) => p.id === n.lastPageId);
      return {
        ...d,
        activeNotebook: n.id,
        activePage: last?.id ?? n.pages[0].id,
      };
    });
    if (data?.activeNotebook !== n.id) resetPageView();
    setTurn(0);
    setSidebar(false);
    setPanelOpen(false);
    setInLibrary(false);
  };
  const navigatePage = (id: string, direction: -1 | 0 | 1 = 0) => {
    setTurn(direction);
    update((d) => ({
      ...mapNotebook(d, d.activeNotebook, (n) => ({ ...n, lastPageId: id })),
      activePage: id,
    }));
    resetPageView();
  };
  const addPage = (task = "") => {
    if (!notebook) return;
    const p = { ...newPage(nextPageTitle(notebook.pages)), task };
    update((d) => ({
      ...mapNotebook(d, d.activeNotebook, (n) => ({
        ...n,
        pages: [...n.pages, p],
        lastPageId: p.id,
      })),
      activePage: p.id,
    }));
    resetPageView();
    setTurn(1);
    setSidebar(false);
  };
  const chosenNotebook = data?.notebooks.find((n) => n.id === notebookInHand);
  const deleteNotebook = () => {
    if (!chosenNotebook || externalEdit || !data) return;
    const doomed = chosenNotebook;
    const index = data.notebooks.findIndex((n) => n.id === doomed.id);
    const wasActive = data.activeNotebook === doomed.id;
    const activePage = data.activePage;
    update((d) => {
      const notebooks = d.notebooks.filter((n) => n.id !== doomed.id);
      if (d.activeNotebook !== doomed.id) return { ...d, notebooks };
      const next = notebooks[0];
      return {
        ...d,
        notebooks,
        activeNotebook: next?.id ?? "",
        activePage:
          next?.pages.find((p) => p.id === next.lastPageId)?.id ??
          next?.pages[0].id ??
          "",
      };
    });
    setNotebookInHand(null);
    close();
    notify(`«${doomed.name}» gelöscht.`, "success", {
      label: "Rückgängig",
      run: () =>
        update((d) =>
          d.notebooks.some((n) => n.id === doomed.id)
            ? d
            : {
                ...d,
                notebooks: [
                  ...d.notebooks.slice(0, index),
                  doomed,
                  ...d.notebooks.slice(index),
                ],
                ...(wasActive || !d.activeNotebook
                  ? { activeNotebook: doomed.id, activePage }
                  : {}),
              },
        ),
    });
  };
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
  const markHandoff = (
    n: Notebook,
    pageId: string,
    s: Submission,
    patch: Partial<NonNullable<Submission["handoff"]>>,
  ) =>
    update((d) =>
      mapPage(d, n.id, pageId, (p) => ({
        ...p,
        submissions: p.submissions.map((x) =>
          x.id === s.id && x.handoff
            ? { ...x, handoff: { ...x.handoff, ...patch } }
            : x,
        ),
      })),
    );
  const showHandoff = async (
    n: Notebook,
    pageId: string,
    s: Submission,
    handoff: NonNullable<Submission["handoff"]>,
    send: boolean,
  ) => {
    if (!data || busy || externalEdit) return;
    setBusy(true);
    setError("");
    try {
      const source = {
        ...n,
        subject: handoff.subject,
        language: handoff.language,
      };
      const blob = await submissionImage(source, s, handoff.samples);
      const prompt = buildPrompt(source, s, handoff.samples.length);
      let shared = handoff.sent;
      let failed = false;
      if (send) {
        try {
          await publishSubmission(source, pageId, s, blob, prompt);
          shared = true;
          markHandoff(n, pageId, s, { sent: true, failed: undefined });
        } catch {
          failed = true;
          markHandoff(n, pageId, s, { failed: true });
        }
      }
      if (send && shared) {
        const plugin = `Lies meine Inkloop-Abgabe ${s.id} mit dem Inkloop-Plugin. Transkribiere die Handschrift originalgetreu, gib anschliessend Lernfeedback und speichere beides mit inkloop_write_response zurück. Nutze den Kontext unseres Chats.`;
        notify("Abgegeben.", "success", {
          label: "Auftrag kopieren",
          run: () => void copyText(plugin),
        });
        return;
      }
      if (current.current?.activePage === pageId) {
        setPrepared({
          blob,
          url: URL.createObjectURL(blob),
          prompt,
          submission: s,
          shared,
          failed,
        });
        setSelectedSubmission(s.id);
        sheetToken.current++;
        reviveModal();
        setSheet("submit");
      } else if (failed) notify("Übertragung fehlgeschlagen.", "error");
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "Bild konnte nicht erstellt werden.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  };
  const prepareSubmission = () => {
    if (!data || !notebook || !page || !page.strokes.length || busy) return;
    if (externalEdit) return;
    const handoff = {
      subject: notebook.subject,
      language: page.language ?? notebook.language,
      samples: data.settings.includeProfile ? data.samples : [],
      sent: false,
    };
    const s: Submission = {
      id: uid(),
      createdAt: Date.now(),
      strokes: structuredClone(page.strokes),
      task: page.task,
      transcription: "",
      feedback: "",
      nextTask: "",
      handoff,
    };
    patchPage({ submissions: [...page.submissions, s] });
    setSelectedSubmission(s.id);
    void showHandoff(notebook, page.id, s, handoff, !!plugin);
  };
  const applyResponse = (result: {
    transcription: string;
    feedback: string;
    nextTask: string;
  }) => {
    if (!page || !notebook) return;
    if (submission) {
      update((d) =>
        mapSubmission(d, page.id, submission.id, (s) => ({ ...s, ...result })),
      );
    } else {
      const s: Submission = {
        id: uid(),
        createdAt: Date.now(),
        strokes: structuredClone(page.strokes),
        task: page.task,
        ...result,
      };
      patchPage({ submissions: [...page.submissions, s] });
      setSelectedSubmission(s.id);
    }
    setTab(result.feedback ? "feedback" : "text");
    setPanelOpen(true);
    close();
    notify("Antwort übernommen.");
  };
  const deletePage = async (includeServer: boolean) => {
    if (!notebook || !page || busy || externalEdit) return;
    setBusy(true);
    setError("");
    const doomed = page,
      home = notebook.id,
      index = notebook.pages.findIndex((p) => p.id === page.id),
      blank = newPage(pageTitle(1));
    try {
      if (includeServer)
        await deleteSharedPage(
          page.id,
          page.submissions.map((s) => s.id),
        );
      update((d) => {
        const target = d.notebooks.find((n) => n.id === home);
        if (!target || index < 0) return d;
        const pages = target.pages.filter((p) => p.id !== doomed.id);
        if (!pages.length) pages.push(blank);
        const replacement = pages[Math.max(0, index - 1)].id;
        return {
          ...mapNotebook(d, target.id, (n) => ({
            ...n,
            pages,
            lastPageId: n.lastPageId === doomed.id ? replacement : n.lastPageId,
          })),
          activePage: d.activePage === doomed.id ? replacement : d.activePage,
        };
      });
      resetPageView();
      setBusy(false);
      closeSheet("pageMenu");
      notify(
        includeServer ? "Seite und Serverkopien gelöscht." : "Seite gelöscht.",
        "success",
        includeServer
          ? undefined
          : {
              label: "Rückgängig",
              run: () =>
                update((d) => {
                  const book = d.notebooks.find((n) => n.id === home);
                  if (!book || book.pages.some((p) => p.id === doomed.id))
                    return d;
                  // The stand-in for the last page goes again if it is unused.
                  const pages = book.pages.filter(
                    (p) =>
                      p.id !== blank.id ||
                      p.strokes.length ||
                      p.task ||
                      p.submissions.length,
                  );
                  pages.splice(Math.min(index, pages.length), 0, doomed);
                  return {
                    ...mapNotebook(d, home, (n) => ({
                      ...n,
                      pages,
                      lastPageId: doomed.id,
                    })),
                    ...(d.activeNotebook === home
                      ? { activePage: doomed.id }
                      : {}),
                  };
                }),
            },
      );
      if (includeServer) history.current.delete(doomed.id);
    } catch {
      setError(
        "Serverkopien nicht gelöscht. Die Seite bleibt. Erneut versuchen.",
      );
    } finally {
      setBusy(false);
    }
  };
  const backup = () => {
    if (!data) return;
    download(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
      `inkloop-sicherung-${new Date().toLocaleDateString("sv-SE")}.json`,
    );
    notify("Sicherung wird heruntergeladen.");
  };
  const restore = async (file?: File) => {
    if (!file) return;
    try {
      restoreCandidate.current = parseBackup(await file.text());
      setRestoring(true);
      open("settings");
    } catch (e) {
      notify((e as Error).message, "error");
    }
    if (importFile.current) importFile.current.value = "";
  };
  const slug = (notebook?.subject ?? "")
    .toLowerCase()
    .replace(/[äöü]/g, (c) => ({ ä: "ae", ö: "oe", ü: "ue" })[c] ?? c)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const fileName = `inkloop-${slug || "antwort"}.png`;

  if (store.accountRequired || accountChanged) {
    return (
      <main className="screen">
        <Klecks scene="wave" size={96} />
        <h1>{accountChanged ? "Konto gewechselt" : "Bei ChatGPT anmelden"}</h1>
        <p>Inkloop nutzt dein ChatGPT-Konto für den privaten Speicher.</p>
        <a
          className="primary"
          href={accountChanged ? "/" : "/signin-with-chatgpt?return_to=%2F"}
          target="_top"
        >
          {accountChanged ? "Neu öffnen" : "Anmelden"}
        </a>
      </main>
    );
  }
  if (store.loadError)
    return (
      <main className="screen">
        <Klecks scene="sad" size={96} />
        <h1>Lernhefte nicht geladen</h1>
        <p>
          Der Speicher liess sich nicht öffnen. Deine Daten wurden nicht
          verändert.
        </p>
        <p className="muted small">{store.loadError}</p>
        <div className="screen-actions">
          <button className="primary" onClick={() => location.reload()}>
            Erneut versuchen
          </button>
          <button
            className="secondary"
            onClick={async () => {
              try {
                if (!store.workspace.current) return;
                const raw = await readStoredData(store.workspace.current);
                if (!raw) throw new Error();
                download(
                  new Blob([JSON.stringify(raw)], {
                    type: "application/json",
                  }),
                  "inkloop-notfallsicherung.json",
                );
              } catch {
                store.setLoadError(
                  "Auch die Notfallsicherung liess sich nicht lesen. Website-Daten bitte nicht löschen.",
                );
              }
            }}
          >
            Notfallsicherung herunterladen
          </button>
        </div>
      </main>
    );
  if (!data)
    return (
      <main className="screen" aria-busy="true">
        <Klecks scene="write" size={96} />
        <p className="muted">Lernhefte werden geladen</p>
      </main>
    );

  const chatUrl =
    data.settings.provider === "chatgpt"
      ? (notebook?.chatUrl ?? "")
      : (notebook?.claudeUrl ?? "");
  const h = page ? history.current.get(page.id) : undefined;
  void historyVersion;
  const banner = (saving === "error" || externalEdit) && (
    <div className="banner" role="alert">
      <CircleAlert aria-hidden="true" />
      <span>
        {externalEdit
          ? "In einem anderen Fenster geändert."
          : "Nicht gespeichert."}
      </span>
      <button
        className="secondary"
        onClick={
          externalEdit
            ? () => void store.saveNow().then(() => location.reload())
            : backup
        }
      >
        {externalEdit ? "Neu laden" : "Sicherung herunterladen"}
      </button>
    </div>
  );
  const turnPage = (direction: -1 | 1) => {
    if (!notebook || !page) return;
    const index = notebook.pages.findIndex((p) => p.id === page.id);
    const target = notebook.pages[index + direction];
    if (target) navigatePage(target.id, direction);
    else if (direction < 0) notify("Erste Seite", "info");
    else
      notify("Letzte Seite", "info", {
        label: "Neue Seite",
        run: () => {
          if (current.current?.activeNotebook !== notebook.id) return;
          addPage();
          setInLibrary(false);
        },
      });
  };
  const pageIndex =
    notebook && page ? notebook.pages.findIndex((p) => p.id === page.id) : 0;
  const status = !online ? (
    <span className="status" role="status">
      <CloudOff aria-hidden="true" />
      <span>Offline</span>
    </span>
  ) : saving === "error" ? (
    <button className="status status-error" onClick={backup}>
      <CircleAlert aria-hidden="true" />
      <span>Nicht gespeichert</span>
    </button>
  ) : showSpinner ? (
    <span className="status" role="status">
      <LoaderCircle className="spin" aria-hidden="true" />
      <span>Speichert</span>
    </span>
  ) : (
    <span className="visually-hidden" role="status">
      {saving === "saving" ? "Wird gespeichert" : "Gespeichert"}
    </span>
  );
  const answered = page?.submissions.some(isUnread);

  return (
    <>
      <input
        type="file"
        accept="application/json,.json"
        ref={importFile}
        hidden
        onChange={(e) => restore(e.target.files?.[0])}
      />
      {inLibrary || !notebook || !page ? (
        <Library
          data={data}
          notebook={notebook}
          page={page}
          banner={banner}
          locked={externalEdit}
          onOpen={openNotebook}
          onCreate={() => open("newNotebook")}
          onOptions={(n) => {
            setNotebookInHand(n.id);
            open("notebook");
          }}
          onProfile={() => open("profile")}
          onSettings={() => open("settings")}
        />
      ) : (
        <main className="editor">
          <header className="topbar">
            <div className="bar-start">
              <button
                className="icon-button back"
                aria-label="Alle Lernhefte"
                onClick={() => {
                  setSidebar(false);
                  setInLibrary(true);
                }}
              >
                <ChevronLeft />
                <span>Lernhefte</span>
              </button>
              <IconButton
                label="Seiten"
                active={sidebar}
                onClick={() => setSidebar(!sidebar)}
              >
                <PanelLeft />
              </IconButton>
              <span className="title" title={notebook.name}>
                <strong>{notebook.name}</strong>
                <small>
                  {page.title === pageTitle(pageIndex + 1) ? (
                    `${page.title} von ${notebook.pages.length}`
                  ) : (
                    <>
                      {page.title}
                      <span className="title-count">
                        {pageIndex + 1}/{notebook.pages.length}
                      </span>
                    </>
                  )}
                </small>
              </span>
              <IconButton
                label="Seitenoptionen"
                onClick={() => open("pageMenu")}
                disabled={externalEdit}
              >
                <MoreHorizontal />
              </IconButton>
            </div>
            <InkTools
              tool={tool}
              color={color}
              width={width}
              inert={externalEdit}
              canUndo={!!h?.past.length}
              canRedo={!!h?.future.length}
              onTool={setTool}
              onColor={setColor}
              onWidth={setWidth}
              onUndo={() => undo()}
              onRedo={() => undo(true)}
            />
            <div className="bar-end">
              {status}
              <button
                className={`icon-button panel-toggle ${answered ? "has-feedback" : ""}`}
                aria-label="Lernbereich"
                aria-expanded={panelOpen}
                aria-controls="learning-panel"
                title="Lernbereich"
                ref={panelToggle}
                onClick={() =>
                  panelOpen ? closeLearningPanel() : setPanelOpen(true)
                }
              >
                <PanelRight />
                <span>Lernbereich</span>
              </button>
              <button
                className="primary submit-button"
                aria-label="Antwort abgeben"
                disabled={!page.strokes.length || busy || externalEdit}
                onClick={prepareSubmission}
              >
                {busy ? <LoaderCircle className="spin" /> : <ArrowUpRight />}
                Abgeben
              </button>
            </div>
          </header>
          {banner}
          <div
            className={`workspace ${panelOpen ? "panel-open" : ""}`}
            inert={externalEdit}
          >
            <section
              className="writing-area"
              aria-label="Lernheft"
              inert={sidebar || (compact && panelOpen)}
            >
              <div
                className={`paper-scroll ${turn ? `turn-${turn > 0 ? "next" : "previous"}` : ""}`}
                key={page.id}
              >
                <div className="paper-holder">
                  <InkCanvas
                    key={page.id}
                    strokes={page.strokes}
                    onChange={changeInk}
                    onStrokeActive={store.strokeActivity}
                    tool={tool}
                    color={color}
                    width={width}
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
                onClick={closeLearningPanel}
              />
            )}
            {(compact || panelOpen) && (
              <LearningPanel
                panelRef={learningPanel}
                data={data}
                page={page}
                submission={submission}
                tab={tab}
                open={panelOpen}
                inert={sidebar || !panelOpen}
                busy={busy}
                chatUrl={chatUrl}
                connected={!!plugin}
                onTab={setTab}
                onEditTask={() => open("task")}
                onImport={() => open("import")}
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
                onSolveNext={(task) => addPage(task)}
                onSelectSubmission={setSelectedSubmission}
                onHandoff={(s) =>
                  void showHandoff(
                    notebook,
                    page.id,
                    s,
                    s.handoff ?? {
                      subject: notebook.subject,
                      language: page.language ?? notebook.language,
                      samples: [],
                      sent: false,
                    },
                    !s.handoff?.sent,
                  )
                }
                onProvider={(provider) => patchSettings({ provider })}
                onLinkChat={() => open("settings")}
              />
            )}
          </div>
          <button
            className={`scrim sidebar-scrim ${sidebar ? "visible" : ""}`}
            aria-label="Seiten schliessen"
            tabIndex={-1}
            aria-hidden={!sidebar}
            onClick={() => setSidebar(false)}
          />
          <aside
            ref={pagesDrawer}
            className={`drawer pages ${sidebar ? "visible" : ""}`}
            aria-label="Seiten"
            aria-hidden={!sidebar}
            inert={!sidebar}
          >
            <header className="drawer-heading">
              <h2>Seiten</h2>
              <IconButton label="Neue Seite" onClick={() => addPage()}>
                <Plus />
              </IconButton>
            </header>
            <ol className="page-list">
              {notebook.pages.map((p, i) => (
                <li key={p.id}>
                  <button
                    className={`page-row ${p.id === page.id ? "selected" : ""}`}
                    aria-current={p.id === page.id ? "page" : undefined}
                    onClick={() => {
                      if (p.id !== page.id)
                        navigatePage(p.id, i > pageIndex ? 1 : -1);
                      setSidebar(false);
                    }}
                  >
                    <span
                      className={`page-thumb paper-${p.paper}`}
                      aria-hidden="true"
                    >
                      <Miniature strokes={p.strokes} live={sidebar} />
                    </span>
                    <span className="page-row-text">
                      <strong>{p.title}</strong>
                      <small>
                        {i + 1}
                        {p.submissions.some((s) => s.feedback) && (
                          <span className="page-feedback">Feedback</span>
                        )}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </aside>
        </main>
      )}
      {sheet === "profile" && (
        <ProfileSheet
          onClose={close}
          onSave={(samples) => {
            update((d) => ({ ...d, samples }));
            close();
            notify("Schriftprofil gespeichert.");
          }}
        />
      )}
      {sheet === "newNotebook" && (
        <NewNotebookSheet
          onClose={close}
          onCreate={(name) => {
            const n = newNotebook(name);
            update((d) => ({
              ...d,
              notebooks: [...d.notebooks, n],
              activeNotebook: n.id,
              activePage: n.pages[0].id,
            }));
            setInLibrary(false);
            resetPageView();
            setPanelOpen(false);
            close();
          }}
        />
      )}
      {sheet === "notebook" && chosenNotebook && (
        <NotebookSheet
          notebook={chosenNotebook}
          onClose={close}
          onPatch={(patch) =>
            update((d) =>
              mapNotebook(d, chosenNotebook.id, (n) => ({
                ...n,
                ...patch,
              })),
            )
          }
          onDelete={() => open("deleteNotebook")}
        />
      )}
      {sheet === "deleteNotebook" && chosenNotebook && (
        <DeleteNotebookSheet
          notebook={chosenNotebook}
          locked={externalEdit}
          onClose={close}
          onDelete={deleteNotebook}
        />
      )}
      {sheet === "task" && page && (
        <TaskSheet
          initial={page.task}
          onClose={close}
          onSave={(task) => {
            patchPage({ task });
            setTab("task");
            close();
          }}
        />
      )}
      {sheet === "import" && (
        <ImportSheet
          submission={submission}
          onClose={close}
          onApply={applyResponse}
        />
      )}
      {sheet === "submit" && prepared && (
        <SubmitSheet
          prepared={prepared}
          notebook={notebook}
          provider={data.settings.provider}
          chatUrl={chatUrl}
          fileName={fileName}
          onClose={close}
          notify={notify}
          copyText={copyText}
        />
      )}
      {sheet === "settings" && (
        <SettingsSheet
          data={data}
          notebook={notebook}
          chatUrl={chatUrl}
          restoring={restoring}
          hosted={hostedWorkspace}
          bridgeReady={bridgeReady}
          onClose={close}
          onSettings={patchSettings}
          onSaveChat={(url) => {
            patchNotebook(
              data.settings.provider === "chatgpt"
                ? { chatUrl: url }
                : { claudeUrl: url },
            );
            notify(url ? "Chat-Link gesichert." : "Chat-Link entfernt.");
          }}
          onBackup={backup}
          onPickRestore={() => importFile.current?.click()}
          onConfirmRestore={() => {
            if (!restoreCandidate.current) return;
            setData(restoreCandidate.current);
            history.current.clear();
            resetPageView();
            close();
            notify("Sicherung geladen.");
          }}
          onHelp={() => open("help")}
          notify={notify}
        />
      )}
      {sheet === "pageMenu" && notebook && page && (
        <PageMenuSheet
          notebook={notebook}
          page={page}
          zoom={zoom}
          busy={busy}
          error={error}
          onClose={close}
          onZoom={setZoom}
          onPatch={patchPage}
          onDuplicate={() => {
            const p = {
              ...structuredClone(page),
              id: uid(),
              title: page.title.slice(0, 142) + " (Kopie)",
              submissions: [],
              updatedAt: Date.now(),
            };
            patchNotebook({
              pages: notebook.pages.flatMap((x) =>
                x.id === page.id ? [x, p] : [x],
              ),
            });
            navigatePage(p.id, 1);
            close();
          }}
          onSaveImage={async () => {
            setBusy(true);
            try {
              const s: Submission = {
                id: uid(),
                createdAt: Date.now(),
                strokes: page.strokes,
                task: page.task,
                transcription: "",
                feedback: "",
                nextTask: "",
              };
              download(await submissionImage(notebook, s, []), fileName);
              setBusy(false);
              closeSheet("pageMenu");
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
          onClear={() => {
            const cleared = page.id;
            changeInk([]);
            close();
            notify("Seite geleert.", "success", {
              label: "Rückgängig",
              run: () => undo(false, cleared),
            });
          }}
          onDelete={(includeServer) => void deletePage(includeServer)}
        />
      )}
      {sheet === "help" && <HelpSheet onClose={close} />}
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
