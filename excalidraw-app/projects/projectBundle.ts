import { IMAGE_MIME_TYPES, MIME_TYPES } from "@excalidraw/common";
import { cleanAppStateForExport } from "@excalidraw/excalidraw/appState";
import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExportedDataState } from "@excalidraw/excalidraw/data/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";

import { isCommentThread } from "../comments/commentUtils";

import type { CommentThread } from "../comments/types";
import type { PresentationConfig } from "../presentation/types";

/** Limits apply to the UTF-8 JSON, including embedded image data. */
export const MAX_PROJECT_BUNDLE_BYTES = 50 * 1024 * 1024;
export const MAX_PROJECT_TEXT_LENGTH = 100_000;
const MAX_ELEMENTS = 50_000;
const MAX_FILES = 2_000;
const MAX_THREADS = 5_000;
const MAX_REPLIES = 50_000;
const MAX_ID_LENGTH = 256;
const DANGEROUS_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const ELEMENT_TYPES = new Set([
  "selection",
  "rectangle",
  "stickynote",
  "diamond",
  "ellipse",
  "embeddable",
  "iframe",
  "image",
  "frame",
  "magicframe",
  "text",
  "line",
  "arrow",
  "freedraw",
]);
const IMAGE_TYPES = new Set<string>(Object.values(IMAGE_MIME_TYPES));

export type ProjectBundle = {
  type: "excalidraw-project";
  version: 1;
  documentId: string;
  name: string;
  exportedAt: number;
  scene: {
    elements: readonly ExcalidrawElement[];
    appState: ExportedDataState["appState"];
    files: BinaryFiles;
  };
  presentation: PresentationConfig;
  comments: CommentThread[];
};

export type ProjectBundleInput = {
  documentId: string;
  name: string;
  elements: readonly ExcalidrawElement[];
  appState: Partial<AppState>;
  files: BinaryFiles;
  presentation: PresentationConfig;
  comments: readonly CommentThread[];
};

export type ProjectBundleParseResult =
  | { ok: true; bundle: ProjectBundle }
  | { ok: false; error: string };

