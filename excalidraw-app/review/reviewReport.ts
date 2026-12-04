import { getLanguage, t } from "@excalidraw/excalidraw/i18n";

import type { ExcalidrawElement } from "@excalidraw/element/types";

import { getCanvasFrames } from "../presentation/slideUtils";

import {
  createFrameResolver,
  REVIEW_UNASSIGNED_FRAME_ID,
  getUnassignedReasonLabel,
} from "./frameReview";

import type { UnassignedReason } from "./frameReview";
import type { CommentThread } from "../comments/types";

export const escapeReviewHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });

type ReportThread = { thread: CommentThread; reason: UnassignedReason | null };

const formatTime = (timestamp: number) => {
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime())
    ? date.toISOString()
    : t("frameReview.unknownTime");
};

const renderThreads = (items: readonly ReportThread[]): string => {
  if (!items.length) {
    return `<p class="empty">${escapeReviewHtml(t("comments.empty.all"))}</p>`;
  }
  return `<ol class="threads">${[...items]
    .sort((a, b) => a.thread.number - b.thread.number)
    .map(({ thread, reason }) => {
      const status = t(
        thread.resolved ? "comments.filter.resolved" : "comments.filter.open",
      );
      return `<li><article aria-label="${escapeReviewHtml(
        t("comments.numbered", { number: thread.number }),
      )}">
        <h3>#${thread.number} <span class="status">${escapeReviewHtml(
        status,
      )}</span></h3>
        ${
          reason
            ? `<p class="reason">${escapeReviewHtml(
                getUnassignedReasonLabel(reason),
              )}</p>`
            : ""
        }
        <ol class="replies">${thread.replies
          .map(
            (reply) =>
              `<li><header><strong>${escapeReviewHtml(
                reply.author,
              )}</strong> <time>${escapeReviewHtml(
                formatTime(reply.createdAt),
              )}</time></header><p>${escapeReviewHtml(reply.content)}</p></li>`,
          )
          .join("")}</ol>
      </article></li>`;
    })
    .join("")}</ol>`;
};

const renderCounts = (items: readonly ReportThread[]): string => {
  const open = items.filter(({ thread }) => !thread.resolved).length;
  return escapeReviewHtml(
    t("frameReview.counts", { open, resolved: items.length - open }),
  );
};

