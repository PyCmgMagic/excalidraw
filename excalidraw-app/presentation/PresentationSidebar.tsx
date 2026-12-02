import { hashElementsVersion } from "@excalidraw/element";
import { useExcalidrawAPI } from "@excalidraw/excalidraw";
import {
  BringForwardIcon,
  PlusIcon,
  SendBackwardIcon,
  downloadIcon,
  eyeClosedIcon,
  eyeIcon,
  frameToolIcon,
  playerPlayIcon,
} from "@excalidraw/excalidraw/components/icons";
import { useEffect, useMemo, useRef, useState } from "react";

import type {
  BinaryFiles,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, useAtomValue } from "../app-jotai";
import {
  commentThreadsAtom,
  commentsHydratedAtom,
  hydrateComments,
} from "../comments/commentsState";
import { getFrameReviewStats } from "../review/frameReview";
import { reviewFrame } from "../review/reviewState";

import {
  createSlideFrame,
  exportSlidesHandout,
  focusFrameInEditor,
  hydratePresentationConfig,
  moveSlide,
  persistPresentationConfig,
  presentationConfigAtom,
  presentationHydratedAtom,
  renderSlideSvg,
  setSlideAspectRatio,
  startPresentation,
  updateSlideMeta,
} from "./presentationState";
import {
  getActiveSlides,
  getFrameContentSignature,
  resolveSlides,
  syncPresentationConfig,
} from "./slideUtils";

import "./PresentationSidebar.scss";

import type { ResolvedSlide } from "./types";

type SceneSnapshot = {
  elements: readonly NonDeletedExcalidrawElement[];
  version: number;
  background: string;
  files: BinaryFiles;
};

type Thumbnail = { key: string; url: string };
// Limit retained image data across sidebar tab switches. Editors are independent.
const thumbnailCaches = new WeakMap<
  ExcalidrawImperativeAPI,
  Map<string, Thumbnail>
>();

