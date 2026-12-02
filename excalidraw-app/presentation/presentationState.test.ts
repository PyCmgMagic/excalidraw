import { vi } from "vitest";

import { appJotaiStore } from "../app-jotai";
import {
  persistenceErrorAtom,
  setActiveDocumentId,
} from "../projects/documentContext";

import {
  flushPresentation,
  hydratePresentationConfig,
  persistPresentationConfig,
  presentationConfigAtom,
  presentationHydratedAtom,
  presentationSessionAtom,
  replacePresentationForDocument,
} from "./presentationState";
import { createDefaultPresentationConfig } from "./slideUtils";
import * as storage from "./storage";

import type { PresentationConfig } from "./types";

const makeConfig = (notes: string): PresentationConfig => ({
  version: 1,
  aspectRatio: "4:3",
  slideOrder: ["frame-a"],
  slidesById: {
    "frame-a": { frameId: "frame-a", hidden: false, notes },
  },
  updatedAt: 100,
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
  vi.useFakeTimers();
  setActiveDocumentId(`presentation-test-${++testNumber}`);
  replacePresentationForDocument(createDefaultPresentationConfig());
  appJotaiStore.set(persistenceErrorAtom, null);
  vi.spyOn(storage, "loadPresentationConfig").mockResolvedValue(
    createDefaultPresentationConfig(),
  );
  vi.spyOn(storage, "savePresentationConfig").mockResolvedValue();
});

