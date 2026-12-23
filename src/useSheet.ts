import { useRef, useState } from "react";
import type { Prepared } from "./handoff";
import type { AppData } from "./model";
import { dismissModal, reviveModal } from "./ui";

/** The one open sheet, together with what it is about. */
export type Sheet =
  | { name: "profile" | "settings" | "help" | "newNotebook" }
  | { name: "notebook" | "deleteNotebook"; id: string }
  | { name: "pageMenu" | "task" | "import" }
  | { name: "submit"; prepared: Prepared }
  | { name: "restore"; backup: AppData };

export function useSheet() {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const shown = useRef(sheet);
  const show = (next: Sheet | null) => {
    shown.current = next;
    setSheet(next);
  };
  return {
    sheet,
    open: (next: Sheet) => {
      reviveModal();
      show(next);
    },
    /**
     * Closes the sheet of this render. One that was opened since, even the same
     * one tapped again while it was leaving, stays.
     */
    close: () => {
      if (!sheet || shown.current !== sheet) return;
      dismissModal(() => {
        if (shown.current === sheet) show(null);
      });
    },
  };
}
