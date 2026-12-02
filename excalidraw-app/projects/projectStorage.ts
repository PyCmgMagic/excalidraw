import { createStore, entries, get, set } from "idb-keyval";

import { parseProjectBundle, serializeProjectBundle } from "./projectBundle";

import type { ProjectBundle } from "./projectBundle";

export type ProjectSummary = {
  documentId: string;
  name: string;
  savedAt: number;
};

export interface ProjectRepository {
  load(documentId: string): Promise<ProjectBundle | null>;
  save(bundle: ProjectBundle): Promise<void>;
  list(): Promise<ProjectSummary[]>;
}

let store: ReturnType<typeof createStore> | undefined;
const getStore = () =>
  (store ??= createStore("excalidraw-projects-db", "projects"));
const key = (documentId: string) => `document:${documentId}`;

export const projectRepository: ProjectRepository = {
  async load(documentId) {
    const raw = await get<unknown>(key(documentId), getStore());
    if (raw === undefined) {
      return null;
    }
    const result = parseProjectBundle(typeof raw === "string" ? raw : "");
    if (!result.ok) {
      throw new Error(`Could not open the saved project: ${result.error}`);
    }
    return result.bundle;
  },
  async save(bundle) {
    // A single IDB write keeps the scene, attachments and review data together.
    await set(
      key(bundle.documentId),
      serializeProjectBundle(bundle),
      getStore(),
    );
  },
  async list() {
    const result: ProjectSummary[] = [];
    for (const [storedKey, raw] of await entries(getStore())) {
      if (typeof storedKey !== "string" || !storedKey.startsWith("document:")) {
        continue;
      }
      const parsed = parseProjectBundle(typeof raw === "string" ? raw : "");
      if (parsed.ok) {
        result.push({
          documentId: parsed.bundle.documentId,
          name: parsed.bundle.name,
          savedAt: parsed.bundle.exportedAt,
        });
      }
    }
    return result.sort((a, b) => b.savedAt - a.savedAt);
  },
};
