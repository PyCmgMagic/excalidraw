import { createStore, set } from "idb-keyval";

import { appJotaiStore } from "../app-jotai";

import {
  activeCommentIdAtom,
  commentDraftTextAtom,
  commentThreadsAtom,
  createCommentFromDraft,
  importCommentThreads,
  isPlacingCommentAtom,
  pendingDraftAnchorAtom,
  setCommentsScene,
} from "./commentsState";
import {
  createCanvasCommentThread,
  serializeCommentsBundle,
} from "./commentUtils";

const pin = { anchorType: "canvas" as const, sceneX: 5, sceneY: 10 };
const threads = () => appJotaiStore.get(commentThreadsAtom);

describe("per-canvas review threads", () => {
  it("keeps a post made during hydration when rapidly switching A → B → A", async () => {
    const a = setCommentsScene("rapid-a");
    createCommentFromDraft(pin, "A note");
    appJotaiStore.set(isPlacingCommentAtom, true);
    appJotaiStore.set(pendingDraftAnchorAtom, pin);
    appJotaiStore.set(commentDraftTextAtom, "unfinished");
    const b = setCommentsScene("rapid-b");
    expect(threads()).toEqual([]);
    expect(appJotaiStore.get(activeCommentIdAtom)).toBeNull();
    expect(appJotaiStore.get(isPlacingCommentAtom)).toBe(false);
    expect(appJotaiStore.get(pendingDraftAnchorAtom)).toBeNull();
    expect(appJotaiStore.get(commentDraftTextAtom)).toBe("");
    createCommentFromDraft(pin, "B note");
    await Promise.all([a, b, setCommentsScene("rapid-a")]);
    expect(threads().map((t) => t.replies[0].content)).toEqual(["A note"]);
    await setCommentsScene("rapid-b");
    expect(threads().map((t) => t.replies[0].content)).toEqual(["B note"]);
  });

  it("claims old element threads by element ID and old canvas pins for the original draft only", async () => {
    const options = {
      id: "pin",
      number: 1,
      replyId: "r",
      author: "Sam",
      content: "note",
      ...pin,
    };
    const canvas = createCanvasCommentThread(options);
    const bound = {
      ...canvas,
      id: "bound",
      anchorType: "element" as const,
      elementId: "rect-a",
    };
    await set(
      "comment-threads-v1",
      [canvas, bound],
      createStore("excalidraw-comments-db", "comments-store"),
    );
    await setCommentsScene("unrelated", undefined, false, [{ id: "rect-b" }]);
    expect(threads()).toEqual([]);
    await setCommentsScene("original-draft", undefined, true, [
      { id: "rect-b" },
    ]);
    expect(threads().map((t) => t.id)).toEqual(["pin"]);
    await setCommentsScene("drawing-a");
    const claim = setCommentsScene("drawing-a", undefined, false, [
      { id: "rect-a" },
    ]);
    const newNote = createCommentFromDraft(pin, "Posted while drawing loads")!;
    appJotaiStore.set(pendingDraftAnchorAtom, pin);
    appJotaiStore.set(commentDraftTextAtom, "still typing");
    await claim;
    expect(threads().map((t) => t.id)).toEqual([newNote.id, "bound"]);
    expect(appJotaiStore.get(commentDraftTextAtom)).toBe("still typing");
    await setCommentsScene("unrelated");
    await setCommentsScene("drawing-a");
    expect(
      threads()
        .map((t) => t.id)
        .sort(),
    ).toEqual([newNote.id, "bound"].sort());
  });

  it("targets the selected canvas for imports and asks before importing a different canvas's bundle", async () => {
    await setCommentsScene("import-a");
    const note = createCommentFromDraft(pin, "Scoped")!;
    const exported = serializeCommentsBundle([note], Date.now(), "import-a");
    await setCommentsScene("import-b");
    expect((await importCommentThreads(exported, "import-a")).ok).toBe(false);
    expect(
      (await importCommentThreads(exported, "import-b", () => false)).ok,
    ).toBe(false);
    expect(threads()).toEqual([]);
    expect(
      (await importCommentThreads(exported, "import-b", async () => true)).ok,
    ).toBe(true);
    expect(threads().map((t) => t.id)).toEqual([note.id]);
  });

  it("drops an import when the canvas changes while the user is confirming it", async () => {
    await setCommentsScene("import-c");
    const note = createCommentFromDraft(pin, "Elsewhere")!;
    const exported = serializeCommentsBundle([note], Date.now(), "import-c");
    await setCommentsScene("import-d");
    const result = await importCommentThreads(
      exported,
      "import-d",
      async () => {
        await setCommentsScene("import-e");
        return true;
      },
    );
    expect(result.ok).toBe(false);
    expect(threads()).toEqual([]);
  });
});
