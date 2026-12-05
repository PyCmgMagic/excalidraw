import { nanoid } from "nanoid";
import { t } from "@excalidraw/excalidraw/i18n";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, atom } from "../app-jotai";
import {
  activeDocumentIdAtom,
  getActiveDocumentId,
  persistenceErrorAtom,
  setActiveDocumentId,
} from "../projects/documentContext";

import {
  addReplyToThread,
  createCommentThread,
  getElementCommentAnchor,
  getEmbeddedCommentThreads,
  getNextCommentNumber,
  mergeImportedThreads,
  parseCommentsBundle,
  resolveThreadScenePosition,
  toggleThreadResolved,
} from "./commentUtils";
import {
  getCommentAuthorStorage,
  loadCommentAuthor,
  loadCommentThreads,
  loadCommentScene,
  saveCommentThreads,
} from "./storage";

import type {
  CommentsFilter,
  CommentThread,
  PendingDraftAnchor,
} from "./types";

export const commentThreadsAtom = atom<CommentThread[]>([]);
export const includeCommentsInFileAtom = atom(false);
export const commentsSceneKeyAtom = atom((get) => get(activeDocumentIdAtom));
export const commentsHydratedAtom = atom(false);
export const commentsFilterAtom = atom<CommentsFilter>("all");
export const activeCommentIdAtom = atom<string | null>(null);
export const isPlacingCommentAtom = atom(false);
export const showCommentPinsAtom = atom(true);
export const commentAuthorAtom = atom("");
export const commentDraftTextAtom = atom("");

const draftAnchorAtom = atom<PendingDraftAnchor | null>(null);
export const pendingDraftAnchorAtom = atom(
  (get) => get(draftAnchorAtom),
  (_get, set, anchor: PendingDraftAnchor | null) => {
    set(draftAnchorAtom, anchor);
    set(commentDraftTextAtom, "");
  },
);

type CommentsScene = {
  key: string;
  epoch: number;
  ready?: Promise<void>;
  pending: CommentThread[] | null;
  checkedElements: boolean;
  invalidated: boolean;
  authoritative: boolean;
  persisted: readonly CommentThread[];
};
let activeScene: CommentsScene | undefined;
let incomingReview: { canvasId: string; threads: CommentThread[] } | null =
  null;
const loading = new Map<string, Promise<void>>();
const documentEpochs = new Map<string, number>();
let saveQueue: Promise<void> = Promise.resolve();
let reportedSaveError: string | null = null;

const clearCommentInteraction = () => {
  appJotaiStore.set(pendingDraftAnchorAtom, null);
  appJotaiStore.set(activeCommentIdAtom, null);
  appJotaiStore.set(isPlacingCommentAtom, false);
  appJotaiStore.set(showCommentPinsAtom, true);
  appJotaiStore.set(commentsFilterAtom, "all");
  appJotaiStore.set(includeCommentsInFileAtom, false);
};

const ensureCurrentDocument = (): CommentsScene => {
  const documentId = getActiveDocumentId();
  if (!activeScene || activeScene.key !== documentId) {
    activeScene = {
      key: documentId,
      epoch: documentEpochs.get(documentId) ?? 0,
      pending:
        incomingReview?.canvasId === documentId ? incomingReview.threads : null,
      checkedElements: false,
      invalidated: false,
      authoritative: false,
      persisted: [],
    };
    incomingReview = null;
    appJotaiStore.set(commentThreadsAtom, activeScene.pending ?? []);
    appJotaiStore.set(commentsHydratedAtom, false);
    clearCommentInteraction();
  }
  return activeScene;
};

const currentThreads = () => {
  ensureCurrentDocument();
  return appJotaiStore.get(commentThreadsAtom);
};

const queueSave = (scene: CommentsScene, threads: readonly CommentThread[]) => {
  const write = saveQueue
    .catch(() => {})
    .then(async () => {
      // Diff against what was last written successfully, read when this write
      // runs: changes from an earlier failed write are then retried here.
      const previous = scene.authoritative ? undefined : scene.persisted;
      try {
        if (previous) {
          await saveCommentThreads(threads, scene.key, previous);
        } else {
          await saveCommentThreads(threads, scene.key);
        }
        scene.persisted = threads;
        scene.authoritative = false;
        if (
          reportedSaveError &&
          appJotaiStore.get(persistenceErrorAtom) === reportedSaveError
        ) {
          appJotaiStore.set(persistenceErrorAtom, null);
        }
      } catch (error) {
        reportedSaveError = t("comments.saveFailed");
        appJotaiStore.set(persistenceErrorAtom, reportedSaveError);
        throw error;
      }
    });
  saveQueue = write;
  // UI actions can fire and forget; explicit flush still observes rejection.
  void write.catch(() => {});
  return write;
};

const trackSceneLoad = (scene: CommentsScene, work: Promise<void>) => {
  const ready = work.finally(() => {
    if (loading.get(scene.key) === ready) {
      loading.delete(scene.key);
    }
  });
  scene.ready = ready;
  loading.set(scene.key, ready);
  void ready.catch(() => {});
  return ready;
};

