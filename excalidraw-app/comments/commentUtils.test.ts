import { newElement } from "@excalidraw/element";

import {
  addReplyToThread,
  createCanvasCommentThread,
  createElementCommentThread,
  filterCommentThreads,
  formatCommentTimestamp,
  getCommentStats,
  getEmbeddedCommentThreads,
  getNextCommentNumber,
  mergeImportedThreads,
  parseCommentsBundle,
  resolveThreadScenePosition,
  serializeCommentsBundle,
  toggleThreadResolved,
} from "./commentUtils";

import type { CommentThread } from "./types";

const element = newElement({
  type: "rectangle",
  x: -20,
  y: 30,
  width: 80,
  height: 40,
});
const options = {
  id: "thread-a",
  replyId: "reply-a",
  number: 2,
  author: "Lee",
  content: "Review this label",
  now: 100,
};
const bound = createElementCommentThread({ ...options, element });
const canvas = createCanvasCommentThread({
  ...options,
  id: "thread-b",
  number: 1,
  sceneX: 8,
  sceneY: -19,
});
const reply = {
  id: "reply-b",
  author: "Jo",
  content: "Updated",
  createdAt: 200,
};

describe("comment anchors", () => {
  it("binds at the top right and saves fallback coordinates", () => {
    expect(bound).toEqual({
      id: options.id,
      number: 2,
      anchorType: "element",
      elementId: element.id,
      anchorOffset: { rx: 1, ry: 0 },
      sceneX: 60,
      sceneY: 30,
      resolved: false,
      createdAt: 100,
      updatedAt: 100,
      replies: [
        {
          id: options.replyId,
          author: options.author,
          content: options.content,
          createdAt: 100,
        },
      ],
    });
    expect(
      resolveThreadScenePosition(bound, new Map([[element.id, element]])),
    ).toEqual({ x: 60, y: 30, orphaned: false, targetElement: element });
  });

  it("tracks a moved and resized element with stored or default offsets", () => {
    const moved = { ...element, x: 10, y: -8, width: 120, height: 60 };
    const scene = new Map([[element.id, moved]]);
    expect(
      resolveThreadScenePosition({ ...bound, anchorOffset: undefined }, scene),
    ).toEqual({ x: 130, y: -8, orphaned: false, targetElement: moved });
    expect(
      resolveThreadScenePosition(
        { ...bound, anchorOffset: { rx: 0, ry: 0.5 } },
        scene,
      ),
    ).toEqual({ x: 10, y: 22, orphaned: false, targetElement: moved });
  });

  it("uses the saved position for deleted and missing anchors", () => {
    const deleted = new Map([
      [element.id, { ...element, isDeleted: true, x: 90 }],
    ]);
    for (const scene of [deleted, new Map<string, typeof element>()]) {
      expect(resolveThreadScenePosition(bound, scene)).toEqual({
        x: 60,
        y: 30,
        orphaned: true,
        targetElement: null,
      });
    }
  });

  it("creates an unbound canvas pin at the scene point", () => {
    expect(canvas.anchorType).toBe("canvas");
    expect(canvas.elementId).toBeUndefined();
    expect(canvas.replies).toEqual(bound.replies);
    expect(resolveThreadScenePosition(canvas, new Map())).toEqual({
      x: 8,
      y: -19,
      orphaned: false,
      targetElement: null,
    });
  });
});

describe("comment actions and filters", () => {
  it("appends a reply without changing the source", () => {
    const updated = addReplyToThread(bound, reply);
    expect(updated.replies).toEqual([...bound.replies, reply]);
    expect(updated.updatedAt).toBe(200);
    expect(bound.updatedAt).toBe(100);
    expect(bound.replies).toHaveLength(1);
  });

  it("resolves and reopens immutably", () => {
    const resolved = toggleThreadResolved(bound, 130);
    const reopened = toggleThreadResolved(resolved, 150);
    expect(resolved).toEqual({ ...bound, resolved: true, updatedAt: 130 });
    expect(reopened).toEqual({ ...bound, resolved: false, updatedAt: 150 });
    expect(bound.resolved).toBe(false);
  });

  const other = { ...bound, elementId: "other", id: "c", number: 5 };
  const closed = { ...bound, id: "d", number: 3, resolved: true };
  const closedCanvas = { ...canvas, id: "e", number: 4, resolved: true };
  const unsorted = [closedCanvas, other, closed, bound, canvas];
  it.each([
    ["all", [1, 2, 5, 3, 4]],
    ["open", [1, 2, 5]],
    ["resolved", [3, 4]],
    ["selected", [2, 3]],
  ] as const)("filters and sorts %s", (filter, numbers) => {
    const result = filterCommentThreads(unsorted, filter, {
      [element.id]: true,
      other: false,
    });
    expect(result.map((thread) => thread.number)).toEqual(numbers);
    expect(unsorted.map((thread) => thread.number)).toEqual([4, 5, 3, 2, 1]);
  });

  it("counts open and resolved threads and allocates after the maximum", () => {
    expect(getCommentStats([])).toEqual({ total: 0, open: 0, resolved: 0 });
    expect(getNextCommentNumber([])).toBe(1);
    expect(getCommentStats(unsorted)).toEqual({
      total: 5,
      open: 3,
      resolved: 2,
    });
    expect(getNextCommentNumber([other, canvas])).toBe(6);
  });

  it("formats local time with zero padding", () => {
    expect(formatCommentTimestamp(new Date(2026, 0, 5, 9, 7).getTime())).toBe(
      "01-05 09:07",
    );
  });
});

