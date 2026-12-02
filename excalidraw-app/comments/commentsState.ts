import { nanoid } from "nanoid";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, atom } from "../app-jotai";
import {
  getActiveDocumentId,
  persistenceErrorAtom,
} from "../projects/documentContext";

import {
  addReplyToThread,
  createCommentThread,
  getElementCommentAnchor,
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
export const commentsHydratedAtom = atom(false);
export const commentsFilterAtom = atom<CommentsFilter>("all");
export const activeCommentIdAtom = atom<string | null>(null);
export const isPlacingCommentAtom = atom(false);
export const showCommentPinsAtom = atom(true);
export const commentAuthorAtom = atom("Reviewer");
export const commentDraftTextAtom = atom("");

const draftAnchorAtom = atom<PendingDraftAnchor | null>(null);
export const pendingDraftAnchorAtom = atom(
  (get) => get(draftAnchorAtom),
  (_get, set, anchor: PendingDraftAnchor | null) => {
    set(draftAnchorAtom, anchor);
    set(commentDraftTextAtom, "");
  },
);

let stateDocumentId = getActiveDocumentId();
let generation = 0;
let hydration: Promise<void> | undefined;
let saveQueue: Promise<void> = Promise.resolve();
const saveError =
  "Could not save comments. Your changes are still in this session.";

const clearCommentInteraction = () => {
  appJotaiStore.set(pendingDraftAnchorAtom, null);
  appJotaiStore.set(activeCommentIdAtom, null);
  appJotaiStore.set(isPlacingCommentAtom, false);
  appJotaiStore.set(showCommentPinsAtom, true);
  appJotaiStore.set(commentsFilterAtom, "all");
};

const ensureCurrentDocument = () => {
  const documentId = getActiveDocumentId();
  if (stateDocumentId !== documentId) {
    stateDocumentId = documentId;
    generation++;
    hydration = undefined;
    appJotaiStore.set(commentThreadsAtom, []);
    appJotaiStore.set(commentsHydratedAtom, false);
    clearCommentInteraction();
  }
  return documentId;
};

const currentThreads = () => {
  ensureCurrentDocument();
  return appJotaiStore.get(commentThreadsAtom);
};

const queueSave = (threads: readonly CommentThread[], documentId: string) => {
  // Serialize snapshots so a slower old write cannot overwrite a newer edit.
  const write = saveQueue
    .catch(() => {})
    .then(async () => {
      try {
        await saveCommentThreads(threads, documentId);
        if (appJotaiStore.get(persistenceErrorAtom) === saveError) {
          appJotaiStore.set(persistenceErrorAtom, null);
        }
      } catch (error) {
        appJotaiStore.set(persistenceErrorAtom, saveError);
        throw error;
      }
    });
  saveQueue = write;
  // UI mutations do not await writes; flushComments still receives rejection.
  void write.catch(() => {});
  return write;
};

export const replaceCommentsForDocument = (threads: CommentThread[]): void => {
  stateDocumentId = getActiveDocumentId();
  generation++;
  hydration = undefined;
  appJotaiStore.set(commentThreadsAtom, [...threads]);
  appJotaiStore.set(commentsHydratedAtom, true);
  clearCommentInteraction();
};

export const hydrateComments = (ownerDocument?: Document): Promise<void> => {
  const documentId = ensureCurrentDocument();
  if (appJotaiStore.get(commentsHydratedAtom)) {
    return Promise.resolve();
  }
  if (!hydration) {
    const startedGeneration = generation;
    appJotaiStore.set(
      commentAuthorAtom,
      loadCommentAuthor(getCommentAuthorStorage(ownerDocument)),
    );
    hydration = loadCommentThreads(documentId).then((stored) => {
      if (
        startedGeneration !== generation ||
        documentId !== getActiveDocumentId()
      ) {
        return;
      }
      // A pin can be posted or a bundle imported while IndexedDB is opening.
      const pending = appJotaiStore.get(commentThreadsAtom);
      const threads = pending.length
        ? mergeImportedThreads(stored, pending).threads
        : stored;
      appJotaiStore.set(commentThreadsAtom, threads);
      appJotaiStore.set(commentsHydratedAtom, true);
      if (pending.length) {
        return queueSave(threads, documentId).catch(() => {});
      }
    });
  }
  return hydration;
};

export const flushComments = async (): Promise<void> => {
  const documentId = ensureCurrentDocument();
  const startedGeneration = generation;
  await hydrateComments();
  if (
    startedGeneration !== generation ||
    documentId !== getActiveDocumentId()
  ) {
    return;
  }
  await queueSave(appJotaiStore.get(commentThreadsAtom), documentId);
};

const commitThreads = (threads: CommentThread[]) => {
  const documentId = ensureCurrentDocument();
  appJotaiStore.set(commentThreadsAtom, threads);
  if (appJotaiStore.get(commentsHydratedAtom)) {
    void queueSave(threads, documentId);
  } else {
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
      author: appJotaiStore.get(commentAuthorAtom).trim() || "Reviewer",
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
        author: appJotaiStore.get(commentAuthorAtom).trim() || "Reviewer",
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

export const importCommentThreads = (rawJson: string) => {
  const parsed = parseCommentsBundle(rawJson);
  if (!parsed.ok) {
    return parsed;
  }
  const { threads, addedCount, updatedCount } = mergeImportedThreads(
    currentThreads(),
    parsed.threads,
  );
  if (addedCount || updatedCount) {
    commitThreads(threads);
  }
  return { ok: true as const, addedCount, updatedCount };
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
