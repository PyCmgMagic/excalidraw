import { debounce } from "@excalidraw/common";
import {
  isFrameLikeElement,
  newFrameElement,
  syncInvalidIndices,
} from "@excalidraw/element";
import { CaptureUpdateAction, exportScene } from "@excalidraw/excalidraw";

import { getLanguage, t } from "@excalidraw/excalidraw/i18n";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import { appJotaiStore, atom } from "../app-jotai";
import {
  getActiveDocumentId,
  persistenceErrorAtom,
  setActiveDocumentId,
} from "../projects/documentContext";

import {
  computeNewSlideRect,
  createDefaultPresentationConfig,
  getActiveSlides,
  getCanvasFrames,
  reorderSlideOrder,
  resolveSlides,
  syncPresentationConfig,
} from "./slideUtils";
import { loadPresentationConfig, savePresentationConfig } from "./storage";

import type {
  PresentationConfig,
  PresentationSession,
  ResolvedSlide,
  SlideAspectRatio,
  SlideMeta,
} from "./types";

const inactiveSession: PresentationSession = {
  active: false,
  currentFrameId: null,
  showNotes: false,
  showOverview: false,
  laserActive: false,
  startedAt: null,
  savedViewport: null,
};

export const presentationConfigAtom = atom(createDefaultPresentationConfig());
export const presentationSessionAtom = atom(inactiveSession);
export const presentationHydratedAtom = atom(false);
export const presentationCanvasIdAtom = atom<string | null>(
  getActiveDocumentId(),
);

let activeCanvas: {
  id: string;
  checkedFrames: boolean;
  edited: boolean;
  ready: Promise<void>;
} | null = null;

let stateDocumentId = getActiveDocumentId();
let generation = 0;
let hydration: Promise<void> | undefined;
let saveQueue: Promise<void> = Promise.resolve();
let saveError: string | null = null;

const queueSave = (config: PresentationConfig, documentId: string) => {
  const write = saveQueue
    .catch(() => {})
    .then(async () => {
      try {
        await savePresentationConfig(config, documentId);
        if (appJotaiStore.get(persistenceErrorAtom) === saveError) {
          appJotaiStore.set(persistenceErrorAtom, null);
        }
      } catch (error) {
        saveError = t("presentation.saveFailed");
        appJotaiStore.set(persistenceErrorAtom, saveError);
        throw error;
      }
    });
  saveQueue = write;
  void write.catch(() => {});
  return write;
};

const scheduleSave = debounce(
  (config: PresentationConfig, documentId: string) => {
    void queueSave(config, documentId);
  },
  200,
);

const ensureCurrentDocument = () => {
  const documentId = getActiveDocumentId();
  if (stateDocumentId !== documentId) {
    stateDocumentId = documentId;
    activeCanvas = null;
    appJotaiStore.set(presentationCanvasIdAtom, documentId);
    generation++;
    hydration = undefined;
    scheduleSave.cancel();
    appJotaiStore.set(
      presentationConfigAtom,
      createDefaultPresentationConfig(),
    );
    appJotaiStore.set(presentationHydratedAtom, false);
    appJotaiStore.set(presentationSessionAtom, inactiveSession);
  }
  return documentId;
};

const currentConfig = () => {
  ensureCurrentDocument();
  return appJotaiStore.get(presentationConfigAtom);
};

export const replacePresentationForDocument = (
  config: PresentationConfig,
): void => {
  stateDocumentId = getActiveDocumentId();
  activeCanvas = null;
  appJotaiStore.set(presentationCanvasIdAtom, stateDocumentId);
  generation++;
  hydration = undefined;
  scheduleSave.cancel();
  appJotaiStore.set(presentationConfigAtom, config);
  appJotaiStore.set(presentationHydratedAtom, true);
  appJotaiStore.set(presentationSessionAtom, inactiveSession);
};

export const hydratePresentationConfig = (): Promise<void> => {
  const documentId = ensureCurrentDocument();
  if (appJotaiStore.get(presentationHydratedAtom)) {
    return Promise.resolve();
  }
  if (!hydration) {
    const startedGeneration = generation;
    const initial = currentConfig();
    hydration = loadPresentationConfig(documentId).then((loaded) => {
      if (
        startedGeneration !== generation ||
        documentId !== getActiveDocumentId()
      ) {
        return;
      }
      if (currentConfig() === initial) {
        appJotaiStore.set(presentationConfigAtom, loaded);
      }
      appJotaiStore.set(presentationHydratedAtom, true);
    });
  }
  return hydration;
};

