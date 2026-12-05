import { newFrameElement } from "@excalidraw/element";
import { vi } from "vitest";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore } from "../app-jotai";
import { presentationConfigAtom } from "../presentation/presentationState";
import { createDefaultPresentationConfig } from "../presentation/slideUtils";

import { exportReviewReport } from "./exportReviewReport";

const frame = (id: string, name: string, x: number) => ({
  ...newFrameElement({ x, y: 0, width: 100, height: 100, name }),
  id,
});

const exportHtml = async (elements: ReturnType<typeof frame>[]) => {
  let blob: Blob | undefined;
  const create = vi.fn((value: Blob) => {
    blob = value;
    return "blob:report";
  });
  Object.assign(window.URL, { createObjectURL: create, revokeObjectURL() {} });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const api = {
    getSceneElements: () => elements,
    getFiles: () => ({}),
    getAppState: () => ({ viewBackgroundColor: "#fff", name: "Review" }),
    setToast: vi.fn(),
  } as unknown as ExcalidrawImperativeAPI;
  await exportReviewReport(api, [], document, { includePreviews: false });
  expect(create).toHaveBeenCalledTimes(1);
  // jsdom's Blob has no text() method.
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob!);
  });
};

afterEach(() => {
  vi.restoreAllMocks();
});

it("orders report pages like the slide list when frames are missing from the saved order", async () => {
  // Stacking order (right drawn first) differs from reading order.
  const elements = [
    frame("right", "Right page", 400),
    frame("left", "Left page", 0),
  ];
  appJotaiStore.set(presentationConfigAtom, createDefaultPresentationConfig());
  const html = await exportHtml(elements);
  expect(html.indexOf("Left page")).toBeGreaterThan(-1);
  expect(html.indexOf("Left page")).toBeLessThan(html.indexOf("Right page"));

  appJotaiStore.set(presentationConfigAtom, {
    ...createDefaultPresentationConfig(),
    slideOrder: ["right"],
  });
  const reordered = await exportHtml(elements);
  expect(reordered.indexOf("Right page")).toBeLessThan(
    reordered.indexOf("Left page"),
  );
});