function fail(message: string): never {
  throw new Error(message);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const record = (value: unknown, label: string): Record<string, unknown> =>
  isRecord(value) ? value : fail(`${label} must be an object.`);

const hasText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

const isId = (value: unknown): value is string =>
  hasText(value, MAX_ID_LENGTH) && !DANGEROUS_KEYS.has(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isTimestamp = (value: unknown): value is number =>
  isFiniteNumber(value) && Number.isFinite(new Date(value).getTime());

// Objects and arrays only. A 50 MB bundle holds at most a few million of them
// (e.g. freedraw points), so this bounds the walk without rejecting real
// drawings: counting every number used to fail on ~1k handwritten strokes.
const MAX_JSON_CONTAINERS = 5_000_000;
const MAX_JSON_DEPTH = 100;

const validateJsonLeaf = (item: unknown) => {
  if (typeof item === "number" && !Number.isFinite(item)) {
    fail("The project contains a non-finite number.");
  }
  if (
    typeof item === "function" ||
    typeof item === "symbol" ||
    typeof item === "bigint"
  ) {
    fail("The project contains data that cannot be saved as JSON.");
  }
};

/** Reject dangerous keys and non-JSON numbers before a serializer can hide them. */
const validateJsonTree = (value: unknown) => {
  const pending: { value: object; depth: number; leaving?: boolean }[] = [];
  const ancestors = new Set<object>();
  let containers = 0;
  const visit = (item: unknown, depth: number) => {
    if (item && typeof item === "object") {
      if (++containers > MAX_JSON_CONTAINERS || depth > MAX_JSON_DEPTH) {
        fail("The project contains too much nested data.");
      }
      pending.push({ value: item, depth });
    } else {
      // Leaves are checked in place instead of going through the stack.
      validateJsonLeaf(item);
    }
  };
  visit(value, 0);
  while (pending.length) {
    const entry = pending.pop()!;
    const item = entry.value;
    if (entry.leaving) {
      ancestors.delete(item);
      continue;
    }
    if (ancestors.has(item)) {
      fail("The project contains circular data.");
    }
    ancestors.add(item);
    pending.push({ value: item, depth: entry.depth, leaving: true });
    if (!Array.isArray(item) && !isRecord(item)) {
      fail("The project contains a non-JSON object.");
    }
    for (const [key, child] of Object.entries(item)) {
      if (DANGEROUS_KEYS.has(key)) {
        fail("The project contains an unsafe property name.");
      }
      visit(child, entry.depth + 1);
    }
  }
};

const validateElements = (value: unknown): ExcalidrawElement[] => {
  if (!Array.isArray(value) || value.length > MAX_ELEMENTS) {
    fail(`The project must contain at most ${MAX_ELEMENTS} drawing elements.`);
  }
  const elements = value as unknown[];
  const ids = new Set<string>();
  for (const candidate of elements) {
    const element = record(candidate, "Drawing element");
    if (!isId(element.id) || ids.has(element.id)) {
      fail("Drawing element IDs must be valid and unique.");
    }
    ids.add(element.id);
    if (typeof element.type !== "string" || !ELEMENT_TYPES.has(element.type)) {
      fail("The project contains an unsupported drawing element type.");
    }
    for (const key of [
      "x",
      "y",
      "width",
      "height",
      "angle",
      "strokeWidth",
      "roughness",
      "opacity",
      "seed",
      "version",
      "versionNonce",
      "updated",
    ]) {
      if (!isFiniteNumber(element[key])) {
        fail(`Drawing element ${element.id} has an invalid ${key}.`);
      }
    }
    if (
      typeof element.isDeleted !== "boolean" ||
      typeof element.locked !== "boolean" ||
      !Array.isArray(element.groupIds) ||
      !element.groupIds.every(isId) ||
      (element.frameId !== null && !isId(element.frameId))
    ) {
      fail(`Drawing element ${element.id} has invalid state or references.`);
    }
    for (const key of [
      "strokeColor",
      "backgroundColor",
      "fillStyle",
      "strokeStyle",
    ]) {
      if (!hasText(element[key], 256)) {
        fail(`Drawing element ${element.id} has an invalid ${key}.`);
      }
    }
    if (
      element.boundElements !== null &&
      (!Array.isArray(element.boundElements) ||
        !element.boundElements.every(
          (bound) =>
            isRecord(bound) &&
            isId(bound.id) &&
            (bound.type === "arrow" || bound.type === "text"),
        ))
    ) {
      fail(`Drawing element ${element.id} has invalid bindings.`);
    }
    if (element.type === "text") {
      if (
        typeof element.text !== "string" ||
        element.text.length > 1_000_000 ||
        typeof element.originalText !== "string" ||
        element.originalText.length > 1_000_000 ||
        !isFiniteNumber(element.fontSize) ||
        element.fontSize <= 0 ||
        (!isFiniteNumber(element.fontFamily) &&
          !hasText(element.fontFamily, 256)) ||
        !isFiniteNumber(element.lineHeight) ||
        element.lineHeight <= 0 ||
        (element.containerId !== null && !isId(element.containerId))
      ) {
        fail(`Text element ${element.id} is invalid or too long.`);
      }
    }
    if (["line", "arrow", "freedraw"].includes(element.type)) {
      if (
        !Array.isArray(element.points) ||
        !element.points.every(
          (point) =>
            Array.isArray(point) &&
            point.length === 2 &&
            point.every(isFiniteNumber),
        )
      ) {
        fail(`Drawing element ${element.id} has invalid points.`);
      }
    }
    if (element.type === "line" || element.type === "arrow") {
      for (const key of ["startBinding", "endBinding"]) {
        const binding = element[key];
        if (
          binding !== null &&
          (!isRecord(binding) || !isId(binding.elementId))
        ) {
          fail(`Drawing element ${element.id} has invalid arrow bindings.`);
        }
      }
    }
    if (
      element.type === "image" &&
      (!Array.isArray(element.scale) ||
        element.scale.length !== 2 ||
        !element.scale.every(isFiniteNumber) ||
        !["pending", "saved", "error"].includes(String(element.status)))
    ) {
      fail(`Image element ${element.id} has invalid image settings.`);
    }
  }
  return elements as ExcalidrawElement[];
};

const validateFiles = (
  value: unknown,
  elements: readonly ExcalidrawElement[],
) => {
  const files = record(value, "Project image resources");
  if (Object.keys(files).length > MAX_FILES) {
    fail(`The project contains more than ${MAX_FILES} image resources.`);
  }
  for (const [id, candidate] of Object.entries(files)) {
    const file = record(candidate, "Image resource");
    if (
      !isId(id) ||
      file.id !== id ||
      !isTimestamp(file.created) ||
      (file.lastRetrieved !== undefined && !isTimestamp(file.lastRetrieved)) ||
      (file.version !== undefined &&
        (!Number.isSafeInteger(file.version) || Number(file.version) < 0)) ||
      typeof file.mimeType !== "string" ||
      (!IMAGE_TYPES.has(file.mimeType) &&
        file.mimeType !== MIME_TYPES.binary) ||
      typeof file.dataURL !== "string"
    ) {
      fail(`Image resource ${id} has invalid metadata.`);
    }
    const match =
      /^data:([^;,]+)(?:;charset=[^;,]+)?(;base64)?,([\s\S]+)$/i.exec(
        file.dataURL,
      );
    if (
      !match ||
      !IMAGE_TYPES.has(match[1].toLowerCase()) ||
      (file.mimeType !== MIME_TYPES.binary &&
        match[1].toLowerCase() !== file.mimeType)
    ) {
      fail(`Image resource ${id} must contain a supported image data URL.`);
    }
    if (match[2]) {
      const encoded = match[3].replace(/[\r\n]/g, "");
      if (
        !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) ||
        encoded.length % 4 !== 0 ||
        !encoded.length
      ) {
        fail(`Image resource ${id} contains invalid base64 data.`);
      }
    } else {
      if (match[1].toLowerCase() !== IMAGE_MIME_TYPES.svg) {
        fail(`Image resource ${id} must use base64 encoding.`);
      }
      try {
        decodeURIComponent(match[3]);
      } catch {
        fail(`Image resource ${id} contains invalid URL encoding.`);
      }
    }
  }
  for (const element of elements) {
    if (
      element.type === "image" &&
      !element.isDeleted &&
      (!element.fileId || !Object.hasOwn(files, element.fileId))
    ) {
      fail(
        `Image ${element.id} is missing its resource. Wait for images to load before exporting.`,
      );
    }
  }
};

const validateAppState = (value: unknown) => {
  const appState = record(value, "Saved canvas settings");
  const cleaned = cleanAppStateForExport(appState as Partial<AppState>);
  if (Object.keys(appState).some((key) => !Object.hasOwn(cleaned, key))) {
    fail(
      "The project contains canvas settings that are not allowed in exported files.",
    );
  }
  for (const key of ["gridSize", "gridStep"]) {
    if (
      appState[key] !== undefined &&
      appState[key] !== null &&
      !isFiniteNumber(appState[key])
    ) {
      fail("The project contains invalid grid settings.");
    }
  }
  if (
    (appState.canvasId !== undefined &&
      appState.canvasId !== null &&
      !isId(appState.canvasId)) ||
    (appState.gridModeEnabled !== undefined &&
      typeof appState.gridModeEnabled !== "boolean") ||
    (appState.viewBackgroundColor !== undefined &&
      !hasText(appState.viewBackgroundColor, 256)) ||
    (appState.lockedMultiSelections !== undefined &&
      (!isRecord(appState.lockedMultiSelections) ||
        !Object.entries(appState.lockedMultiSelections).every(
          ([id, locked]) => isId(id) && locked === true,
        )))
  ) {
    fail("The project contains invalid canvas settings.");
  }
};

const validatePresentation = (value: unknown) => {
  const config = record(value, "Presentation settings");
  if (
    config.version !== 1 ||
    !["16:9", "4:3"].includes(String(config.aspectRatio)) ||
    !isTimestamp(config.updatedAt) ||
    !Array.isArray(config.slideOrder) ||
    config.slideOrder.length > MAX_ELEMENTS ||
    !config.slideOrder.every(isId) ||
    new Set(config.slideOrder).size !== config.slideOrder.length ||
    !isRecord(config.slidesById)
  ) {
    fail("The project contains invalid presentation settings.");
  }
  const slides = config.slidesById as Record<string, unknown>;
  if (
    Object.keys(slides).length > MAX_ELEMENTS ||
    !(config.slideOrder as string[]).every((id) => Object.hasOwn(slides, id))
  ) {
    fail("The project contains invalid presentation slide references.");
  }
  for (const [id, candidate] of Object.entries(slides)) {
    const slide = record(candidate, "Presentation slide metadata");
    if (
      !isId(id) ||
      slide.frameId !== id ||
      typeof slide.hidden !== "boolean" ||
      typeof slide.notes !== "string" ||
      slide.notes.length > MAX_PROJECT_TEXT_LENGTH
    ) {
      fail("Presentation notes or slide metadata are invalid or too long.");
    }
  }
  // Missing/deleted frames are valid: metadata can outlive its canvas frame.
};

const validateComments = (value: unknown) => {
  if (!Array.isArray(value) || value.length > MAX_THREADS) {
    fail(`The project must contain at most ${MAX_THREADS} comment threads.`);
  }
  const threads = value as unknown[];
  const threadIds = new Set<string>();
  const replyIds = new Set<string>();
  for (const candidate of threads) {
    if (
      !isCommentThread(candidate) ||
      !isId(candidate.id) ||
      threadIds.has(candidate.id) ||
      (candidate.elementId !== undefined && !isId(candidate.elementId))
    ) {
      fail("The project contains invalid or duplicate comment threads.");
    }
    const thread = candidate as CommentThread;
    threadIds.add(thread.id);
    for (const reply of thread.replies) {
      if (
        !isId(reply.id) ||
        replyIds.has(reply.id) ||
        !hasText(reply.author, 200) ||
        !hasText(reply.content, MAX_PROJECT_TEXT_LENGTH)
      ) {
        fail(
          "The project contains invalid, duplicate or overly long comment replies.",
        );
      }
      replyIds.add(reply.id);
      if (replyIds.size > MAX_REPLIES) {
        fail(`The project contains more than ${MAX_REPLIES} comment replies.`);
      }
    }
  }
  // Orphaned element anchors are valid and retain their sceneX/sceneY fallback.
};

const validateBundle = (value: unknown): ProjectBundle => {
  const bundle = record(value, "Project file");
  if (bundle.type === "excalidraw") {
    fail(
      "This is a drawing file, not a complete project. Use Open drawing for .excalidraw files.",
    );
  }
  if (bundle.type !== "excalidraw-project") {
    fail("Choose a complete Excalidraw project JSON file.");
  }
  if (bundle.version !== 1) {
    fail(
      "This project file version is not supported. Update the app before importing it.",
    );
  }
  validateJsonTree(bundle);
  if (
    !isId(bundle.documentId) ||
    !hasText(bundle.name, 200) ||
    !isTimestamp(bundle.exportedAt)
  ) {
    fail("The project identity, name or export time is invalid.");
  }
  const scene = record(bundle.scene, "Project scene");
  const elements = validateElements(scene.elements);
  validateAppState(scene.appState);
  validateFiles(scene.files, elements);
  validatePresentation(bundle.presentation);
  validateComments(bundle.comments);
  return bundle as ProjectBundle;
};

const checkSize = (raw: string) => {
  if (
    raw.length > MAX_PROJECT_BUNDLE_BYTES ||
    new TextEncoder().encode(raw).byteLength > MAX_PROJECT_BUNDLE_BYTES
  ) {
    fail("The project file is too large. The limit is 50 MB including images.");
  }
};

export const parseProjectBundle = (raw: string): ProjectBundleParseResult => {
  try {
    checkSize(raw);
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return { ok: false, error: "The project file contains invalid JSON." };
    }
    return { ok: true, bundle: validateBundle(value) };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "The project file is invalid.",
    };
  }
};

