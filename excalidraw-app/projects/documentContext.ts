import { appJotaiStore, atom } from "../app-jotai";

export const LEGACY_DOCUMENT_ID = "legacy";

export const activeDocumentIdAtom = atom(LEGACY_DOCUMENT_ID);
export const persistenceErrorAtom = atom<string | null>(null);

export const getActiveDocumentId = (): string =>
  appJotaiStore.get(activeDocumentIdAtom);

export const setActiveDocumentId = (documentId: string): void => {
  appJotaiStore.set(activeDocumentIdAtom, documentId);
};
