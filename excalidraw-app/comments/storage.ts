import { createStore, get, set } from "idb-keyval";

import {
  getActiveDocumentId,
  LEGACY_DOCUMENT_ID,
} from "../projects/documentContext";

import { isCommentThread } from "./commentUtils";

import type { CommentThread } from "./types";

const THREADS_KEY = "comment-threads-v1";
const AUTHOR_KEY = "excalidraw-comment-author";
let store: ReturnType<typeof createStore> | undefined;

const getStore = () =>
  (store ??= createStore("excalidraw-comments-db", "comments-store"));

const getThreadsKey = (documentId: string) =>
  documentId === LEGACY_DOCUMENT_ID
    ? THREADS_KEY
    : `${THREADS_KEY}:${encodeURIComponent(documentId)}`;

export const loadCommentThreads = async (
  documentId = getActiveDocumentId(),
  { strict = false }: { strict?: boolean } = {},
): Promise<CommentThread[]> => {
  try {
    const stored = await get<unknown>(getThreadsKey(documentId), getStore());
    return Array.isArray(stored) ? stored.filter(isCommentThread) : [];
  } catch (error) {
    store = undefined;
    if (strict) {
      throw error;
    }
    return [];
  }
};

export const saveCommentThreads = async (
  threads: readonly CommentThread[],
  documentId = getActiveDocumentId(),
): Promise<void> => {
  try {
    await set(getThreadsKey(documentId), threads, getStore());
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
