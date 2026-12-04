import { nanoid } from "nanoid";
import { flushSync } from "react-dom";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import { restoreElements } from "@excalidraw/excalidraw/data/restore";
import { t } from "@excalidraw/excalidraw/i18n";
import { normalizeSVG } from "@excalidraw/element";
import { dataURLToString } from "@excalidraw/excalidraw/data/blob";

import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/element/types";

import { appJotaiStore, atom } from "../app-jotai";
import {
  getEmbeddedCommentThreads,
  mergeImportedThreads,
} from "../comments/commentUtils";
import {
  commentAuthorAtom,
  commentThreadsAtom,
  flushComments,
  replaceCommentsForDocument,
} from "../comments/commentsState";
import {
  getCommentAuthorStorage,
  loadCommentAuthor,
  loadCommentThreads,
} from "../comments/storage";
import {
  exitPresentation,
  flushPresentation,
  presentationConfigAtom,
  replacePresentationForDocument,
} from "../presentation/presentationState";
import {
  createDefaultPresentationConfig,
  getCanvasFrames,
  syncPresentationConfig,
} from "../presentation/slideUtils";
import { loadPresentationConfig } from "../presentation/storage";
import { resetReviewState } from "../review/reviewState";

import {
  getActiveDocumentId,
  LEGACY_DOCUMENT_ID,
  persistenceErrorAtom,
  setActiveDocumentId,
} from "./documentContext";
import {
  createProjectBundle,
  parseProjectBundle,
  serializeProjectBundle,
} from "./projectBundle";
import { projectRepository } from "./projectStorage";

import type { ProjectBundle } from "./projectBundle";
import type { ProjectRepository, ProjectSummary } from "./projectStorage";

export const ACTIVE_PROJECT_KEY = "excalidraw-review-active-project-v1";
export const projectManagerAtom = atom<ProjectManager | null>(null);
export const projectReadyAtom = atom(false);
export const projectBusyAtom = atom(false);
export const projectSaveStateAtom = atom<"saved" | "saving" | "error">("saved");
export const recentProjectsAtom = atom<ProjectSummary[]>([]);

const validDocumentId = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= 256 &&
  !["__proto__", "prototype", "constructor", LEGACY_DOCUMENT_ID].includes(
    value,
  );

const errorText = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Could not save this project locally.";

export class ProjectManager {
  ready = false;
  switching = false;
  suspended = false;
  disposed = false;
  private timer: number | undefined;
  private saves: Promise<void> = Promise.resolve();
  private revision = 0;
  private collaborationBackup: ProjectBundle | undefined;
  private unsubscribers: (() => void)[] = [];

  constructor(
    readonly api: ExcalidrawImperativeAPI,
    readonly ownerDocument: Document,
    private repository: ProjectRepository = projectRepository,
  ) {}

  private get win() {
    return this.ownerDocument.defaultView!;
  }

  private readActiveId() {
    try {
      return (
        this.win.sessionStorage.getItem(ACTIVE_PROJECT_KEY) ||
        this.win.localStorage.getItem(ACTIVE_PROJECT_KEY)
      );
    } catch {
      return null;
    }
  }

  private remember(documentId: string) {
    try {
      // Each tab retains its own project. localStorage is only a last-opened hint.
      this.win.sessionStorage.setItem(ACTIVE_PROJECT_KEY, documentId);
      this.win.localStorage.setItem(ACTIVE_PROJECT_KEY, documentId);
    } catch {
      // IDB is still authoritative; blocked browser storage must not break export.
    }
  }

  private reportError(error: unknown) {
    appJotaiStore.set(projectSaveStateAtom, "error");
    appJotaiStore.set(persistenceErrorAtom, errorText(error));
  }

