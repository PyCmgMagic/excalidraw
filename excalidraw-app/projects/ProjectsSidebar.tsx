import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useI18n } from "@excalidraw/excalidraw/i18n";

import { useAtomValue } from "../app-jotai";
import { isCollaboratingAtom } from "../collab/Collab";
import { Checkbox } from "../components/Checkbox";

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
  const { t, langCode } = useI18n();
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(langCode, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    [langCode],
  );
  const manager = useAtomValue(projectManagerAtom);
  const ready = useAtomValue(projectReadyAtom);
  const busy = useAtomValue(projectBusyAtom);
  const collaborating = useAtomValue(isCollaboratingAtom);
  const unavailable = !ready || busy || collaborating;
  const saveState = useAtomValue(projectSaveStateAtom);
  const error = useAtomValue(persistenceErrorAtom);
  const currentId = useAtomValue(activeDocumentIdAtom);
  const recent = useAtomValue(recentProjectsAtom);
  const [query, setQuery] = useState("");
  const [alphabetical, setAlphabetical] = useState(false);
  const normalized = query.trim().normalize("NFKC").toLowerCase();
  const visibleProjects = useMemo(() => {
    const matches = normalized
      ? recent.filter((project) =>
          project.name.normalize("NFKC").toLowerCase().includes(normalized),
        )
      : [...recent];
    if (alphabetical) {
      const collator = new Intl.Collator(langCode, {
        numeric: true,
        sensitivity: "base",
      });
      matches.sort((left, right) => collator.compare(left.name, right.name));
    }
    return matches;
  }, [recent, normalized, alphabetical, langCode]);
  const inputRef = useRef<HTMLInputElement>(null);
  // A stable subscription: an inline one would unsubscribe and resubscribe
  // to every editor change on each render.
  const subscribeToName = useCallback(
    (callback: () => void) => manager?.api.onChange(callback) ?? (() => {}),
    [manager],
  );
  const name = useSyncExternalStore(
    subscribeToName,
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
            : t("localProjects.openFailed"),
        duration: 6000,
        closable: true,
      });
    }
  };

  return (
    <section
      className="projects-sidebar"
      aria-label={t("localProjects.title")}
      aria-busy={busy}
    >
      <label className="projects-sidebar__name">
        {t("localProjects.name")}
        <input
          aria-label={t("localProjects.name")}
          value={name}
          placeholder={t("localProjects.untitled")}
          maxLength={200}
          disabled={unavailable}
          onChange={(event) =>
            manager?.api.updateScene({ appState: { name: event.target.value } })
          }
        />
      </label>
      <p role="status" className="projects-sidebar__status">
        {collaborating
          ? t("localProjects.leaveCollaboration")
          : !ready
          ? t("localProjects.loading")
          : busy
          ? t("localProjects.opening")
          : saveState === "saving"
          ? t("localProjects.saving")
          : saveState === "error"
          ? t("localProjects.notSaved")
          : t("localProjects.saved")}
      </p>
      {error && (
        <div className="projects-sidebar__error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            disabled={unavailable}
            onClick={() => void run(() => manager?.flush())}
          >
            {t("localProjects.retrySave")}
          </button>
        </div>
      )}
      <div className="projects-sidebar__actions">
        <button
          type="button"
          disabled={unavailable}
          onClick={() => void run(() => manager?.createNew())}
        >
          {t("localProjects.new")}
        </button>
        <button
          type="button"
          disabled={unavailable}
          onClick={() => inputRef.current?.click()}
        >
          {t("localProjects.open")}
        </button>
        <button
          type="button"
          disabled={unavailable}
          onClick={() => void run(() => manager?.duplicateCurrent())}
        >
          {t("localProjects.duplicate")}
        </button>
        <button
          type="button"
          disabled={unavailable}
          onClick={() => void run(() => manager?.download())}
        >
          {t("localProjects.download")}
        </button>
      </div>
      <input
        ref={inputRef}
        className="projects-sidebar__file"
        type="file"
        accept=".json,.excalidraw-project"
        aria-label={t("localProjects.openFile")}
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file && manager) {
            void run(async () => {
              if (file.size > MAX_PROJECT_BUNDLE_BYTES) {
                throw new Error(t("localProjects.tooLarge"));
              }
              await manager.openFile(await file.text());
            });
          }
        }}
      />
      <h3>{t("localProjects.recent")}</h3>
      {recent.length > 0 && (
        <input
          type="search"
          aria-label={t("localProjects.search")}
          placeholder={t("localProjects.search")}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      )}
      {recent.length > 1 && (
        <Checkbox checked={alphabetical} onChange={setAlphabetical}>
          {t("localProjects.sortByName")}
        </Checkbox>
      )}
      {normalized && !visibleProjects.length && (
        <p role="status">{t("localProjects.noMatches")}</p>
      )}
      <ul
        className="projects-sidebar__list"
        aria-label={t("localProjects.recent")}
      >
        {visibleProjects.map((project) => (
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
              <span>{project.name}</span>
              <time dateTime={new Date(project.savedAt).toISOString()}>
                {dateFormat.format(project.savedAt)}
              </time>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};
