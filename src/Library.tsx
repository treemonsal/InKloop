import {
  ChevronRight,
  Fingerprint,
  MoreHorizontal,
  Plus,
  Settings2,
} from "lucide-react";
import type { ReactNode } from "react";
import { KlecksButton, shelfScene } from "./Klecks";
import { isUnread, type AppData, type Notebook, type Page } from "./model";
import { IconButton, Miniature } from "./ui";
import { lastEdited } from "./updates";

export function Library({
  data,
  notebook,
  page,
  banner,
  locked,
  onOpen,
  onCreate,
  onOptions,
  onProfile,
  onSettings,
}: {
  data: AppData;
  notebook?: Notebook;
  page?: Page;
  banner: ReactNode;
  locked: boolean;
  onOpen: (n: Notebook) => void;
  onCreate: () => void;
  onOptions: (n: Notebook) => void;
  onProfile: () => void;
  onSettings: () => void;
}) {
  const unread = (n: Notebook) =>
    n.pages.reduce((sum, p) => sum + p.submissions.filter(isUnread).length, 0);
  const resume =
    notebook &&
    page &&
    (notebook.lastPageId || page.task || page.strokes.length > 0);
  return (
    <main className="library">
      <header className="library-bar">
        <span className="library-brand">
          <KlecksButton
            size={46}
            scene={shelfScene({
              hour: new Date().getHours(),
              unread: data.notebooks.reduce((sum, n) => sum + unread(n), 0),
              trouble: !!banner,
              notebooks: data.notebooks.length,
              started: !!resume,
            })}
          />
          Inkloop
        </span>
        <span className="bar-group">
          <IconButton label="Deine Handschrift" onClick={onProfile}>
            <Fingerprint />
          </IconButton>
          <IconButton label="Einstellungen" onClick={onSettings}>
            <Settings2 />
          </IconButton>
        </span>
      </header>
      {banner}
      <div className="library-content">
        <div className="library-heading">
          <h1>Lernhefte</h1>
          {data.notebooks.length > 0 && (
            <button className="secondary" onClick={onCreate}>
              <Plus /> Neues Lernheft
            </button>
          )}
        </div>
        {resume && (
          <button className="resume" onClick={() => onOpen(notebook)}>
            <span className="resume-sheet" aria-hidden="true">
              <Miniature strokes={page.strokes} />
            </span>
            <span className="resume-text">
              <strong>Weiterschreiben</strong>
              <small>
                {notebook.name}, {page.title}
              </small>
            </span>
            <ChevronRight className="resume-chevron" />
          </button>
        )}
        {!data.notebooks.length && (
          <div className="empty">
            <p>Keine Lernhefte</p>
            <button className="primary" onClick={onCreate}>
              <Plus /> Lernheft erstellen
            </button>
          </div>
        )}
        <ul className="library-grid" aria-label="Lernhefte">
          {data.notebooks.map((n) => {
            const preview =
              n.id === notebook?.id && page
                ? page
                : (n.pages.find((p) => p.id === n.lastPageId) ?? n.pages[0]);
            const count = unread(n);
            return (
              <li key={n.id}>
                <button
                  className="notebook"
                  aria-label={n.name}
                  onClick={() => onOpen(n)}
                >
                  <span
                    className={`notebook-sheet paper-${preview.paper}`}
                    aria-hidden="true"
                  >
                    <Miniature strokes={preview.strokes} />
                    {count > 0 && (
                      <span className="notebook-badge">
                        {count === 1
                          ? "Neues Feedback"
                          : `${count} neue Feedbacks`}
                      </span>
                    )}
                  </span>
                  <span className="notebook-name">{n.name}</span>
                  <span className="notebook-meta">
                    <span>
                      {n.pages.length}{" "}
                      {n.pages.length === 1 ? "Seite" : "Seiten"}
                    </span>
                    <span>{lastEdited(n)}</span>
                  </span>
                </button>
                <IconButton
                  label={`Optionen für ${n.name}`}
                  className="notebook-options round"
                  disabled={locked}
                  onClick={() => onOptions(n)}
                >
                  <MoreHorizontal />
                </IconButton>
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}
