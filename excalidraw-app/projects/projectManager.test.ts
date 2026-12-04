import React from "react";
import { clear, createStore, get, set } from "idb-keyval";
import { expect, vi } from "vitest";

import { newFrameElement, newImageElement } from "@excalidraw/element";
import { Excalidraw } from "@excalidraw/excalidraw";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";

import type { DataURL, FileId } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import {
  act,
  render,
  unmountComponent,
} from "../../packages/excalidraw/tests/test-utils";
import { appJotaiStore } from "../app-jotai";
import { createCanvasCommentThread } from "../comments/commentUtils";
import {
  commentAuthorAtom,
  commentThreadsAtom,
  replaceCommentsForDocument,
} from "../comments/commentsState";
import * as commentStorage from "../comments/storage";
import {
  presentationConfigAtom,
  replacePresentationForDocument,
} from "../presentation/presentationState";
import { createDefaultPresentationConfig } from "../presentation/slideUtils";
import * as presentationStorage from "../presentation/storage";

import {
  getActiveDocumentId,
  LEGACY_DOCUMENT_ID,
  persistenceErrorAtom,
  setActiveDocumentId,
} from "./documentContext";
import { createProjectBundle, serializeProjectBundle } from "./projectBundle";
import {
  ACTIVE_PROJECT_KEY,
  ProjectManager,
  projectBusyAtom,
  projectSaveStateAtom,
  recentProjectsAtom,
} from "./projectManager";

import type { ProjectBundle } from "./projectBundle";
import type { ProjectRepository } from "./projectStorage";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRzQAAAAASUVORK5CYII=" as DataURL;

const makeBundle = (documentId: string, name = documentId): ProjectBundle => {
  const frame = {
    ...newFrameElement({ x: 0, y: 0, width: 640, height: 360 }),
    id: `${documentId}-frame`,
  };
  const fileId = `${documentId}-image` as FileId;
  const image = newImageElement({
    type: "image",
    x: 30,
    y: 40,
    width: 60,
    height: 40,
    frameId: frame.id,
    fileId,
    status: "saved",
  });
  return createProjectBundle({
    documentId,
    name,
    elements: [frame, image],
    appState: { ...getDefaultAppState(), viewBackgroundColor: "#eef2ff" },
    files: {
      [fileId]: {
        id: fileId,
        dataURL: PNG,
        mimeType: "image/png",
        created: 100,
      },
    },
    presentation: {
      ...createDefaultPresentationConfig(),
      slideOrder: [frame.id],
      slidesById: {
        [frame.id]: {
          frameId: frame.id,
          hidden: false,
          notes: `${name} notes`,
        },
      },
    },
    comments: [
      createCanvasCommentThread({
        id: `${documentId}-comment`,
        replyId: `${documentId}-reply`,
        number: 1,
        author: "Reviewer",
        content: `${name} comment`,
        sceneX: 40,
        sceneY: 40,
        now: 100,
      }),
    ],
  });
};

const clone = (bundle: ProjectBundle): ProjectBundle =>
  JSON.parse(serializeProjectBundle(bundle));

const makeRepository = (bundles: ProjectBundle[] = []) => {
  const records = new Map(
    bundles.map((bundle) => [bundle.documentId, clone(bundle)]),
  );
  const repository = {
    load: vi.fn(async (id: string) => {
      const bundle = records.get(id);
      return bundle ? clone(bundle) : null;
    }),
    save: vi.fn(async (bundle: ProjectBundle) => {
      records.set(bundle.documentId, clone(bundle));
    }),
    list: vi.fn(async () =>
      [...records.values()].map((bundle) => ({
        documentId: bundle.documentId,
        name: bundle.name,
        savedAt: bundle.exportedAt,
      })),
    ),
  };
  return { repository, records };
};

// The fake deliberately retains the file cache on reset, like the actual SDK.
// Full SDK behavior is separately exercised with the rendered editor below.
const makeAPI = (bundle: ProjectBundle) => {
  let elements = bundle.scene.elements;
  let appState = {
    ...getDefaultAppState(),
    ...bundle.scene.appState,
    name: bundle.name,
    isLoading: false,
  } as AppState;
  const files: BinaryFiles = { ...bundle.scene.files };
  const api = {
    getSceneElements: () => elements.filter((element) => !element.isDeleted),
    getSceneElementsIncludingDeleted: () => elements,
    getAppState: () => appState,
    getFiles: () => files,
    resetScene: vi.fn(() => {
      elements = [];
      appState = { ...getDefaultAppState(), theme: appState.theme } as AppState;
    }),
    addFiles: vi.fn<ExcalidrawImperativeAPI["addFiles"]>((added) => {
      for (const file of added) {
        if (!files[file.id]) {
          files[file.id] = file;
        }
      }
    }),
    updateScene: vi.fn<ExcalidrawImperativeAPI["updateScene"]>((next) => {
      elements = next.elements ?? elements;
      appState = { ...appState, ...next.appState };
    }),
    history: { clear: vi.fn() },
    setViewport: vi.fn(),
    setToast: vi.fn(),
    setActiveTool: vi.fn(),
  };
  return api as unknown as ExcalidrawImperativeAPI;
};

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const managers: ProjectManager[] = [];
let testNumber = 0;

