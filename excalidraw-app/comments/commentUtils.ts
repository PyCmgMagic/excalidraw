import { t } from "@excalidraw/excalidraw/i18n";
import { isNonDeletedElement } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type {
  CommentReply,
  CommentsExportBundle,
  CommentsFilter,
  CommentThread,
  PendingDraftAnchor,
  ResolvedCommentPosition,
} from "./types";

export const getNextCommentNumber = (threads: readonly CommentThread[]) =>
  threads.reduce((max, thread) => Math.max(max, thread.number), 0) + 1;

export const resolveThreadScenePosition = (
  thread: CommentThread,
  elementsMap: ReadonlyMap<string, ExcalidrawElement>,
): ResolvedCommentPosition => {
  if (thread.anchorType === "element" && thread.elementId) {
    const element = elementsMap.get(thread.elementId);
    if (element && isNonDeletedElement(element)) {
      return {
        x: element.x + element.width * (thread.anchorOffset?.rx ?? 1),
        y: element.y + element.height * (thread.anchorOffset?.ry ?? 0),
        orphaned: false,
        targetElement: element,
      };
    }
  }
  return {
    x: thread.sceneX,
    y: thread.sceneY,
    orphaned: thread.anchorType === "element",
    targetElement: null,
  };
};

type NewThreadOptions = {
  id: string;
  replyId: string;
  number: number;
  author: string;
  content: string;
  now?: number;
};

export const createCommentThread = (
  { id, replyId, number, author, content, now = Date.now() }: NewThreadOptions,
  anchor: PendingDraftAnchor,
): CommentThread => ({
  ...anchor,
  id,
  number,
  resolved: false,
  replies: [{ id: replyId, author, content, createdAt: now }],
  createdAt: now,
  updatedAt: now,
});

export const getElementCommentAnchor = (
  element: NonDeletedExcalidrawElement,
): PendingDraftAnchor => ({
  anchorType: "element",
  elementId: element.id,
  anchorOffset: { rx: 1, ry: 0 },
  sceneX: element.x + element.width,
  sceneY: element.y,
});

export const createElementCommentThread = ({
  element,
  ...options
}: NewThreadOptions & { element: NonDeletedExcalidrawElement }) =>
  createCommentThread(options, getElementCommentAnchor(element));

export const createCanvasCommentThread = ({
  sceneX,
  sceneY,
  ...options
}: NewThreadOptions & { sceneX: number; sceneY: number }) =>
  createCommentThread(options, { anchorType: "canvas", sceneX, sceneY });

export const addReplyToThread = (
  thread: CommentThread,
  reply: CommentReply,
): CommentThread => ({
  ...thread,
  replies: [...thread.replies, reply],
  updatedAt: Math.max(thread.updatedAt, reply.createdAt),
});

export const toggleThreadResolved = (
  thread: CommentThread,
  now = Date.now(),
): CommentThread => ({
  ...thread,
  resolved: !thread.resolved,
  updatedAt: Math.max(thread.updatedAt + 1, now),
});

export const filterCommentThreads = (
  threads: readonly CommentThread[],
  filter: CommentsFilter,
  selectedElementIds: Readonly<Record<string, boolean>>,
) =>
  threads
    .filter((thread) => {
      switch (filter) {
        case "open":
          return !thread.resolved;
        case "resolved":
          return thread.resolved;
        case "selected":
          return (
            thread.anchorType === "element" &&
            !!thread.elementId &&
            selectedElementIds[thread.elementId] === true
          );
        default:
          return true;
      }
    })
    .sort(
      (a, b) => Number(a.resolved) - Number(b.resolved) || a.number - b.number,
    );

export const getCommentStats = (threads: readonly CommentThread[]) => {
  const resolved = threads.reduce((sum, t) => sum + Number(t.resolved), 0);
  return { total: threads.length, open: threads.length - resolved, resolved };
};

