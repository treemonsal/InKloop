import { useCallback, useEffect, useRef, useState } from "react";
import { browserWorkspace, useBridgeWorkspace } from "./bridge";
import { WRITING_PAUSE_MS } from "./Canvas";
import { initialData, type AppData } from "./model";
import { loadData, saveData } from "./storage";

type SaveState = "saved" | "saving" | "error";
const RETRY_MS = 3000;
/** Writing without a pause is saved between two strokes after this time. */
const MAX_UNSAVED_MS = 5000;
/** Base of a first save: anything stored by then came from another window. */
const NOTHING: AppData = {
  version: 1,
  notebooks: [],
  activeNotebook: "",
  activePage: "",
  samples: [],
  settings: { provider: "chatgpt", includeProfile: true },
};
/** The error notice stays until a save succeeds; blinking would move the page. */
const pending = (state: SaveState): SaveState =>
  state === "error" ? state : "saving";

/**
 * Loads the signed-in workspace, saves after each writing pause and on hide,
 * and detects edits from other windows. A window locked by such an edit still
 * saves its open changes; storage merges both. Never writes over unreadable data.
 */
export function usePersistence() {
  const [data, setData] = useState<AppData | null>(null),
    [loadError, setLoadError] = useState(""),
    [accountRequired, setAccountRequired] = useState(false),
    [saving, setSaving] = useState<SaveState>("saved"),
    [saveError, setSaveError] = useState(""),
    [externalEdit, setExternalEdit] = useState(false);
  const workspace = useRef<string | null>(null),
    current = useRef(data),
    lastSaved = useRef<AppData | null>(null),
    queue = useRef(Promise.resolve()),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    unsavedSince = useRef<number | null>(null),
    strokeActive = useRef(false),
    lastStrokeEnd = useRef(-Infinity),
    channel = useRef<BroadcastChannel | null>(null);
  current.current = data;

  const persist = useCallback((d: AppData) => {
    const scope = workspace.current;
    if (!scope) return;
    setSaving(pending);
    clearTimeout(retry.current);
    queue.current = queue.current
      .catch(() => {})
      .then(() => saveData(d, scope, lastSaved.current ?? NOTHING))
      .then(() => {
        lastSaved.current = d;
        const complete = current.current === d;
        unsavedSince.current = complete ? null : performance.now();
        if (complete) setSaving("saved");
        setSaveError("");
        channel.current?.postMessage("saved");
      })
      .catch((e) => {
        setSaving("error");
        setSaveError(
          e instanceof Error ? e.message : "Speichern fehlgeschlagen",
        );
        // Nobody has to write another stroke to get this one saved.
        clearTimeout(retry.current);
        retry.current = setTimeout(() => {
          if (current.current && current.current !== lastSaved.current)
            persist(current.current);
        }, RETRY_MS);
      });
  }, []);
  useEffect(() => () => clearTimeout(retry.current), []);

  useEffect(() => {
    let mounted = true;
    browserWorkspace(true)
      .then(async (scope) => {
        if (!mounted) return;
        if (!scope) {
          setAccountRequired(true);
          return;
        }
        workspace.current = scope;
        useBridgeWorkspace(scope);
        const d = await loadData(scope);
        if (!mounted) return;
        lastSaved.current = d;
        setData(d || initialData());
      })
      .catch((e) => {
        if (mounted)
          setLoadError(
            e instanceof Error ? e.message : "Speicher nicht verfügbar",
          );
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Save once the pen has rested, so writing never stutters. Without a rest the
  // gap between two strokes has to do: a crash must not cost minutes of work.
  useEffect(() => {
    if (!data || data === lastSaved.current) return;
    setSaving(pending);
    clearTimeout(timer.current);
    const since = (unsavedSince.current ??= performance.now());
    const overdue = () => performance.now() - since >= MAX_UNSAVED_MS;
    const saveWhenIdle = () => {
      const remaining = overdue()
        ? 0
        : WRITING_PAUSE_MS - (performance.now() - lastStrokeEnd.current);
      if (strokeActive.current || remaining > 0) {
        timer.current = setTimeout(saveWhenIdle, Math.max(50, remaining));
      } else {
        persist(data);
      }
    };
    timer.current = setTimeout(saveWhenIdle, overdue() ? 0 : 350);
    return () => clearTimeout(timer.current);
  }, [data, persist]);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (current.current && current.current !== lastSaved.current)
      persist(current.current);
  }, [persist]);
  useEffect(() => {
    const visibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (current.current !== lastSaved.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [flush]);

  const loaded = !!data;
  useEffect(() => {
    if (!workspace.current || typeof BroadcastChannel === "undefined") return;
    const c = new BroadcastChannel("inkloop-changes-" + workspace.current);
    channel.current = c;
    c.onmessage = () => setExternalEdit(true);
    return () => {
      c.close();
      channel.current = null;
    };
  }, [loaded]);

  return {
    data,
    setData,
    current,
    workspace,
    loadError,
    setLoadError,
    accountRequired,
    saving,
    saveError,
    externalEdit,
    /** Saves what is still open, for example before a reload. */
    saveNow: () => {
      flush();
      return queue.current;
    },
    /** Canvas reports pen-down/up so saving waits for the writing pause. */
    strokeActivity: (active: boolean) => {
      strokeActive.current = active;
    },
    strokeEnded: () => {
      lastStrokeEnd.current = performance.now();
    },
  };
}