afterEach(() => {
  replacePresentationForDocument(createDefaultPresentationConfig());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("presentation document lifecycle", () => {
  it.each([false, true])(
    "ignores late hydration after replacement (document switch: %s)",
    async (switchDocument) => {
      const loading = deferred<PresentationConfig>();
      vi.mocked(storage.loadPresentationConfig).mockReturnValueOnce(
        loading.promise,
      );
      setActiveDocumentId(`loading-${testNumber}`);
      const hydration = hydratePresentationConfig();
      expect(hydratePresentationConfig()).toBe(hydration);

      appJotaiStore.set(presentationSessionAtom, (session) => ({
        ...session,
        active: true,
        currentFrameId: "old-frame",
        showOverview: true,
      }));
      if (switchDocument) {
        setActiveDocumentId(`replacement-${testNumber}`);
      }
      const replacement = makeConfig("Replacement project");
      replacePresentationForDocument(replacement);
      loading.resolve(makeConfig("Stale project"));
      await hydration;
      await hydratePresentationConfig();

      expect(appJotaiStore.get(presentationConfigAtom)).toEqual(replacement);
      expect(appJotaiStore.get(presentationHydratedAtom)).toBe(true);
      expect(appJotaiStore.get(presentationSessionAtom)).toMatchObject({
        active: false,
        currentFrameId: null,
        showOverview: false,
      });
      expect(storage.loadPresentationConfig).toHaveBeenCalledTimes(1);
      expect(storage.savePresentationConfig).not.toHaveBeenCalled();
    },
  );

  it("reloads after a document switch and discards the previous response", async () => {
    const oldLoad = deferred<PresentationConfig>();
    const newLoad = deferred<PresentationConfig>();
    vi.mocked(storage.loadPresentationConfig)
      .mockReturnValueOnce(oldLoad.promise)
      .mockReturnValueOnce(newLoad.promise);
    setActiveDocumentId("loading-a");
    const first = hydratePresentationConfig();
    setActiveDocumentId("loading-b");
    const second = hydratePresentationConfig();
    expect(appJotaiStore.get(presentationHydratedAtom)).toBe(false);
    newLoad.resolve(makeConfig("B"));
    await second;
    oldLoad.resolve(makeConfig("A"));
    await first;

    expect(storage.loadPresentationConfig).toHaveBeenNthCalledWith(
      1,
      "loading-a",
    );
    expect(storage.loadPresentationConfig).toHaveBeenNthCalledWith(
      2,
      "loading-b",
    );
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(makeConfig("B"));
  });

  it("keeps edits made during hydration and flushes the latest configuration", async () => {
    const loading = deferred<PresentationConfig>();
    vi.mocked(storage.loadPresentationConfig).mockReturnValueOnce(
      loading.promise,
    );
    setActiveDocumentId("opening-document");
    const hydration = hydratePresentationConfig();
    const edited = makeConfig("Edited during load");
    persistPresentationConfig(edited);
    loading.resolve(makeConfig("Stored version"));
    await hydration;
    await flushPresentation();
    await vi.advanceTimersByTimeAsync(300);

    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(edited);
    expect(storage.savePresentationConfig).toHaveBeenCalledTimes(1);
    expect(storage.savePresentationConfig).toHaveBeenCalledWith(
      edited,
      "opening-document",
    );
  });

  it("captures the document when scheduling a delayed save", async () => {
    setActiveDocumentId("scheduled-a");
    replacePresentationForDocument(createDefaultPresentationConfig());
    const edited = makeConfig("Saved to A");
    persistPresentationConfig(edited);
    setActiveDocumentId("scheduled-b");
    await vi.advanceTimersByTimeAsync(200);

    expect(storage.savePresentationConfig).toHaveBeenCalledTimes(1);
    expect(storage.savePresentationConfig).toHaveBeenCalledWith(
      edited,
      "scheduled-a",
    );
  });

  it("cancels an old debounce when replacing the project configuration", async () => {
    setActiveDocumentId("cancelled-a");
    replacePresentationForDocument(createDefaultPresentationConfig());
    persistPresentationConfig(makeConfig("Pending A"));
    setActiveDocumentId("cancelled-b");
    const replacement = makeConfig("B");
    replacePresentationForDocument(replacement);
    await vi.advanceTimersByTimeAsync(300);

    expect(storage.savePresentationConfig).not.toHaveBeenCalled();
    await flushPresentation();
    expect(storage.savePresentationConfig).toHaveBeenCalledTimes(1);
    expect(storage.savePresentationConfig).toHaveBeenCalledWith(
      replacement,
      "cancelled-b",
    );
  });

  it("waits for an in-flight old write without writing new data to the old document", async () => {
    const firstWrite = deferred<void>();
    const saved = new Map<string, PresentationConfig>();
    vi.mocked(storage.savePresentationConfig).mockImplementation(
      async (config, documentId) => {
        if (documentId === "queued-a") {
          await firstWrite.promise;
        }
        saved.set(documentId!, config);
      },
    );
    setActiveDocumentId("queued-a");
    replacePresentationForDocument(createDefaultPresentationConfig());
    persistPresentationConfig(makeConfig("A"));
    await vi.advanceTimersByTimeAsync(200);
    expect(storage.savePresentationConfig).toHaveBeenCalledTimes(1);

    setActiveDocumentId("queued-b");
    replacePresentationForDocument(makeConfig("B"));
    persistPresentationConfig(makeConfig("Latest B"));
    const flushing = flushPresentation();
    firstWrite.resolve();
    await flushing;
    await vi.advanceTimersByTimeAsync(300);

    expect(saved.get("queued-a")).toEqual(makeConfig("A"));
    expect(saved.get("queued-b")).toEqual(makeConfig("Latest B"));
    expect(storage.savePresentationConfig).toHaveBeenCalledTimes(2);
  });

  it("surfaces automatic failures and rejects flush until saving succeeds", async () => {
    const failure = new Error("Quota exceeded");
    vi.mocked(storage.savePresentationConfig).mockRejectedValue(failure);
    const edited = makeConfig("Unsaved notes");
    persistPresentationConfig(edited);
    await vi.advanceTimersByTimeAsync(200);
    expect(appJotaiStore.get(persistenceErrorAtom)).toContain(
      "Could not save presentation settings",
    );
    await expect(flushPresentation()).rejects.toBe(failure);
    expect(appJotaiStore.get(presentationConfigAtom)).toEqual(edited);

    vi.mocked(storage.savePresentationConfig).mockResolvedValue();
    await flushPresentation();
    expect(appJotaiStore.get(persistenceErrorAtom)).toBeNull();
  });
});
