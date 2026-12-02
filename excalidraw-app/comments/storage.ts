import { createStore, get, set } from "idb-keyval";

import { isCommentThread } from "./commentUtils";

import type { CommentThread } from "./types";

const THREADS_KEY = "comment-threads-v1";
const AUTHOR_KEY = "excalidraw-comment-author";
let store: ReturnType<typeof createStore> | undefined;

const getStore = () =>
  (store ??= createStore("excalidraw-comments-db", "comments-store"));

export const loadCommentThreads = async (): Promise<CommentThread[]> => {
  try {
    const stored = await get<unknown>(THREADS_KEY, getStore());
    return Array.isArray(stored) ? stored.filter(isCommentThread) : [];
  } catch {
    return [];
  }
};

export const saveCommentThreads = async (
  threads: readonly CommentThread[],
): Promise<void> => {
  try {
    await set(THREADS_KEY, threads, getStore());
  } catch (error) {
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
