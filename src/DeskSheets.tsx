import { useRef } from "react";
import { hostedWorkspace } from "./bridge";
import { editPage } from "./edits";
import { imageName } from "./ink";
import {
  newNotebook,
  parseBackup,
  type AppData,
  type Notebook,
  type Page,
  type Submission,
} from "./model";
import {
  DeleteNotebookSheet,
  HelpSheet,
  ImportSheet,
  NewNotebookSheet,
  NotebookSheet,
  PageMenuSheet,
  ProfileSheet,
  RestoreSheet,
  SettingsSheet,
  SubmitSheet,
  TaskSheet,
} from "./Sheets";
import { mapNotebook } from "./updates";
import type { useSheet } from "./useSheet";
import type { Notify } from "./useToast";

/** Whichever sheet is open, filled with the current data. */
export function DeskSheets({
  sheets,
  data,
  notebook,
  page,
  submission,
  chatUrl,
  zoom,
  busy,
  locked,
  bridgeReady,
  notify,
  copyText,
  update,
  onZoom,
  onSaveTask,
  onAnswer,
  onCreateNotebook,
  onDeleteNotebook,
  onDuplicatePage,
  onSavePageImage,
  onClearPage,
  onDeletePage,
  onBackup,
  onRestore,
}: {
  sheets: ReturnType<typeof useSheet>;
  data: AppData;
  notebook?: Notebook;
  page?: Page;
  submission?: Submission;
  chatUrl: string;
  zoom: number;
  busy: boolean;
  locked: boolean;
  bridgeReady: boolean;
  notify: Notify;
  copyText: (text: string) => Promise<boolean>;
  update: (fn: (d: AppData) => AppData) => void;
  onZoom: (zoom: number) => void;
  onSaveTask: (page: Page, task: string) => void;
  onAnswer: (
    answer: Pick<Submission, "transcription" | "feedback" | "nextTask">,
  ) => void;
  onCreateNotebook: (n: Notebook) => void;
  onDeleteNotebook: (n: Notebook) => void;
  onDuplicatePage: (home: Notebook, page: Page) => void;
  onSavePageImage: (home: Notebook, page: Page) => Promise<void>;
  onClearPage: (page: Page) => void;
  onDeletePage: (
    home: Notebook,
    page: Page,
    everywhere: boolean,
  ) => Promise<void>;
  onBackup: () => void;
  onRestore: (backup: AppData) => void;
}) {
  const backupFile = useRef<HTMLInputElement>(null);
  const { sheet, open } = sheets;
  const close = () => {
    if (!busy) sheets.close();
  };
  const readBackup = async (file: File) => {
    try {
      open({ name: "restore", backup: parseBackup(await file.text()) });
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const chosen =
    sheet && "id" in sheet
      ? data.notebooks.find((n) => n.id === sheet.id)
      : undefined;

  const content = () => {
    switch (sheet?.name) {
      case "profile":
        return (
          <ProfileSheet
            onClose={close}
            onSave={(samples) => {
              update((d) => ({ ...d, samples }));
              close();
              notify("Schriftprofil gespeichert.");
            }}
          />
        );
      case "newNotebook":
        return (
          <NewNotebookSheet
            onClose={close}
            onCreate={(name) => onCreateNotebook(newNotebook(name))}
          />
        );
      case "notebook":
        return (
          chosen && (
            <NotebookSheet
              key={chosen.id}
              notebook={chosen}
              onClose={close}
              onPatch={(patch) =>
                update((d) =>
                  mapNotebook(d, chosen.id, (n) => ({ ...n, ...patch })),
                )
              }
              onDelete={() => open({ name: "deleteNotebook", id: chosen.id })}
            />
          )
        );
      case "deleteNotebook":
        return (
          chosen && (
            <DeleteNotebookSheet
              notebook={chosen}
              locked={locked}
              onClose={close}
              onDelete={() => onDeleteNotebook(chosen)}
            />
          )
        );
      case "task":
        return (
          page && (
            <TaskSheet
              initial={page.task}
              onClose={close}
              onSave={(task) => onSaveTask(page, task)}
            />
          )
        );
      case "import":
        return (
          <ImportSheet
            submission={submission}
            onClose={close}
            onApply={onAnswer}
          />
        );
      case "submit":
        return (
          <SubmitSheet
            prepared={sheet.prepared}
            notebook={notebook}
            provider={data.settings.provider}
            chatUrl={chatUrl}
            fileName={imageName(notebook?.subject ?? "")}
            onClose={close}
            notify={notify}
            copyText={copyText}
          />
        );
      case "settings":
        return (
          <SettingsSheet
            data={data}
            notebook={notebook}
            chatUrl={chatUrl}
            hosted={hostedWorkspace}
            bridgeReady={bridgeReady}
            onClose={close}
            onSettings={(patch) =>
              update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))
            }
            onSaveChat={(url) => {
              update((d) =>
                mapNotebook(d, d.activeNotebook, (n) =>
                  d.settings.provider === "chatgpt"
                    ? { ...n, chatUrl: url }
                    : { ...n, claudeUrl: url },
                ),
              );
              notify(url ? "Chat-Link gesichert." : "Chat-Link entfernt.");
            }}
            onBackup={onBackup}
            onPickRestore={() => backupFile.current?.click()}
            onHelp={() => open({ name: "help" })}
            notify={notify}
          />
        );
      case "restore":
        return (
          <RestoreSheet
            onClose={close}
            onBackup={onBackup}
            onRestore={() => onRestore(sheet.backup)}
          />
        );
      case "pageMenu":
        return (
          notebook &&
          page && (
            <PageMenuSheet
              notebook={notebook}
              page={page}
              zoom={zoom}
              busy={busy}
              onClose={close}
              onZoom={onZoom}
              onPatch={(patch) => update((d) => editPage(d, page.id, patch))}
              onDuplicate={() => onDuplicatePage(notebook, page)}
              onSaveImage={() => onSavePageImage(notebook, page)}
              onClear={() => onClearPage(page)}
              onDelete={(everywhere) =>
                onDeletePage(notebook, page, everywhere)
              }
            />
          )
        );
      case "help":
        return <HelpSheet onClose={close} />;
    }
  };

  return (
    <>
      <input
        type="file"
        accept="application/json,.json"
        ref={backupFile}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void readBackup(file);
          // The same file can be picked again.
          e.target.value = "";
        }}
      />
      {content()}
    </>
  );
}
