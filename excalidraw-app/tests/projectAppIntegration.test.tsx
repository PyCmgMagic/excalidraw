import { expect, vi } from "vitest";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import {
  act,
  fireEvent,
  render,
  unmountComponent,
  waitFor,
} from "@excalidraw/excalidraw/tests/test-utils";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import { newImageElement } from "@excalidraw/element";
import { actionClearCanvas } from "@excalidraw/excalidraw/actions/actionCanvas";
import { actionLoadScene } from "@excalidraw/excalidraw/actions/actionExport";
import * as filesystem from "@excalidraw/excalidraw/data/filesystem";

import type { DataURL, FileId } from "@excalidraw/element/types";

import ExcalidrawApp from "../App";
import { appJotaiStore } from "../app-jotai";
import { isCollaboratingAtom } from "../collab/Collab";
import { getActiveDocumentId } from "../projects/documentContext";
import {
  ACTIVE_PROJECT_KEY,
  projectBusyAtom,
  projectManagerAtom,
} from "../projects/projectManager";
import { projectRepository } from "../projects/projectStorage";
import { createProjectBundle } from "../projects/projectBundle";
import { createDefaultPresentationConfig } from "../presentation/slideUtils";
import { createCommentThread } from "../comments/commentUtils";
import {
  commentThreadsAtom,
  replaceCommentsForDocument,
} from "../comments/commentsState";

import type { ProjectBundle } from "../projects/projectBundle";

vi.mock("../data/firebase", () => ({
  loadFromFirebase: async () => null,
  saveToFirebase: () => {},
  isSavedToFirebase: () => true,
  loadFilesFromFirebase: async () => ({
    loadedFiles: [],
    erroredFiles: new Map(),
  }),
  saveFilesToFirebase: async () => ({
    savedFiles: new Map(),
    erroredFiles: new Map(),
  }),
}));

vi.mock("socket.io-client", () => ({
  default: () => ({
    close: () => {},
    on: () => {},
    once: () => {},
    off: () => {},
    emit: () => {},
  }),
}));

const { h } = window;
const saved = new Map<string, ProjectBundle>();
const rectangle = (id: string) =>
  API.createElement({ type: "rectangle", id, width: 100, height: 100 });

const IMAGE_ID = "embedded-image" as FileId;
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRzQAAAAASUVORK5CYII=" as DataURL;
const mockUrlScene = (id: string, withImage = false) => {
  const data = serializeAsJSON(
    [
      rectangle(id),
      ...(withImage
        ? [
            newImageElement({
              type: "image",
              x: 0,
              y: 0,
              width: 10,
              height: 10,
              fileId: IMAGE_ID,
              status: "saved",
            }),
          ]
        : []),
    ],
    getDefaultAppState(),
    withImage
      ? {
          [IMAGE_ID]: {
            id: IMAGE_ID,
            dataURL: PNG,
            mimeType: "image/png",
            created: 1,
          },
        }
      : {},
    "local",
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      blob: async () => new Blob([data], { type: "application/json" }),
    })),
  );
};

beforeEach(() => {
  saved.clear();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  appJotaiStore.set(isCollaboratingAtom, false);
  appJotaiStore.set(projectBusyAtom, false);
  vi.spyOn(projectRepository, "load").mockImplementation(
    async (id) => saved.get(id) || null,
  );
  vi.spyOn(projectRepository, "save").mockImplementation(async (bundle) => {
    saved.set(bundle.documentId, bundle);
  });
  vi.spyOn(projectRepository, "list").mockResolvedValue([]);
});