export const serializeProjectBundle = (bundle: ProjectBundle): string => {
  validateBundle(bundle);
  const raw = JSON.stringify(bundle, null, 2);
  checkSize(raw);
  return raw;
};

export const createProjectBundle = (
  input: ProjectBundleInput,
): ProjectBundle => {
  // Inspect durable values before JSON.stringify can convert Infinity to null.
  validateJsonTree({
    elements: input.elements,
    files: input.files,
    appState: cleanAppStateForExport(input.appState),
    presentation: input.presentation,
    comments: input.comments,
  });
  const native: ExportedDataState = JSON.parse(
    serializeAsJSON(
      input.elements,
      { ...input.appState, canvasId: input.documentId },
      input.files,
      "local",
    ),
  );
  const candidate = {
    type: "excalidraw-project",
    version: 1,
    documentId: input.documentId,
    name: input.name,
    exportedAt: Date.now(),
    scene: {
      elements: native.elements,
      appState: native.appState,
      files: native.files ?? {},
    },
    presentation: input.presentation,
    comments: [...input.comments],
  };
  const bundle = validateBundle(candidate);
  // Return an independent snapshot; later edits cannot mutate this package.
  const result = parseProjectBundle(serializeProjectBundle(bundle));
  if (!result.ok) {
    return fail(result.error);
  }
  return result.bundle;
};
