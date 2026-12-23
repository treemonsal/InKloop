import { useEffect, useRef, useState } from "react";
import {
  bridgeStatus,
  publishWorkspace,
  workspaceIndex,
  WorkspaceChanged,
  type BridgeEvent,
} from "./bridge";
import type { AppData } from "./model";

const POLL_MS = 6000;

/**
 * Polls the private ChatGPT bridge while the notebook is visible and keeps the
 * server's notebook index in step with local names and pages.
 */
export function useBridgeSync({
  data,
  paused,
  onEvents,
  onAccountChanged,
}: {
  data: AppData;
  paused: boolean;
  onEvents: (events: BridgeEvent[], cursor: string) => void;
  onAccountChanged: () => void;
}) {
  const [ready, setReady] = useState(false);
  const latest = useRef({ data, onEvents, onAccountChanged });
  latest.current = { data, onEvents, onAccountChanged };
  const index = workspaceIndex(data);

  useEffect(() => {
    if (paused) return;
    let stopped = false,
      inFlight = false;
    const poll = async () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const result = await bridgeStatus(latest.current.data.bridgeCursor);
        if (!stopped) {
          setReady(result.ok);
          if (result.events.length)
            latest.current.onEvents(result.events, result.cursor);
        }
      } catch (error) {
        if (!stopped) {
          setReady(false);
          if (error instanceof WorkspaceChanged)
            latest.current.onAccountChanged();
        }
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const interval = setInterval(poll, POLL_MS);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      stopped = true;
      clearInterval(interval);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [paused]);

  useEffect(() => {
    if (!ready || paused) return;
    const timer = setTimeout(() => {
      publishWorkspace(index).catch(() => {});
    }, 700);
    return () => clearTimeout(timer);
  }, [index, ready, paused]);

  return ready;
}
