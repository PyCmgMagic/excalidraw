import React from "react";
import { expect } from "vitest";

import { MIME_TYPES } from "@excalidraw/common";

import { actionLoadScene } from "../actions/actionExport";
import { actionClearCanvas } from "../actions/actionCanvas";
import * as filesystem from "../data/filesystem";
import { serializeAsJSON } from "../data/json";
import { Excalidraw } from "../index";

import { API } from "./helpers/api";
import { act, fireEvent, GlobalTestState, render, waitFor } from "./test-utils";

import type { ExcalidrawProps } from "../types";

const { h } = window;

const setup = async (
  onBeforeSceneLoad?: ExcalidrawProps["onBeforeSceneLoad"],
) => {
  await render(
    <Excalidraw
      onBeforeSceneLoad={onBeforeSceneLoad}
      initialData={{
        elements: [API.createElement({ type: "rectangle", id: "current" })],
        appState: { viewBackgroundColor: "#ffffff" },
      }}
    />,
  );
};

const sceneFile = (customData?: Record<string, unknown>) =>
  new h.app.ownerWindow.File(
    [
      serializeAsJSON(
        [API.createElement({ type: "ellipse", id: "incoming" })],
        { ...h.state, viewBackgroundColor: "#ff0000" },
        {},
        "local",
        customData,
      ),
    ],
    "other.excalidraw",
    { type: MIME_TYPES.json },
  );

const openDrawing = async (customData?: Record<string, unknown>) => {
  vi.spyOn(filesystem, "fileOpen").mockResolvedValue(sceneFile(customData));
  await act(async () => {
    const result = await actionLoadScene.perform(
      h.app.scene.getElementsIncludingDeleted(),
      h.state,
      undefined,
      h.app,
    );
    h.app.syncActionResult(result);
  });
};

const dropFile = (file: File, shiftKey = false) => {
  const target = GlobalTestState.interactiveCanvas;
  const event = new h.app.ownerWindow.MouseEvent("drop", {
    bubbles: true,
    cancelable: true,
    clientX: 200,
    clientY: 200,
    shiftKey,
  });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      files: [file],
      types: ["Files"],
      items: [{ kind: "file", type: file.type, getAsFile: () => file }],
    },
  });
  fireEvent(target, event);
};

afterEach(() => vi.restoreAllMocks());

describe("before native Open replaces the scene", () => {
  it("offers embedded host extensions before the host takes over loading", async () => {
    const hook = vi.fn(async () => false);
    await setup(hook);
    const customData = {
      review: { threads: [{ id: "thread", text: "Keep <notes>" }] },
    };
    await openDrawing(customData);
    expect(hook).toHaveBeenCalledWith(expect.objectContaining({ customData }));
    expect(h.elements[0].id).toBe("current");
  });
  it("preserves default loading when no hook is provided", async () => {
    await setup();
    await openDrawing();
    expect(h.app.scene.getNonDeletedElements()).toEqual([
      expect.objectContaining({ id: "incoming", type: "ellipse" }),
    ]);
    expect(h.state.viewBackgroundColor).toBe("#ff0000");
  });

  it.each([true, undefined])(
    "continues default loading when the host returns %s",
    async (result) => {
      const hook = vi.fn(async () => result);
      await setup(hook);
      await openDrawing();
      expect(hook).toHaveBeenCalledExactlyOnceWith({
        elements: [
          expect.objectContaining({ id: "incoming", type: "ellipse" }),
        ],
        appState: expect.objectContaining({ viewBackgroundColor: "#ff0000" }),
        files: {},
      });
      expect(h.app.scene.getNonDeletedElements()[0].id).toBe("incoming");
    },
  );

  it("awaits a host decision and does not apply the scene after false", async () => {
    let resolveDecision!: (allow: boolean) => void;
    const decision = new Promise<boolean>((resolve) => {
      resolveDecision = resolve;
    });
    const hook = vi.fn(() => decision);
    await setup(hook);
    const original = [...h.elements];
    vi.spyOn(filesystem, "fileOpen").mockResolvedValue(sceneFile());
    const resultPromise = actionLoadScene.perform(
      h.app.scene.getElementsIncludingDeleted(),
      h.state,
      undefined,
      h.app,
    );
    await waitFor(() => expect(hook).toHaveBeenCalledOnce());
    expect(h.elements).toEqual(original);
    await act(async () => {
      resolveDecision(false);
      const result = await resultPromise;
      expect(result).toBe(false);
      h.app.syncActionResult(result);
    });
    expect(h.elements).toEqual(original);
    expect(h.state.viewBackgroundColor).toBe("#ffffff");
  });

  it("reports host failures and keeps the current scene", async () => {
    await setup(async () => {
      throw new Error("Unable to save current project");
    });
    const original = [...h.elements];
    await openDrawing();
    expect(h.elements).toEqual(original);
    expect(h.state.viewBackgroundColor).toBe("#ffffff");
    expect(h.state.errorMessage).toBe("Unable to save current project");
  });
});