const SlideThumbnail = ({
  api,
  frame,
  signature,
}: {
  api: ExcalidrawImperativeAPI;
  frame: ResolvedSlide["frame"];
  signature: string;
}) => {
  const container = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<Thumbnail | undefined>(() =>
    thumbnailCaches.get(api)?.get(frame.id),
  );

  useEffect(() => {
    const node = container.current;
    const ownerWindow = node?.ownerDocument.defaultView;
    if (!node || !ownerWindow?.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new ownerWindow.IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: "100px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const doc = container.current?.ownerDocument;
    const win = doc?.defaultView;
    if (!visible || !doc || !win || preview?.key === signature) {
      return;
    }
    let cancelled = false;
    const timeout = win.setTimeout(async () => {
      try {
        const svg = await renderSlideSvg(
          frame,
          api.getSceneElements(),
          api.getFiles(),
          api.getAppState().viewBackgroundColor,
          doc,
        );
        if (!cancelled) {
          const image = {
            key: signature,
            url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
          };
          const cache =
            thumbnailCaches.get(api) ?? new Map<string, Thumbnail>();
          cache.delete(frame.id);
          cache.set(frame.id, image);
          if (cache.size > 48) {
            const oldest = cache.keys().next();
            if (!oldest.done) {
              cache.delete(oldest.value);
            }
          }
          thumbnailCaches.set(api, cache);
          setPreview(image);
        }
      } catch {
        if (!cancelled) {
          setPreview({ key: signature, url: "" });
        }
      }
    }, 160);
    return () => {
      cancelled = true;
      win.clearTimeout(timeout);
    };
  }, [api, frame, signature, visible, preview?.key]);

  return (
    <span className="presentation-sidebar__thumbnail" ref={container}>
      {preview?.url ? (
        <img src={preview.url} alt="" draggable={false} />
      ) : (
        <span aria-hidden="true">{frameToolIcon}</span>
      )}
    </span>
  );
};

const IconButton = ({
  label,
  children,
  onClick,
  disabled,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) => (
  <button
    type="button"
    className="presentation-sidebar__icon-button"
    aria-label={label}
    title={label}
    disabled={disabled}
    onClick={onClick}
  >
    {children}
  </button>
);

const SidebarEditor = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const config = useAtomValue(presentationConfigAtom, { store: appJotaiStore });
  const threads = useAtomValue(commentThreadsAtom, { store: appJotaiStore });
  const commentsHydrated = useAtomValue(commentsHydratedAtom, {
    store: appJotaiStore,
  });
  const [scene, setScene] = useState<SceneSnapshot | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    if (scene && root.current) {
      void hydrateComments(root.current.ownerDocument);
    }
  }, [scene]);

  useEffect(() => {
    let previous: SceneSnapshot | null = null;
    const read = () => {
      const appState = api.getAppState();
      if (appState.isLoading) {
        return;
      }
      const elements = api.getSceneElements();
      const version = hashElementsVersion(elements);
      const files = api.getFiles();
      const background = appState.viewBackgroundColor;
      // The editor can mutate child elements in place while drawing.
      if (
        previous?.elements === elements &&
        previous.version === version &&
        previous.files === files &&
        previous.background === background
      ) {
        return;
      }
      previous = { elements, version, files, background };
      const current = appJotaiStore.get(presentationConfigAtom);
      const next = syncPresentationConfig(current, elements);
      if (next !== current) {
        persistPresentationConfig(next);
      }
      setScene(previous);
    };
    const unsubscribe = api.onChange(read);
    read();
    return unsubscribe;
  }, [api]);

  const slides = useMemo(
    () => (scene ? resolveSlides(config, scene.elements) : []),
    [config, scene],
  );
  const previews = useMemo(() => {
    const children = new Map<string, NonDeletedExcalidrawElement[]>();
    for (const el of scene?.elements ?? []) {
      if (el.frameId) {
        const group = children.get(el.frameId);
        if (group) {
          group.push(el);
        } else {
          children.set(el.frameId, [el]);
        }
      }
    }
    return children;
  }, [scene]);
  const activeCount = getActiveSlides(slides).length;
  const reviewStats = useMemo(
    () => getFrameReviewStats(threads, scene?.elements ?? []),
    [threads, scene],
  );
  const draggedIndex = slides.findIndex((slide) => slide.frame.id === dragging);
  const shouldAnimate = () =>
    !root.current?.ownerDocument.defaultView?.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
  const createSlide = () =>
    createSlideFrame(api, config.aspectRatio, shouldAnimate());
  const exportHandout = async () => {
    setExporting(true);
    try {
      await exportSlidesHandout(
        api,
        slides,
        root.current?.ownerDocument.defaultView,
      );
    } finally {
      setExporting(false);
    }
  };

  if (!scene) {
    return <p role="status">Loading slides…</p>;
  }

  return (
    <section
      ref={root}
      className="presentation-sidebar"
      aria-label="Presentation"
    >
      <header className="presentation-sidebar__header">
        <h2>Presentation</h2>
        <span className="presentation-sidebar__count">
          {activeCount} active / {slides.length} total
        </span>
      </header>
      <button
        type="button"
        className="presentation-sidebar__primary"
        disabled={!activeCount}
        onClick={() => startPresentation(api, undefined, shouldAnimate())}
      >
        {playerPlayIcon} Start Presentation
      </button>
      <div className="presentation-sidebar__toolbar">
        <div
          className="presentation-sidebar__ratios"
          role="group"
          aria-label="New slide aspect ratio"
        >
          {(["16:9", "4:3"] as const).map((ratio) => (
            <button
              type="button"
              key={ratio}
              aria-pressed={config.aspectRatio === ratio}
              onClick={() => setSlideAspectRatio(ratio)}
            >
              {ratio}
            </button>
          ))}
        </div>
        <button type="button" onClick={createSlide}>
          {PlusIcon} New Slide
        </button>
        <button
          type="button"
          className="presentation-sidebar__export"
          disabled={!activeCount || exporting}
          onClick={exportHandout}
        >
          {downloadIcon} {exporting ? "Exporting…" : "Export Handout"}
        </button>
      </div>
      {slides.length === 0 ? (
        <div className="presentation-sidebar__empty">
          <span aria-hidden="true">{frameToolIcon}</span>
          <p>Each Frame on the canvas becomes a slide.</p>
          <button
            type="button"
            className="presentation-sidebar__primary"
            onClick={createSlide}
          >
            {PlusIcon} Create First Slide ({config.aspectRatio})
          </button>
        </div>
      ) : (
        <ol
          className="presentation-sidebar__slides"
          aria-label="Slide order"
          onDragLeave={(event) => {
            const next = event.relatedTarget;
            const ownerWindow = event.currentTarget.ownerDocument.defaultView;
            if (
              !ownerWindow ||
              !(next instanceof ownerWindow.Node) ||
              !event.currentTarget.contains(next)
            ) {
              setDropTarget(null);
            }
          }}
        >
          {slides.map((slide, index) => {
            const id = slide.frame.id;
            const children = previews.get(id) ?? [];
            const fileVersions = children.flatMap((el) => {
              if (el.type !== "image" || !el.fileId) {
                return [];
              }
              const file = scene.files[el.fileId];
              return [file ? file.version ?? file.created : "missing"];
            });
            const signature = `${getFrameContentSignature(
              slide.frame,
              children,
            )}|${fileVersions.join(",")}|${scene.background}`;
            const drop =
              id === dropTarget && draggedIndex >= 0 && draggedIndex !== index;
            return (
              <li
                key={id}
                data-drop={
                  drop ? (draggedIndex < index ? "after" : "before") : undefined
                }
                data-hidden={slide.hidden}
                onDragOver={(event) => {
                  if (draggedIndex >= 0) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDropTarget(id);
                  }
                }}
                onDrop={(event) => {
                  if (draggedIndex >= 0) {
                    event.preventDefault();
                    moveSlide(draggedIndex, index);
                    setDragging(null);
                    setDropTarget(null);
                  }
                }}
              >
                <div className="presentation-sidebar__card-head">
                  <span
                    className="presentation-sidebar__handle"
                    draggable
                    aria-hidden="true"
                    title="Drag to reorder"
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", id);
                      setDragging(id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setDropTarget(null);
                    }}
                  >
                    ⠿
                  </span>
                  <span className="presentation-sidebar__index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="presentation-sidebar__element-count">
                    {slide.childCount}{" "}
                    {slide.childCount === 1 ? "element" : "elements"}
                  </span>
                  {slide.hidden && (
                    <span className="presentation-sidebar__hidden">Hidden</span>
                  )}
                </div>
                <button
                  className="presentation-sidebar__frame"
                  type="button"
                  onClick={() =>
                    focusFrameInEditor(api, slide.frame, shouldAnimate())
                  }
                  aria-label={`Go to ${slide.title} on canvas`}
                >
                  <SlideThumbnail
                    api={api}
                    frame={slide.frame}
                    signature={signature}
                  />
                  <span className="presentation-sidebar__title">
                    {slide.title}
                  </span>
                </button>
                <div className="presentation-sidebar__actions">
                  <button
                    type="button"
                    className="presentation-sidebar__review"
                    disabled={!commentsHydrated}
                    aria-label={`Review ${slide.title}: ${
                      reviewStats.get(id)?.open ?? 0
                    } open comments`}
                    onClick={(event) =>
                      reviewFrame(api, id, event.currentTarget.ownerDocument)
                    }
                  >
                    Review (
                    {commentsHydrated ? reviewStats.get(id)?.open ?? 0 : "…"}{" "}
                    open)
                  </button>
                  <IconButton
                    label={`Move ${slide.title} up`}
                    disabled={index === 0}
                    onClick={() => moveSlide(index, index - 1)}
                  >
                    {BringForwardIcon}
                  </IconButton>
                  <IconButton
                    label={`Move ${slide.title} down`}
                    disabled={index === slides.length - 1}
                    onClick={() => moveSlide(index, index + 1)}
                  >
                    {SendBackwardIcon}
                  </IconButton>
                  <IconButton
                    label={`${slide.hidden ? "Show" : "Hide"} ${slide.title}`}
                    onClick={() =>
                      updateSlideMeta(id, { hidden: !slide.hidden })
                    }
                  >
                    {slide.hidden ? eyeClosedIcon : eyeIcon}
                  </IconButton>
                  <IconButton
                    label={`Play from here: ${slide.title}`}
                    disabled={slide.hidden}
                    onClick={() => startPresentation(api, id, shouldAnimate())}
                  >
                    {playerPlayIcon}
                  </IconButton>
                </div>
                <details className="presentation-sidebar__notes">
                  <summary>Speaker Notes</summary>
                  <textarea
                    rows={3}
                    aria-label={`Speaker notes for ${slide.title}`}
                    value={slide.notes}
                    onChange={(event) =>
                      updateSlideMeta(id, { notes: event.target.value })
                    }
                  />
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};

export const PresentationSidebar = () => {
  const api = useExcalidrawAPI();
  const hydrated = useAtomValue(presentationHydratedAtom, {
    store: appJotaiStore,
  });
  useEffect(() => {
    void hydratePresentationConfig();
  }, []);
  return api && hydrated ? (
    <SidebarEditor api={api} />
  ) : (
    <p role="status">Loading slides…</p>
  );
};
