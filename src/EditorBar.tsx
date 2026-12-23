import {
  ArrowUpRight,
  ChevronLeft,
  LoaderCircle,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
} from "lucide-react";
import type { ReactNode, Ref } from "react";
import { isUnread, pageTitle, type Notebook, type Page } from "./model";
import { IconButton } from "./ui";

/** The one bar above the page: where you are, the pen, and handing in. */
export function EditorBar({
  notebook,
  page,
  tools,
  status,
  pagesOpen,
  panelOpen,
  panelToggle,
  busy,
  locked,
  onLibrary,
  onPages,
  onPageMenu,
  onPanel,
  onSubmit,
}: {
  notebook: Notebook;
  page: Page;
  tools: ReactNode;
  status: ReactNode;
  pagesOpen: boolean;
  panelOpen: boolean;
  panelToggle: Ref<HTMLButtonElement>;
  busy: boolean;
  locked: boolean;
  onLibrary: () => void;
  onPages: () => void;
  onPageMenu: () => void;
  onPanel: () => void;
  onSubmit: () => void;
}) {
  const number = notebook.pages.indexOf(page) + 1;
  const answered = page.submissions.some(isUnread);
  return (
    <header className="topbar">
      <div className="bar-start">
        <button
          className="icon-button back"
          aria-label="Alle Lernhefte"
          onClick={onLibrary}
        >
          <ChevronLeft />
          <span>Lernhefte</span>
        </button>
        <IconButton label="Seiten" active={pagesOpen} onClick={onPages}>
          <PanelLeft />
        </IconButton>
        <span className="title" title={notebook.name}>
          <strong>{notebook.name}</strong>
          <small>
            {page.title === pageTitle(number) ? (
              `${page.title} von ${notebook.pages.length}`
            ) : (
              <>
                {page.title}
                <span className="title-count">
                  {number}/{notebook.pages.length}
                </span>
              </>
            )}
          </small>
        </span>
        <IconButton
          label="Seitenoptionen"
          onClick={onPageMenu}
          disabled={locked}
        >
          <MoreHorizontal />
        </IconButton>
      </div>
      {tools}
      <div className="bar-end">
        {status}
        <button
          className={`icon-button panel-toggle ${answered ? "has-feedback" : ""}`}
          aria-label="Lernbereich"
          aria-expanded={panelOpen}
          aria-controls="learning-panel"
          title="Lernbereich"
          ref={panelToggle}
          onClick={onPanel}
        >
          <PanelRight />
          <span>Lernbereich</span>
        </button>
        <button
          className="primary submit-button"
          aria-label="Antwort abgeben"
          disabled={!page.strokes.length || busy || locked}
          onClick={onSubmit}
        >
          {busy ? <LoaderCircle className="spin" /> : <ArrowUpRight />}
          Abgeben
        </button>
      </div>
    </header>
  );
}