export const flushPresentation = async (): Promise<void> => {
  const documentId = ensureCurrentDocument();
  const startedGeneration = generation;
  await hydratePresentationConfig();
  if (
    startedGeneration !== generation ||
    documentId !== getActiveDocumentId()
  ) {
    return;
  }
  scheduleSave.cancel();
  await queueSave(currentConfig(), documentId);
};

// Compatibility entry point for native canvas consumers. Projects supply the same
// ID through documentContext and replacePresentationForDocument instead.
export const activatePresentationCanvas = (
  canvasId: string,
  frameIds: readonly string[],
): Promise<void> => {
  if (
    activeCanvas?.id === canvasId &&
    (activeCanvas.checkedFrames || !frameIds.length || activeCanvas.edited)
  ) {
    return activeCanvas.ready;
  }
  if (
    !activeCanvas &&
    stateDocumentId === canvasId &&
    appJotaiStore.get(presentationHydratedAtom)
  ) {
    return Promise.resolve();
  }
  // Flush the captured old snapshot before switching; never await an old read.
  const pendingWrites = flushPresentationConfig();
  setActiveDocumentId(canvasId);
  ensureCurrentDocument();
  const startedGeneration = ++generation;
  const initial = createDefaultPresentationConfig();
  appJotaiStore.set(presentationConfigAtom, initial);
  appJotaiStore.set(presentationHydratedAtom, false);
  appJotaiStore.set(presentationCanvasIdAtom, canvasId);
  const canvas = {
    id: canvasId,
    checkedFrames: frameIds.length > 0,
    edited: false,
    ready: Promise.resolve(),
  };
  activeCanvas = canvas;
  // A failed earlier write is already reported through persistenceErrorAtom;
  // it must not keep this canvas from ever loading.
  canvas.ready = pendingWrites
    .catch(() => {})
    .then(() => loadPresentationConfig(canvasId, frameIds))
    .then((config) => {
      if (
        activeCanvas === canvas &&
        startedGeneration === generation &&
        getActiveDocumentId() === canvasId
      ) {
        if (appJotaiStore.get(presentationConfigAtom) === initial) {
          appJotaiStore.set(presentationConfigAtom, config);
        }
        appJotaiStore.set(presentationHydratedAtom, true);
      }
    });
  hydration = canvas.ready;
  return canvas.ready;
};

export const flushPresentationConfig = (): Promise<void> => {
  scheduleSave.flush();
  return saveQueue;
};

export const persistPresentationConfig = (next: PresentationConfig): void => {
  if (currentConfig() !== next) {
    if (activeCanvas) {
      activeCanvas.edited = true;
    }
    appJotaiStore.set(presentationConfigAtom, next);
    scheduleSave(next, getActiveDocumentId());
  }
};

export const updateSlideMeta = (
  frameId: string,
  patch: Partial<Pick<SlideMeta, "hidden" | "notes">>,
): void => {
  const config = currentConfig();
  if (!Object.hasOwn(config.slidesById, frameId)) {
    return;
  }
  const meta = config.slidesById[frameId];
  const hidden = patch.hidden ?? meta.hidden;
  const notes = patch.notes ?? meta.notes;
  if (meta.notes !== notes || meta.hidden !== hidden) {
    persistPresentationConfig({
      ...config,
      slidesById: {
        ...config.slidesById,
        [frameId]: { frameId, hidden, notes },
      },
      updatedAt: Date.now(),
    });
  }
};

export const moveSlide = (fromIndex: number, toIndex: number): void => {
  const config = currentConfig();
  const slideOrder = reorderSlideOrder(config.slideOrder, fromIndex, toIndex);
  if (slideOrder.some((id, index) => id !== config.slideOrder[index])) {
    persistPresentationConfig({ ...config, slideOrder, updatedAt: Date.now() });
  }
};

export const setSlideAspectRatio = (aspectRatio: SlideAspectRatio): void => {
  const config = currentConfig();
  if (config.aspectRatio !== aspectRatio) {
    persistPresentationConfig({
      ...config,
      aspectRatio,
      updatedAt: Date.now(),
    });
  }
};

export const focusFrameInEditor = (
  api: ExcalidrawImperativeAPI,
  frame: ResolvedSlide["frame"],
  animate = true,
): void => {
  api.setViewport({
    target: frame,
    fit: "scale-down",
    animation: animate ? { duration: 280 } : false,
  });
};