export const serializeCommentsBundle = (
  threads: readonly CommentThread[],
  now = Date.now(),
  sceneKey?: string,
) => {
  const bundle: CommentsExportBundle = {
    type: "excalidraw-comments",
    version: 1,
    sceneKey,
    exportedAt: now,
    threads: [...threads],
  };
  return JSON.stringify(bundle, null, 2);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hasText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isTimestamp = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(new Date(value).getTime());

const isReply = (value: unknown): value is CommentReply =>
  isRecord(value) &&
  hasText(value.id) &&
  hasText(value.author) &&
  hasText(value.content) &&
  isTimestamp(value.createdAt);

export const isCommentThread = (value: unknown): value is CommentThread =>
  isRecord(value) &&
  hasText(value.id) &&
  typeof value.number === "number" &&
  Number.isSafeInteger(value.number) &&
  value.number > 0 &&
  (value.anchorType === "element" || value.anchorType === "canvas") &&
  (value.elementId === undefined || hasText(value.elementId)) &&
  (value.anchorOffset === undefined ||
    (isRecord(value.anchorOffset) &&
      Number.isFinite(value.anchorOffset.rx) &&
      Number.isFinite(value.anchorOffset.ry))) &&
  Number.isFinite(value.sceneX) &&
  Number.isFinite(value.sceneY) &&
  isTimestamp(value.createdAt) &&
  isTimestamp(value.updatedAt) &&
  typeof value.resolved === "boolean" &&
  Array.isArray(value.replies) &&
  value.replies.length > 0 &&
  value.replies.every(isReply) &&
  new Set(value.replies.map((reply) => reply.id)).size === value.replies.length;

export const getEmbeddedCommentThreads = (
  customData: unknown,
): CommentThread[] => {
  if (!isRecord(customData)) {
    return [];
  }
  const review = customData.excalidrawComments;
  return isRecord(review) &&
    review.version === 1 &&
    Array.isArray(review.threads) &&
    review.threads.every(isCommentThread)
    ? review.threads
    : [];
};

export const parseCommentsBundle = (
  rawJson: string,
):
  | { ok: true; threads: CommentThread[]; sceneKey?: string }
  | { ok: false; error: string } => {
  try {
    const bundle: unknown = JSON.parse(rawJson);
    if (!isRecord(bundle) || bundle.type !== "excalidraw-comments") {
      return { ok: false, error: t("comments.invalidFile") };
    }
    if (bundle.version !== 1) {
      return { ok: false, error: t("comments.unsupportedVersion") };
    }
    if (
      !isTimestamp(bundle.exportedAt) ||
      (bundle.sceneKey !== undefined && !hasText(bundle.sceneKey)) ||
      !Array.isArray(bundle.threads) ||
      !bundle.threads.every(isCommentThread)
    ) {
      return { ok: false, error: t("comments.invalidData") };
    }
    return {
      ok: true,
      threads: bundle.threads,
      ...(hasText(bundle.sceneKey) && { sceneKey: bundle.sceneKey }),
    };
  } catch {
    return { ok: false, error: t("comments.invalidJson") };
  }
};

const mergeThread = (current: CommentThread, incoming: CommentThread) => {
  const incomingIsNewer = incoming.updatedAt > current.updatedAt;
  const [winner, other] = incomingIsNewer
    ? [incoming, current]
    : [current, incoming];
  const replyIds = new Set(winner.replies.map((reply) => reply.id));
  const missingReplies = other.replies.filter(
    (reply) => !replyIds.has(reply.id),
  );
  if (!incomingIsNewer && !missingReplies.length) {
    return current;
  }
  const replies = missingReplies.length
    ? [...winner.replies, ...missingReplies].sort(
        (a, b) => a.createdAt - b.createdAt,
      )
    : winner.replies;
  return { ...winner, number: current.number, replies };
};

export const mergeImportedThreads = (
  existing: readonly CommentThread[],
  imported: readonly CommentThread[],
) => {
  const byId = new Map(existing.map((thread) => [thread.id, thread]));
  const usedNumbers = new Set(existing.map((thread) => thread.number));
  const requestedNumbers = new Set(imported.map((thread) => thread.number));
  let nextNumber = getNextCommentNumber(existing);
  for (const incoming of imported) {
    const current = byId.get(incoming.id);
    if (current) {
      byId.set(current.id, mergeThread(current, incoming));
      continue;
    }
    let number = incoming.number;
    if (usedNumbers.has(number)) {
      if (!Number.isSafeInteger(nextNumber)) {
        nextNumber = 1;
      }
      while (usedNumbers.has(nextNumber) || requestedNumbers.has(nextNumber)) {
        nextNumber =
          nextNumber === Number.MAX_SAFE_INTEGER ? 1 : nextNumber + 1;
      }
      number = nextNumber++;
    }
    usedNumbers.add(number);
    byId.set(incoming.id, { ...incoming, number });
  }
  return {
    threads: [...byId.values()],
    addedCount: byId.size - existing.length,
    updatedCount: existing.filter((thread) => byId.get(thread.id) !== thread)
      .length,
  };
};

export const formatCommentTimestamp = (timestamp: number) => {
  const date = new Date(timestamp);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
};

export const searchCommentThreads = (
  threads: readonly CommentThread[],
  query: string,
): readonly CommentThread[] => {
  const normalized = query.trim().normalize("NFKC").toLowerCase();
  if (!normalized) {
    return threads;
  }
  return threads.filter(
    (thread) =>
      normalized === `#${thread.number}` ||
      thread.replies.some((reply) =>
        [reply.author, reply.content].some((text) =>
          text.normalize("NFKC").toLowerCase().includes(normalized),
        ),
      ),
  );
};
