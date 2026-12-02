import * as idb from "idb-keyval";
import { vi } from "vitest";

import {
  LEGACY_DOCUMENT_ID,
  setActiveDocumentId,
} from "../projects/documentContext";

import { createCanvasCommentThread } from "./commentUtils";
import { loadCommentThreads, saveCommentThreads } from "./storage";

vi.mock("idb-keyval", async (importOriginal) => {
  const actual = await importOriginal<typeof import("idb-keyval")>();
  return { ...actual, get: vi.fn(actual.get), set: vi.fn(actual.set) };
});

const thread = createCanvasCommentThread({
  id: "comment",
  replyId: "reply",
  number: 1,
  author: "Reviewer",
  content: "Check this frame",
  sceneX: 10,
  sceneY: 20,
  now: 100,
});
const store = idb.createStore("excalidraw-comments-db", "comments-store");

beforeEach(async () => {
  await idb.clear(store);
  setActiveDocumentId(LEGACY_DOCUMENT_ID);
});

afterEach(() => {
  vi.restoreAllMocks();
  setActiveDocumentId(LEGACY_DOCUMENT_ID);
});

describe("comment document storage", () => {
  it("rejects strict read failures while retaining the default empty fallback", async () => {
    const failure = new Error("IndexedDB temporarily unavailable");
    await idb.set("comment-threads-v1", [thread], store);
    vi.mocked(idb.get).mockRejectedValueOnce(failure);
    await expect(
      loadCommentThreads(LEGACY_DOCUMENT_ID, { strict: true }),
    ).rejects.toBe(failure);
    vi.mocked(idb.get).mockRejectedValueOnce(failure);
    expect(await loadCommentThreads(LEGACY_DOCUMENT_ID)).toEqual([]);
    expect(
      await loadCommentThreads(LEGACY_DOCUMENT_ID, { strict: true }),
    ).toEqual([thread]);
  });

  it("keeps the legacy key and isolates two project documents", async () => {
    await idb.set("comment-threads-v1", [thread], store);
    const projectA = { ...thread, id: "project-a" };
    const projectB = { ...thread, id: "project-b" };

    await saveCommentThreads([projectA], "project/a");
    await saveCommentThreads([projectB], "project%2Fa");

    expect(await loadCommentThreads(LEGACY_DOCUMENT_ID)).toEqual([thread]);
    expect(await loadCommentThreads("project/a")).toEqual([projectA]);
    expect(await loadCommentThreads("project%2Fa")).toEqual([projectB]);
    expect(await loadCommentThreads("new-project")).toEqual([]);
    expect(await idb.get("comment-threads-v1", store)).toEqual([thread]);

    await saveCommentThreads([], LEGACY_DOCUMENT_ID);
    expect(await idb.get("comment-threads-v1", store)).toEqual([]);
    expect(await loadCommentThreads("project/a")).toEqual([projectA]);
  });

  it("captures the default document before asynchronous storage completes", async () => {
    setActiveDocumentId("project-a");
    const saving = saveCommentThreads([thread]);
    setActiveDocumentId("project-b");
    await saving;

    expect(await loadCommentThreads()).toEqual([]);
    setActiveDocumentId("project-a");
    const loading = loadCommentThreads();
    setActiveDocumentId("project-b");
    expect(await loading).toEqual([thread]);
  });

  it("rejects failed writes so callers can block a document switch", async () => {
    const failure = new Error("Quota exceeded");
    vi.mocked(idb.set).mockRejectedValueOnce(failure);
    await expect(saveCommentThreads([thread], "project-a")).rejects.toBe(
      failure,
    );
    expect(await loadCommentThreads("project-a")).toEqual([]);
  });
});
