import {
  newElement,
  newFrameElement,
  newMagicFrameElement,
} from "@excalidraw/element";
import { describe, expect, it } from "vitest";

import {
  computeNewSlideRect,
  createDefaultPresentationConfig,
  formatElapsedTime,
  getActiveSlides,
  getCanvasFrames,
  getFrameContentSignature,
  getTargetSlideByStep,
  reorderSlideOrder,
  resolveSlides,
  syncPresentationConfig,
} from "./slideUtils";

const frame = (id: string, x = 0, y = 0, name?: string) => ({
  ...newFrameElement({ x, y, width: 100, height: 100, name }),
  id,
});
const shape = (id: string, frameId: string | null) => ({
  ...newElement({ type: "rectangle", x: 0, y: 0, frameId }),
  id,
});

describe("canvas frames and slide configuration", () => {
  it("includes ordinary and magic frames in scene order and skips deleted frames and shapes", () => {
    const a = frame("a");
    const b = newMagicFrameElement({ x: 4, y: 9 });
    expect(
      getCanvasFrames([
        a,
        shape("r", "a"),
        { ...a, id: "old", isDeleted: true },
        b,
      ]),
    ).toEqual([a, b]);
  });

  it("keeps the author's order and appends new frames in top-anchored rows", () => {
    const a = frame("a", 500, 900);
    const b = frame("b", 1000, 900);
    const config = {
      ...createDefaultPresentationConfig(),
      slideOrder: ["b", "a"],
    };
    const elements = [
      frame("bottom", -200, 101),
      b,
      frame("right", 100, 0),
      a,
      frame("left", -90, 100),
    ];
    const synced = syncPresentationConfig(config, elements);
    expect(synced.slideOrder).toEqual(["b", "a", "left", "right", "bottom"]);
    expect(Object.keys(synced.slidesById).sort()).toEqual([
      "a",
      "b",
      "bottom",
      "left",
      "right",
    ]);
    expect(synced.slidesById.left).toEqual({
      frameId: "left",
      hidden: false,
      notes: "",
    });
    expect(config.slideOrder).toEqual(["b", "a"]);
    expect(config.slidesById).toEqual({});
    expect(syncPresentationConfig(synced, [...elements].reverse())).toBe(
      synced,
    );
  });

  it("preserves hidden status and notes through temporary deletion and undo", () => {
    const a = frame("a");
    const meta = { frameId: "a", hidden: true, notes: "Remember the demo" };
    const config = {
      ...createDefaultPresentationConfig(),
      slideOrder: ["a"],
      slidesById: { a: meta },
    };
    const deleted = syncPresentationConfig(config, [{ ...a, isDeleted: true }]);
    expect(deleted.slideOrder).toEqual([]);
    expect(deleted.slidesById).toBe(config.slidesById);
    expect(syncPresentationConfig(deleted, [])).toBe(deleted);
    const restored = syncPresentationConfig(deleted, [a]);
    expect(restored.slideOrder).toEqual(["a"]);
    expect(restored.slidesById.a).toBe(meta);
    expect(syncPresentationConfig(restored, [a, shape("extra", "a")])).toBe(
      restored,
    );
  });

  it("handles custom frame IDs that are also object property names", () => {
    const elements = [frame("__proto__"), frame("constructor")];
    const config = syncPresentationConfig(
      createDefaultPresentationConfig(),
      elements,
    );
    expect(config.slidesById.__proto__.frameId).toBe("__proto__");
    expect(
      resolveSlides(config, elements).map((slide) => slide.hidden),
    ).toEqual([false, false]);
  });
});

describe("resolved slides", () => {
  it("resolves new frames, titles, visible children and active indices", () => {
    const elements = [
      frame("b", 0, 0, "  Agenda  "),
      frame("a", 0, 0, " \t"),
      frame("c"),
      shape("first", "b"),
      { ...shape("deleted", "b"), isDeleted: true },
      shape("second", "b"),
      shape("outside", null),
    ];
    const config = {
      ...createDefaultPresentationConfig(),
      slideOrder: ["a", "b"],
      slidesById: { b: { frameId: "b", hidden: true, notes: "Speaker only" } },
    };
    const slides = resolveSlides(config, elements);
    expect(
      slides.map(({ title, childCount, index, activeIndex }) => [
        title,
        childCount,
        index,
        activeIndex,
      ]),
    ).toEqual([
      ["Slide 1", 0, 0, 0],
      ["Agenda", 2, 1, null],
      ["Slide 3", 0, 2, 1],
    ]);
    expect(slides[1].notes).toBe("Speaker only");
    expect(getActiveSlides(slides)).toEqual([slides[0], slides[2]]);
  });
});