export const buildReviewReportHtml = ({
  elements,
  threads,
  frameSvgs,
  title = t("frameReview.reportTitle"),
  generatedAt = Date.now(),
  scope = null,
  frameOrder,
}: {
  elements: readonly ExcalidrawElement[];
  threads: readonly CommentThread[];
  frameSvgs: ReadonlyMap<string, string>;
  title?: string;
  generatedAt?: number;
  scope?: string | null;
  frameOrder?: readonly string[];
}): string => {
  const frames = getCanvasFrames(elements);
  if (frameOrder) {
    const positions = new Map(frameOrder.map((id, index) => [id, index]));
    frames.sort(
      (left, right) =>
        (positions.get(left.id) ?? Infinity) -
        (positions.get(right.id) ?? Infinity),
    );
  }
  const showUnassigned = scope === null || scope === REVIEW_UNASSIGNED_FRAME_ID;
  const grouped = new Map<string | null, ReportThread[]>();
  const resolveFrame = createFrameResolver(elements);
  for (const thread of threads) {
    const { frameId, reason } = resolveFrame(thread);
    if (
      scope !== null &&
      frameId !== scope &&
      !(showUnassigned && frameId === null)
    ) {
      continue;
    }
    const items = grouped.get(frameId) ?? [];
    items.push({ thread, reason });
    grouped.set(frameId, items);
  }
  const pages = frames.flatMap((frame, index) =>
    scope === null || scope === frame.id
      ? [
          {
            frame,
            anchor: `page-${index + 1}`,
            heading: escapeReviewHtml(
              frame.name?.trim() ||
                t("frameReview.frame", { number: index + 1 }),
            ),
          },
        ]
      : [],
  );
  const sections = pages
    .map(({ frame, anchor, heading }) => {
      const items = grouped.get(frame.id) ?? [];
      const svg = frameSvgs.get(frame.id);
      // An SVG stays an image, never active markup in the report document.
      const image = svg
        ? `<img class="frame" src="${escapeReviewHtml(
            `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
          )}" alt="${heading}" />`
        : "";
      return `<section id="${anchor}"><h2>${heading}</h2>
        <p class="counts">${renderCounts(items)}</p>${image}${renderThreads(
        items,
      )}</section>`;
    })
    .join("");
  const unassigned = grouped.get(null) ?? [];
  const hideEmptyUnassignedOnPrint = !unassigned.length && pages.length > 0;
  const links = pages
    .map(
      ({ anchor, heading }) => `<li><a href="#${anchor}">${heading}</a></li>`,
    )
    .join("");
  const unassignedTitle = escapeReviewHtml(t("frameReview.unassigned"));
  const total = [...grouped.values()].reduce(
    (count, items) => count + items.length,
    0,
  );
  return `<!doctype html>
<html lang="${escapeReviewHtml(getLanguage().code)}" dir="${
    getLanguage().rtl ? "rtl" : "ltr"
  }"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" />
<title>${escapeReviewHtml(title)}</title>
<style>
  :root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #202124; background: #fff; }
  main { max-width: 64rem; margin: auto; padding: clamp(1rem, 4vw, 3rem); }
  h1, h2, h3 { line-height: 1.25; overflow-wrap: anywhere; }
  h1 { margin-top: 0; font-size: 1.75rem; }
  h2 { font-size: 1.25rem; }
  h3 { font-size: 1rem; }
  section { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #bbb; }
  nav a { color: inherit; }
  section:target { border-top-width: 3px; }
  .frame { display: block; max-width: 100%; max-height: 32rem; margin: 1rem auto; }
  .counts, time, .reason, .empty { color: #60646c; }
  .status { margin-inline-start: .5rem; font-weight: 400; }
  .threads, .replies { list-style: none; padding: 0; }
  .threads > li { padding-block: .75rem; border-top: 1px solid #ddd; }
  .replies > li { margin-top: .75rem; }
  .replies header { display: flex; flex-wrap: wrap; gap: .25rem 1rem; }
  .replies p { margin: .25rem 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  @media (prefers-color-scheme: dark) {
    body { color: #e9ecef; background: #202124; }
    .counts, time, .reason, .empty { color: #b8bdc5; }
    section, .threads > li { border-color: #60646c; }
  }
  @media print {
    :root { color-scheme: light; font-size: 11pt; }
    body { color: #111; background: #fff; }
    main { max-width: none; padding: 0; }
    nav { display: none; }
    section + section { break-before: page; }
    .empty-unassigned { display: none; }
    h2, h3, .replies header { break-after: avoid; }
    .counts, time, .reason, .empty { color: #555; }
  }
</style></head><body><main>
<h1>${escapeReviewHtml(title)}</h1>
<p><time>${escapeReviewHtml(
    formatTime(generatedAt),
  )}</time> · ${escapeReviewHtml(
    t("frameReview.commentsCount", { count: total }),
  )}</p>
<nav aria-label="${escapeReviewHtml(t("frameReview.contents"))}">
  <h2>${escapeReviewHtml(t("frameReview.contents"))}</h2>
  <ul>${links}${
    showUnassigned
      ? `<li><a href="#unassigned">${unassignedTitle}</a></li>`
      : ""
  }</ul>
</nav>
${sections}
${
  showUnassigned
    ? `<section id="unassigned"${
        hideEmptyUnassignedOnPrint ? ' class="empty-unassigned"' : ""
      }><h2>${unassignedTitle}</h2><p class="counts">${renderCounts(
        unassigned,
      )}</p>${renderThreads(unassigned)}</section>`
    : ""
}
</main></body></html>`;
};
