import { createStore, get, set } from "idb-keyval";

import {
  getActiveDocumentId,
  LEGACY_DOCUMENT_ID,
} from "../projects/documentContext";

import { createDefaultPresentationConfig } from "./slideUtils";

import type { PresentationConfig } from "./types";

const key = "presentation-config-v1";
let store: ReturnType<typeof createStore> | undefined;

// This version of idb-keyval begins opening the database in createStore().
// Open on first use so even an unavailable IndexedDB is handled by the caller.
const getStore = () =>
  (store ??= createStore("excalidraw-presentation-db", "presentation-store"));

const getConfigKey = (documentId: string) =>
  documentId === LEGACY_DOCUMENT_ID
    ? key
    : `${key}:${encodeURIComponent(documentId)}`;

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

export const loadPresentationConfig = async (
  documentId = getActiveDocumentId(),
  { strict = false }: { strict?: boolean } = {},
): Promise<PresentationConfig> => {
  try {
    const config = await get<unknown>(getConfigKey(documentId), getStore());
    if (isPresentationConfig(config)) {
      return config;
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
