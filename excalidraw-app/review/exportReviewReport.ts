import { t } from "@excalidraw/excalidraw/i18n";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import { appJotaiStore } from "../app-jotai";
import {
  presentationConfigAtom,
  renderSlideSvg,
} from "../presentation/presentationState";
import {
  getCanvasFrames,
  syncPresentationConfig,
} from "../presentation/slideUtils";

import { appendReviewPins, collectReviewPins } from "./reviewPins";
import { buildReviewReportHtml } from "./reviewReport";

import type { CommentThread } from "../comments/types";

export const exportReviewReport = async (
  api: ExcalidrawImperativeAPI,
  threads: readonly CommentThread[],
  ownerDocument: Document,
  options: {
    scope?: string | null;
    openOnly?: boolean;
    includePreviews?: boolean;
  } = {},
): Promise<void> => {
  const { scope = null, openOnly = false, includePreviews = true } = options;
  const win = ownerDocument.defaultView;
  if (!win) {
    return;
  }
  try {
    // Snapshot the whole export before SVG rendering yields to editor changes.
    const snapshot: {
      elements: NonDeletedExcalidrawElement[];
      files: BinaryFiles;
      threads: CommentThread[];
    } = JSON.parse(
      JSON.stringify({
        elements: api.getSceneElements(),
        files: api.getFiles(),
        threads: openOnly
          ? threads.filter((thread) => !thread.resolved)
          : threads,
      }),
    );
    const { viewBackgroundColor, name } = api.getAppState();
    const generatedAt = Date.now();
    // Match the slide sidebar: frames not yet in the saved order (new ones,
    // or before the config has loaded) follow in reading order.
    const { slideOrder: frameOrder } = syncPresentationConfig(
      appJotaiStore.get(presentationConfigAtom),
      snapshot.elements,
    );
    const frameSvgs = new Map<string, string>();
    if (includePreviews) {
      const pins = collectReviewPins(snapshot.threads, snapshot.elements);
      for (const frame of getCanvasFrames(snapshot.elements)) {
        if (scope !== null && frame.id !== scope) {
          continue;
        }
        frameSvgs.set(
          frame.id,
          await renderSlideSvg(
            frame,
            snapshot.elements,
            snapshot.files,
            viewBackgroundColor,
            ownerDocument,
            (svg) => appendReviewPins(svg, frame, pins.get(frame.id) ?? []),
          ),
        );
      }
    }
    const html = buildReviewReportHtml({
      elements: snapshot.elements,
      threads: snapshot.threads,
      frameSvgs,
      title: name?.trim() || t("frameReview.reportTitle"),
      generatedAt,
      scope,
      frameOrder,
    });
    const blob = new win.Blob([html], { type: "text/html;charset=utf-8" });
    const url = win.URL.createObjectURL(blob);
    const link = ownerDocument.createElement("a");
    link.href = url;
    link.download = "excalidraw-review.html";
    ownerDocument.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      win.setTimeout(() => win.URL.revokeObjectURL(url), 60_000);
    }
    api.setToast({ message: t("frameReview.exported") });
  } catch (error) {
    console.warn("Could not export the review report", error);
    api.setToast({ message: t("frameReview.exportFailed") });
  }
};
