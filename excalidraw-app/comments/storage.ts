import { createStore, get, promisifyRequest, set, update } from "idb-keyval";

import {
  getActiveDocumentId,
  LEGACY_DOCUMENT_ID,
} from "../projects/documentContext";

import { isCommentThread, mergeImportedThreads } from "./commentUtils";

import type { CommentThread } from "./types";

const LEGACY_THREADS_KEY = "comment-threads-v1";
const LEGACY_CLAIMS_KEY = "comment-legacy-claims-v1";
const AUTHOR_KEY = "excalidraw-comment-author";
let store: ReturnType<typeof createStore> | undefined;
const getStore = () =>
  (store ??= createStore("excalidraw-comments-db", "comments-store"));
const threadsKey = (documentId: string) =>
  documentId === LEGACY_DOCUMENT_ID
    ? LEGACY_THREADS_KEY
    : `comment-threads-v2:${documentId}`;
const previousThreadsKey = (documentId: string) =>
  `${LEGACY_THREADS_KEY}:${encodeURIComponent(documentId)}`;
const readThreads = (stored: unknown): CommentThread[] =>
  Array.isArray(stored) ? stored.filter(isCommentThread) : [];

export const loadCommentThreads = async (
  documentId = getActiveDocumentId(),
  { strict = false }: { strict?: boolean } = {},
): Promise<CommentThread[]> => {
  try {
    const stored = await get<unknown>(threadsKey(documentId), getStore());
    if (stored !== undefined || documentId === LEGACY_DOCUMENT_ID) {
      return readThreads(stored);
    }
    // Keep projects saved before canvasId support readable without deleting data.
    return readThreads(
      await get<unknown>(previousThreadsKey(documentId), getStore()),
    );
  } catch (error) {
    store = undefined;
    if (strict) {
      throw error;
    }
    return [];
  }
};

export const loadCommentScene = async (
  documentId: string,
  migrateCanvasPins = false,
  elements: readonly { id: string }[] = [],
  { strict = false }: { strict?: boolean } = {},
): Promise<{ threads: CommentThread[]; claimed: CommentThread[] }> => {
  if (
    documentId === LEGACY_DOCUMENT_ID ||
    (!migrateCanvasPins && !elements.length)
  ) {
    return {
      threads: await loadCommentThreads(documentId, { strict }),
      claimed: [],
    };
  }
  try {
    return await getStore()("readwrite", async (db) => {
      const [current, previous, legacy, storedClaims] = await Promise.all(
        [
          threadsKey(documentId),
          previousThreadsKey(documentId),
          LEGACY_THREADS_KEY,
          LEGACY_CLAIMS_KEY,
        ].map((key) => promisifyRequest<unknown>(db.get(key))),
      );
      const threads = readThreads(current === undefined ? previous : current);
      const claims = new Map<string, string>(
        Array.isArray(storedClaims)
          ? storedClaims.filter(
              (entry): entry is [string, string] =>
                Array.isArray(entry) &&
                entry.length === 2 &&
                entry.every((part) => typeof part === "string"),
            )
          : [],
      );
      const ids = new Set(elements.map((element) => element.id));
      const claimed = readThreads(legacy).filter(
        (thread) =>
          !claims.has(thread.id) &&
          (thread.anchorType === "canvas"
            ? migrateCanvasPins
            : !!thread.elementId && ids.has(thread.elementId)),
      );
      if (!claimed.length) {
        return { threads, claimed };
      }
      const merged = mergeImportedThreads(threads, claimed).threads;
      for (const thread of claimed) {
        claims.set(thread.id, documentId);
      }
      // Record ownership atomically while retaining the untouched legacy pool.
      db.put(merged, threadsKey(documentId));
      db.put([...claims], LEGACY_CLAIMS_KEY);
      await promisifyRequest(db.transaction);
      return { threads: merged, claimed };
    });
  } catch (error) {
    store = undefined;
    if (strict) {
      throw error;
    }
    return { threads: [], claimed: [] };
  }
};

export const saveCommentThreads = async (
  threads: readonly CommentThread[],
  documentId = getActiveDocumentId(),
  previous?: readonly CommentThread[],
): Promise<void> => {
  try {
    if (!previous) {
      await set(threadsKey(documentId), threads, getStore());
      return;
    }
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
    await update<unknown>(
      threadsKey(documentId),
      (stored) =>
        mergeImportedThreads(
          readThreads(stored === undefined ? previous : stored).filter(
            (thread) => !removed.has(thread.id),
          ),
          changed,
        ).threads,
      getStore(),
    );
  } catch (error) {
    store = undefined;
    throw error;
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
    return storage?.getItem(AUTHOR_KEY)?.trim() || "";
  } catch {
    return "";
  }
};
export const saveCommentAuthor = (
  author: string,
  storage: Storage | null = getCommentAuthorStorage(),
): void => {
  try {
    storage?.setItem(AUTHOR_KEY, author.trim());
  } catch (error) {
    console.warn("Unable to save comment author", error);
  }
};
