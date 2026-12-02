import type {
  ExcalidrawFrameLikeElement,
  NonDeleted,
} from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";

export type SlideAspectRatio = "16:9" | "4:3";

export type SlideMeta = { frameId: string; hidden: boolean; notes: string };

export type PresentationConfig = {
  version: 1;
  aspectRatio: SlideAspectRatio;
  slideOrder: string[];
  slidesById: Record<string, SlideMeta>;
  updatedAt: number;
};

export type ResolvedSlide = {
  frame: NonDeleted<ExcalidrawFrameLikeElement>;
  index: number;
  activeIndex: number | null;
  title: string;
  childCount: number;
  hidden: boolean;
  notes: string;
};

export type SavedViewportSnapshot = {
  scrollX: number;
  scrollY: number;
  zoom: AppState["zoom"];
  viewModeEnabled: boolean;
  zenModeEnabled: boolean;
  openSidebar: AppState["openSidebar"];
  activeToolType: AppState["activeTool"]["type"];
};

export type PresentationSession = {
  active: boolean;
  currentFrameId: string | null;
  showNotes: boolean;
  showOverview: boolean;
  laserActive: boolean;
  startedAt: number | null;
  savedViewport: SavedViewportSnapshot | null;
};
