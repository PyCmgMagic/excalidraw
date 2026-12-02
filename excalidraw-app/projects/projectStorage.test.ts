import * as idb from "idb-keyval";
import { expect, vi } from "vitest";

import { newFrameElement } from "@excalidraw/element";

import { createCanvasCommentThread } from "../comments/commentUtils";
import { createDefaultPresentationConfig } from "../presentation/slideUtils";

import { createProjectBundle } from "./projectBundle";
import { projectRepository } from "./projectStorage";

vi.mock("idb-keyval", async (importOriginal) => {
  const actual = await importOriginal<typeof import("idb-keyval")>();
  return { ...actual, set: vi.fn(actual.set) };
});

const store = idb.createStore("excalidraw-projects-db", "projects");
const makeBundle = (documentId: string, exportedAt = 100) => {
  const frame = newFrameElement({ x: 0, y: 0, width: 640, height: 360 });
  return {
    ...createProjectBundle({
      documentId,
      name: `Project ${documentId}`,
      elements: [frame],
      appState: { viewBackgroundColor: "#ffffff" },
      files: {},
      comments: [
        createCanvasCommentThread({
          id: `${documentId}-comment`,
          replyId: `${documentId}-reply`,
          number: 1,
          author: "Reviewer",
          content: `${documentId} feedback`,
          sceneX: 10,
          sceneY: 10,
          now: 100,
        }),
      ],
      presentation: {
        ...createDefaultPresentationConfig(),
        slideOrder: [frame.id],
        slidesById: {
          [frame.id]: {
            frameId: frame.id,
            hidden: false,
            notes: `${documentId} notes`,
          },
        },
      },
    }),
    exportedAt,
  };
};

beforeEach(async () => {
  await idb.clear(store);
  vi.mocked(idb.set).mockClear();
});

describe("project repository IndexedDB persistence", () => {
  it("stores the entire project atomically and keeps project identities separate", async () => {
    const first = makeBundle("first", 100);
    const second = makeBundle("second", 200);
    await projectRepository.save(first);
    await projectRepository.save(second);

    expect(vi.mocked(idb.set)).toHaveBeenCalledTimes(2);
    expect(await projectRepository.load(first.documentId)).toEqual(first);
    expect(await projectRepository.load(second.documentId)).toEqual(second);
    expect(await projectRepository.load("missing")).toBeNull();
    expect(await projectRepository.list()).toEqual([
      { documentId: "second", name: second.name, savedAt: 200 },
      { documentId: "first", name: first.name, savedAt: 100 },
    ]);
  });

  it("replaces one project snapshot without changing another project", async () => {
    const first = makeBundle("first");
    const second = makeBundle("second");
    await projectRepository.save(first);
    await projectRepository.save(second);
    const updated = {
      ...first,
      name: "Revised name",
      comments: first.comments.map((thread) => ({ ...thread, resolved: true })),
      exportedAt: 500,
    };
    await projectRepository.save(updated);

    expect(await projectRepository.load("first")).toEqual(updated);
    expect(await projectRepository.load("second")).toEqual(second);
    expect((await projectRepository.list())[0]).toEqual({
      documentId: "first",
      name: "Revised name",
      savedAt: 500,
    });
  });

  it("reports corrupt saved projects while keeping valid recent projects accessible", async () => {
    const valid = makeBundle("valid");
    await projectRepository.save(valid);
    await idb.set("document:broken", "{", store);
    await idb.set("legacy-unrelated-value", "retain me", store);

    await expect(projectRepository.load("broken")).rejects.toThrow(
      "Could not open the saved project",
    );
    expect(await projectRepository.list()).toEqual([
      {
        documentId: valid.documentId,
        name: valid.name,
        savedAt: valid.exportedAt,
      },
    ]);
    expect(await idb.get("legacy-unrelated-value", store)).toBe("retain me");
  });

  it("leaves the prior complete snapshot readable when a write fails", async () => {
    const previous = makeBundle("durable");
    await projectRepository.save(previous);
    const failure = new Error("Quota exceeded");
    vi.mocked(idb.set).mockRejectedValueOnce(failure);

    await expect(
      projectRepository.save({ ...previous, name: "Unsaved revision" }),
    ).rejects.toBe(failure);
    expect(await projectRepository.load(previous.documentId)).toEqual(previous);
  });
});
