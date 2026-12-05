import {
  newElement,
  newFreeDrawElement,
  newFrameElement,
  newImageElement,
  newTextElement,
} from "@excalidraw/element";

import type { DataURL, FileId } from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";

import {
  createCanvasCommentThread,
  createElementCommentThread,
} from "../comments/commentUtils";
import { createDefaultPresentationConfig } from "../presentation/slideUtils";

import {
  createProjectBundle,
  MAX_PROJECT_BUNDLE_BYTES,
  MAX_PROJECT_TEXT_LENGTH,
  parseProjectBundle,
  serializeProjectBundle,
} from "./projectBundle";

import type { ProjectBundle, ProjectBundleInput } from "./projectBundle";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRzQAAAAASUVORK5CYII=" as DataURL;
const fileId = "image-a" as FileId;
const frame = newFrameElement({ x: 0, y: 0, width: 640, height: 360 });
const rectangle = newElement({
  type: "rectangle",
  x: 20,
  y: -5,
  width: 80,
  height: 40,
  frameId: frame.id,
});
const image = newImageElement({
  type: "image",
  x: 120,
  y: 30,
  width: 80,
  height: 40,
  fileId,
  status: "saved",
  frameId: frame.id,
});

const makeInput = (): ProjectBundleInput => ({
  documentId: "document-1",
  name: '课程设计 <项目> & "原稿"',
  elements: [frame, rectangle, image],
  appState: {
    viewBackgroundColor: "#ffffff",
    gridSize: 20,
    gridStep: 5,
    gridModeEnabled: false,
    lockedMultiSelections: {},
    selectedElementIds: { [rectangle.id]: true },
    errorMessage: "private error details",
    collaborators: new Map(),
  },
  files: {
    [fileId]: { id: fileId, mimeType: "image/png", dataURL: PNG, created: 100 },
  },
  presentation: {
    ...createDefaultPresentationConfig(),
    slideOrder: [frame.id, "deleted-frame"],
    slidesById: {
      [frame.id]: {
        frameId: frame.id,
        hidden: false,
        notes: "说明 </script>\n第二行 & ‘引号’",
      },
      "deleted-frame": {
        frameId: "deleted-frame",
        hidden: true,
        notes: "仍需保存",
      },
    },
    updatedAt: 100,
  },
  comments: [
    createElementCommentThread({
      element: rectangle,
      id: "thread-1",
      replyId: "reply-1",
      number: 1,
      author: "林",
      content: "保留 <b>原文</b>\n&amp; 😀",
      now: 100,
    }),
    createCanvasCommentThread({
      sceneX: -20,
      sceneY: 10,
      id: "thread-2",
      replyId: "reply-2",
      number: 2,
      author: "李",
      content: "画布批注",
      now: 120,
    }),
  ],
});

const makeBundle = () => createProjectBundle(makeInput());
const mutate = (update: (bundle: any) => void) => {
  const bundle = makeBundle();
  update(bundle);
  return parseProjectBundle(JSON.stringify(bundle));
};

