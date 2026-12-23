import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastMessage } from "./ui";

export type Notify = (
  message: string,
  kind?: ToastMessage["kind"],
  action?: ToastMessage["action"],
) => void;

export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    count = useRef(0);
  const notify = useCallback<Notify>((message, kind = "success", action) => {
    setToast({ id: ++count.current, message, kind, action });
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setToast(null),
      action ? 7000 : kind === "error" ? 6000 : 3500,
    );
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, notify, dismiss: () => setToast(null) };
}