afterEach(() => {
  unmountComponent();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

it("opens #url as a new document instead of restoring the active saved project", async () => {
  saved.set(
    "old-project",
    createProjectBundle({
      documentId: "old-project",
      name: "Old project",
      elements: [rectangle("old")],
      appState: getDefaultAppState(),
      files: {},
      comments: [],
      presentation: createDefaultPresentationConfig(),
    }),
  );
  localStorage.setItem(ACTIVE_PROJECT_KEY, "old-project");
  mockUrlScene("from-url", true);
  window.history.replaceState(
    {},
    "",
    "/#url=https%3A%2F%2Fexample.com%2Fdrawing.excalidraw",
  );

  await render(<ExcalidrawApp />);

  expect(h.elements[0].id).toBe("from-url");
  expect(h.elements).toHaveLength(2);
  expect(
    appJotaiStore.get(projectManagerAtom)?.api.getFiles()[IMAGE_ID].dataURL,
  ).toBe(PNG);
  expect(getActiveDocumentId()).not.toBe("old-project");
  expect(saved.get("old-project")?.scene.elements[0].id).toBe("old");
});

it("opens a hash scene atomically and clears undo across documents", async () => {
  await render(<ExcalidrawApp />);
  const originalId = getActiveDocumentId();
  API.updateScene({
    elements: [rectangle("original")],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  await waitFor(() => expect(API.getUndoStack().length).toBe(1));
  mockUrlScene("replacement");

  act(() => {
    window.history.replaceState(
      {},
      "",
      "/#url=https%3A%2F%2Fexample.com%2Fnext.excalidraw",
    );
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  await waitFor(() =>
    expect(h.elements.map((element) => element.id)).toEqual(["replacement"]),
  );
  expect(getActiveDocumentId()).not.toBe(originalId);
  expect(API.getUndoStack()).toHaveLength(0);
  expect(saved.get(originalId)?.scene.elements[0].id).toBe("original");
});

it("ignores an old URL fetch after a newer hash requests another drawing", async () => {
  await render(<ExcalidrawApp />);
  let releaseFirst!: () => void;
  const delayed = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes("first")) {
      await delayed;
    }
    const raw = serializeAsJSON(
      [rectangle(url.includes("first") ? "stale" : "latest")],
      getDefaultAppState(),
      {},
      "local",
    );
    return { blob: async () => new Blob([raw], { type: "application/json" }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  act(() => {
    window.history.replaceState(
      {},
      "",
      "/#url=https%3A%2F%2Fexample.com%2Ffirst",
    );
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  act(() => {
    window.history.replaceState(
      {},
      "",
      "/#url=https%3A%2F%2Fexample.com%2Fsecond",
    );
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    releaseFirst();
  });
  await waitFor(() =>
    expect(h.elements.map((element) => element.id)).toEqual(["latest"]),
  );
  expect(
    [...saved.values()].some((bundle) =>
      bundle.scene.elements.some((element) => element.id === "stale"),
    ),
  ).toBe(false);
});

it("keeps the active pointer and blocks editing when stored data cannot be read", async () => {
  localStorage.setItem(ACTIVE_PROJECT_KEY, "unreadable");
  vi.mocked(projectRepository.load).mockRejectedValue(
    new Error("Storage unavailable"),
  );

  const ui = await render(<ExcalidrawApp />);

  expect(ui.getByRole("alert").textContent).toContain("Storage unavailable");
  expect(ui.getByRole("button", { name: "Retry" })).toBeDefined();
  expect(ui.container.querySelector("[inert]")).not.toBeNull();
  expect(h.app.props.interaction).toBe(false);
  expect(localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe("unreadable");
  expect(projectRepository.save).not.toHaveBeenCalled();
});

it("Clear saves the old drawing and comments before opening an empty project", async () => {
  await render(<ExcalidrawApp />);
  const originalId = getActiveDocumentId();
  API.updateScene({ elements: [rectangle("clear-original")] });
  const note = createCommentThread(
    {
      id: "before-clear",
      replyId: "before-clear-reply",
      number: 1,
      author: "Reviewer",
      content: "Keep with the original drawing",
    },
    { anchorType: "canvas", sceneX: 20, sceneY: 30 },
  );
  act(() => replaceCommentsForDocument([note]));

  API.executeAction(actionClearCanvas);

  await waitFor(() => expect(getActiveDocumentId()).not.toBe(originalId));
  expect(h.state.canvasId).toBe(getActiveDocumentId());
  expect(h.elements.filter((element) => !element.isDeleted)).toEqual([]);
  expect(appJotaiStore.get(commentThreadsAtom)).toEqual([]);
  expect(saved.get(originalId)?.scene.elements[0].id).toBe("clear-original");
  expect(saved.get(originalId)?.comments).toEqual([note]);
});

it("opens embedded native comments under the incoming canvas identity", async () => {
  await render(<ExcalidrawApp />);
  const originalId = getActiveDocumentId();
  const note = createCommentThread(
    {
      id: "native-thread",
      replyId: "native-reply",
      number: 1,
      author: "Reviewer",
      content: "Native review <kept>",
    },
    { anchorType: "canvas", sceneX: 20, sceneY: 30 },
  );
  const raw = serializeAsJSON(
    [rectangle("native-shape")],
    { ...getDefaultAppState(), canvasId: "native-review-canvas" },
    {},
    "local",
    { excalidrawComments: { version: 1, threads: [note] } },
  );
  vi.spyOn(filesystem, "fileOpen").mockResolvedValue(
    new File([raw], "review.excalidraw", { type: "application/json" }),
  );

  API.executeAction(actionLoadScene);

  await waitFor(() => expect(h.elements[0]?.id).toBe("native-shape"));
  expect(getActiveDocumentId()).toBe("native-review-canvas");
  expect(h.state.canvasId).toBe("native-review-canvas");
  expect(appJotaiStore.get(commentThreadsAtom)).toEqual([note]);
  expect(saved.has(originalId)).toBe(true);
});

it("blocks canvas and global keyboard editing while a project switch is busy", async () => {
  const ui = await render(<ExcalidrawApp />);
  API.updateScene({
    elements: [rectangle("protected")],
    appState: { selectedElementIds: { protected: true } },
  });
  act(() => appJotaiStore.set(projectBusyAtom, true));

  expect(ui.getByRole("status").textContent).toBe("Opening project…");
  expect(ui.container.querySelector("[inert]")).not.toBeNull();
  expect(h.app.props.handleKeyboardGlobally).toBe(false);
  fireEvent.keyDown(document, { key: "Delete" });
  expect(h.elements[0].isDeleted).toBe(false);

  act(() => appJotaiStore.set(projectBusyAtom, false));
  expect(ui.container.querySelector("[inert]")).toBeNull();
  expect(h.app.props.interaction).toBeUndefined();
});

it("saves a room as a separate project when leaving collaboration", async () => {
  vi.stubGlobal("crypto", {
    getRandomValues: (values: Uint8Array) =>
      values.forEach((_, index) => {
        values[index] = Math.floor(Math.random() * 256);
      }),
    subtle: {
      generateKey: () => {},
      exportKey: () => ({ k: "sTdLvMC_M3V8_vGa3UVRDg" }),
    },
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await render(<ExcalidrawApp />);
  API.updateScene({ elements: [rectangle("local")] });
  const localId = getActiveDocumentId();
  act(() => {
    void window.collab.startCollaboration(null);
  });
  await waitFor(() => expect(window.collab.portal.socket).not.toBeNull());
  expect(saved.get(localId)?.scene.elements[0].id).toBe("local");
  expect(getActiveDocumentId()).not.toBe(localId);
  API.updateScene({ elements: [rectangle("remote")] });

  await act(async () => {
    await window.collab.stopCollaboration(true);
  });

  expect(window.collab.isCollaborating()).toBe(false);
  expect(saved.get(localId)?.scene.elements[0].id).toBe("local");
  expect(saved.get(getActiveDocumentId())?.scene.elements[0].id).toBe("remote");
  expect(appJotaiStore.get(projectManagerAtom)?.suspended).toBe(false);
});
