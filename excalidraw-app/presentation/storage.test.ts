import * as idb from "idb-keyval";
import { vi } from "vitest";

import {
  LEGACY_DOCUMENT_ID,
  setActiveDocumentId,
} from "../projects/documentContext";

import { createDefaultPresentationConfig } from "./slideUtils";
import { loadPresentationConfig, savePresentationConfig } from "./storage";

import type { PresentationConfig } from "./types";

vi.mock("idb-keyval", async (importOriginal) => {
  const actual = await importOriginal<typeof import("idb-keyval")>();
  return { ...actual, get: vi.fn(actual.get), set: vi.fn(actual.set) };
});

const config: PresentationConfig = {
  version: 1,
  aspectRatio: "4:3",
  slideOrder: ["frame-a"],
  slidesById: {
    "frame-a": { frameId: "frame-a", hidden: false, notes: "First draft" },
  },
  updatedAt: 100,
};
const store = idb.createStore(
  "excalidraw-presentation-db",
  "presentation-store",
);

beforeEach(async () => {
  await idb.clear(store);
  setActiveDocumentId(LEGACY_DOCUMENT_ID);
});

afterEach(() => {
  vi.restoreAllMocks();
  setActiveDocumentId(LEGACY_DOCUMENT_ID);
});

describe("presentation document storage", () => {
  it("rejects strict read failures while retaining the default configuration fallback", async () => {
    const failure = new Error("IndexedDB temporarily unavailable");
    await idb.set("presentation-config-v1", config, store);
    vi.mocked(idb.get).mockRejectedValueOnce(failure);
    await expect(
      loadPresentationConfig(LEGACY_DOCUMENT_ID, { strict: true }),
    ).rejects.toBe(failure);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(idb.get).mockRejectedValueOnce(failure);
    expect(await loadPresentationConfig(LEGACY_DOCUMENT_ID)).toEqual(
      createDefaultPresentationConfig(),
    );
    expect(warning).toHaveBeenCalledTimes(1);
    expect(
      await loadPresentationConfig(LEGACY_DOCUMENT_ID, { strict: true }),
    ).toEqual(config);
  });

  it("preserves legacy data while storing independent project settings", async () => {
    await idb.set("presentation-config-v1", config, store);
    const projectA = { ...config, updatedAt: 200 };
    const projectB = { ...config, updatedAt: 300 };
    await savePresentationConfig(projectA, "project/a");
    await savePresentationConfig(projectB, "project%2Fa");

    expect(await loadPresentationConfig(LEGACY_DOCUMENT_ID)).toEqual(config);
    expect(await loadPresentationConfig("project/a")).toEqual(projectA);
    expect(await loadPresentationConfig("project%2Fa")).toEqual(projectB);
    expect(await loadPresentationConfig("new-project")).toEqual(
      createDefaultPresentationConfig(),
    );
    expect(await idb.get("presentation-config-v1", store)).toEqual(config);

    await savePresentationConfig(projectA, LEGACY_DOCUMENT_ID);
    expect(await idb.get("presentation-config-v1", store)).toEqual(projectA);
    expect(await loadPresentationConfig("project%2Fa")).toEqual(projectB);
  });

  it("captures the default document when starting reads and writes", async () => {
    setActiveDocumentId("project-a");
    const saving = savePresentationConfig(config);
    setActiveDocumentId("project-b");
    await saving;
    expect(await loadPresentationConfig()).toEqual(
      createDefaultPresentationConfig(),
    );

    setActiveDocumentId("project-a");
    const loading = loadPresentationConfig();
    setActiveDocumentId("project-b");
    expect(await loading).toEqual(config);
  });

  it("reads old canvas records without removing them and prefers newer project settings", async () => {
    const oldKey = "presentation-config-v2:imported-canvas";
    await idb.set(oldKey, config, store);
    expect(
      await loadPresentationConfig("imported-canvas", { strict: true }),
    ).toEqual(config);

    const updated = { ...config, updatedAt: 250 };
    await savePresentationConfig(updated, "imported-canvas");
    expect(await loadPresentationConfig("imported-canvas")).toEqual(updated);
    expect(await idb.get(oldKey, store)).toEqual(config);
  });

  it("propagates write failures instead of reporting a successful save", async () => {
    const failure = new Error("Storage unavailable");
    vi.mocked(idb.set).mockRejectedValueOnce(failure);
    await expect(savePresentationConfig(config, "project-a")).rejects.toBe(
      failure,
    );
    expect(await loadPresentationConfig("project-a")).toEqual(
      createDefaultPresentationConfig(),
    );
  });
});
