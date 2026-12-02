import { useEffect, useRef, useSyncExternalStore } from "react";

import { useAtomValue } from "../app-jotai";
import { isCollaboratingAtom } from "../collab/Collab";

import { activeDocumentIdAtom, persistenceErrorAtom } from "./documentContext";
import { MAX_PROJECT_BUNDLE_BYTES } from "./projectBundle";
import {
  projectBusyAtom,
  projectManagerAtom,
  projectReadyAtom,
  projectSaveStateAtom,
  recentProjectsAtom,
} from "./projectManager";

import "./ProjectsSidebar.scss";

export const ProjectsSidebar = () => {
  const manager = useAtomValue(projectManagerAtom);
  const ready = useAtomValue(projectReadyAtom);
  const busy = useAtomValue(projectBusyAtom);
  const collaborating = useAtomValue(isCollaboratingAtom);
  const unavailable = !ready || busy || collaborating;
  const saveState = useAtomValue(projectSaveStateAtom);
  const error = useAtomValue(persistenceErrorAtom);
  const currentId = useAtomValue(activeDocumentIdAtom);
  const recent = useAtomValue(recentProjectsAtom);
  const inputRef = useRef<HTMLInputElement>(null);
  const name = useSyncExternalStore(
    (callback) => manager?.api.onChange(callback) || (() => {}),
    () => manager?.api.getAppState().name || "",
  );

  useEffect(() => {
    if (ready && manager) {
      void manager.refreshRecent().catch(() => {});
    }
  }, [manager, ready]);

  const run = async (action: () => Promise<void> | void) => {
    try {
      await action();
    } catch (error) {
      manager?.api.setToast({
        message:
          error instanceof Error
            ? error.message
            : "Could not open the project.",
        duration: 6000,
        closable: true,
      });
    }
  };

  return (
    <section
      className="projects-sidebar"
      aria-label="Projects"
      aria-busy={busy}
    >
      <label className="projects-sidebar__name">
        Project name
        <input
          aria-label="Project name"
          value={name}
          placeholder="Untitled project"
          maxLength={200}
          disabled={unavailable}
          onChange={(event) =>
            manager?.api.updateScene({ appState: { name: event.target.value } })
          }
        />
      </label>
      <p role="status" className="projects-sidebar__status">
        {collaborating
          ? "Leave collaboration to open or save projects."
          : !ready
          ? "Loading project…"
          : busy
          ? "Opening project…"
          : saveState === "saving"
          ? "Saving locally…"
          : saveState === "error"
          ? "Not saved locally"
          : "Saved locally"}
      </p>
      {error && (
        <div className="projects-sidebar__error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            disabled={unavailable}
            onClick={() => void run(() => manager?.flush())}
          >
            Retry save
          </button>
        </div>
      )}
      <div className="projects-sidebar__actions">
        <button
          type="button"
          disabled={unavailable}
          onClick={() => void run(() => manager?.createNew())}
        >
          New project
        </button>
        <button
          type="button"
          disabled={unavailable}
          onClick={() => inputRef.current?.click()}
        >
          Open project
        </button>
        <button
          type="button"
          disabled={unavailable}
          onClick={() => void run(() => manager?.download())}
        >
          Download project
        </button>
      </div>
      <input
        ref={inputRef}
        className="projects-sidebar__file"
        type="file"
        accept=".json,.excalidraw-project"
        aria-label="Open project file"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file && manager) {
            void run(async () => {
              if (file.size > MAX_PROJECT_BUNDLE_BYTES) {
                throw new Error("Project files must be smaller than 50 MB.");
              }
              await manager.openFile(await file.text());
            });
          }
        }}
      />
      <h3>Recent projects</h3>
      <ul className="projects-sidebar__list" aria-label="Recent projects">
        {recent.map((project) => (
          <li key={project.documentId}>
            <button
              type="button"
              aria-current={
                project.documentId === currentId ? "true" : undefined
              }
              disabled={unavailable || project.documentId === currentId}
              onClick={() =>
                void run(() => manager?.openSaved(project.documentId))
              }
            >
              {project.name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};
