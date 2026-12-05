import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { hashElementsVersion } from "@excalidraw/element";
import { useExcalidrawAPI } from "@excalidraw/excalidraw";
import {
  chevronRight,
  CloseIcon,
  fullscreenIcon,
  gridIcon,
  laserPointerToolIcon,
  presentationIcon,
  stickyNoteToolIcon,
} from "@excalidraw/excalidraw/components/icons";

import { useI18n } from "@excalidraw/excalidraw/i18n";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, useAtomValue } from "../app-jotai";

import { PresenterWindow, usePresenterWindow } from "./PresenterWindow";

import {
  exitPresentation,
  navigatePresentationSlide,
  presentationConfigAtom,
  presentationSessionAtom,
  togglePresentationLaser,
} from "./presentationState";
import {
  formatElapsedTime,
  getActiveSlides,
  getSlideStepForKey,
  getTargetSlideByStep,
  resolveSlides,
} from "./slideUtils";

import "./PresentationOverlay.scss";

import type { PresentationSession } from "./types";

const togglePanel = (panel: "showNotes" | "showOverview") =>
  appJotaiStore.set(presentationSessionAtom, (session) => ({
    ...session,
    [panel]: !session[panel],
  }));

const getFocusable = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>("button:not(:disabled), [href]"),
  );

const trapFocus = (
  container: HTMLElement,
  event: { shiftKey: boolean; preventDefault: () => void },
) => {
  const focusable = getFocusable(container);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = container.ownerDocument.activeElement;
  if (event.shiftKey ? active === first : active === last) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
};

/** Moves focus through the overview grid; returns whether the key was used. */
const moveOverviewFocus = (dialog: HTMLElement | null, key: string) => {
  const grid = dialog?.querySelector<HTMLElement>(
    ".presentation-overview__grid",
  );
  const win = grid?.ownerDocument.defaultView;
  if (!grid || !win) {
    return false;
  }
  const items = Array.from(grid.querySelectorAll<HTMLButtonElement>("button"));
  if (!items.length) {
    return false;
  }
  const current = items.indexOf(
    grid.ownerDocument.activeElement as HTMLButtonElement,
  );
  const columns = Math.max(
    1,
    win.getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean)
      .length,
  );
  const last = items.length - 1;
  const from = current === -1 ? 0 : current;
  let next: number;
  switch (key) {
    case "arrowright":
      next = from + 1;
      break;
    case "arrowleft":
      next = from - 1;
      break;
    case "arrowdown":
      next = from + columns;
      break;
    case "arrowup":
      next = from - columns;
      break;
    case "home":
      next = 0;
      break;
    case "end":
      next = last;
      break;
    default:
      return false;
  }
  items[Math.max(0, Math.min(last, next))].focus();
  return true;
};

const ElapsedTimer = ({ startedAt }: { startedAt: number | null }) => {
  const { t } = useI18n();
  const ref = useRef<HTMLSpanElement>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const win = ref.current?.ownerDocument.defaultView;
    if (win) {
      const timer = win.setInterval(() => setNow(Date.now()), 1000);
      return () => win.clearInterval(timer);
    }
  }, []);
  return (
    <span
      ref={ref}
      role="timer"
      aria-label={t("presentation.elapsed")}
      className="presentation-hud__timer"
    >
      {formatElapsedTime(startedAt === null ? 0 : now - startedAt)}
    </span>
  );
};

