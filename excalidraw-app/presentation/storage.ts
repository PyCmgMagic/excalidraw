import { createStore, get, set, update } from "idb-keyval";

import { createDefaultPresentationConfig } from "./slideUtils";

import type { PresentationConfig } from "./types";

const legacyKey = "presentation-config-v1";
const canvasKey = (canvasId: string) => `presentation-config-v2:${canvasId}`;
let store: ReturnType<typeof createStore> | undefined;

// This version of idb-keyval begins opening the database in createStore().
// Open on first use so even an unavailable IndexedDB is handled by the caller.
const getStore = () =>
  (store ??= createStore("excalidraw-presentation-db", "presentation-store"));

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
  canvasId: string,
  frameIds: readonly string[],
): Promise<PresentationConfig> => {
  try {
    const db = getStore();
    const config = await get<unknown>(canvasKey(canvasId), db);
    if (isPresentationConfig(config)) {
      return config;
    }
    // The old global record can contain metadata from several drawings.
    // Leave it intact so each drawing can recover the frames it actually owns.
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
          // Another tab may have already written this drawing during migration.
          let recovered = migrated;
          await update<PresentationConfig>(
            canvasKey(canvasId),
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
    console.warn("Could not load presentation settings", error);
  }
  return createDefaultPresentationConfig();
};

export const savePresentationConfig = async (
  canvasId: string,
  config: PresentationConfig,
): Promise<void> => {
  try {
    await set(canvasKey(canvasId), config, getStore());
  } catch (error) {
    store = undefined;
    console.warn("Could not save presentation settings", error);
  }
};
