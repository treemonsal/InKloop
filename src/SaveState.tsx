import { useEffect, useState } from "react";
import { CircleAlert, CloudOff, LoaderCircle } from "lucide-react";
import { useOnline } from "./ui";
import type { SaveState } from "./usePersistence";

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

/** The quiet line in the editor bar. Says something only when it matters. */
export function SaveStatus({
  saving,
  onBackup,
}: {
  saving: SaveState;
  onBackup: () => void;
}) {
  const online = useOnline();
  const slow = useDelayed(saving === "saving", 900);
  if (!online)
    return (
      <span className="status" role="status">
        <CloudOff aria-hidden="true" />
        <span>Offline</span>
      </span>
    );
  if (saving === "error")
    return (
      <button className="status status-error" onClick={onBackup}>
        <CircleAlert aria-hidden="true" />
        <span>Nicht gespeichert</span>
      </button>
    );
  if (slow)
    return (
      <span className="status" role="status">
        <LoaderCircle className="spin" aria-hidden="true" />
        <span>Speichert</span>
      </span>
    );
  return (
    <span className="visually-hidden" role="status">
      {saving === "saving" ? "Wird gespeichert" : "Gespeichert"}
    </span>
  );
}

/** Stays until the cause is gone: a failed save or an edit in another window. */
export function SaveBanner({
  otherWindow,
  full,
  onReload,
  onBackup,
}: {
  otherWindow: boolean;
  /** The device has no room left. */
  full: boolean;
  onReload: () => void;
  onBackup: () => void;
}) {
  return (
    <div className="banner" role="alert">
      <CircleAlert aria-hidden="true" />
      <span>
        {otherWindow
          ? "In einem anderen Fenster geändert."
          : full
            ? "Nicht gespeichert: Auf dem Gerät ist kein Platz mehr."
            : "Nicht gespeichert."}
      </span>
      <button className="secondary" onClick={otherWindow ? onReload : onBackup}>
        {otherWindow ? "Neu laden" : "Sicherung herunterladen"}
      </button>
    </div>
  );
}