describe("before Clear replaces the scene", () => {
  const clear = async () => {
    await act(async () => {
      h.app.syncActionResult(
        await actionClearCanvas.perform(
          h.app.scene.getElementsIncludingDeleted(),
          h.state,
          undefined,
          h.app,
        ),
      );
    });
  };

  it("preserves the SDK's undoable clear without a hook", async () => {
    await setup();
    await clear();
    expect(h.elements[0].isDeleted).toBe(true);
    expect(API.getUndoStack()).toHaveLength(1);
  });

  it("lets the host save the current drawing and replace Clear atomically", async () => {
    const hook = vi.fn(async () => false);
    await setup(hook);
    await clear();
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({ elements: [], files: {} }),
    );
    expect(h.elements[0].isDeleted).toBe(false);
    expect(API.getUndoStack()).toHaveLength(0);
  });

  it("keeps current data after a failed pre-clear save", async () => {
    await setup(async () => {
      throw new Error("Storage full");
    });
    await clear();
    expect(h.elements[0].isDeleted).toBe(false);
    expect(h.state.errorMessage).toBe("Storage full");
  });
});

describe("before dropped native scenes replace the canvas", () => {
  it.each(["json", "png", "svg"])(
    "allows the host to intercept %s replacement",
    async (format) => {
      const hook = vi.fn<NonNullable<ExcalidrawProps["onBeforeSceneLoad"]>>(
        async () => false,
      );
      await setup(hook);
      const original = [...h.elements];
      const file =
        format === "json"
          ? sceneFile()
          : await API.loadFile(`./fixtures/smiley_embedded_v2.${format}`);
      dropFile(file);
      await waitFor(() => expect(hook).toHaveBeenCalledOnce());
      expect(hook.mock.calls[0][0]).toMatchObject({
        elements: [
          expect.objectContaining({
            type: format === "json" ? "ellipse" : "text",
          }),
        ],
      });
      expect(h.elements).toEqual(original);
      expect(h.state.toast).toBeNull();
    },
  );

  it.each(["json", "png"])(
    "keeps the current scene when the %s drop hook rejects",
    async (format) => {
      const hook = vi.fn(async () => {
        throw new Error("Cannot archive project");
      });
      await setup(hook);
      const original = [...h.elements];
      dropFile(
        format === "json"
          ? sceneFile()
          : await API.loadFile("./fixtures/smiley_embedded_v2.png"),
      );
      await waitFor(() =>
        expect(h.state.errorMessage).toBe("Cannot archive project"),
      );
      expect(h.elements).toEqual(original);
    },
  );

  it.each(["json", "png", "svg"])(
    "does not intercept Shift-drop insertion of %s",
    async (format) => {
      const hook = vi.fn(async () => false);
      await setup(hook);
      const file =
        format === "json"
          ? sceneFile()
          : await API.loadFile(`./fixtures/smiley_embedded_v2.${format}`);
      dropFile(file, true);
      await waitFor(() =>
        expect(h.app.scene.getNonDeletedElements()).toHaveLength(2),
      );
      expect(hook).not.toHaveBeenCalled();
      expect(h.app.scene.getNonDeletedElements()[0].id).toBe("current");
    },
  );

  it("does not intercept library imports", async () => {
    const hook = vi.fn(async () => false);
    await setup(hook);
    const updateLibrary = vi.spyOn(h.app.library, "updateLibrary");
    const original = [...h.elements];
    await act(async () => {
      await h.app.loadFileToCanvas(
        await API.loadFile("./fixtures/fixture_library.excalidrawlib"),
        null,
      );
    });
    expect(updateLibrary).toHaveBeenCalledOnce();
    expect(hook).not.toHaveBeenCalled();
    expect(h.elements).toEqual(original);
  });

  it("does not intercept regular images", async () => {
    const hook = vi.fn(async () => false);
    await setup(hook);
    const insertImages = vi
      .spyOn(h.app, "insertImages")
      .mockResolvedValue(undefined);
    dropFile(await API.loadFile("./fixtures/smiley.png"));
    await waitFor(() => expect(insertImages).toHaveBeenCalledOnce());
    expect(hook).not.toHaveBeenCalled();
  });
});