  async initialize(
    fallback: ExcalidrawInitialDataState | null,
    external = false,
  ): Promise<{ scene: ExcalidrawInitialDataState | null; restored: boolean }> {
    this.ready = false;
    appJotaiStore.set(projectReadyAtom, false);
    this.win.clearTimeout(this.timer);
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    let saved: ProjectBundle | null = null;
    try {
      const id = !external && this.readActiveId();
      if (id) {
        saved = await this.repository.load(id);
      }
    } catch (error) {
      this.reportError(error);
      // Preserve the last-opened pointer so a temporary IDB failure can be
      // retried without replacing the saved project with the legacy canvas.
      throw error;
    }
    if (this.disposed) {
      return { scene: fallback, restored: false };
    }
    if (saved) {
      setActiveDocumentId(saved.documentId);
      replaceCommentsForDocument(saved.comments);
      replacePresentationForDocument(saved.presentation);
    } else {
      const canvasId = fallback?.appState?.canvasId;
      const documentId = validDocumentId(canvasId) ? canvasId : nanoid();
      const legacyId = validDocumentId(canvasId)
        ? canvasId
        : LEGACY_DOCUMENT_ID;
      // Read durable legacy metadata directly: a previous best-effort hydrate
      // may have cached empty fallbacks after a transient IndexedDB failure.
      const previousCanvas =
        validDocumentId(canvasId) && !this.suspended
          ? await this.repository.load(canvasId)
          : null;
      const metadata =
        previousCanvas ||
        (external && (!validDocumentId(canvasId) || this.suspended)
          ? { comments: [], presentation: createDefaultPresentationConfig() }
          : await Promise.all([
              loadCommentThreads(legacyId, { strict: true }),
              loadPresentationConfig(legacyId, {
                strict: true,
                frameIds: getCanvasFrames(fallback?.elements || []).map(
                  (frame) => frame.id,
                ),
              }),
            ])
              .then(([comments, presentation]) => ({ comments, presentation }))
              .catch((error) => {
                if (!this.disposed) {
                  this.reportError(error);
                }
                throw error;
              }));
      if (this.disposed) {
        return { scene: fallback, restored: false };
      }
      // Preserve the fixed-key data and assign the migrated canvas a unique ID.
      setActiveDocumentId(documentId);
      replaceCommentsForDocument(
        mergeImportedThreads(
          metadata.comments,
          getEmbeddedCommentThreads(fallback?.customData),
        ).threads,
      );
      replacePresentationForDocument(metadata.presentation);
    }
    if (saved && !this.suspended) {
      this.remember(getActiveDocumentId());
    }
    appJotaiStore.set(
      commentAuthorAtom,
      loadCommentAuthor(getCommentAuthorStorage(this.ownerDocument)),
    );
    resetReviewState();
    this.ready = true;
    appJotaiStore.set(projectReadyAtom, true);
    this.unsubscribers = [
      appJotaiStore.sub(commentThreadsAtom, () => this.scheduleSave()),
      appJotaiStore.sub(presentationConfigAtom, () => this.scheduleSave()),
    ];
    void this.refreshRecent().catch((error) => this.reportError(error));
    return saved
      ? {
          scene: {
            ...saved.scene,
            appState: {
              ...saved.scene.appState,
              name: saved.name,
              canvasId: saved.documentId,
            },
            scrollToContent: true,
          },
          restored: true,
        }
      : {
          scene: {
            ...fallback,
            appState: {
              ...fallback?.appState,
              canvasId: getActiveDocumentId(),
            },
          },
          restored: false,
        };
  }

  observe() {
    if (!this.api.getAppState().isLoading) {
      this.scheduleSave();
    }
  }

  scheduleSave() {
    if (!this.ready || this.switching || this.suspended || this.disposed) {
      return;
    }
    this.win.clearTimeout(this.timer);
    ++this.revision;
    appJotaiStore.set(projectSaveStateAtom, "saving");
    this.timer = this.win.setTimeout(() => {
      this.timer = undefined;
      void this.saveCurrent().catch((error) => this.reportError(error));
    }, 350);
  }

  snapshot(): ProjectBundle {
    const elements = this.api.getSceneElements();
    return createProjectBundle({
      documentId: getActiveDocumentId(),
      name: this.api.getAppState().name?.trim() || t("localProjects.untitled"),
      elements,
      appState: this.api.getAppState(),
      files: this.api.getFiles(),
      presentation: syncPresentationConfig(
        appJotaiStore.get(presentationConfigAtom),
        elements,
      ),
      comments: appJotaiStore.get(commentThreadsAtom),
    });
  }