const hydrateScene = (
  scene: CommentsScene,
  read: () => Promise<CommentThread[]>,
  ownerDocument?: Document,
): Promise<void> => {
  appJotaiStore.set(
    commentAuthorAtom,
    loadCommentAuthor(getCommentAuthorStorage(ownerDocument)),
  );
  const previous = loading.get(scene.key);
  const work = (previous ? previous.catch(() => {}) : Promise.resolve()).then(
    async () => {
      const stored = await read();
      if (
        scene.invalidated ||
        scene.epoch !== (documentEpochs.get(scene.key) ?? 0)
      ) {
        return;
      }
      const pending = scene.pending;
      const threads = pending
        ? mergeImportedThreads(stored, pending).threads
        : stored;
      scene.persisted = stored;
      if (activeScene === scene && scene.key === getActiveDocumentId()) {
        appJotaiStore.set(commentThreadsAtom, threads);
        appJotaiStore.set(commentsHydratedAtom, true);
      }
      // A detached A → B activation still saves edits made before its read finished.
      // Explicit project replacement invalidates that activation instead.
      if (pending) {
        await queueSave(scene, threads).catch(() => {});
        scene.pending = null;
      }
    },
  );
  return trackSceneLoad(scene, work);
};

export const replaceCommentsForDocument = (threads: CommentThread[]): void => {
  if (activeScene) {
    activeScene.invalidated = true;
  }
  const documentId = getActiveDocumentId();
  const epoch = (documentEpochs.get(documentId) ?? 0) + 1;
  documentEpochs.set(documentId, epoch);
  activeScene = {
    key: documentId,
    epoch,
    ready: Promise.resolve(),
    pending: null,
    checkedElements: true,
    invalidated: false,
    authoritative: true,
    persisted: threads,
  };
  incomingReview = null;
  appJotaiStore.set(commentThreadsAtom, [...threads]);
  appJotaiStore.set(commentsHydratedAtom, true);
  clearCommentInteraction();
};

export const hydrateComments = (ownerDocument?: Document): Promise<void> => {
  const scene = ensureCurrentDocument();
  if (appJotaiStore.get(commentsHydratedAtom)) {
    return scene.ready ?? Promise.resolve();
  }
  return (
    scene.ready ??
    hydrateScene(scene, () => loadCommentThreads(scene.key), ownerDocument)
  );
};

export const setCommentsScene = (
  sceneKey: string,
  ownerDocument?: Document,
  migrateLegacy = false,
  elements: readonly { id: string }[] = [],
): Promise<void> => {
  setActiveDocumentId(sceneKey);
  const scene = ensureCurrentDocument();
  if (scene.checkedElements || (!migrateLegacy && !elements.length)) {
    return hydrateComments(ownerDocument);
  }
  scene.checkedElements = elements.length > 0;
  if (scene.ready) {
    // Room elements can arrive after its empty scene became editable.
    return trackSceneLoad(
      scene,
      scene.ready.then(async () => {
        const { claimed } = await loadCommentScene(
          scene.key,
          migrateLegacy,
          elements,
        );
        if (
          !scene.invalidated &&
          scene.epoch === (documentEpochs.get(scene.key) ?? 0) &&
          activeScene === scene &&
          claimed.length
        ) {
          appJotaiStore.set(
            commentThreadsAtom,
            (threads) => mergeImportedThreads(threads, claimed).threads,
          );
        }
      }),
    );
  }
  return hydrateScene(
    scene,
    async () =>
      (await loadCommentScene(scene.key, migrateLegacy, elements)).threads,
    ownerDocument,
  );
};

export const flushComments = async (): Promise<void> => {
  const scene = ensureCurrentDocument();
  await hydrateComments();
  if (
    scene.invalidated ||
    activeScene !== scene ||
    scene.key !== getActiveDocumentId()
  ) {
    return;
  }
  await queueSave(scene, appJotaiStore.get(commentThreadsAtom));
};

const commitThreads = (threads: CommentThread[]) => {
  const scene = ensureCurrentDocument();
  appJotaiStore.set(commentThreadsAtom, threads);
  if (appJotaiStore.get(commentsHydratedAtom)) {
    void queueSave(scene, threads);
  } else {
    scene.pending = threads;
    void hydrateComments();
  }
};

export const getSelectedCommentAnchor = (
  api: ExcalidrawImperativeAPI,
): PendingDraftAnchor | null => {
  const { selectedElementIds } = api.getAppState();
  const element = api
    .getSceneElements()
    .find((el) => selectedElementIds[el.id]);
  return element ? getElementCommentAnchor(element) : null;
};