const managerFor = (
  api: ExcalidrawImperativeAPI,
  repository: ProjectRepository,
) => {
  const manager = new ProjectManager(api, document, repository);
  managers.push(manager);
  return manager;
};

const setup = async (bundle = makeBundle("current")) => {
  const { repository, records } = makeRepository([bundle]);
  const api = makeAPI(bundle);
  document.defaultView!.sessionStorage.setItem(
    ACTIVE_PROJECT_KEY,
    bundle.documentId,
  );
  const manager = managerFor(api, repository);
  await manager.initialize(null);
  return { manager, repository, records, api, bundle };
};

beforeEach(() => {
  document.defaultView!.sessionStorage.removeItem(ACTIVE_PROJECT_KEY);
  document.defaultView!.localStorage.removeItem(ACTIVE_PROJECT_KEY);
  setActiveDocumentId(`manager-test-${++testNumber}`);
  replaceCommentsForDocument([]);
  replacePresentationForDocument(createDefaultPresentationConfig());
  appJotaiStore.set(persistenceErrorAtom, null);
  appJotaiStore.set(projectBusyAtom, false);
  vi.spyOn(commentStorage, "saveCommentThreads").mockResolvedValue();
  vi.spyOn(presentationStorage, "savePresentationConfig").mockResolvedValue();
});