  private async saveCurrent() {
    if (!this.ready || this.suspended || this.disposed) {
      return;
    }
    const bundle = this.snapshot();
    const revision = this.revision;
    // Serialize queued writes; a slow old save must never overwrite a new one.
    const write = this.saves
      .catch(() => {})
      .then(() => this.repository.save(bundle));
    this.saves = write;
    await write;
    if (
      revision === this.revision &&
      this.timer === undefined &&
      !this.disposed &&
      bundle.documentId === getActiveDocumentId()
    ) {
      this.remember(bundle.documentId);
      appJotaiStore.set(recentProjectsAtom, (recent) => [
        {
          documentId: bundle.documentId,
          name: bundle.name,
          savedAt: bundle.exportedAt,
        },
        ...recent.filter((project) => project.documentId !== bundle.documentId),
      ]);
      appJotaiStore.set(projectSaveStateAtom, "saved");
      appJotaiStore.set(persistenceErrorAtom, null);
    }
  }

  async flush() {
    this.win.clearTimeout(this.timer);
    this.timer = undefined;
    await Promise.all([flushComments(), flushPresentation()]);
    await this.saveCurrent();
    await this.saves;
  }

  async refreshRecent() {
    const recent = await this.repository.list();
    if (!this.disposed) {
      appJotaiStore.set(recentProjectsAtom, recent);
    }
    return recent;
  }

  private ensureCanSwitch() {
    if (!this.ready || this.disposed) {
      throw new Error("The project is still loading.");
    }
    if (this.suspended) {
      throw new Error(
        "Leave the collaboration session before switching projects.",
      );
    }
    if (this.switching) {
      throw new Error("A project is already being opened.");
    }
  }

  async openFile(raw: string) {
    const parsed = parseProjectBundle(raw);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    await this.openBundle(parsed.bundle, true);
  }

  async openSaved(documentId: string) {
    this.ensureCanSwitch();
    if (documentId === getActiveDocumentId()) {
      return;
    }
    this.switching = true;
    appJotaiStore.set(projectBusyAtom, true);
    let bundle: ProjectBundle | null;
    try {
      bundle = await this.repository.load(documentId);
    } finally {
      this.switching = false;
      if (!this.disposed) {
        appJotaiStore.set(projectBusyAtom, false);
      }
    }
    if (this.disposed) {
      return;
    }
    if (!bundle) {
      throw new Error("This saved project could not be found.");
    }
    await this.openBundle(bundle, false);
  }

  async openNative(scene: {
    elements: readonly ExcalidrawElement[];
    appState?: Partial<AppState> | null;
    files?: BinaryFiles | null;
    customData?: unknown;
  }) {
    this.ensureCanSwitch();
    const canvasId = scene.appState?.canvasId;
    const documentId = validDocumentId(canvasId) ? canvasId : nanoid();
    this.switching = true;
    appJotaiStore.set(projectBusyAtom, true);
    let metadata;
    try {
      const existing =
        documentId === getActiveDocumentId()
          ? this.snapshot()
          : await this.repository.load(documentId);
      metadata = existing || {
        comments: await loadCommentThreads(documentId, { strict: true }),
        presentation: await loadPresentationConfig(documentId, {
          strict: true,
          frameIds: getCanvasFrames(scene.elements).map((frame) => frame.id),
        }),
      };
    } finally {
      this.switching = false;
      if (!this.disposed) {
        appJotaiStore.set(projectBusyAtom, false);
      }
    }
    if (this.disposed) {
      return;
    }
    const bundle = createProjectBundle({
      documentId,
      name: scene.appState?.name?.trim() || t("localProjects.imported"),
      elements: scene.elements,
      appState: scene.appState || getDefaultAppState(),
      files: scene.files || {},
      presentation: metadata.presentation,
      comments: mergeImportedThreads(
        metadata.comments,
        getEmbeddedCommentThreads(scene.customData),
      ).threads,
    });
    await this.openBundle(bundle, false);
  }

  async duplicateCurrent() {
    this.ensureCanSwitch();
    const bundle = this.snapshot();
    const documentId = nanoid();
    const name = t("localProjects.copyName", {
      name: bundle.name.slice(0, 180),
    });
    await this.openBundle(
      {
        ...bundle,
        documentId,
        name,
        scene: {
          ...bundle.scene,
          appState: { ...bundle.scene.appState, canvasId: documentId },
        },
      },
      false,
    );
  }