describe("reorderSlideOrder", () => {
  const order = Object.freeze(["a", "b", "c"]);
  it.each([
    [0, 1, ["b", "a", "c"]],
    [2, -8, ["c", "a", "b"]],
    [0, 99, ["b", "c", "a"]],
    [1, 1, order],
    [-1, 0, order],
    [3, 1, order],
    [0, NaN, order],
  ] as const)("moves index %s to %s safely", (from, to, expected) => {
    expect(reorderSlideOrder(order, from, to)).toEqual(expected);
  });
  it("handles an empty order", () => {
    expect(reorderSlideOrder([], 0, 1)).toEqual([]);
  });
});

describe("slide navigation", () => {
  const slides = resolveSlides(createDefaultPresentationConfig(), [
    frame("a"),
    frame("b"),
    frame("c"),
  ]);
  it.each([
    ["a", 1, "b"],
    ["c", -1, "b"],
    ["a", -1, "a"],
    ["b", 12, "c"],
    ["c", "first", "a"],
    [null, "last", "c"],
    [null, 1, "a"],
    ["deleted", -1, "a"],
  ] as const)("navigates from %s by %s", (current, step, expected) => {
    expect(getTargetSlideByStep(slides, current, step)?.frame.id).toBe(
      expected,
    );
  });
  it("returns null for an empty presentation", () => {
    expect(getTargetSlideByStep([], null, "first")).toBeNull();
  });
});

describe("new slide geometry", () => {
  it.each([
    ["16:9", 1280, 720],
    ["4:3", 1024, 768],
  ] as const)(
    "places a %s slide at the origin or next to the furthest right edge",
    (ratio, width, height) => {
      expect(computeNewSlideRect([], ratio)).toEqual({
        x: 0,
        y: 0,
        width,
        height,
        name: "Slide 1",
      });
      const frames = [
        { ...frame("wide", -50, -20, " Slide 3 "), width: 900 },
        frame("narrow", 300, 500, "Slide 4"),
      ];
      expect(computeNewSlideRect(frames, ratio)).toEqual({
        x: 970,
        y: -20,
        width,
        height,
        name: "Slide 5",
      });
    },
  );
});

describe("elapsed time", () => {
  it.each([
    [-1, "00:00"],
    [NaN, "00:00"],
    [Infinity, "00:00"],
    [0, "00:00"],
    [999, "00:00"],
    [59999, "00:59"],
    [60000, "01:00"],
    [342999, "05:42"],
    [6000000, "100:00"],
  ])("formats %s ms as %s", (ms, expected) => {
    expect(formatElapsedTime(ms)).toBe(expected);
  });
});

describe("frame content signatures", () => {
  it("tracks the frame, its visible children's versions and their stacking order", () => {
    const a = frame("a");
    const first = shape("first", "a");
    const last = shape("last", "a");
    const children = [first, last];
    const signature = getFrameContentSignature(a, children);
    expect(
      getFrameContentSignature(a, [
        ...children,
        shape("outside", "b"),
        { ...first, isDeleted: true },
      ]),
    ).toBe(signature);
    expect(
      getFrameContentSignature(
        { ...a, versionNonce: a.versionNonce + 1 },
        children,
      ),
    ).not.toBe(signature);
    expect(
      getFrameContentSignature(a, [
        { ...first, versionNonce: first.versionNonce + 1 },
        last,
      ]),
    ).not.toBe(signature);
    expect(getFrameContentSignature(a, [last, first])).not.toBe(signature);
    expect(getFrameContentSignature(a, [first])).not.toBe(signature);
    expect(
      getFrameContentSignature(a, [{ ...first, id: "new" }, last]),
    ).not.toBe(signature);
  });
});