describe("comments JSON", () => {
  it("extracts supported native scene reviews without interpreting other metadata", () => {
    const review = { version: 1, threads: [bound, canvas] };
    expect(getEmbeddedCommentThreads({ excalidrawComments: review })).toEqual(
      review.threads,
    );
    for (const customData of [
      undefined,
      {},
      { otherExtension: review },
      { excalidrawComments: { ...review, version: 2 } },
      { excalidrawComments: { ...review, threads: [{ id: "broken" }] } },
    ]) {
      expect(getEmbeddedCommentThreads(customData)).toEqual([]);
    }
  });

  const bundle = {
    type: "excalidraw-comments",
    version: 1,
    exportedAt: 300,
    threads: [bound, canvas],
  };
  it("round trips including the format and export time", () => {
    const json = serializeCommentsBundle(bundle.threads, 300);
    expect(JSON.parse(json)).toEqual(bundle);
    expect(parseCommentsBundle(json)).toEqual({
      ok: true,
      threads: bundle.threads,
    });
  });

  it.each([
    "broken {",
    "null",
    "[]",
    JSON.stringify({ ...bundle, type: "excalidraw" }),
    JSON.stringify({ ...bundle, version: 2 }),
    JSON.stringify({ ...bundle, exportedAt: "today" }),
    JSON.stringify({ ...bundle, threads: {} }),
  ])("rejects invalid JSON and unsupported bundles (%#)", (raw) => {
    expect(parseCommentsBundle(raw)).toEqual({
      ok: false,
      error: expect.any(String),
    });
  });

  it.each([
    { id: " " },
    { number: 0 },
    { number: 1.5 },
    { anchorType: "unknown" },
    { elementId: 0 },
    { anchorOffset: { rx: 1 } },
    { anchorOffset: null },
    { sceneX: "4" },
    { sceneY: null },
    { resolved: 1 },
    { createdAt: null },
    { updatedAt: 1e99 },
    { updatedAt: "now" },
    { replies: [] },
    { replies: "text" },
    { replies: [null] },
    { replies: [{ ...reply, id: 4 }] },
    { replies: [{ ...reply, author: [] }] },
    { replies: [{ ...reply, content: "" }] },
    { replies: [{ ...reply, createdAt: "today" }] },
    { replies: [reply, reply] },
    { replies: [{ ...reply, createdAt: -1e99 }] },
  ])("rejects malformed thread or reply fields (%#)", (fields) => {
    const raw = JSON.stringify({
      ...bundle,
      threads: [canvas, { ...bound, ...fields }],
    });
    expect(parseCommentsBundle(raw).ok).toBe(false);
  });
  it("rejects overflowing JSON numbers", () => {
    const raw = JSON.stringify(bundle).replace('"sceneX":60', '"sceneX":1e999');
    expect(parseCommentsBundle(raw).ok).toBe(false);
  });
});

describe("merging imported comments", () => {
  it("keeps newer metadata, existing number and distinct replies on both sides", () => {
    const local = addReplyToThread(canvas, reply);
    const edited = { ...canvas.replies[0], content: "Corrected" };
    const remote: CommentThread = {
      ...canvas,
      number: 32,
      resolved: true,
      updatedAt: 400,
      replies: [edited, { ...reply, id: "reply-c", createdAt: 350 }],
    };
    const result = mergeImportedThreads([local], [remote]);
    expect(result).toEqual({
      threads: [
        { ...remote, number: 1, replies: [edited, reply, remote.replies[1]] },
      ],
      addedCount: 0,
      updatedCount: 1,
    });
    expect(local.replies).toHaveLength(2);
    expect(remote.replies).toHaveLength(2);
    expect(mergeImportedThreads(result.threads, [remote])).toEqual({
      threads: result.threads,
      addedCount: 0,
      updatedCount: 0,
    });
  });

  it("retains existing metadata on a tie or stale import, merging missing replies", () => {
    const local = toggleThreadResolved(canvas, 300);
    const stale = addReplyToThread(canvas, reply);
    const tied = { ...stale, updatedAt: 300 };
    for (const incoming of [stale, tied]) {
      const result = mergeImportedThreads([local], [incoming]);
      expect(result).toEqual({
        threads: [{ ...local, replies: stale.replies }],
        addedCount: 0,
        updatedCount: 1,
      });
    }
  });

  it("handles a collision at the largest safe thread number", () => {
    const current = { ...bound, number: Number.MAX_SAFE_INTEGER };
    const incoming = { ...canvas, number: Number.MAX_SAFE_INTEGER };
    expect(mergeImportedThreads([current], [incoming]).threads).toEqual([
      current,
      { ...incoming, number: 1 },
    ]);
  });

  it("assigns unique numbers, preserves free numbers and counts duplicate imports once", () => {
    const collision = { ...bound, number: canvas.number };
    const next = { ...bound, number: 2, id: "thread-c" };
    const imported = [canvas, collision, next, collision];
    const result = mergeImportedThreads([canvas], imported);
    expect(result).toEqual({
      threads: [canvas, { ...collision, number: 3 }, next],
      addedCount: 2,
      updatedCount: 0,
    });
    expect(mergeImportedThreads(result.threads, imported)).toEqual({
      threads: result.threads,
      addedCount: 0,
      updatedCount: 0,
    });
  });
});