describe("complete project packages", () => {
  it("preserves provider font IDs used by native text elements", () => {
    const input = makeInput();
    const text = newTextElement({
      x: 0,
      y: 0,
      text: "自定义字体",
      fontFamily: "test.font:Example",
    });
    input.elements = [...input.elements, text];
    const bundle = createProjectBundle(input);
    expect(
      bundle.scene.elements.find((element) => element.id === text.id),
    ).toMatchObject({ fontFamily: "test.font:Example" });
  });
  it("round trips drawing, images, presentation notes and comment anchors without escaping losses", () => {
    const bundle = makeBundle();
    const restored = parseProjectBundle(serializeProjectBundle(bundle));
    expect(restored).toEqual({ ok: true, bundle });
    if (!restored.ok) {
      throw new Error(restored.error);
    }
    expect(restored.bundle.scene.files[fileId].dataURL).toBe(PNG);
    expect(restored.bundle.presentation.slidesById[frame.id].notes).toBe(
      makeInput().presentation.slidesById[frame.id].notes,
    );
    expect(restored.bundle.comments).toEqual(makeInput().comments);
    expect(restored.bundle.name).toBe(makeInput().name);
  });

  it("uses the native canvas settings export whitelist and snapshots without sharing mutable references", () => {
    const input = makeInput();
    input.appState.fileHandle = {
      name: "private-disk-path",
    } as AppState["fileHandle"];
    const bundle = createProjectBundle(input);
    expect(bundle.scene.appState).toEqual({
      canvasId: input.documentId,
      viewBackgroundColor: "#ffffff",
      gridSize: 20,
      gridStep: 5,
      gridModeEnabled: false,
      lockedMultiSelections: {},
    });
    expect(JSON.stringify(bundle)).not.toContain("private-disk-path");
    expect(JSON.stringify(bundle)).not.toContain("private error details");
    input.presentation.slidesById[frame.id].notes = "changed after export";
    input.comments[0].replies[0].content = "changed after export";
    expect(bundle.presentation.slidesById[frame.id].notes).not.toBe(
      "changed after export",
    );
    expect(bundle.comments[0].replies[0].content).not.toBe(
      "changed after export",
    );
  });

  it("preserves orphaned comments, deleted-frame metadata and safe custom data", () => {
    const input = makeInput();
    input.comments[0].elementId = "missing-element";
    input.elements = input.elements.map((element) => ({
      ...element,
      customData: { futureExtension: ["keep", 42, null] },
    }));
    const bundle = createProjectBundle(input);
    expect(bundle.comments[0].sceneX).toBe(input.comments[0].sceneX);
    expect(bundle.comments[0].elementId).toBe("missing-element");
    expect(bundle.presentation.slidesById["deleted-frame"].notes).toBe(
      "仍需保存",
    );
    expect(bundle.scene.elements[0].customData).toEqual({
      futureExtension: ["keep", 42, null],
    });
  });

  it("allows deleted image tombstones without requiring unused image payloads", () => {
    const input = makeInput();
    input.elements = input.elements.map((element) =>
      element.type === "image" ? { ...element, isDeleted: true } : element,
    );
    const bundle = createProjectBundle(input);
    expect(bundle.scene.files).toEqual({});
    expect(
      bundle.scene.elements.find((element) => element.type === "image")
        ?.isDeleted,
    ).toBe(true);
  });

  it("accepts native SVG data URLs and supported binary-metadata images", () => {
    const input = makeInput();
    input.files[fileId] = {
      ...input.files[fileId],
      mimeType: "image/svg+xml",
      dataURL:
        "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E" as DataURL,
    };
    expect(
      parseProjectBundle(serializeProjectBundle(createProjectBundle(input))).ok,
    ).toBe(true);
    input.files[fileId] = {
      ...input.files[fileId],
      mimeType: "application/octet-stream",
      dataURL: PNG,
    };
    expect(createProjectBundle(input).scene.files[fileId].dataURL).toBe(PNG);
  });

  it.each(["broken {", "null", "[]"])(
    "rejects invalid JSON or roots (%s)",
    (raw) => {
      expect(parseProjectBundle(raw)).toEqual({
        ok: false,
        error: expect.any(String),
      });
    },
  );

  it("explains that a native drawing is not a complete project", () => {
    const result = parseProjectBundle(
      JSON.stringify({ type: "excalidraw", version: 2, elements: [] }),
    );
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining("not a complete project"),
    });
  });

  it("rejects unsupported versions before interpreting their content", () => {
    expect(
      mutate((bundle) => {
        bundle.version = 2;
      }),
    ).toEqual({ ok: false, error: expect.stringContaining("version") });
  });

  it.each([
    (b: any) => {
      b.documentId = "";
    },
    (b: any) => {
      b.documentId = "__proto__";
    },
    (b: any) => {
      b.name = " ";
    },
    (b: any) => {
      b.exportedAt = "today";
    },
    (b: any) => {
      b.scene.elements.push(b.scene.elements[0]);
    },
    (b: any) => {
      b.scene.elements[0].x = "0";
    },
    (b: any) => {
      b.scene.elements[0].width = null;
    },
    (b: any) => {
      b.scene.elements[0].type = "future-unknown-shape";
    },
    (b: any) => {
      b.scene.elements[0].boundElements = [{ id: 1, type: "text" }];
    },
    (b: any) => {
      b.scene.elements[0].groupIds = [null];
    },
    (b: any) => {
      b.scene.appState.collaborators = {};
    },
    (b: any) => {
      b.scene.appState.gridSize = "large";
    },
    (b: any) => {
      b.scene.appState.lockedMultiSelections = { a: false };
    },
    (b: any) => {
      b.presentation.slideOrder.push(frame.id);
    },
    (b: any) => {
      b.presentation.slideOrder.push("no-metadata");
    },
    (b: any) => {
      b.presentation.slidesById[frame.id].hidden = "yes";
    },
    (b: any) => {
      b.presentation.slidesById[frame.id].notes = "x".repeat(
        MAX_PROJECT_TEXT_LENGTH + 1,
      );
    },
    (b: any) => {
      b.comments.push(b.comments[0]);
    },
    (b: any) => {
      b.comments[0].sceneX = null;
    },
    (b: any) => {
      b.comments[0].replies[0].id = b.comments[1].replies[0].id;
    },
    (b: any) => {
      b.comments[0].replies[0].content = "x".repeat(
        MAX_PROJECT_TEXT_LENGTH + 1,
      );
    },
  ])(
    "rejects the entire package for malformed drawing or metadata (%#)",
    (update) => {
      expect(mutate(update)).toEqual({ ok: false, error: expect.any(String) });
    },
  );

  it.each([
    (b: any) => {
      delete b.scene.files[fileId];
    },
    (b: any) => {
      b.scene.files[fileId].id = "other-file";
    },
    (b: any) => {
      b.scene.files[fileId].dataURL = "https://example.com/image.png";
    },
    (b: any) => {
      b.scene.files[fileId].dataURL = "data:text/html;base64,PHNjcmlwdD4=";
    },
    (b: any) => {
      b.scene.files[fileId].dataURL = "data:image/png;base64,invalid!";
    },
    (b: any) => {
      b.scene.files[fileId].mimeType = "image/jpeg";
    },
    (b: any) => {
      b.scene.files[fileId].created = null;
    },
    (b: any) => {
      b.scene.elements[2].fileId = null;
    },
  ])("rejects missing or malformed images (%#)", (update) => {
    expect(mutate(update)).toEqual({ ok: false, error: expect.any(String) });
  });

  it("rejects overflowing JSON numbers and unsafe property names at arbitrary depth", () => {
    const raw = serializeProjectBundle(makeBundle());
    expect(
      parseProjectBundle(
        raw.replace('"exportedAt":', '"overflow":1e999,"exportedAt":'),
      ).ok,
    ).toBe(false);
    expect(
      parseProjectBundle(
        raw.replace('"scene": {', '"scene": { "__proto__": {"polluted":true},'),
      ).ok,
    ).toBe(false);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("rejects non-finite numbers before JSON serialization can silently turn them into null", () => {
    const input = makeInput();
    input.elements = [{ ...rectangle, x: Infinity }];
    expect(() => createProjectBundle(input)).toThrow("non-finite");
    const bundle = makeBundle();
    bundle.presentation.updatedAt = NaN;
    expect(() => serializeProjectBundle(bundle)).toThrow();
  });

  it("rejects oversized files before parsing and measures UTF-8 bytes", () => {
    expect(
      parseProjectBundle(" ".repeat(MAX_PROJECT_BUNDLE_BYTES + 1)),
    ).toEqual({ ok: false, error: expect.stringContaining("50 MB") });
    expect(
      parseProjectBundle("中".repeat(Math.ceil(MAX_PROJECT_BUNDLE_BYTES / 3))),
    ).toEqual({ ok: false, error: expect.stringContaining("50 MB") });
  });

  it("saves large handwritten drawings whose points exceed a million JSON values", () => {
    const input = makeInput();
    const points = Array.from(
      { length: 1_000 },
      (_, index) => [index, index % 7] as const,
    );
    input.elements = [
      ...input.elements,
      ...Array.from({ length: 300 }, (_, index) =>
        newFreeDrawElement({
          type: "freedraw",
          x: index,
          y: 0,
          points: points as any,
          pressures: points.map(() => 0.5),
          simulatePressure: false,
        }),
      ),
    ];
    const bundle = createProjectBundle(input);
    expect(bundle.scene.elements).toHaveLength(input.elements.length);
    expect(parseProjectBundle(serializeProjectBundle(bundle)).ok).toBe(true);
  });

  it("rejects cyclic metadata without hanging or throwing outside the parse contract", () => {
    const bundle = makeBundle();
    (bundle as ProjectBundle & { cycle?: unknown }).cycle = bundle;
    expect(() => serializeProjectBundle(bundle)).toThrow(/circular|nested/);
  });
});
