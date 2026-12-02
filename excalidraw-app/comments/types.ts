import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

export type CommentAnchorType = "element" | "canvas";
export type CommentsFilter = "all" | "open" | "resolved" | "selected";

export type CommentReply = {
  id: string;
  author: string;
  content: string;
  createdAt: number;
};

export type PendingDraftAnchor = {
  anchorType: CommentAnchorType;
  elementId?: string;
  anchorOffset?: { rx: number; ry: number };
  sceneX: number;
  sceneY: number;
};

export type CommentThread = PendingDraftAnchor & {
  id: string;
  number: number;
  resolved: boolean;
  replies: CommentReply[];
  createdAt: number;
  updatedAt: number;
};

export type ResolvedCommentPosition = {
  x: number;
  y: number;
  orphaned: boolean;
  targetElement: NonDeletedExcalidrawElement | null;
};

export type CommentsExportBundle = {
  type: "excalidraw-comments";
  version: 1;
  sceneKey?: string;
  exportedAt: number;
  threads: CommentThread[];
};