afterEach(() => {
  managers.splice(0).forEach((manager) => manager.dispose());
  document.defaultView!.localStorage.removeItem("excalidraw-comment-author");
  unmountComponent();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("project manager documents", () => {
  it("reopens an SVG package after the SDK has normalized its cached viewBox", async () => {
    const original = makeBundle("svg-reopen");
    const file = Object.values(original.scene.files)[0];
    file.mimeType = "image/svg+xml";
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10"/></svg>';
    file.dataURL = `data:image/svg+xml;base64,${btoa(svg)}` as DataURL;
    const { manager, api } = await setup(original);
    api.getFiles()[file.id] = {
      ...file,
      version: 2,
      dataURL: `data:image/svg+xml;base64,${btoa(
        svg.replace('height="10">', 'height="10" viewBox="0 0 20 10">'),
      )}` as DataURL,
    };
    await expect(
      manager.openFile(serializeProjectBundle(original)),
    ).resolves.toBeUndefined();
    expect(manager.snapshot().comments).toEqual(original.comments);
    expect(manager.snapshot().scene.files[file.id].version).toBe(2);
  });

  it("keeps saved review metadata when an external native URL reopens the same canvas", async () => {
    const original = makeBundle("external-existing-canvas");
    const { repository } = makeRepository([original]);
    const manager = managerFor(makeAPI(original), repository);
    const initialized = await manager.initialize(original.scene, true);
    expect(initialized.restored).toBe(false);
    expect(getActiveDocumentId()).toBe(original.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(original.comments);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      original.presentation,
    );
  });

  it("recovers the fork's canvas-scoped comments and slides under the same project identity", async () => {
    const original = makeBundle("previous-fork-canvas");
    const commentsStore = createStore(
      "excalidraw-comments-db",
      "comments-store",
    );
    const slidesStore = createStore(
      "excalidraw-presentation-db",
      "presentation-store",
    );
    await clear(commentsStore);
    await clear(slidesStore);
    await set(
      `comment-threads-v2:${original.documentId}`,
      original.comments,
      commentsStore,
    );
    await set(
      `presentation-config-v2:${original.documentId}`,
      original.presentation,
      slidesStore,
    );
    const { repository, records } = makeRepository();
    const manager = managerFor(makeAPI(original), repository);
    const restored = await manager.initialize(original.scene);
    expect(getActiveDocumentId()).toBe(original.documentId);
    expect(restored.scene?.appState?.canvasId).toBe(original.documentId);
    expect(manager.snapshot().comments).toEqual(original.comments);
    expect(manager.snapshot().presentation).toEqual(original.presentation);
    await manager.flush();
    expect(records.get(original.documentId)?.scene.appState.canvasId).toBe(
      original.documentId,
    );
  });

  it("reopens a native canvas with existing notes and merges embedded comments without duplicates", async () => {
    const original = makeBundle("native-reopen");
    const { manager, api } = await setup(original);
    const incoming = JSON.parse(
      JSON.stringify(original.comments[0]),
    ) as typeof original.comments[number];
    incoming.updatedAt++;
    incoming.replies.push({
      id: "new-embedded-reply",
      author: "Peer",
      content: "Reviewed",
      createdAt: 101,
    });
    const scene = {
      ...original.scene,
      customData: { excalidrawComments: { version: 1, threads: [incoming] } },
    };
    await manager.openNative(scene);
    await manager.openNative(scene);
    expect(getActiveDocumentId()).toBe(original.documentId);
    expect(api.getAppState().canvasId).toBe(original.documentId);
    expect(manager.snapshot().presentation).toEqual(original.presentation);
    expect(manager.snapshot().comments).toHaveLength(1);
    expect(manager.snapshot().comments[0].replies).toHaveLength(2);
  });

  it("migrates the legacy canvas without deleting or overwriting legacy metadata", async () => {
    const legacy = makeBundle("legacy-fixture");
    legacy.scene.appState.canvasId = null;
    const commentsStore = createStore(
      "excalidraw-comments-db",
      "comments-store",
    );
    const slidesStore = createStore(
      "excalidraw-presentation-db",
      "presentation-store",
    );
    await clear(commentsStore);
    await clear(slidesStore);
    await set("comment-threads-v1", legacy.comments, commentsStore);
    await set("presentation-config-v1", legacy.presentation, slidesStore);
    // A prior best-effort hydrate may already have cached empty fallback data.
    setActiveDocumentId(LEGACY_DOCUMENT_ID);
    replaceCommentsForDocument([]);
    replacePresentationForDocument(createDefaultPresentationConfig());
    document.defaultView!.localStorage.setItem(
      "excalidraw-comment-author",
      "Saved reviewer nickname",
    );
    const { repository, records } = makeRepository();
    const manager = managerFor(makeAPI(legacy), repository);
    const initialized = await manager.initialize(legacy.scene);
    expect(appJotaiStore.get(commentAuthorAtom)).toBe(
      "Saved reviewer nickname",
    );
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBeNull();
    expect(
      document.defaultView!.localStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBeNull();
    await manager.flush();

    const migratedScene = {
      ...legacy.scene,
      appState: { ...legacy.scene.appState, canvasId: getActiveDocumentId() },
    };
    expect(initialized).toEqual({ scene: migratedScene, restored: false });
    expect(getActiveDocumentId()).not.toBe(LEGACY_DOCUMENT_ID);
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(getActiveDocumentId());
    expect(document.defaultView!.localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe(
      getActiveDocumentId(),
    );
    expect(records.get(getActiveDocumentId())).toMatchObject({
      comments: legacy.comments,
      presentation: legacy.presentation,
      scene: migratedScene,
    });
    expect(await get("comment-threads-v1", commentsStore)).toEqual(
      legacy.comments,
    );
    expect(await get("presentation-config-v1", slidesStore)).toEqual(
      legacy.presentation,
    );
  });

  it.each(["comments", "presentation"])(
    "does not migrate empty metadata when the legacy %s read fails and can retry",
    async (source) => {
      const legacy = makeBundle("durable-legacy");
      legacy.scene.appState.canvasId = null;
      const cached = makeBundle("cached-before-migration");
      const failure = new Error(`Unable to read legacy ${source}`);
      const loadComments = vi
        .spyOn(commentStorage, "loadCommentThreads")
        .mockResolvedValue(legacy.comments);
      const loadPresentation = vi
        .spyOn(presentationStorage, "loadPresentationConfig")
        .mockResolvedValue(legacy.presentation);
      if (source === "comments") {
        loadComments.mockRejectedValueOnce(failure);
      } else {
        loadPresentation.mockRejectedValueOnce(failure);
      }
      const previousPointer = "previous-project-pointer";
      document.defaultView!.sessionStorage.setItem(
        ACTIVE_PROJECT_KEY,
        previousPointer,
      );
      document.defaultView!.localStorage.setItem(
        ACTIVE_PROJECT_KEY,
        previousPointer,
      );
      setActiveDocumentId(previousPointer);
      replaceCommentsForDocument(cached.comments);
      replacePresentationForDocument(cached.presentation);
      const { repository, records } = makeRepository();
      const manager = managerFor(makeAPI(legacy), repository);

      await expect(manager.initialize(legacy.scene)).rejects.toBe(failure);
      expect(manager.ready).toBe(false);
      expect(getActiveDocumentId()).toBe(previousPointer);
      expect(
        document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
      ).toBe(previousPointer);
      expect(
        document.defaultView!.localStorage.getItem(ACTIVE_PROJECT_KEY),
      ).toBe(previousPointer);
      expect(appJotaiStore.get(commentThreadsAtom)).toEqual(cached.comments);
      expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
        cached.presentation,
      );
      expect(appJotaiStore.get(persistenceErrorAtom)).toBe(failure.message);
      expect(repository.save).not.toHaveBeenCalled();
      expect(commentStorage.saveCommentThreads).not.toHaveBeenCalled();
      expect(presentationStorage.savePresentationConfig).not.toHaveBeenCalled();
      expect(loadComments).toHaveBeenCalledWith(LEGACY_DOCUMENT_ID, {
        strict: true,
      });
      expect(loadPresentation).toHaveBeenCalledWith(LEGACY_DOCUMENT_ID, {
        strict: true,
        frameIds: legacy.presentation.slideOrder,
      });

      await manager.initialize(legacy.scene);
      expect(manager.ready).toBe(true);
      expect(
        document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
      ).toBe(previousPointer);
      await manager.flush();
      expect(records.get(getActiveDocumentId())).toMatchObject({
        comments: legacy.comments,
        presentation: legacy.presentation,
      });
      expect(
        document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
      ).toBe(getActiveDocumentId());
    },
  );

  it("does not remember a new external document until its first complete save succeeds", async () => {
    const previousPointer = "previous-project-pointer";
    document.defaultView!.sessionStorage.setItem(
      ACTIVE_PROJECT_KEY,
      previousPointer,
    );
    document.defaultView!.localStorage.setItem(
      ACTIVE_PROJECT_KEY,
      previousPointer,
    );
    const { repository } = makeRepository();
    const external = makeBundle("external");
    const manager = managerFor(makeAPI(external), repository);
    await manager.initialize(external.scene, true);
    const newId = getActiveDocumentId();
    expect(newId).not.toBe(previousPointer);
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(previousPointer);
    const failure = new Error("First save failed");
    repository.save.mockRejectedValueOnce(failure);
    await expect(manager.flush()).rejects.toBe(failure);
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(previousPointer);
    expect(document.defaultView!.localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe(
      previousPointer,
    );
    await manager.flush();
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(newId);
    expect(document.defaultView!.localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe(
      newId,
    );
  });

  it("opens a complete package and returns to a recent project with all its metadata", async () => {
    const { manager, api, records, bundle } = await setup();
    const incoming = makeBundle("incoming", "Review round two");
    await manager.openFile(serializeProjectBundle(incoming));

    expect(getActiveDocumentId()).toBe(incoming.documentId);
    expect(api.getSceneElements().map(({ id }) => id)).toEqual(
      incoming.scene.elements.map(({ id }) => id),
    );
    expect(api.getFiles()["incoming-image"]).toEqual(
      incoming.scene.files["incoming-image"],
    );
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(incoming.comments);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      incoming.presentation,
    );
    expect(manager.snapshot().scene.files).toEqual(incoming.scene.files);
    expect(records.get("current")?.comments).toEqual(bundle.comments);

    await manager.openSaved(bundle.documentId);
    expect(getActiveDocumentId()).toBe(bundle.documentId);
    expect(manager.snapshot()).toMatchObject({
      name: bundle.name,
      comments: bundle.comments,
      presentation: bundle.presentation,
      scene: { files: bundle.scene.files },
    });
    expect(
      appJotaiStore.get(recentProjectsAtom).map(({ documentId }) => documentId),
    ).toEqual(expect.arrayContaining(["current", "incoming"]));
  });

  it("locks project switching while a recent project is still loading", async () => {
    const { manager, repository, records } = await setup();
    const first = makeBundle("slow-project");
    const second = makeBundle("second-project");
    records.set(first.documentId, first);
    records.set(second.documentId, second);
    const loading = deferred<ProjectBundle | null>();
    repository.load.mockImplementation(async (documentId) =>
      documentId === first.documentId
        ? loading.promise
        : records.get(documentId) ?? null,
    );
    const opening = manager.openSaved(first.documentId);
    expect(manager.switching).toBe(true);
    expect(appJotaiStore.get(projectBusyAtom)).toBe(true);
    await expect(manager.openSaved(second.documentId)).rejects.toThrow(
      "already being opened",
    );
    loading.resolve(first);
    await opening;
    expect(getActiveDocumentId()).toBe(first.documentId);
    expect(manager.switching).toBe(false);
    expect(appJotaiStore.get(projectBusyAtom)).toBe(false);
  });

  it("duplicates attachments and review metadata under an independent canvas identity", async () => {
    const { manager, records, bundle } = await setup();
    await manager.duplicateCurrent();
    const copyId = getActiveDocumentId();
    expect(copyId).not.toBe(bundle.documentId);
    expect(records.get(copyId)).toMatchObject({
      documentId: copyId,
      name: "Copy of current",
      scene: {
        appState: { canvasId: copyId },
        files: bundle.scene.files,
      },
      presentation: bundle.presentation,
      comments: bundle.comments,
    });
    replaceCommentsForDocument([]);
    await manager.flush();
    await manager.openSaved(bundle.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(bundle.comments);
    expect(records.get(copyId)?.comments).toEqual([]);
  });

  it("backs up the previous revision before importing the same document ID", async () => {
    const { manager, records, bundle } = await setup();
    const incoming = clone(bundle);
    incoming.name = "Reviewer revision";
    incoming.comments[0].replies[0].content = "Revised feedback";
    await manager.openFile(serializeProjectBundle(incoming));

    const backup = [...records.values()].find(
      (saved) => saved.documentId !== bundle.documentId,
    );
    expect(backup).toMatchObject({
      name: `${bundle.name} (before import)`,
      comments: bundle.comments,
      presentation: bundle.presentation,
      scene: bundle.scene,
    });
    expect(records.get(bundle.documentId)?.comments).toEqual(incoming.comments);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(incoming.comments);
  });

  it("keeps an import backup valid when the original name is already 200 characters", async () => {
    const { manager, records, bundle } = await setup(
      makeBundle("long-name", "N".repeat(200)),
    );
    const incoming = { ...bundle, name: "Reviewer revision" };
    await manager.openFile(serializeProjectBundle(incoming));
    const backup = [...records.values()].find(
      (saved) => saved.documentId !== bundle.documentId,
    );
    expect(backup).toBeDefined();
    expect(backup!.name.length).toBeLessThanOrEqual(200);
    expect(backup!.comments).toEqual(bundle.comments);
    expect(getActiveDocumentId()).toBe(bundle.documentId);
    expect(manager.snapshot().name).toBe(incoming.name);
  });

  it.each(["invalid-json", "missing-image", "conflicting-image"])(
    "rejects %s before changing or saving the current project",
    async (kind) => {
      const { manager, api, repository, bundle } = await setup();
      const incoming = makeBundle("incoming");
      let raw = "{";
      if (kind === "missing-image") {
        incoming.scene.files = {};
        raw = JSON.stringify(incoming);
      } else if (kind === "conflicting-image") {
        const fileId = Object.keys(bundle.scene.files)[0];
        incoming.scene.files[fileId] = {
          ...bundle.scene.files[fileId],
          dataURL: "data:image/png;base64,AAAA" as DataURL,
        };
        raw = serializeProjectBundle(incoming);
      }
      const before = manager.snapshot();
      await expect(manager.openFile(raw)).rejects.toThrow();

      expect(getActiveDocumentId()).toBe(bundle.documentId);
      expect(api.resetScene).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
      expect(manager.snapshot()).toMatchObject({
        scene: before.scene,
        comments: before.comments,
        presentation: before.presentation,
      });
      expect(appJotaiStore.get(projectBusyAtom)).toBe(false);
    },
  );

  it.each(["current-save", "incoming-save"])(
    "preserves the current project and ID when %s fails",
    async (stage) => {
      const { manager, repository, records, bundle } = await setup();
      const failure = new Error("Disk quota exceeded");
      repository.save.mockImplementation(async (saving) => {
        if (stage === "current-save" || saving.documentId === "incoming") {
          throw failure;
        }
        records.set(saving.documentId, clone(saving));
      });
      await expect(
        manager.openFile(serializeProjectBundle(makeBundle("incoming"))),
      ).rejects.toBe(failure);

      expect(getActiveDocumentId()).toBe(bundle.documentId);
      expect(manager.snapshot()).toMatchObject({
        name: bundle.name,
        comments: bundle.comments,
        presentation: bundle.presentation,
        scene: {
          appState: bundle.scene.appState,
          files: bundle.scene.files,
          elements: bundle.scene.elements.map(
            ({ id, type, x, y, width, height, frameId }) => ({
              id,
              type,
              x,
              y,
              width,
              height,
              frameId,
            }),
          ),
        },
      });
      expect(
        document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
      ).toBe(bundle.documentId);
      expect(appJotaiStore.get(persistenceErrorAtom)).toBe(failure.message);
      expect(appJotaiStore.get(projectBusyAtom)).toBe(false);
    },
  );

  it("serializes overlapping saves so the most recent snapshot wins", async () => {
    const { manager, api, repository, records } = await setup();
    const started = deferred<void>();
    const blocked = deferred<void>();
    repository.save.mockImplementationOnce(async (bundle) => {
      started.resolve();
      await blocked.promise;
      records.set(bundle.documentId, clone(bundle));
    });
    api.updateScene({ appState: { name: "Earlier edit" } });
    const first = manager.flush();
    await started.promise;
    api.updateScene({ appState: { name: "Latest edit" } });
    const second = manager.flush();
    blocked.resolve();
    await Promise.all([first, second]);

    expect(repository.save.mock.calls.map(([bundle]) => bundle.name)).toEqual([
      "Earlier edit",
      "Latest edit",
    ]);
    expect(records.get("current")?.name).toBe("Latest edit");
  });

  it("keeps the saving status while a newer edit is still waiting for debounce", async () => {
    const { manager, api, repository, records } = await setup();
    vi.useFakeTimers();
    const blocked = deferred<void>();
    repository.save.mockImplementationOnce(async (bundle) => {
      await blocked.promise;
      records.set(bundle.documentId, clone(bundle));
    });
    api.updateScene({ appState: { name: "Earlier edit" } });
    manager.observe();
    await vi.advanceTimersByTimeAsync(350);
    expect(repository.save).toHaveBeenCalledTimes(1);
    api.updateScene({ appState: { name: "Newer unsaved edit" } });
    manager.observe();
    blocked.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(appJotaiStore.get(projectSaveStateAtom)).toBe("saving");
    expect(records.get("current")?.name).toBe("Earlier edit");
    await vi.advanceTimersByTimeAsync(350);
    expect(records.get("current")?.name).toBe("Newer unsaved edit");
    expect(appJotaiStore.get(projectSaveStateAtom)).toBe("saved");
  });

  it("clears an automatic save error after an explicit retry succeeds", async () => {
    const { manager, repository } = await setup();
    vi.useFakeTimers();
    repository.save.mockRejectedValueOnce(
      new Error("Temporary storage failure"),
    );
    manager.observe();
    await vi.advanceTimersByTimeAsync(350);
    expect(appJotaiStore.get(projectSaveStateAtom)).toBe("error");
    expect(appJotaiStore.get(persistenceErrorAtom)).toBe(
      "Temporary storage failure",
    );
    await manager.flush();
    expect(appJotaiStore.get(projectSaveStateAtom)).toBe("saved");
    expect(appJotaiStore.get(persistenceErrorAtom)).toBeNull();
  });

  it("imports a native drawing with independent comments and presentation notes", async () => {
    const { manager, bundle } = await setup();
    const native = makeBundle("native");
    await manager.openNative({
      ...native.scene,
      appState: { ...native.scene.appState, name: "Native drawing" },
    });

    expect(getActiveDocumentId()).not.toBe(bundle.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual([]);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      createDefaultPresentationConfig(),
    );
    expect(manager.snapshot()).toMatchObject({
      name: "Native drawing",
      comments: [],
      scene: { files: native.scene.files },
    });
    expect(
      Object.values(manager.snapshot().presentation.slidesById).map(
        ({ notes }) => notes,
      ),
    ).toEqual([""]);
  });

  it("restores the full saved project with a newly created manager", async () => {
    const { manager, api, repository, bundle } = await setup();
    api.updateScene({ appState: { name: "Saved project" } });
    await manager.flush();
    manager.dispose();
    setActiveDocumentId("unrelated-in-memory-state");
    replaceCommentsForDocument([]);
    replacePresentationForDocument(createDefaultPresentationConfig());
    const restored = await managerFor(
      makeAPI(makeBundle("empty")),
      repository,
    ).initialize(null);

    expect(restored.restored).toBe(true);
    expect(restored.scene).toMatchObject({
      elements: bundle.scene.elements,
      files: bundle.scene.files,
      appState: { name: "Saved project" },
    });
    expect(getActiveDocumentId()).toBe(bundle.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(bundle.comments);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      bundle.presentation,
    );
  });

  it("does not let a disposed initialization replace a newer manager's project", async () => {
    const old = makeBundle("old");
    const lateLoad = deferred<ProjectBundle | null>();
    const { repository } = makeRepository([old]);
    repository.load.mockReturnValueOnce(lateLoad.promise);
    document.defaultView!.sessionStorage.setItem(
      ACTIVE_PROJECT_KEY,
      old.documentId,
    );
    const oldManager = managerFor(makeAPI(old), repository);
    const initializing = oldManager.initialize(null);
    oldManager.dispose();
    const latest = makeBundle("latest");
    await setup(latest);
    lateLoad.resolve(old);
    await initializing;

    expect(getActiveDocumentId()).toBe(latest.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(latest.comments);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      latest.presentation,
    );
  });

  it("does not let a disposed open operation replace a newer manager's project", async () => {
    const { manager, repository, records } = await setup();
    const incoming = makeBundle("late-incoming");
    const started = deferred<void>();
    const blocked = deferred<void>();
    repository.save.mockImplementation(async (saving) => {
      if (saving.documentId === incoming.documentId) {
        started.resolve();
        await blocked.promise;
      }
      records.set(saving.documentId, clone(saving));
    });
    const opening = manager.openFile(serializeProjectBundle(incoming));
    await started.promise;
    manager.dispose();
    const latest = makeBundle("new-manager-project");
    await setup(latest);
    blocked.resolve();
    await expect(opening).resolves.toBeUndefined();

    expect(getActiveDocumentId()).toBe(latest.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(latest.comments);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      latest.presentation,
    );
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(latest.documentId);
  });

  it("preserves the saved project pointer on a load failure and can retry initialization", async () => {
    const saved = makeBundle("recoverable");
    const { repository } = makeRepository([saved]);
    repository.load.mockRejectedValueOnce(new Error("Temporary read failure"));
    document.defaultView!.sessionStorage.setItem(
      ACTIVE_PROJECT_KEY,
      saved.documentId,
    );
    document.defaultView!.localStorage.setItem(
      ACTIVE_PROJECT_KEY,
      saved.documentId,
    );
    setActiveDocumentId(saved.documentId);
    replaceCommentsForDocument(saved.comments);
    replacePresentationForDocument(saved.presentation);
    const manager = managerFor(makeAPI(saved), repository);
    await manager
      .initialize(makeBundle("stale-legacy-slot").scene)
      .catch(() => null);
    expect(manager.ready).toBe(false);
    expect(getActiveDocumentId()).toBe(saved.documentId);
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(saved.documentId);
    expect(document.defaultView!.localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe(
      saved.documentId,
    );
    manager.observe();
    await manager.flush().catch(() => {});
    expect(repository.save).not.toHaveBeenCalled();
    const retried = await manager.initialize(null);
    expect(retried.restored).toBe(true);
    expect(manager.ready).toBe(true);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(saved.comments);
  });

  it("prefers this tab's active project over another tab's last-opened hint", async () => {
    const local = makeBundle("tab-local");
    const other = makeBundle("other-tab");
    const { repository } = makeRepository([local, other]);
    document.defaultView!.sessionStorage.setItem(
      ACTIVE_PROJECT_KEY,
      local.documentId,
    );
    document.defaultView!.localStorage.setItem(
      ACTIVE_PROJECT_KEY,
      other.documentId,
    );
    const manager = managerFor(makeAPI(local), repository);
    await manager.initialize(null);
    expect(getActiveDocumentId()).toBe(local.documentId);
    expect(repository.load).toHaveBeenCalledWith(local.documentId);
  });

  it("keeps a collaboration scene transient and prevents project switching", async () => {
    const { repository } = makeRepository([makeBundle("local")]);
    document.defaultView!.sessionStorage.setItem(ACTIVE_PROJECT_KEY, "local");
    const manager = managerFor(makeAPI(makeBundle("shared")), repository);
    manager.suspended = true;
    const fallback = makeBundle("shared-fallback").scene;
    expect(await manager.initialize(fallback, true)).toEqual({
      scene: fallback,
      restored: false,
    });
    expect(repository.load).not.toHaveBeenCalled();
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe("local");
    await expect(manager.createNew()).rejects.toThrow("collaboration");
    manager.observe();
    await manager.flush();
    expect(repository.save).not.toHaveBeenCalled();
  });
});

describe("project manager collaboration boundaries", () => {
  it("finishes pending local saves before isolating room metadata", async () => {
    const { manager, api, repository, records, bundle } = await setup();
    const started = deferred<void>();
    const blocked = deferred<void>();
    repository.save.mockImplementationOnce(async (saving) => {
      started.resolve();
      await blocked.promise;
      records.set(saving.documentId, clone(saving));
    });
    api.updateScene({ appState: { name: "Last local edit" } });
    const oldFlush = manager.flush();
    await started.promise;
    const entering = manager.enterCollaboration();
    expect(manager.switching).toBe(true);
    expect(manager.suspended).toBe(false);
    expect(getActiveDocumentId()).toBe(bundle.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(bundle.comments);
    blocked.resolve();
    await Promise.all([oldFlush, entering]);

    expect(records.get(bundle.documentId)?.name).toBe("Last local edit");
    expect(records.get(bundle.documentId)?.comments).toEqual(bundle.comments);
    expect(manager.suspended).toBe(true);
    expect(getActiveDocumentId()).not.toBe(bundle.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual([]);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      createDefaultPresentationConfig(),
    );
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(bundle.documentId);
  });

  it.each([true, false])(
    "leaves collaboration without overwriting the local project (keep remote: %s)",
    async (keepRemoteState) => {
      const { manager, api, records, bundle } = await setup();
      await manager.enterCollaboration();
      const roomDocumentId = getActiveDocumentId();
      const remote = makeBundle("room-scene", "Collaborative drawing");
      api.addFiles(Object.values(remote.scene.files));
      api.updateScene({
        elements: remote.scene.elements,
        appState: {
          ...getDefaultAppState(),
          ...remote.scene.appState,
          name: remote.name,
        },
      });
      replaceCommentsForDocument(remote.comments);
      replacePresentationForDocument(remote.presentation);
      await manager.leaveCollaboration(keepRemoteState);

      expect(manager.suspended).toBe(false);
      expect(records.get(bundle.documentId)).toMatchObject({
        name: bundle.name,
        scene: { files: bundle.scene.files },
        comments: bundle.comments,
        presentation: bundle.presentation,
      });
      if (keepRemoteState) {
        expect(getActiveDocumentId()).toBe(roomDocumentId);
        expect(records.get(roomDocumentId)).toMatchObject({
          name: remote.name,
          scene: { files: remote.scene.files },
          comments: remote.comments,
          presentation: remote.presentation,
        });
      } else {
        expect(getActiveDocumentId()).toBe(bundle.documentId);
        expect(manager.snapshot()).toMatchObject({
          name: bundle.name,
          scene: { files: bundle.scene.files },
          comments: bundle.comments,
          presentation: bundle.presentation,
        });
        expect(records.has(roomDocumentId)).toBe(false);
      }
    },
  );

  it("keeps local state intact when saving before collaboration fails", async () => {
    const { manager, repository, bundle } = await setup();
    const failure = new Error("Unable to save local project");
    repository.save.mockRejectedValueOnce(failure);
    await expect(manager.enterCollaboration()).rejects.toBe(failure);
    expect(manager.suspended).toBe(false);
    expect(manager.switching).toBe(false);
    expect(getActiveDocumentId()).toBe(bundle.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(bundle.comments);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      bundle.presentation,
    );
  });

  it("can enter a room before initialization without saving the boot canvas", async () => {
    const local = makeBundle("previous-local");
    const room = makeBundle("initial-room");
    const { repository, records } = makeRepository([local]);
    document.defaultView!.sessionStorage.setItem(
      ACTIVE_PROJECT_KEY,
      local.documentId,
    );
    const manager = managerFor(makeAPI(room), repository);
    await manager.enterCollaboration();
    expect(manager.suspended).toBe(true);
    expect(manager.ready).toBe(false);
    expect(repository.save).not.toHaveBeenCalled();
    await manager.initialize(room.scene, true);

    expect(manager.ready).toBe(true);
    expect(getActiveDocumentId()).not.toBe(local.documentId);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual([]);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      createDefaultPresentationConfig(),
    );
    expect(
      document.defaultView!.sessionStorage.getItem(ACTIVE_PROJECT_KEY),
    ).toBe(local.documentId);
    await manager.leaveCollaboration(true);
    expect(records.get(local.documentId)).toEqual(local);
    expect(records.get(getActiveDocumentId())?.scene.files).toEqual(
      room.scene.files,
    );
  });
});

describe("project manager with the real Excalidraw API", () => {
  it("replaces scene and app state while excluding cached images from the next export", async () => {
    const original = makeBundle("rendered-original", "Original canvas");
    let api!: ExcalidrawImperativeAPI;
    await render(
      React.createElement(Excalidraw, {
        initialData: {
          ...original.scene,
          appState: { ...original.scene.appState, name: original.name },
        },
        onExcalidrawAPI: (value) => {
          if (value) {
            api = value;
          }
        },
      }),
    );
    const { repository } = makeRepository([original]);
    document.defaultView!.sessionStorage.setItem(
      ACTIVE_PROJECT_KEY,
      original.documentId,
    );
    const manager = managerFor(api, repository);
    await manager.initialize(null);
    const incoming = makeBundle("rendered-incoming", "Incoming canvas");
    incoming.scene.appState.viewBackgroundColor = "#ffcccc";

    let snapshotBeforeReactCommit: ProjectBundle | undefined;
    await act(async () => {
      await manager.openFile(serializeProjectBundle(incoming));
      snapshotBeforeReactCommit = manager.snapshot();
    });

    expect(snapshotBeforeReactCommit?.name).toBe(incoming.name);
    expect(api.getAppState()).toMatchObject({
      name: incoming.name,
      viewBackgroundColor: "#ffcccc",
    });
    expect(api.getFiles()).toHaveProperty("rendered-original-image");
    expect(api.getFiles()).toHaveProperty("rendered-incoming-image");
    expect(manager.snapshot()).toMatchObject({
      name: incoming.name,
      comments: incoming.comments,
      presentation: incoming.presentation,
      scene: { files: incoming.scene.files, appState: incoming.scene.appState },
    });
    expect(Object.keys(manager.snapshot().scene.files)).toEqual([
      "rendered-incoming-image",
    ]);
  });
});
