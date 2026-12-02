import {
  newElement,
  newFrameElement,
  newMagicFrameElement,
} from "@excalidraw/element";

import {
  createCanvasCommentThread,
  createElementCommentThread,
} from "../comments/commentUtils";

import {
  filterThreadsByFrame,
  getFrameReviewStats,
  getNextUnresolvedThread,
  getThreadFrameAssignment,
  getThreadFrameId,
  REVIEW_UNASSIGNED_FRAME_ID,
} from "./frameReview";

const frame = (id: string, x = 0, y = 0) => ({
  ...newFrameElement({ x, y, width: 100, height: 100 }),
  id,
});
const options = (id = "thread", number = 1) => ({
  id,
  number,
  replyId: `${id}-reply`,
  author: "Reviewer",
  content: "Please review",
  now: 100,
});
const pin = (x: number, y: number, id = "thread", number = 1) =>
  createCanvasCommentThread({ ...options(id, number), sceneX: x, sceneY: y });

describe("review page ownership", () => {
  it("assigns a point on a frame border and excludes outside points", () => {
    const a = frame("a");
    expect(getThreadFrameId(pin(0, 100), [a])).toBe("a");
    expect(getThreadFrameAssignment(pin(-1, 100), [a])).toEqual({
      frameId: null,
      reason: "outside-frames",
    });
  });

  it("leaves overlapping and shared-border canvas pins unassigned", () => {
    for (const elements of [
      [frame("a"), frame("b", 50)],
      [frame("a"), frame("b", 100)],
    ]) {
      expect(getThreadFrameAssignment(pin(100, 50), elements)).toEqual({
        frameId: null,
        reason: "overlapping-frames",
      });
    }
  });

  it("ignores deleted and empty frames when finding the only page", () => {
    expect(
      getThreadFrameId(pin(0, 50), [
        frame("a"),
        { ...frame("deleted"), isDeleted: true },
        { ...frame("empty"), width: 0 },
      ]),
    ).toBe("a");
  });

  it("keeps explicit element membership even outside or over another page", () => {
    const element = newElement({
      type: "rectangle",
      x: 200,
      y: 10,
      width: 30,
      height: 30,
      frameId: "a",
    });
    const thread = createElementCommentThread({ ...options(), element });
    expect(
      getThreadFrameId(thread, [frame("a"), frame("b", 200), element]),
    ).toBe("a");
  });

  it("assigns a frame-targeted comment to that frame, including magic frames", () => {
    const magic = { ...newMagicFrameElement({ x: 0, y: 0 }), id: "magic" };
    for (const target of [frame("a"), magic]) {
      const thread = createElementCommentThread({
        ...options(),
        element: target,
      });
      expect(getThreadFrameId(thread, [frame("overlap"), target])).toBe(
        target.id,
      );
    }
  });

  it("does not reassign a missing target using its old coordinates", () => {
    const element = newElement({ type: "rectangle", x: 10, y: 10 });
    const thread = createElementCommentThread({ ...options(), element });
    for (const elements of [
      [frame("a")],
      [frame("a"), { ...element, isDeleted: true }],
    ]) {
      expect(getThreadFrameAssignment(thread, elements)).toEqual({
        frameId: null,
        reason: "missing-element",
      });
    }
  });

  it("keeps a missing parent frame distinct from a missing element", () => {
    const element = newElement({
      type: "rectangle",
      x: 10,
      y: 10,
      frameId: "gone",
    });
    const thread = createElementCommentThread({ ...options(), element });
    expect(
      getThreadFrameAssignment(thread, [
        frame("a"),
        { ...frame("gone"), isDeleted: true },
        element,
      ]),
    ).toEqual({ frameId: null, reason: "missing-frame" });
  });

  it("uses the live position of an unparented element instead of its old pin", () => {
    const element = newElement({
      type: "rectangle",
      x: 10,
      y: 10,
      width: 10,
      height: 10,
    });
    const thread = createElementCommentThread({ ...options(), element });
    expect(
      getThreadFrameId(thread, [
        frame("a"),
        frame("b", 200),
        { ...element, x: 210 },
      ]),
    ).toBe("b");
  });
});

describe("review counts and filters", () => {
  const elements = [frame("a"), frame("__proto__", 200), frame("empty", 400)];
  const threads = [
    pin(20, 20, "first", 1),
    { ...pin(30, 30, "resolved", 2), resolved: true },
    pin(220, 20, "second-page", 3),
    pin(-100, -100, "unassigned", 4),
  ];

  it("counts each thread once and retains empty pages and the unassigned bucket", () => {
    const stats = getFrameReviewStats(threads, elements);
    expect(stats.get("a")).toEqual({ total: 2, open: 1, resolved: 1 });
    expect(stats.get("__proto__")).toEqual({ total: 1, open: 1, resolved: 0 });
    expect(stats.get("empty")).toEqual({ total: 0, open: 0, resolved: 0 });
    expect(stats.get(null)).toEqual({ total: 1, open: 1, resolved: 0 });
    expect([...stats.values()].reduce((sum, item) => sum + item.total, 0)).toBe(
      threads.length,
    );
  });

  it("keeps page selection independent of resolved status", () => {
    expect(filterThreadsByFrame(threads, elements, null)).toEqual(threads);
    expect(filterThreadsByFrame(threads, elements, "a")).toEqual(
      threads.slice(0, 2),
    );
    expect(
      filterThreadsByFrame(threads, elements, REVIEW_UNASSIGNED_FRAME_ID),
    ).toEqual([threads[3]]);
    expect(filterThreadsByFrame(threads, elements, "missing")).toEqual([]);
  });

  it("returns an unassigned bucket even for an empty canvas", () => {
    expect(getFrameReviewStats([], []).get(null)).toEqual({
      total: 0,
      open: 0,
      resolved: 0,
    });
  });
});

describe("next unresolved comment", () => {
  const first = pin(0, 0, "first", 1);
  const resolved = { ...pin(0, 0, "resolved", 2), resolved: true };
  const last = pin(0, 0, "last", 3);
  const threads = [last, resolved, first];

  it("follows visible numbering and wraps around, skipping resolved threads", () => {
    expect(getNextUnresolvedThread(threads, null)).toBe(first);
    expect(getNextUnresolvedThread(threads, first.id)).toBe(last);
    expect(getNextUnresolvedThread(threads, last.id)).toBe(first);
  });

  it("continues after the active thread was just resolved", () => {
    expect(getNextUnresolvedThread(threads, resolved.id)).toBe(last);
  });

  it("starts at the first issue when the active thread is outside this page", () => {
    expect(getNextUnresolvedThread(threads, "another-page")).toBe(first);
  });

  it("handles empty and fully resolved pages without a navigation target", () => {
    expect(getNextUnresolvedThread([], null)).toBeNull();
    expect(getNextUnresolvedThread([resolved], resolved.id)).toBeNull();
  });
});
