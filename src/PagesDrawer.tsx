import { Plus } from "lucide-react";
import { useRef } from "react";
import { isUnread, type Notebook, type Page } from "./model";
import { IconButton, Miniature, useDrawerDrag } from "./ui";

/** All pages of the notebook. Slides in from the left and drags back out. */
export function PagesDrawer({
  notebook,
  page,
  open,
  onOpen,
  onAdd,
  onClose,
}: {
  notebook: Notebook;
  page: Page;
  open: boolean;
  onOpen: (id: string, direction: -1 | 1) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const drawer = useRef<HTMLElement>(null);
  useDrawerDrag(drawer, "left", open, onClose);
  const current = notebook.pages.indexOf(page);
  return (
    <>
      <button
        className={`scrim sidebar-scrim ${open ? "visible" : ""}`}
        aria-label="Seiten schliessen"
        tabIndex={-1}
        aria-hidden={!open}
        onClick={onClose}
      />
      <aside
        ref={drawer}
        className={`drawer pages ${open ? "visible" : ""}`}
        aria-label="Seiten"
        aria-hidden={!open}
        inert={!open}
      >
        <header className="drawer-heading">
          <h2>Seiten</h2>
          <IconButton label="Neue Seite" onClick={onAdd}>
            <Plus />
          </IconButton>
        </header>
        <ol className="page-list">
          {notebook.pages.map((p, i) => (
            <li key={p.id}>
              <button
                className={`page-row ${p === page ? "selected" : ""}`}
                aria-current={p === page ? "page" : undefined}
                onClick={() => {
                  if (p !== page) onOpen(p.id, i > current ? 1 : -1);
                  onClose();
                }}
              >
                <span
                  className={`page-thumb paper-${p.paper}`}
                  aria-hidden="true"
                >
                  <Miniature strokes={p.strokes} live={open} />
                </span>
                <span className="page-row-text">
                  <strong>{p.title}</strong>
                  <small>
                    {p.title !== `Seite ${i + 1}` && i + 1}
                    {p.submissions.some(isUnread) && (
                      <span className="page-feedback">Neues Feedback</span>
                    )}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
    </>
  );
}
