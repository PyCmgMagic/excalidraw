import { createStore, get, set, update } from "idb-keyval";

import {
  getActiveDocumentId,
  LEGACY_DOCUMENT_ID,
} from "../projects/documentContext";

import { createDefaultPresentationConfig } from "./slideUtils";

import type { PresentationConfig } from "./types";

const legacyKey = "presentation-config-v1";
const canvasKey = (canvasId: string) => `presentation-config-v2:${canvasId}`;
let store: ReturnType<typeof createStore> | undefined;

// This version of idb-keyval begins opening the database in createStore().
// Open on first use so even an unavailable IndexedDB is handled by the caller.
const getStore = () =>
  (store ??= createStore("excalidraw-presentation-db", "presentation-store"));

const getConfigKey = (documentId: string) =>
  documentId === LEGACY_DOCUMENT_ID
    ? legacyKey
    : `${legacyKey}:${encodeURIComponent(documentId)}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const isPresentationConfig = (value: unknown): value is PresentationConfig => {
  if (!isRecord(value)) {
    return false;
  }
  const { version, aspectRatio, slideOrder, slidesById, updatedAt } = value;
  return (
    version === 1 &&
    (aspectRatio === "16:9" || aspectRatio === "4:3") &&
    typeof updatedAt === "number" &&
    Number.isFinite(updatedAt) &&
    isRecord(slidesById) &&
    Array.isArray(slideOrder) &&
    Array.from(slideOrder).every(
      (id) => typeof id === "string" && Object.hasOwn(slidesById, id),
    ) &&
    new Set(slideOrder).size === slideOrder.length &&
    Object.entries(slidesById).every(
      ([id, meta]) =>
        isRecord(meta) &&
        meta.frameId === id &&
        typeof meta.hidden === "boolean" &&
        typeof meta.notes === "string",
    )
  );
};

type LoadOptions = {
  strict?: boolean;
  frameIds?: readonly string[];
  legacyCanvasId?: string;
};

export const loadPresentationConfig = async (
  documentId = getActiveDocumentId(),
  optionsOrFrames: LoadOptions | readonly string[] = {},
): Promise<PresentationConfig> => {
  const options: LoadOptions = Array.isArray(optionsOrFrames)
    ? { frameIds: optionsOrFrames }
    : (optionsOrFrames as LoadOptions);
  const {
    strict = false,
    frameIds = [],
    legacyCanvasId = documentId,
  } = options;
  try {
    const db = getStore();
    const config = await get<unknown>(getConfigKey(documentId), db);
    if (isPresentationConfig(config)) {
      return config;
    }
    // Keep pre-project canvas keys intact for older tabs and repeatable migration.
    const canvasConfig = await get<unknown>(canvasKey(legacyCanvasId), db);
    if (isPresentationConfig(canvasConfig)) {
      return canvasConfig;
    }
    // Global metadata can belong to several drawings. Only explicitly supplied
    // live frame IDs may opt into this fallback; new projects remain empty.
    if (frameIds.length) {
      const legacy = await get<unknown>(legacyKey, db);
      if (isPresentationConfig(legacy)) {
        const matches = new Set(
          frameIds.filter((id) => Object.hasOwn(legacy.slidesById, id)),
        );
        if (matches.size) {
          const migrated: PresentationConfig = {
            ...legacy,
            slideOrder: legacy.slideOrder.filter((id) => matches.has(id)),
            slidesById: Object.fromEntries(
              Array.from(matches, (id) => [id, legacy.slidesById[id]]),
            ),
          };
          let recovered = migrated;
          await update<PresentationConfig>(
            getConfigKey(documentId),
            (current) => {
              recovered = isPresentationConfig(current) ? current : migrated;
              return recovered;
            },
            db,
          );
          return recovered;
        }
      }
    }
  } catch (error) {
    store = undefined;
    if (strict) {
      throw error;
    }
    console.warn("Could not load presentation settings", error);
  }
  return createDefaultPresentationConfig();
};

export const savePresentationConfig = async (
  config: PresentationConfig,
  documentId = getActiveDocumentId(),
): Promise<void> => {
  try {
    await set(getConfigKey(documentId), config, getStore());
  } catch (error) {
    store = undefined;
    throw error;
  }
};
