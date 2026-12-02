import { DEFAULT_SIDEBAR } from "@excalidraw/common";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, atom } from "../app-jotai";
import {
  activeCommentIdAtom,
  commentsFilterAtom,
  isPlacingCommentAtom,
  pendingDraftAnchorAtom,
  showCommentPinsAtom,
} from "../comments/commentsState";
import { resolveThreadScenePosition } from "../comments/commentUtils";
import { exitPresentation } from "../presentation/presentationState";
import { getCanvasFrames } from "../presentation/slideUtils";

import type { CommentThread } from "../comments/types";

export { REVIEW_UNASSIGNED_FRAME_ID } from "./frameReview";

// null means all pages; the exported sentinel selects only unassigned comments.
export const reviewFrameIdAtom = atom<string | null>(null);

export const resetReviewState = (): void => {
  appJotaiStore.set(reviewFrameIdAtom, null);
};

export const reviewFrame = (
  api: ExcalidrawImperativeAPI,
  frameId: string,
  ownerDocument?: Document,
): boolean => {
  const frame = getCanvasFrames(api.getSceneElements()).find(
    (element) => element.id === frameId,
  );
  if (!frame) {
    return false;
  }
  exitPresentation(api, ownerDocument);
  appJotaiStore.set(reviewFrameIdAtom, frameId);
  appJotaiStore.set(commentsFilterAtom, "all");
  appJotaiStore.set(activeCommentIdAtom, null);
  appJotaiStore.set(isPlacingCommentAtom, false);
  appJotaiStore.set(pendingDraftAnchorAtom, null);
  appJotaiStore.set(showCommentPinsAtom, true);
  api.toggleSidebar({
    name: DEFAULT_SIDEBAR.name,
    tab: "comments",
    force: true,
  });
  api.setViewport({ target: frame, fit: "scale-down", animation: false });
  return true;
};

export const focusReviewThread = (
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
    animation: false,
  });
  appJotaiStore.set(activeCommentIdAtom, thread.id);
  appJotaiStore.set(showCommentPinsAtom, true);
};
