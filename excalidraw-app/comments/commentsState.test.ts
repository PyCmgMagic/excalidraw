import { vi } from "vitest";

import { appJotaiStore } from "../app-jotai";
import {
  getActiveDocumentId,
  persistenceErrorAtom,
  setActiveDocumentId,
} from "../projects/documentContext";

import {
  activeCommentIdAtom,
  commentDraftTextAtom,
  commentThreadsAtom,
  commentsHydratedAtom,
  createCommentFromDraft,
  flushComments,
  hydrateComments,
  isPlacingCommentAtom,
  pendingDraftAnchorAtom,
  replaceCommentsForDocument,
  replyToComment,
  showCommentPinsAtom,
  toggleResolveComment,
} from "./commentsState";
import { createCanvasCommentThread } from "./commentUtils";
import * as storage from "./storage";

import type { CommentThread } from "./types";

const makeThread = (id: string) =>
  createCanvasCommentThread({
    id,
    replyId: `${id}-reply`,
    number: 1,
    author: "Reviewer",
    content: id,
    sceneX: 10,
    sceneY: 20,
    now: 100,
  });

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

let testNumber = 0;

beforeEach(() => {
  setActiveDocumentId(`comments-test-${++testNumber}`);
  replaceCommentsForDocument([]);
  appJotaiStore.set(persistenceErrorAtom, null);
  vi.spyOn(storage, "loadCommentThreads").mockResolvedValue([]);
  vi.spyOn(storage, "saveCommentThreads").mockResolvedValue();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("comment document lifecycle", () => {
  it.each([false, true])(
    "ignores a late hydration after replacement (document switch: %s)",
    async (switchDocument) => {
      const loading = deferred<CommentThread[]>();
      vi.mocked(storage.loadCommentThreads).mockReturnValueOnce(
        loading.promise,
      );
      setActiveDocumentId(`loading-${testNumber}`);
      const hydration = hydrateComments();
      expect(hydrateComments()).toBe(hydration);

      appJotaiStore.set(pendingDraftAnchorAtom, {
        anchorType: "canvas",
        sceneX: 20,
        sceneY: 30,
      });
      appJotaiStore.set(commentDraftTextAtom, "Unposted draft");
      appJotaiStore.set(activeCommentIdAtom, "old-selection");
      appJotaiStore.set(isPlacingCommentAtom, true);
      appJotaiStore.set(showCommentPinsAtom, false);
      if (switchDocument) {
        setActiveDocumentId(`replacement-${testNumber}`);
      }
      const replacement = makeThread("replacement");
      replaceCommentsForDocument([replacement]);
      loading.resolve([makeThread("stale")]);
      await hydration;
      await hydrateComments();

      expect(appJotaiStore.get(commentThreadsAtom)).toEqual([replacement]);
      expect(appJotaiStore.get(commentsHydratedAtom)).toBe(true);
      expect(appJotaiStore.get(pendingDraftAnchorAtom)).toBeNull();
      expect(appJotaiStore.get(commentDraftTextAtom)).toBe("");
      expect(appJotaiStore.get(activeCommentIdAtom)).toBeNull();
      expect(appJotaiStore.get(isPlacingCommentAtom)).toBe(false);
      expect(appJotaiStore.get(showCommentPinsAtom)).toBe(true);
      expect(storage.loadCommentThreads).toHaveBeenCalledTimes(1);
      expect(storage.saveCommentThreads).not.toHaveBeenCalled();
    },
  );

  it("does not resurrect detached hydration edits after an authoritative replacement of the same document", async () => {
    const loading = deferred<CommentThread[]>();
    vi.mocked(storage.loadCommentThreads).mockReturnValueOnce(loading.promise);
    setActiveDocumentId("detached-a");
    const oldHydration = hydrateComments();
    createCommentFromDraft(
      { anchorType: "canvas", sceneX: 10, sceneY: 20 },
      "Stale pending edit",
    );
    setActiveDocumentId("detached-b");
    await hydrateComments();
    setActiveDocumentId("detached-a");
    const replacement = makeThread("authoritative");
    replaceCommentsForDocument([replacement]);
    await flushComments();
    loading.resolve([makeThread("stale-storage")]);
    await oldHydration;

    expect(appJotaiStore.get(commentThreadsAtom)).toEqual([replacement]);
    expect(storage.saveCommentThreads).toHaveBeenCalledTimes(1);
    expect(storage.saveCommentThreads).toHaveBeenLastCalledWith(
      [replacement],
      "detached-a",
    );
  });

  it("loads each new document and discards an earlier document response", async () => {
    const oldLoad = deferred<CommentThread[]>();
    const newLoad = deferred<CommentThread[]>();
    vi.mocked(storage.loadCommentThreads)
      .mockReturnValueOnce(oldLoad.promise)
      .mockReturnValueOnce(newLoad.promise);
    setActiveDocumentId("loading-a");
    const first = hydrateComments();
    setActiveDocumentId("loading-b");
    const second = hydrateComments();
    expect(appJotaiStore.get(commentsHydratedAtom)).toBe(false);
    newLoad.resolve([makeThread("b")]);
    await second;
    oldLoad.resolve([makeThread("a")]);
    await first;

    expect(storage.loadCommentThreads).toHaveBeenNthCalledWith(1, "loading-a");
    expect(storage.loadCommentThreads).toHaveBeenNthCalledWith(2, "loading-b");
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual([makeThread("b")]);
  });

  it("retains comments posted during hydration and flushes the merged document", async () => {
    const loading = deferred<CommentThread[]>();
    vi.mocked(storage.loadCommentThreads).mockReturnValueOnce(loading.promise);
    setActiveDocumentId("opening-document");
    const hydration = hydrateComments();
    const posted = createCommentFromDraft(
      { anchorType: "canvas", sceneX: 30, sceneY: 40 },
      "Added while loading",
    );
    loading.resolve([makeThread("stored")]);
    await hydration;
    await flushComments();

    const threads = appJotaiStore.get(commentThreadsAtom);
    expect(threads.map(({ id }) => id)).toEqual(["stored", posted?.id]);
    expect(storage.saveCommentThreads).toHaveBeenLastCalledWith(
      threads,
      "opening-document",
      threads,
    );
  });

  it("keeps queued writes attached to their document and preserves edit order", async () => {
    const firstWrite = deferred<void>();
    const saved = new Map<string, readonly CommentThread[]>();
    vi.mocked(storage.saveCommentThreads).mockImplementation(
      async (threads, documentId) => {
        if (documentId === "queued-a") {
          await firstWrite.promise;
        }
        saved.set(documentId!, threads);
      },
    );
    setActiveDocumentId("queued-a");
    replaceCommentsForDocument([makeThread("a")]);
    toggleResolveComment("a");
    await vi.waitFor(() => {
      expect(storage.saveCommentThreads).toHaveBeenCalledTimes(1);
    });

    setActiveDocumentId("queued-b");
    replaceCommentsForDocument([makeThread("b")]);
    replyToComment("b", "First edit");
    replyToComment("b", "Latest edit");
    const flushing = flushComments();
    firstWrite.resolve();
    await flushing;

    expect(saved.get("queued-a")).toEqual([
      { ...makeThread("a"), resolved: true, updatedAt: expect.any(Number) },
    ]);
    expect(
      saved.get("queued-b")?.[0].replies.map(({ content }) => content),
    ).toEqual(["b", "First edit", "Latest edit"]);
    expect(appJotaiStore.get(commentThreadsAtom)).toEqual(
      saved.get("queued-b"),
    );
  });

  it("retries a failed edit with the next successful save instead of dropping it", async () => {
    replaceCommentsForDocument([makeThread("a"), makeThread("b")]);
    toggleResolveComment("a");
    await flushComments();

    vi.mocked(storage.saveCommentThreads).mockRejectedValueOnce(
      new Error("Quota exceeded"),
    );
    replyToComment("a", "Reply that failed to save");
    await vi.waitFor(() =>
      expect(appJotaiStore.get(persistenceErrorAtom)).toContain(
        "Could not save comments",
      ),
    );
    toggleResolveComment("b");
    await vi.waitFor(() =>
      expect(appJotaiStore.get(persistenceErrorAtom)).toBeNull(),
    );

    const [threads, , previous] = vi.mocked(storage.saveCommentThreads).mock
      .lastCall!;
    const changed = threads
      .filter(
        (thread) => previous?.find(({ id }) => id === thread.id) !== thread,
      )
      .map(({ id }) => id);
    // Thread "a" still differs from what is stored, so it is written again.
    expect(changed).toEqual(["a", "b"]);
  });

  it("reports automatic save failures and makes flush reject until a retry succeeds", async () => {
    const failure = new Error("Quota exceeded");
    vi.mocked(storage.saveCommentThreads).mockRejectedValue(failure);
    replaceCommentsForDocument([makeThread("unsaved")]);
    toggleResolveComment("unsaved");

    await expect(flushComments()).rejects.toBe(failure);
    expect(appJotaiStore.get(persistenceErrorAtom)).toContain(
      "Could not save comments",
    );
    expect(appJotaiStore.get(commentThreadsAtom)[0].resolved).toBe(true);

    vi.mocked(storage.saveCommentThreads).mockResolvedValue();
    await flushComments();
    expect(appJotaiStore.get(persistenceErrorAtom)).toBeNull();
    expect(storage.saveCommentThreads).toHaveBeenLastCalledWith(
      appJotaiStore.get(commentThreadsAtom),
      getActiveDocumentId(),
    );
  });
});
