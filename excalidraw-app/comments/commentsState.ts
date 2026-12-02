import { t } from "@excalidraw/excalidraw/i18n";
import { nanoid } from "nanoid";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, atom } from "../app-jotai";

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
  saveCommentThreads,
} from "./storage";

import type {
  CommentsFilter,
  CommentThread,
  PendingDraftAnchor,
} from "./types";

export const commentThreadsAtom = atom<CommentThread[]>([]);
export const includeCommentsInFileAtom = atom(false);
export const commentsSceneKeyAtom = atom<string | null>(null);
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
  ready: Promise<void>;
  pending: CommentThread[] | null;
  checkedElements: boolean;
};
let activeScene: CommentsScene | undefined;
// The native file loader reports the incoming scene before React activates it.
let incomingReview: { canvasId: string; threads: CommentThread[] } | null =
  null;
const loading = new Map<string, Promise<void>>();

const trackSceneLoad = (scene: CommentsScene, work: Promise<void>) => {
  const ready = work.finally(() => {
    if (loading.get(scene.key) === ready) {
      loading.delete(scene.key);
    }
  });
  scene.ready = ready;
  loading.set(scene.key, ready);
  return ready;
};

export const setCommentsScene = (
  sceneKey: string,
  ownerDocument?: Document,
  migrateLegacy = false,
  elements: readonly { id: string }[] = [],
): Promise<void> => {
  if (activeScene?.key === sceneKey) {
    const scene = activeScene;
    if (scene.checkedElements || !elements.length) {
      return scene.ready;
    }
    scene.checkedElements = true;
    // Collaboration may deliver elements after the empty scene is already
    // editable. Merge only newly claimed legacy threads into the live review.
    return trackSceneLoad(
      scene,
      scene.ready.then(async () => {
        const { claimed } = await loadCommentThreads(sceneKey, false, elements);
        if (activeScene === scene && claimed.length) {
          appJotaiStore.set(
            commentThreadsAtom,
            (current) => mergeImportedThreads(current, claimed).threads,
          );
        }
      }),
    );
  }
  if (!activeScene) {
    appJotaiStore.set(
      commentAuthorAtom,
      loadCommentAuthor(getCommentAuthorStorage(ownerDocument)),
    );
  }
  const scene: CommentsScene = {
    key: sceneKey,
    ready: Promise.resolve(),
    pending:
      incomingReview?.canvasId === sceneKey ? incomingReview.threads : null,
    checkedElements: elements.length > 0,
  };
  activeScene = scene;
  incomingReview = null;
  appJotaiStore.set(commentsSceneKeyAtom, sceneKey);
  appJotaiStore.set(commentsHydratedAtom, false);
  appJotaiStore.set(commentThreadsAtom, scene.pending ?? []);
  appJotaiStore.set(includeCommentsInFileAtom, false);
  appJotaiStore.set(activeCommentIdAtom, null);
  appJotaiStore.set(isPlacingCommentAtom, false);
  appJotaiStore.set(pendingDraftAnchorAtom, null);
  appJotaiStore.set(commentsFilterAtom, "all");

  const hydrate = async () => {
    const { threads: stored } = await loadCommentThreads(
      sceneKey,
      migrateLegacy,
      elements,
    );
    const threads = scene.pending
      ? mergeImportedThreads(stored, scene.pending).threads
      : stored;
    if (scene === activeScene) {
      appJotaiStore.set(commentThreadsAtom, threads);
      appJotaiStore.set(commentsHydratedAtom, true);
    }
    if (scene.pending) {
      await saveCommentThreads(sceneKey, stored, threads);
      scene.pending = null;
    }
  };
  // Returning to a just-opened drawing must also see edits posted while that
  // drawing's first read was pending.
  const previous = loading.get(sceneKey);
  return trackSceneLoad(scene, previous ? previous.then(hydrate) : hydrate());
};

const commitThreads = (threads: CommentThread[]) => {
  const scene = activeScene;
  if (!scene) {
    return;
  }
  const previous = appJotaiStore.get(commentThreadsAtom);
  appJotaiStore.set(commentThreadsAtom, threads);
  if (appJotaiStore.get(commentsHydratedAtom)) {
    void saveCommentThreads(scene.key, previous, threads);
  } else {
    scene.pending = threads;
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
  if (!activeScene || !content.trim()) {
    return null;
  }
  const threads = appJotaiStore.get(commentThreadsAtom);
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
  const threads = appJotaiStore.get(commentThreadsAtom);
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
  const threads = appJotaiStore.get(commentThreadsAtom);
  const next = threads.filter((thread) => thread.id !== threadId);
  if (next.length !== threads.length) {
    commitThreads(next);
    if (appJotaiStore.get(activeCommentIdAtom) === threadId) {
      appJotaiStore.set(activeCommentIdAtom, null);
    }
  }
};

export const commentSceneFileData = {
  getForSave(canvasId: string | null) {
    if (
      !canvasId ||
      canvasId !== activeScene?.key ||
      !appJotaiStore.get(includeCommentsInFileAtom)
    ) {
      return;
    }
    const threads = appJotaiStore.get(commentThreadsAtom);
    if (threads.length) {
      return { excalidrawComments: { version: 1, threads } };
    }
  },
  onOpen(canvasId: string, customData: unknown) {
    const threads = getEmbeddedCommentThreads(customData);
    if (!threads.length) {
      return;
    }
    if (activeScene?.key === canvasId) {
      mergeCommentThreads(threads);
    } else {
      incomingReview = { canvasId, threads };
    }
  },
};

const mergeCommentThreads = (incoming: CommentThread[]) => {
  const { threads, addedCount, updatedCount } = mergeImportedThreads(
    appJotaiStore.get(commentThreadsAtom),
    incoming,
  );
  if (addedCount || updatedCount) {
    commitThreads(threads);
  }
  return { ok: true as const, addedCount, updatedCount };
};

export const importCommentThreads = (
  rawJson: string,
  targetScene: string | null,
  confirmDifferentScene?: () => boolean,
) => {
  if (!targetScene || targetScene !== activeScene?.key) {
    return {
      ok: false as const,
      error: t("comments.canvasChanged"),
    };
  }
  const parsed = parseCommentsBundle(rawJson);
  if (!parsed.ok) {
    return parsed;
  }
  if (
    parsed.sceneKey &&
    parsed.sceneKey !== targetScene &&
    !confirmDifferentScene?.()
  ) {
    return { ok: false as const, error: t("comments.importCancelled") };
  }
  return mergeCommentThreads(parsed.threads);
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