const PresentationHUD = ({
  api,
  session,
}: {
  api: ExcalidrawImperativeAPI;
  session: PresentationSession;
}) => {
  const { t, langCode } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const { target: presenterTarget, open: showPresenterWindow } =
    usePresenterWindow();
  const overview = useRef<HTMLDivElement>(null);
  const notesId = useId();
  const overviewId = useId();
  const [fullscreen, setFullscreen] = useState(false);
  const config = useAtomValue(presentationConfigAtom, { store: appJotaiStore });
  const subscribe = useCallback(
    (notify: () => void) => api.onChange(notify),
    [api],
  );
  const readSlides = useMemo(() => {
    const resolve = (elements: ReturnType<typeof api.getSceneElements>) =>
      getActiveSlides(resolveSlides(config, elements));
    let elements = api.getSceneElements();
    let version = hashElementsVersion(elements);
    let snapshot = resolve(elements);
    return () => {
      const next = api.getSceneElements();
      // The editor also mutates elements in place, including frame names.
      const nextVersion = hashElementsVersion(next);
      if (next !== elements || nextVersion !== version) {
        elements = next;
        version = nextVersion;
        snapshot = resolve(next);
      }
      return snapshot;
    };
    // Resolve unnamed slide titles again when the editor language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, config, langCode]);
  const slides = useSyncExternalStore(subscribe, readSlides);
  const slide = slides.find((item) => item.frame.id === session.currentFrameId);
  const number = (slide?.activeIndex ?? -1) + 1;

  const goTo = useCallback(
    (frameId: string) => {
      const win = root.current?.ownerDocument.defaultView;
      const reduceMotion = win?.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      navigatePresentationSlide(api, frameId, !reduceMotion);
    },
    [api],
  );

  const step = useCallback(
    (by: number | "first" | "last") => {
      const currentId = appJotaiStore.get(
        presentationSessionAtom,
      ).currentFrameId;
      const next = getTargetSlideByStep(slides, currentId, by);
      if (next && currentId !== next.frame.id) {
        goTo(next.frame.id);
      }
    },
    [slides, goTo],
  );

  const openPresenter = useCallback(() => {
    const doc = root.current?.ownerDocument;
    if (doc && showPresenterWindow(doc)) {
      if (appJotaiStore.get(presentationSessionAtom).showNotes) {
        togglePanel("showNotes");
      }
    } else {
      api.setToast({
        message: t("presentation.presenterBlocked"),
        duration: 5000,
      });
    }
  }, [api, showPresenterWindow, t]);

  // A collaborative edit can hide or delete the frame during playback.
  useEffect(() => {
    if (!slides.length) {
      exitPresentation(api, root.current?.ownerDocument);
    } else if (!slide) {
      goTo(slides[0].frame.id);
    }
  }, [api, goTo, slide, slides]);

  const toggleFullscreen = useCallback(async () => {
    const doc = root.current?.ownerDocument;
    if (!doc) {
      return;
    }
    try {
      if (doc.fullscreenElement) {
        await doc.exitFullscreen();
      } else {
        await doc.documentElement.requestFullscreen();
      }
    } catch {
      api.setToast({
        message: t("presentation.fullscreenUnavailable"),
        duration: 3000,
      });
    }
  }, [api, t]);

  useEffect(() => {
    const node = root.current;
    const doc = node?.ownerDocument;
    const win = doc?.defaultView;
    if (!node || !doc || !win) {
      return;
    }
    const previousFocus = doc.activeElement;
    node.focus({ preventScroll: true });
    const updateFullscreen = () => setFullscreen(!!doc.fullscreenElement);
    updateFullscreen();
    doc.addEventListener("fullscreenchange", updateFullscreen);
    let timeout: number;
    const onResize = () => {
      win.clearTimeout(timeout);
      timeout = win.setTimeout(() => {
        const { currentFrameId, active } = appJotaiStore.get(
          presentationSessionAtom,
        );
        if (active && currentFrameId) {
          navigatePresentationSlide(api, currentFrameId, false);
        }
      }, 120);
    };
    win.addEventListener("resize", onResize);
    return () => {
      win.clearTimeout(timeout);
      win.removeEventListener("resize", onResize);
      doc.removeEventListener("fullscreenchange", updateFullscreen);
      if (
        previousFocus instanceof win.HTMLElement &&
        previousFocus.isConnected
      ) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [api, t]);

  useEffect(() => {
    const doc = root.current?.ownerDocument;
    const win = doc?.defaultView;
    if (!win) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.isComposing ||
        (target instanceof win.HTMLElement &&
          (target.isContentEditable ||
            target.closest("input, textarea, select")))
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (root.current) {
        root.current.dataset.input = "keyboard";
      }
      const overviewOpen = appJotaiStore.get(
        presentationSessionAtom,
      ).showOverview;
      if (overviewOpen && key !== "escape" && key !== "g") {
        // The overview is modal: arrows move through its grid instead of
        // flipping slides behind it, and everything else (Tab, Enter…)
        // keeps its default behaviour.
        if (moveOverviewFocus(overview.current, key)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (
        key === " " &&
        target instanceof win.Element &&
        target.closest("button")
      ) {
        return;
      }
      const navigation = getSlideStepForKey(key);
      if (navigation !== undefined) {
        step(navigation);
      } else {
        if (!["escape", "n", "g", "l", "f", "p"].includes(key)) {
          return;
        }
        if (!event.repeat) {
          switch (key) {
            case "escape":
              if (appJotaiStore.get(presentationSessionAtom).showOverview) {
                togglePanel("showOverview");
              } else {
                exitPresentation(api, doc);
              }
              break;
            case "p":
              openPresenter();
              break;
            case "n":
              if (presenterTarget) {
                presenterTarget.win.focus();
              } else {
                togglePanel("showNotes");
              }
              break;
            case "g":
              togglePanel("showOverview");
              break;
            case "l":
              togglePresentationLaser(api);
              break;
            case "f":
              void toggleFullscreen();
              break;
          }
        }
      }
      event.preventDefault();
      event.stopPropagation();
    };
    // Capture before the editor handles the same shortcuts on its container.
    win.addEventListener("keydown", onKey, true);
    return () => win.removeEventListener("keydown", onKey, true);
  }, [api, step, toggleFullscreen, openPresenter, presenterTarget]);

  const overviewTrigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const dialog = overview.current;
    if (!dialog) {
      return;
    }
    const doc = dialog.ownerDocument;
    if (session.showOverview) {
      (
        dialog.querySelector<HTMLButtonElement>('[aria-current="step"]') ??
        dialog.querySelector<HTMLButtonElement>("button")
      )?.focus({ preventScroll: true });
    } else if (dialog.contains(doc.activeElement)) {
      // Return focus to the HUD instead of losing it with the closed layer.
      (overviewTrigger.current ?? root.current)?.focus({ preventScroll: true });
    }
  }, [session.showOverview]);

  return (
    <div
      className="presentation-overlay"
      ref={root}
      tabIndex={-1}
      role="region"
      aria-label={t("presentation.title")}
      onPointerDownCapture={(event) => {
        event.currentTarget.dataset.input = "pointer";
      }}
      onKeyDown={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.stopPropagation();
        }
      }}
    >
      <div className="presentation-dock" inert={session.showOverview}>
        <section
          id={notesId}
          className="presentation-notes"
          data-open={session.showNotes}
          inert={!session.showNotes}
          aria-label={t("presentation.notes")}
        >
          <strong>{slide?.title}</strong>
          <p>{slide?.notes.trim() ? slide.notes : t("presentation.noNotes")}</p>
        </section>
        <div
          className="presentation-hud"
          role="group"
          aria-label={t("presentation.controls")}
        >
          <div className="presentation-hud__navigation">
            <button
              type="button"
              className="presentation-hud__previous"
              disabled={number <= 1}
              onClick={() => step(-1)}
              aria-label={t("presentation.previous")}
              title={t("presentation.shortcut", {
                action: t("presentation.previous"),
                shortcut: "←",
              })}
            >
              {chevronRight}
            </button>
            <div
              className="presentation-hud__status"
              role="status"
              aria-atomic="true"
            >
              <span>
                {t("presentation.progress", {
                  current: number,
                  total: slides.length,
                })}
              </span>
              <strong title={slide?.title}>{slide?.title}</strong>
            </div>
            <button
              type="button"
              disabled={number >= slides.length}
              onClick={() => step(1)}
              aria-label={t("presentation.next")}
              title={t("presentation.shortcut", {
                action: t("presentation.next"),
                shortcut: "→",
              })}
            >
              {chevronRight}
            </button>
          </div>
          <ElapsedTimer startedAt={session.startedAt} />
          <div className="presentation-hud__tools">
            <button
              type="button"
              aria-label={t("presentation.presenterView")}
              title={t("presentation.shortcut", {
                action: t("presentation.presenterView"),
                shortcut: "P",
              })}
              aria-keyshortcuts="P"
              aria-pressed={!!presenterTarget}
              onClick={openPresenter}
            >
              {presentationIcon}
              <kbd aria-hidden="true">P</kbd>
            </button>
            <button
              type="button"
              aria-label={t("presentation.laser")}
              title={t("presentation.shortcut", {
                action: t("presentation.laser"),
                shortcut: "L",
              })}
              aria-pressed={session.laserActive}
              onClick={() => togglePresentationLaser(api)}
            >
              {laserPointerToolIcon}
            </button>
            <button
              type="button"
              aria-label={t("presentation.notes")}
              title={t("presentation.shortcut", {
                action: t("presentation.notes"),
                shortcut: "N",
              })}
              disabled={!!presenterTarget}
              aria-expanded={session.showNotes}
              aria-controls={notesId}
              onClick={() => togglePanel("showNotes")}
            >
              {stickyNoteToolIcon}
            </button>
            <button
              ref={overviewTrigger}
              type="button"
              aria-label={t("presentation.overview")}
              title={t("presentation.shortcut", {
                action: t("presentation.overview"),
                shortcut: "G",
              })}
              aria-haspopup="dialog"
              aria-expanded={session.showOverview}
              aria-controls={overviewId}
              onClick={() => togglePanel("showOverview")}
            >
              {gridIcon}
            </button>
            <button
              type="button"
              aria-label={t("presentation.fullscreen")}
              title={t("presentation.shortcut", {
                action: t("presentation.fullscreen"),
                shortcut: "F",
              })}
              aria-pressed={fullscreen}
              onClick={toggleFullscreen}
            >
              {fullscreenIcon}
            </button>
            <button
              type="button"
              className="presentation-hud__exit"
              aria-label={t("presentation.exitPresentation")}
              title={t("presentation.shortcut", {
                action: t("presentation.exitPresentation"),
                shortcut: "Esc",
              })}
              onClick={() => exitPresentation(api, root.current?.ownerDocument)}
            >
              {CloseIcon}
              <span>{t("presentation.exit")}</span>
            </button>
          </div>
          <div className="presentation-hud__progress" aria-hidden="true">
            <div
              style={{
                width: `${slides.length ? (100 * number) / slides.length : 0}%`,
              }}
            />
          </div>
        </div>
      </div>
      {presenterTarget && slide && (
        <PresenterWindow
          target={presenterTarget}
          api={api}
          nextSlide={slides[number]}
          slide={slide}
          total={slides.length}
          timer={<ElapsedTimer startedAt={session.startedAt} />}
          onStep={step}
          onEnd={() => exitPresentation(api, root.current?.ownerDocument)}
        />
      )}
      <div
        className="presentation-overview-layer"
        data-open={session.showOverview}
        inert={!session.showOverview}
      >
        <div
          className="presentation-overview-layer__backdrop"
          aria-hidden="true"
          onClick={() => togglePanel("showOverview")}
        />
        <div
          ref={overview}
          id={overviewId}
          className="presentation-overview"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${overviewId}-title`}
          onKeyDown={(event) => {
            if (event.key === "Tab") {
              trapFocus(event.currentTarget, event);
            }
          }}
        >
          <header>
            <h2 id={`${overviewId}-title`}>{t("presentation.overview")}</h2>
            <button
              type="button"
              aria-label={t("presentation.closeOverview")}
              title={t("presentation.shortcut", {
                action: t("presentation.closeOverview"),
                shortcut: "Esc",
              })}
              onClick={() => togglePanel("showOverview")}
            >
              {CloseIcon}
            </button>
          </header>
          <div className="presentation-overview__grid">
            {slides.map((item, i) => (
              <button
                key={item.frame.id}
                type="button"
                aria-current={
                  item.frame.id === session.currentFrameId ? "step" : undefined
                }
                onClick={() => {
                  goTo(item.frame.id);
                  togglePanel("showOverview");
                }}
              >
                <span>{i + 1}</span>
                <strong>{item.title}</strong>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const PresentationOverlay = () => {
  const api = useExcalidrawAPI();
  const session = useAtomValue(presentationSessionAtom, {
    store: appJotaiStore,
  });
  return api && session.active ? (
    <PresentationHUD api={api} session={session} />
  ) : null;
};

export default PresentationOverlay;
