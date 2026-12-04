import { arrayToMap, SVG_NS } from "@excalidraw/common";
import { getCommonBounds } from "@excalidraw/element";
import { clamp } from "@excalidraw/math";

import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
} from "@excalidraw/element/types";

import { resolveThreadScenePosition } from "../comments/commentUtils";

import { createFrameResolver } from "./frameReview";

import type { CommentThread } from "../comments/types";

type ReviewPin = { number: number; x: number; y: number };

export const collectReviewPins = (
  threads: readonly CommentThread[],
  elements: readonly ExcalidrawElement[],
) => {
  const pins = new Map<string, ReviewPin[]>();
  const resolveFrame = createFrameResolver(elements);
  const elementsById = arrayToMap(elements);
  for (const thread of threads) {
    const { frameId } = resolveFrame(thread);
    if (frameId) {
      const { x, y } = resolveThreadScenePosition(thread, elementsById);
      const group = pins.get(frameId) ?? [];
      group.push({ number: thread.number, x, y });
      pins.set(frameId, group);
    }
  }
  return pins;
};

export const appendReviewPins = (
  svg: SVGSVGElement,
  frame: ExcalidrawFrameLikeElement,
  pins: readonly ReviewPin[],
) => {
  if (!pins.length) {
    return;
  }
  const [left, top, width, height] = svg
    .getAttribute("viewBox")!
    .split(/[\s,]+/)
    .map(Number);
  if (width <= 0 || height <= 0) {
    return;
  }
  // Frame exports center the scene bounds in the SVG's user space. Reading
  // its viewBox also accounts for padding without using the CSS pixel size.
  const [x1, y1, x2, y2] = getCommonBounds([frame]);
  const offsetX = left + (width - (x2 - x1)) / 2 - x1;
  const offsetY = top + (height - (y2 - y1)) / 2 - y1;
  const fontSize = Math.min(width, height) / 32;
  const badgeHeight = fontSize * 1.45;
  const gap = fontSize * 0.43;
  const ink = "#362775";

  const add = (
    parent: SVGElement,
    tag: keyof SVGElementTagNameMap,
    attributes: Record<string, string | number>,
  ) => {
    const node = svg.ownerDocument.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) {
      node.setAttribute(name, String(value));
    }
    parent.appendChild(node);
    return node;
  };
  const placed: { x: number; y: number; width: number }[] = [];
  for (const pin of pins) {
    const x = pin.x + offsetX;
    const y = pin.y + offsetY;
    const label = `#${pin.number}`;
    const badgeWidth = (0.65 * label.length + 0.7) * fontSize;
    const right = x + gap;
    const above = y - badgeHeight - gap;
    const below = y + gap;
    const before = x - badgeWidth - gap;
    const candidates = [
      [right, above],
      [right, below],
      [before, above],
      [before, below],
      [right, below + badgeHeight + gap],
      [right, above - badgeHeight - gap],
    ].map(([cx, cy]) => ({
      x: clamp(cx, left + gap, left + width - badgeWidth - gap),
      y: clamp(cy, top + gap, top + height - badgeHeight - gap),
      width: badgeWidth,
    }));
    const badge =
      candidates.find((candidate) =>
        placed.every(
          (other) =>
            candidate.x >= other.x + other.width + gap / 2 ||
            other.x >= candidate.x + badgeWidth + gap / 2 ||
            Math.abs(candidate.y - other.y) >= badgeHeight + gap / 2,
        ),
      ) ?? candidates[0];
    placed.push(badge);
    const { x: badgeX, y: badgeY } = badge;
    const group = add(svg, "g", { "aria-label": label });
    add(group, "line", {
      x1: x,
      y1: y,
      x2: badgeX + badgeWidth / 2,
      y2: badgeY + badgeHeight / 2,
      stroke: ink,
      "stroke-width": fontSize * 0.15,
    });
    add(group, "circle", {
      cx: x,
      cy: y,
      r: fontSize * 0.18,
      fill: ink,
      stroke: "white",
      "stroke-width": fontSize * 0.07,
    });
    add(group, "rect", {
      x: badgeX,
      y: badgeY,
      width: badgeWidth,
      height: badgeHeight,
      rx: badgeHeight / 2,
      fill: ink,
      stroke: "white",
      "stroke-width": fontSize * 0.09,
    });
    add(group, "text", {
      x: badgeX + badgeWidth / 2,
      y: badgeY + badgeHeight / 2 + fontSize * 0.34,
      fill: "white",
      "text-anchor": "middle",
      "font-family": "Arial, sans-serif",
      "font-size": fontSize,
      "font-weight": "bold",
    }).textContent = label;
  }
};
