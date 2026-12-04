import { isFrameLikeElement } from "@excalidraw/element";
import { t } from "@excalidraw/excalidraw/i18n";

import type { ExcalidrawElement } from "@excalidraw/element/types";

import { resolveThreadScenePosition } from "../comments/commentUtils";
import { getCanvasFrames } from "../presentation/slideUtils";

import type { CommentThread } from "../comments/types";

export const REVIEW_UNASSIGNED_FRAME_ID = "__review_unassigned__";

export type UnassignedReason =
  | "missing-element"
  | "missing-frame"
  | "outside-frames"
  | "overlapping-frames";

export type ThreadFrameAssignment =
  | { frameId: string; reason: null }
  | { frameId: null; reason: UnassignedReason };

export type FrameReviewStats = {
  total: number;
  open: number;
  resolved: number;
};

export const createFrameResolver = (elements: readonly ExcalidrawElement[]) => {
  const elementsById = new Map(
    elements.map((element) => [element.id, element]),
  );
  const frames = getCanvasFrames(elements);
  const frameIds = new Set(frames.map((frame) => frame.id));

  return (thread: CommentThread): ThreadFrameAssignment => {
    if (thread.anchorType === "element") {
      const target = thread.elementId && elementsById.get(thread.elementId);
      if (!target || target.isDeleted) {
        return { frameId: null, reason: "missing-element" };
      }
      if (isFrameLikeElement(target)) {
        return { frameId: target.id, reason: null };
      }
      // Explicit membership wins even when the anchor lies outside its frame.
      if (target.frameId) {
        return frameIds.has(target.frameId)
          ? { frameId: target.frameId, reason: null }
          : { frameId: null, reason: "missing-frame" };
      }
    }

    const { x, y } = resolveThreadScenePosition(thread, elementsById);
    const containing = frames.filter((frame) => {
      if (frame.width <= 0 || frame.height <= 0) {
        return false;
      }
      const dx = x - (frame.x + frame.width / 2);
      const dy = y - (frame.y + frame.height / 2);
      const cos = Math.cos(frame.angle);
      const sin = Math.sin(frame.angle);
      // Test in the frame's local coordinate system, including its border.
      return (
        Math.abs(dx * cos + dy * sin) <= frame.width / 2 &&
        Math.abs(-dx * sin + dy * cos) <= frame.height / 2
      );
    });
    if (containing.length === 1) {
      return { frameId: containing[0].id, reason: null };
    }
    return {
      frameId: null,
      reason: containing.length ? "overlapping-frames" : "outside-frames",
    };
  };
};

export const getThreadFrameAssignment = (
  thread: CommentThread,
  elements: readonly ExcalidrawElement[],
): ThreadFrameAssignment => createFrameResolver(elements)(thread);

export const getThreadFrameId = (
  thread: CommentThread,
  elements: readonly ExcalidrawElement[],
): string | null => getThreadFrameAssignment(thread, elements).frameId;

export const getUnassignedReasonLabel = (reason: UnassignedReason): string => {
  switch (reason) {
    case "missing-element":
      return t("frameReview.missingElement");
    case "missing-frame":
      return t("frameReview.missingFrame");
    case "overlapping-frames":
      return t("frameReview.overlappingFrames");
    case "outside-frames":
      return t("frameReview.outsideFrames");
  }
};

export const getFrameReviewStats = (
  threads: readonly CommentThread[],
  elements: readonly ExcalidrawElement[],
): Map<string | null, FrameReviewStats> => {
  const stats = new Map<string | null, FrameReviewStats>([
    [null, { total: 0, open: 0, resolved: 0 }],
    ...getCanvasFrames(elements).map((frame): [string, FrameReviewStats] => [
      frame.id,
      { total: 0, open: 0, resolved: 0 },
    ]),
  ]);
  const resolve = createFrameResolver(elements);
  for (const thread of threads) {
    const bucket = stats.get(resolve(thread).frameId)!;
    bucket.total++;
    bucket[thread.resolved ? "resolved" : "open"]++;
  }
  return stats;
};

export const filterThreadsByFrame = (
  threads: readonly CommentThread[],
  elements: readonly ExcalidrawElement[],
  frameId: string | null,
): readonly CommentThread[] => {
  if (frameId === null) {
    return threads;
  }
  const expected = frameId === REVIEW_UNASSIGNED_FRAME_ID ? null : frameId;
  const resolve = createFrameResolver(elements);
  return threads.filter((thread) => resolve(thread).frameId === expected);
};

export const getNextUnresolvedThread = (
  threads: readonly CommentThread[],
  activeId: string | null,
  direction: 1 | -1 = 1,
): CommentThread | null => {
  const ordered = [...threads].sort(
    (a, b) => a.number - b.number || a.id.localeCompare(b.id),
  );
  const activeIndex = ordered.findIndex((thread) => thread.id === activeId);
  const startIndex = activeIndex < 0 && direction < 0 ? 0 : activeIndex;
  for (let step = 1; step <= ordered.length; step++) {
    const candidate =
      ordered[
        (startIndex + direction * step + ordered.length) % ordered.length
      ];
    if (!candidate.resolved) {
      return candidate;
    }
  }
  return null;
};
