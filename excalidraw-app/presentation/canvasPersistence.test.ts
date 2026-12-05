import { createStore, get, set } from "idb-keyval";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appJotaiStore } from "../app-jotai";

import {
  activatePresentationCanvas,
  flushPresentationConfig,
  hydratePresentationConfig,
  moveSlide,
  presentationConfigAtom,
  presentationHydratedAtom,
  updateSlideMeta,
} from "./presentationState";
import * as storage from "./storage";

import type { PresentationConfig } from "./types";

const config = (...ids: string[]): PresentationConfig => ({
  version: 1,
  aspectRatio: "4:3",
  slideOrder: ids,
  slidesById: Object.fromEntries(
    ids.map((id) => [id, { frameId: id, notes: id, hidden: false }]),
  ),
  updatedAt: 5,
});

afterEach(async () => {
  await flushPresentationConfig();
  vi.restoreAllMocks();
});

describe("presentation canvas persistence", () => {
  it("flushes debounced edits under their original key and restores canvases with shared frame IDs", async () => {
    const frames = ["same", "other"];
    await storage.savePresentationConfig(config(...frames), "drawing-a");
    await storage.savePresentationConfig(config(...frames), "drawing-b");
    await activatePresentationCanvas("drawing-a", frames);
    updateSlideMeta("same", { notes: "A notes", hidden: true });
    moveSlide(1, 0);
    await activatePresentationCanvas("drawing-b", frames);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      config(...frames),
    );
    updateSlideMeta("same", { notes: "B notes" });
    await activatePresentationCanvas("drawing-a", frames);
    expect(appJotaiStore.get(presentationConfigAtom)).toMatchObject({
      slideOrder: ["other", "same"],
      slidesById: { same: { notes: "A notes", hidden: true } },
    });
    expect(
      await storage.loadPresentationConfig("drawing-b", frames),
    ).toMatchObject({
      slideOrder: frames,
      slidesById: { same: { notes: "B notes", hidden: false } },
    });
  });

  it("still loads the next canvas after an earlier presentation save failed", async () => {
    await storage.savePresentationConfig(config("slide"), "after-failure-a");
    await storage.savePresentationConfig(config("kept"), "after-failure-b");
    await activatePresentationCanvas("after-failure-a", ["slide"]);
    vi.spyOn(storage, "savePresentationConfig").mockRejectedValueOnce(
      new Error("Quota exceeded"),
    );
    updateSlideMeta("slide", { notes: "unsaved" });
    await expect(flushPresentationConfig()).rejects.toThrow("Quota exceeded");

    await activatePresentationCanvas("after-failure-b", ["kept"]);
    expect(appJotaiStore.get(presentationHydratedAtom)).toBe(true);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(config("kept"));
    // Saving resumes normally on the new canvas.
    updateSlideMeta("kept", { notes: "saved" });
    await flushPresentationConfig();
    expect(
      await storage.loadPresentationConfig("after-failure-b", ["kept"]),
    ).toMatchObject({ slidesById: { kept: { notes: "saved" } } });
  });

  it("migrates only matching legacy frame metadata after a drawing first appears blank", async () => {
    const db = createStore("excalidraw-presentation-db", "presentation-store");
    const legacy = config("a2", "b1", "a1");
    legacy.slidesById.b1.hidden = true;
    await set("presentation-config-v1", legacy, db);
    await activatePresentationCanvas("legacy-a", []);
    await activatePresentationCanvas("legacy-a", ["a1", "a2"]);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(
      config("a2", "a1"),
    );
    expect(
      await storage.loadPresentationConfig("legacy-b", ["b1"]),
    ).toMatchObject({
      slideOrder: ["b1"],
      slidesById: { b1: { notes: "b1", hidden: true } },
    });
    expect(await get("presentation-config-v1", db)).toEqual(legacy);
    expect(await storage.loadPresentationConfig("legacy-a", [])).toEqual(
      config("a2", "a1"),
    );
  });

  it("ignores late reads from prior activations, including an older visit to the same ID", async () => {
    let finishOld!: (config: PresentationConfig) => void;
    const delayed = new Promise<PresentationConfig>((resolve) => {
      finishOld = resolve;
    });
    vi.spyOn(storage, "loadPresentationConfig")
      .mockImplementationOnce(() => delayed)
      .mockResolvedValueOnce(config("b"))
      .mockResolvedValueOnce(config("new-a"));
    const previous = activatePresentationCanvas("race-a", ["old-a"]);
    await Promise.resolve();
    expect(appJotaiStore.get(presentationHydratedAtom)).toBe(false);
    await activatePresentationCanvas("race-b", ["b"]);
    await activatePresentationCanvas("race-a", ["new-a"]);
    finishOld(config("old-a"));
    await previous;
    await hydratePresentationConfig();
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(config("new-a"));
  });
});