  async createNew() {
    await this.openBundle(
      createProjectBundle({
        documentId: nanoid(),
        name: t("localProjects.untitled"),
        elements: [],
        appState: getDefaultAppState(),
        files: {},
        presentation: createDefaultPresentationConfig(),
        comments: [],
      }),
      false,
    );
  }

  private async openBundle(bundle: ProjectBundle, imported: boolean) {
    this.ensureCanSwitch();
    // Revalidate even callers using the typed API. Nothing has changed yet.
    const validated = parseProjectBundle(serializeProjectBundle(bundle));
    if (!validated.ok) {
      throw new Error(validated.error);
    }
    bundle = validated.bundle;
    this.assertFilesCompatible(bundle);
    this.switching = true;
    appJotaiStore.set(projectBusyAtom, true);
    let previous: ProjectBundle | undefined;
    try {
      await this.flush();
      if (this.disposed) {
        return;
      }
      previous = this.snapshot();
      if (imported) {
        const existing = await this.repository.load(bundle.documentId);
        if (this.disposed) {
          return;
        }
        if (existing) {
          // Same document ID may contain a different revision received from a
          // reviewer. Keep a recoverable copy instead of silently overwriting it.
          await this.repository.save({
            ...existing,
            documentId: nanoid(),
            name: `${existing.name.slice(0, 184)} (before import)`,
            exportedAt: Date.now(),
          });
        }
      }
      await this.repository.save(bundle);
      if (this.disposed) {
        return;
      }
      exitPresentation(this.api, this.ownerDocument);
      this.applyBundle(bundle);
      await Promise.all([flushComments(), flushPresentation()]);
      if (this.disposed) {
        return;
      }
      this.remember(bundle.documentId);
      appJotaiStore.set(persistenceErrorAtom, null);
      appJotaiStore.set(projectSaveStateAtom, "saved");
      this.api.setToast({
        message: t("localProjects.opened", { name: bundle.name }),
      });
      await this.refreshRecent();
    } catch (error) {
      if (this.disposed) {
        return;
      }
      if (previous) {
        this.applyBundle(previous);
        this.remember(previous.documentId);
        await this.repository.save(previous).catch(() => {});
        await Promise.all([flushComments(), flushPresentation()]).catch(
          () => {},
        );
      }
      this.reportError(error);
      throw error;
    } finally {
      this.switching = false;
      if (!this.disposed) {
        appJotaiStore.set(projectBusyAtom, false);
      }
    }
  }

  private assertFilesCompatible(bundle: ProjectBundle) {
    // resetScene does not clear the SDK's binary file map. Validate BEFORE
    // changing any scene/metadata so a conflicting attachment is non-destructive.
    const existingFiles = this.api.getFiles();
    for (const [id, file] of Object.entries(bundle.scene.files)) {
      if (existingFiles[id] && existingFiles[id].dataURL !== file.dataURL) {
        if (
          file.mimeType === "image/svg+xml" &&
          existingFiles[id].mimeType === "image/svg+xml"
        ) {
          const svgText = (value: typeof file.dataURL) =>
            value.slice(0, value.indexOf(",")).includes(";base64")
              ? dataURLToString(value)
              : decodeURIComponent(value.slice(value.indexOf(",") + 1));
          // The SDK adds a missing viewBox and increments an SVG's version on
          // first load. Reopening that original file is the same attachment.
          try {
            if (
              normalizeSVG(svgText(existingFiles[id].dataURL)) ===
              normalizeSVG(svgText(file.dataURL))
            ) {
              continue;
            }
          } catch {
            // Invalid or genuinely different SVGs still fail before switching.
          }
        }
        throw new Error("An image ID conflicts with an image already open.");
      }
    }
  }

  private applyBundle(bundle: ProjectBundle) {
    this.assertFilesCompatible(bundle);
    // Complete the React state commit before the open operation resolves. A
    // download or another open immediately afterwards must see this scene's
    // name/background as well as its elements and document ID.
    flushSync(() => this.commitBundle(bundle));
  }