export const createSlideFrame = (
  api: ExcalidrawImperativeAPI,
  aspectRatio: SlideAspectRatio,
  animate = true,
): ResolvedSlide["frame"] => {
  const elements = api.getSceneElementsIncludingDeleted();
  const frame = newFrameElement(
    computeNewSlideRect(getCanvasFrames(elements), aspectRatio),
  );
  const next = syncInvalidIndices([...elements, frame]);
  api.updateScene({
    elements: next,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  persistPresentationConfig(syncPresentationConfig(currentConfig(), next));
  focusFrameInEditor(api, frame, animate);
  return frame;
};

export const navigatePresentationSlide = (
  api: ExcalidrawImperativeAPI,
  frameId: string,
  animate = true,
): void => {
  const frame = api
    .getSceneElements()
    .find((element) => element.id === frameId);
  if (!frame || !isFrameLikeElement(frame)) {
    return;
  }
  appJotaiStore.set(presentationSessionAtom, (session) =>
    session.currentFrameId === frameId
      ? session
      : { ...session, currentFrameId: frameId },
  );
  api.setViewport({
    target: frame,
    fit: "contain",
    animation: animate ? { duration: 350 } : false,
    offsets: { top: 44, bottom: 88, left: 32, right: 32 },
    lock: { scroll: true, zoom: true, overscroll: false },
  });
};

export const startPresentation = (
  api: ExcalidrawImperativeAPI,
  preferredFrameId?: string,
  animate = true,
): boolean => {
  const slides = getActiveSlides(
    resolveSlides(currentConfig(), api.getSceneElements()),
  );
  if (!slides.length) {
    api.setToast({
      message: t("presentation.noSlidesToPlay"),
      duration: 3000,
    });
    return false;
  }
  const target =
    slides.find(({ frame }) => frame.id === preferredFrameId) ?? slides[0];
  if (!appJotaiStore.get(presentationSessionAtom).active) {
    const {
      scrollX,
      scrollY,
      zoom,
      viewModeEnabled,
      zenModeEnabled,
      openSidebar,
      activeTool,
    } = api.getAppState();
    api.updateScene({
      appState: {
        viewModeEnabled: true,
        zenModeEnabled: true,
        openSidebar: null,
      },
    });
    appJotaiStore.set(presentationSessionAtom, {
      ...inactiveSession,
      active: true,
      startedAt: Date.now(),
      laserActive: activeTool.type === "laser",
      currentFrameId: target.frame.id,
      savedViewport: {
        scrollX,
        scrollY,
        zoom,
        viewModeEnabled,
        zenModeEnabled,
        openSidebar,
        activeToolType: activeTool.type,
      },
    });
  }
  navigatePresentationSlide(api, target.frame.id, animate);
  return true;
};

export const exitPresentation = (
  api: ExcalidrawImperativeAPI,
  ownerDoc?: Document | null,
): void => {
  const { active, savedViewport, laserActive } = appJotaiStore.get(
    presentationSessionAtom,
  );
  if (!active) {
    return;
  }
  if (ownerDoc?.fullscreenElement) {
    try {
      void ownerDoc.exitFullscreen().catch(() => {});
    } catch {
      // The document may already have left fullscreen.
    }
  }
  api.setViewport(null);
  if (savedViewport) {
    const {
      scrollX,
      scrollY,
      zoom,
      viewModeEnabled,
      zenModeEnabled,
      openSidebar,
    } = savedViewport;
    api.updateScene({
      appState: {
        scrollX,
        scrollY,
        zoom,
        viewModeEnabled,
        zenModeEnabled,
        openSidebar,
      },
    });
  }
  if (laserActive || api.getAppState().activeTool.type === "laser") {
    api.setActiveTool({ type: "selection" });
  }
  appJotaiStore.set(presentationSessionAtom, inactiveSession);
};

export const togglePresentationLaser = (api: ExcalidrawImperativeAPI): void => {
  const session = appJotaiStore.get(presentationSessionAtom);
  if (session.active) {
    const laserActive = !session.laserActive;
    api.setActiveTool({ type: laserActive ? "laser" : "selection" });
    appJotaiStore.set(presentationSessionAtom, { ...session, laserActive });
  }
};

export const renderSlideSvg = async (
  frame: ResolvedSlide["frame"],
  elements: readonly NonDeletedExcalidrawElement[],
  files: BinaryFiles,
  viewBackgroundColor: string,
  ownerDoc: Document,
  annotate?: (svg: SVGSVGElement) => void,
): Promise<string> => {
  const svg = await exportScene({
    type: "svg",
    data: {
      elements: elements.filter(
        (el) => el.id === frame.id || el.frameId === frame.id,
      ),
      files,
    },
    config: {
      exportingFrame: frame,
      canvasBackgroundColor: viewBackgroundColor,
      environment: {
        document: ownerDoc,
        createCanvas: () => ownerDoc.createElement("canvas"),
        createImage: () => ownerDoc.createElement("img"),
      },
    },
  });
  annotate?.(svg);
  // Match the editor's XML serialization for a standalone SVG image.
  return svg.outerHTML.replace(/&nbsp;/g, "&#160;");
};

const handoutStyles = `
  @page { size: auto; margin: 15mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 12pt/1.5 system-ui, sans-serif; color: #161616; background: white; }
  main { max-width: 60rem; margin: auto; padding: 1rem; }
  section { break-after: page; overflow-wrap: anywhere; }
  section:last-child { break-after: auto; }
  h1 { font-size: 18pt; line-height: 1.2; }
  img { display: block; width: 100%; max-height: 55vh; object-fit: contain; }
  p { white-space: pre-wrap; }
  @media screen { section + section { border-top: 1px solid #ccc; margin-top: 2rem; } }
  @media print { main { padding: 0; max-width: none; } }
`;

export const exportSlidesHandout = async (
  api: ExcalidrawImperativeAPI,
  slides: readonly ResolvedSlide[],
  ownerWin?: Window | null,
  includeSpeakerNotes = false,
): Promise<void> => {
  const win =
    ownerWin?.document.defaultView ??
    (typeof window !== "undefined" ? window : null);
  const active = getActiveSlides(slides);
  if (!win || !active.length) {
    api.setToast({
      message: t("presentation.noSlidesToExport"),
    });
    return;
  }
  let popup: Window | null = null;
  try {
    // Reserve the tab while the click still has user activation.
    try {
      popup = win.open("", "_blank");
    } catch {
      // Restricted hosts can throw instead of returning a null popup.
    }
    if (popup) {
      popup.opener = null;
      popup.document.title = t("presentation.preparingHandout");
    }
    const doc = win.document.implementation.createHTMLDocument(
      includeSpeakerNotes
        ? t("presentation.handoutWithNotesTitle")
        : t("presentation.handoutTitle"),
    );
    const language = getLanguage();
    doc.documentElement.lang = language.code;
    if (language.rtl) {
      doc.documentElement.dir = "rtl";
    }
    const charset = doc.createElement("meta");
    charset.setAttribute("charset", "utf-8");
    const style = doc.createElement("style");
    style.textContent = handoutStyles;
    doc.head.prepend(charset);
    doc.head.append(style);
    const main = doc.createElement("main");
    doc.body.append(main);
    const elements = api.getSceneElements();
    const files = api.getFiles();
    const { viewBackgroundColor } = api.getAppState();
    for (const slide of active) {
      const section = doc.createElement("section");
      const title = doc.createElement("h1");
      title.textContent = slide.title;
      const image = doc.createElement("img");
      image.alt = slide.title;
      const svg = await renderSlideSvg(
        slide.frame,
        elements,
        files,
        viewBackgroundColor,
        win.document,
      );
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      section.append(title, image);
      if (includeSpeakerNotes && slide.notes.trim()) {
        const notes = doc.createElement("p");
        notes.textContent = slide.notes;
        section.append(notes);
      }
      main.append(section);
    }
    if (popup && !popup.closed) {
      popup.document.replaceChild(
        popup.document.importNode(doc.documentElement, true),
        popup.document.documentElement,
      );
      api.setToast({ message: t("presentation.handoutOpened") });
    } else {
      const blob = new win.Blob(
        ["<!doctype html>\n", doc.documentElement.outerHTML],
        { type: "text/html;charset=utf-8" },
      );
      const url = win.URL.createObjectURL(blob);
      const link = win.document.createElement("a");
      link.href = url;
      link.download = includeSpeakerNotes
        ? t("presentation.handoutWithNotesFilename")
        : t("presentation.handoutFilename");
      win.document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        win.setTimeout(() => win.URL.revokeObjectURL(url), 60_000);
      }
      api.setToast({ message: t("presentation.handoutDownloaded") });
    }
  } catch (error) {
    popup?.close();
    console.warn("Could not export the presentation handout", error);
    api.setToast({ message: t("presentation.handoutFailed") });
  }
};
