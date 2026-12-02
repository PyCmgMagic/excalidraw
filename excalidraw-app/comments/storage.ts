import { createStore, get, promisifyRequest, update } from "idb-keyval";

import { isCommentThread, mergeImportedThreads } from "./commentUtils";

import type { CommentThread } from "./types";

const LEGACY_THREADS_KEY = "comment-threads-v1";
const threadsKey = (sceneKey: string) => `comment-threads-v2:${sceneKey}`;
const AUTHOR_KEY = "excalidraw-comment-author";
let store: ReturnType<typeof createStore> | undefined;

const getStore = () =>
  (store ??= createStore("excalidraw-comments-db", "comments-store"));

const readThreads = (stored: unknown): CommentThread[] =>
  Array.isArray(stored) ? stored.filter(isCommentThread) : [];

export const loadCommentThreads = async (
  sceneKey: string,
  migrateCanvasPins: boolean,
  elements: readonly { id: string }[],
): Promise<{ threads: CommentThread[]; claimed: CommentThread[] }> => {
  const key = threadsKey(sceneKey);
  try {
    if (!migrateCanvasPins && !elements.length) {
      return {
        threads: readThreads(await get<unknown>(key, getStore())),
        claimed: [],
      };
    }
    // Claim matching legacy threads and remove them from the old pool in the
    // same transaction. Other drawings can claim their own threads later.
    return await getStore()("readwrite", async (db) => {
      const [current, legacy] = await Promise.all(
        [key, LEGACY_THREADS_KEY].map((id) =>
          promisifyRequest<unknown>(db.get(id)).then(readThreads),
        ),
      );
      if (!legacy.length) {
        return { threads: current, claimed: [] };
      }
      const ids = new Set(elements.map((el) => el.id));
      const claimed = legacy.filter((thread) =>
        thread.anchorType === "canvas"
          ? migrateCanvasPins
          : !!thread.elementId && ids.has(thread.elementId),
      );
      if (!claimed.length) {
        return { threads: current, claimed: [] };
      }
      const claimedIds = new Set(claimed.map((item) => item.id));
      const remaining = legacy.filter((item) => !claimedIds.has(item.id));
      const merged = mergeImportedThreads(current, claimed).threads;
      db.put(merged, key);
      if (remaining.length) {
        db.put(remaining, LEGACY_THREADS_KEY);
      } else {
        db.delete(LEGACY_THREADS_KEY);
      }
      await promisifyRequest(db.transaction);
      return { threads: merged, claimed };
    });
  } catch {
    store = undefined;
    return { threads: [], claimed: [] };
  }
};

export const saveCommentThreads = async (
  sceneKey: string,
  previous: readonly CommentThread[],
  threads: readonly CommentThread[],
): Promise<void> => {
  const previousById = new Map(previous.map((thread) => [thread.id, thread]));
  const changed = threads.filter(
    (thread) => previousById.get(thread.id) !== thread,
  );
  const retained = new Set(threads.map((thread) => thread.id));
  const removed = new Set(
    previous
      .filter((thread) => !retained.has(thread.id))
      .map((thread) => thread.id),
  );
  try {
    await update<unknown>(
      threadsKey(sceneKey),
      (stored) =>
        mergeImportedThreads(
          readThreads(stored).filter((thread) => !removed.has(thread.id)),
          changed,
        ).threads,
      getStore(),
    );
  } catch (error) {
    store = undefined;
    console.warn("Unable to save comments to IndexedDB", error);
  }
};

export const getCommentAuthorStorage = (ownerDocument?: Document) => {
  try {
    return ownerDocument
      ? ownerDocument.defaultView?.localStorage ?? null
      : globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const loadCommentAuthor = (
  storage: Storage | null = getCommentAuthorStorage(),
): string => {
  try {
    return storage?.getItem(AUTHOR_KEY)?.trim() || "Reviewer";
  } catch {
    return "Reviewer";
  }
};

export const saveCommentAuthor = (
  author: string,
  storage: Storage | null = getCommentAuthorStorage(),
): void => {
  try {
    storage?.setItem(AUTHOR_KEY, author.trim() || "Reviewer");
  } catch (error) {
    console.warn("Unable to save comment author", error);
  }
};