export const createCommentFromDraft = (
  draft: PendingDraftAnchor,
  content: string,
  elementsMap?: ReadonlyMap<string, ExcalidrawElement>,
): CommentThread | null => {
  if (!content.trim()) {
    return null;
  }
  const threads = currentThreads();
  let number = getNextCommentNumber(threads);
  if (!Number.isSafeInteger(number)) {
    // A bundle can already contain the largest representable display number.
    const used = new Set(threads.map((thread) => thread.number));
    number = 1;
    while (used.has(number)) {
      number++;
    }
  }
  const thread = createCommentThread(
    {
      id: nanoid(),
      replyId: nanoid(),
      number,
      author:
        appJotaiStore.get(commentAuthorAtom).trim() || t("comments.reviewer"),
      content: content.trim(),
    },
    draft,
  );
  if (elementsMap && draft.anchorType === "element") {
    const { x, y } = resolveThreadScenePosition(thread, elementsMap);
    thread.sceneX = x;
    thread.sceneY = y;
  }
  commitThreads([...threads, thread]);
  appJotaiStore.set(activeCommentIdAtom, thread.id);
  appJotaiStore.set(showCommentPinsAtom, true);
  appJotaiStore.set(isPlacingCommentAtom, false);
  appJotaiStore.set(pendingDraftAnchorAtom, null);
  return thread;
};

export const createCommentOnSelectedElement = (
  api: ExcalidrawImperativeAPI,
  content: string,
): CommentThread | null => {
  const anchor = getSelectedCommentAnchor(api);
  return anchor ? createCommentFromDraft(anchor, content) : null;
};

const updateThread = (
  threadId: string,
  update: (thread: CommentThread) => CommentThread,
) => {
  const threads = currentThreads();
  const index = threads.findIndex((thread) => thread.id === threadId);
  if (index >= 0) {
    const next = threads.slice();
    next[index] = update(threads[index]);
    commitThreads(next);
  }
};

export const replyToComment = (threadId: string, content: string): void => {
  if (content.trim()) {
    updateThread(threadId, (thread) =>
      addReplyToThread(thread, {
        id: nanoid(),
        author:
          appJotaiStore.get(commentAuthorAtom).trim() || t("comments.reviewer"),
        content: content.trim(),
        createdAt: Date.now(),
      }),
    );
  }
};

export const toggleResolveComment = (threadId: string): void => {
  updateThread(threadId, toggleThreadResolved);
};

export const deleteComment = (threadId: string): void => {
  const threads = currentThreads();
  const next = threads.filter((thread) => thread.id !== threadId);
  if (next.length !== threads.length) {
    commitThreads(next);
    if (appJotaiStore.get(activeCommentIdAtom) === threadId) {
      appJotaiStore.set(activeCommentIdAtom, null);
    }
  }
};

const mergeCommentThreads = (incoming: CommentThread[]) => {
  const { threads, addedCount, updatedCount } = mergeImportedThreads(
    currentThreads(),
    incoming,
  );
  if (addedCount || updatedCount) {
    commitThreads(threads);
  }
  return { ok: true as const, addedCount, updatedCount };
};

export const importCommentThreads = async (
  rawJson: string,
  targetScene: string | null = getActiveDocumentId(),
  confirmDifferentScene?: () => boolean | Promise<boolean>,
) => {
  const canvasChanged = () =>
    !targetScene || targetScene !== getActiveDocumentId();
  if (canvasChanged()) {
    return { ok: false as const, error: t("comments.canvasChanged") };
  }
  const parsed = parseCommentsBundle(rawJson);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.sceneKey && parsed.sceneKey !== targetScene) {
    if (!(await confirmDifferentScene?.())) {
      return { ok: false as const, error: t("comments.importCancelled") };
    }
    // The user may have switched canvases while the question was open.
    if (canvasChanged()) {
      return { ok: false as const, error: t("comments.canvasChanged") };
    }
  }
  return mergeCommentThreads(parsed.threads);
};

export const commentSceneFileData = {
  getForSave(canvasId: string | null) {
    if (
      !canvasId ||
      canvasId !== getActiveDocumentId() ||
      !appJotaiStore.get(includeCommentsInFileAtom)
    ) {
      return;
    }
    const threads = currentThreads();
    if (threads.length) {
      return { excalidrawComments: { version: 1, threads } };
    }
  },
  onOpen(canvasId: string, customData: unknown) {
    const threads = getEmbeddedCommentThreads(customData);
    if (!threads.length) {
      return;
    }
    if (canvasId === getActiveDocumentId()) {
      mergeCommentThreads(threads);
    } else {
      incomingReview = { canvasId, threads };
    }
  },
};

export const focusCommentOnCanvas = (
  api: ExcalidrawImperativeAPI,
  thread: CommentThread,
): void => {
  const { x, y } = resolveThreadScenePosition(
    thread,
    api.getSceneElementsMapIncludingDeleted(),
  );
  api.setViewport({
    target: { x: x - 160, y: y - 100, width: 320, height: 200 },
    fit: "scale-down",
    animation: { duration: 280 },
  });
  appJotaiStore.set(activeCommentIdAtom, thread.id);
  appJotaiStore.set(showCommentPinsAtom, true);
};
