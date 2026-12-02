import { isFrameLikeElement } from "@excalidraw/element";
import { t } from "@excalidraw/excalidraw/i18n";

import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeleted,
} from "@excalidraw/element/types";

import type {
  PresentationConfig,
  ResolvedSlide,
  SlideAspectRatio,
} from "./types";

type SlideFrame = NonDeleted<ExcalidrawFrameLikeElement>;

export const createDefaultPresentationConfig = (): PresentationConfig => ({
  version: 1,
  aspectRatio: "16:9",
  slideOrder: [],
  slidesById: {},
  updatedAt: 0,
});

export const getCanvasFrames = (elements: readonly ExcalidrawElement[]) =>
  elements.filter(
    (element): element is SlideFrame =>
      !element.isDeleted && isFrameLikeElement(element),
  );

const inReadingOrder = (frames: SlideFrame[]) => {
  frames.sort((a, b) => a.y - b.y);
  const ordered: SlideFrame[] = [];
  // Anchor each row at its top edge so staggered frames cannot join two rows.
  for (let first = 0; first < frames.length; ) {
    let end = first + 1;
    while (end < frames.length && frames[end].y <= frames[first].y + 100) {
      end++;
    }
    ordered.push(...frames.slice(first, end).sort((a, b) => a.x - b.x));
    first = end;
  }
  return ordered;
};

const syncFrames = (config: PresentationConfig, frames: SlideFrame[]) => {
  const remaining = new Map(frames.map((frame) => [frame.id, frame]));
  const slideOrder = config.slideOrder.filter((id) => remaining.delete(id));
  for (const frame of inReadingOrder(Array.from(remaining.values()))) {
    slideOrder.push(frame.id);
  }

  let slidesById = config.slidesById;
  for (const { id } of frames) {
    if (!Object.prototype.hasOwnProperty.call(slidesById, id)) {
      if (slidesById === config.slidesById) {
        slidesById = Object.assign(Object.create(null), slidesById);
      }
      slidesById[id] = { frameId: id, hidden: false, notes: "" };
    }
  }
  if (
    slidesById === config.slidesById &&
    slideOrder.length === config.slideOrder.length &&
    slideOrder.every((id, index) => id === config.slideOrder[index])
  ) {
    return config;
  }
  return { ...config, slideOrder, slidesById, updatedAt: Date.now() };
};

export const syncPresentationConfig = (
  config: PresentationConfig,
  elements: readonly ExcalidrawElement[],
): PresentationConfig => syncFrames(config, getCanvasFrames(elements));

export const resolveSlides = (
  config: PresentationConfig,
  elements: readonly ExcalidrawElement[],
): ResolvedSlide[] => {
  const frames = getCanvasFrames(elements);
  const { slideOrder, slidesById } = syncFrames(config, frames);
  const framesById = new Map(frames.map((frame) => [frame.id, frame]));
  const childCounts = new Map<string, number>();
  for (const { isDeleted, frameId } of elements) {
    if (!isDeleted && frameId !== null) {
      childCounts.set(frameId, (childCounts.get(frameId) ?? 0) + 1);
    }
  }
  let activeIndex = 0;
  return slideOrder.map((id, index) => {
    const frame = framesById.get(id)!;
    const { hidden, notes } = slidesById[id];
    return {
      frame,
      index,
      activeIndex: hidden ? null : activeIndex++,
      title:
        frame.name?.trim() ||
        t("presentation.slideName", { number: index + 1 }),
      childCount: childCounts.get(id) ?? 0,
      hidden,
      notes,
    };
  });
};

export const getActiveSlides = (slides: readonly ResolvedSlide[]) =>
  slides.filter((slide) => !slide.hidden);

export const reorderSlideOrder = (
  slideOrder: readonly string[],
  fromIndex: number,
  toIndex: number,
): string[] => {
  const order = [...slideOrder];
  if (
    !Number.isInteger(fromIndex) ||
    fromIndex < 0 ||
    fromIndex >= order.length ||
    !Number.isInteger(toIndex)
  ) {
    return order;
  }
  const destination = Math.max(0, Math.min(toIndex, order.length - 1));
  const [moved] = order.splice(fromIndex, 1);
  order.splice(destination, 0, moved);
  return order;
};

const navigationKeys = new Map<string, number | "first" | "last">([
  ["arrowright", 1],
  [" ", 1],
  ["pagedown", 1],
  ["arrowleft", -1],
  ["pageup", -1],
  ["home", "first"],
  ["end", "last"],
]);

export const getSlideStepForKey = (key: string) =>
  navigationKeys.get(key.toLowerCase());

export const getTargetSlideByStep = (
  activeSlides: readonly ResolvedSlide[],
  currentFrameId: string | null,
  step: number | "first" | "last",
): ResolvedSlide | null => {
  if (!activeSlides.length) {
    return null;
  }
  const last = activeSlides.length - 1;
  if (step === "first" || step === "last") {
    return activeSlides[step === "first" ? 0 : last];
  }
  const current = activeSlides.findIndex(
    (slide) => slide.frame.id === currentFrameId,
  );
  if (current === -1) {
    return activeSlides[0];
  }
  const offset = Number.isFinite(step) ? Math.trunc(step) : 0;
  return activeSlides[Math.max(0, Math.min(last, current + offset))];
};

export const computeNewSlideRect = (
  existingFrames: readonly SlideFrame[],
  aspectRatio: SlideAspectRatio,
) => {
  let rightmost: SlideFrame | null = null;
  const names = new Set<string>();
  for (const frame of existingFrames) {
    if (!rightmost || frame.x + frame.width > rightmost.x + rightmost.width) {
      rightmost = frame;
    }
    if (frame.name) {
      names.add(frame.name.trim());
    }
  }
  let number = existingFrames.length + 1;
  let name = t("presentation.slideName", { number });
  while (names.has(name)) {
    name = t("presentation.slideName", { number: ++number });
  }
  return {
    x: rightmost ? rightmost.x + rightmost.width + 120 : 0,
    y: rightmost?.y ?? 0,
    width: aspectRatio === "16:9" ? 1280 : 1024,
    height: aspectRatio === "16:9" ? 720 : 768,
    name,
  };
};

export const formatElapsedTime = (elapsedMs: number) => {
  const seconds = Number.isFinite(elapsedMs)
    ? Math.max(0, Math.floor(elapsedMs / 1000))
    : 0;
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(
    2,
    "0",
  )}`;
};

export const getFrameContentSignature = (
  frame: SlideFrame,
  elements: readonly ExcalidrawElement[],
) => {
  let signature = String(frame.versionNonce);
  for (const child of elements) {
    if (!child.isDeleted && child.frameId === frame.id) {
      signature += `|${JSON.stringify(child.id)}:${child.versionNonce}`;
    }
  }
  return signature;
};