  private commitBundle(bundle: ProjectBundle) {
    setActiveDocumentId(bundle.documentId);
    replaceCommentsForDocument(bundle.comments);
    replacePresentationForDocument(bundle.presentation);
    resetReviewState();
    this.api.resetScene({ resetLoadingState: true });
    this.api.addFiles(Object.values(bundle.scene.files));
    this.api.updateScene({
      elements: restoreElements(bundle.scene.elements, null, {
        repairBindings: true,
      }),
      appState: {
        ...getDefaultAppState(),
        ...bundle.scene.appState,
        name: bundle.name,
        canvasId: bundle.documentId,
        theme: this.api.getAppState().theme,
        isLoading: false,
        openSidebar: { name: "default", tab: "projects" },
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    this.api.history.clear();
    this.api.setViewport({
      target: this.api.getSceneElements(),
      fit: "scale-down",
      animation: false,
    });
  }

  async enterCollaboration() {
    if (this.suspended) {
      return;
    }
    if (!this.ready) {
      this.suspended = true;
      return;
    }
    this.ensureCanSwitch();
    this.switching = true;
    appJotaiStore.set(projectBusyAtom, true);
    try {
      await this.flush();
      if (this.disposed) {
        return;
      }
      this.collaborationBackup = this.snapshot();
      exitPresentation(this.api, this.ownerDocument);
      this.suspended = true;
      setActiveDocumentId(nanoid());
      replaceCommentsForDocument([]);
      replacePresentationForDocument(createDefaultPresentationConfig());
      resetReviewState();
    } catch (error) {
      this.reportError(error);
      throw error;
    } finally {
      this.switching = false;
      appJotaiStore.set(projectBusyAtom, false);
    }
  }

  async leaveCollaboration(keepRemoteState: boolean) {
    if (!this.suspended) {
      return;
    }
    if (!this.ready) {
      this.suspended = false;
      return;
    }
    this.switching = true;
    appJotaiStore.set(projectBusyAtom, true);
    try {
      // Room metadata may still be hydrating after its canvas ID changed.
      // Suspended flush waits for that metadata without saving the room over a
      // local project, then the snapshot can safely include the complete data.
      await this.flush();
      if (this.disposed) {
        return;
      }
      const bundle = keepRemoteState
        ? this.snapshot()
        : this.collaborationBackup ||
          createProjectBundle({
            documentId: nanoid(),
            name: t("localProjects.untitled"),
            elements: [],
            appState: getDefaultAppState(),
            files: {},
            presentation: createDefaultPresentationConfig(),
            comments: [],
          });
      // A room is always a separate document. Never autosave it over the local
      // project that was open before collaboration started.
      await this.repository.save(bundle);
      if (this.disposed) {
        return;
      }
      exitPresentation(this.api, this.ownerDocument);
      this.applyBundle(bundle);
      await Promise.all([flushComments(), flushPresentation()]);
      this.remember(bundle.documentId);
      this.collaborationBackup = undefined;
      this.suspended = false;
      appJotaiStore.set(projectSaveStateAtom, "saved");
      appJotaiStore.set(persistenceErrorAtom, null);
      await this.refreshRecent();
    } catch (error) {
      // The socket has already disconnected. Keep the isolated room document
      // editable/exportable so a failed local write can be retried or downloaded.
      this.suspended = false;
      this.reportError(error);
      throw error;
    } finally {
      this.switching = false;
      appJotaiStore.set(projectBusyAtom, false);
    }
  }

  download() {
    const bundle = this.snapshot();
    const blob = new this.win.Blob([serializeProjectBundle(bundle)], {
      type: "application/json",
    });
    const url = this.win.URL.createObjectURL(blob);
    const link = this.ownerDocument.createElement("a");
    link.href = url;
    link.download = `${bundle.name.replace(
      /[\\/:*?"<>|]/g,
      "_",
    )}.excalidraw-project.json`;
    this.ownerDocument.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      this.win.setTimeout(() => this.win.URL.revokeObjectURL(url), 60_000);
    }
  }

  dispose() {
    this.win.clearTimeout(this.timer);
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    appJotaiStore.set(projectBusyAtom, false);
    this.disposed = true;
  }
}
