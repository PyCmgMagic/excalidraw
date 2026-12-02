import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "@excalidraw/excalidraw/i18n";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { SlideThumbnail } from "./SlideThumbnail";
import { getSlideStepForKey } from "./slideUtils";

import styles from "./PresenterWindow.css?inline";

import type { ReactNode } from "react";
import type { ResolvedSlide } from "./types";

type PresenterTarget = {
  win: Window;
  owner: Window;
  mount: HTMLElement;
  ended: HTMLElement;
};

export function usePresenterWindow() {
  const { t, langCode } = useI18n();
  const [target, setTarget] = useState<PresenterTarget | null>(null);

  const open = useCallback(
    (doc: Document) => {
      if (target && !target.win.closed) {
        target.win.focus();
        return true;
      }
      const owner = doc.defaultView;
      if (!owner) {
        return false;
      }
      let win: Window | null = null;
      try {
        // Open synchronously while the button or key still grants user activation.
        win = owner.open(
          "",
          "_blank",
          "popup,width=960,height=660,resizable=yes",
        );
        if (!win) {
          return false;
        }
        win.opener = null;
        const popup = win.document;
        const style = popup.createElement("style");
        style.textContent = styles;
        const viewport = popup.createElement("meta");
        viewport.name = "viewport";
        viewport.content = "width=device-width, initial-scale=1";
        popup.head.append(viewport, style);
        const mount = popup.createElement("main");
        const ended = popup.createElement("h1");
        ended.className = "presenter-ended";
        ended.hidden = true;
        popup.body.append(mount, ended);
        setTarget({ win, owner, mount, ended });
        return true;
      } catch {
        win?.close();
        return false;
      }
    },
    [target],
  );

  useEffect(() => {
    if (!target) {
      return;
    }
    const doc = target.mount.ownerDocument;
    doc.documentElement.lang = langCode;
    doc.title = t("presentation.presenterView");
    target.ended.textContent = t("presentation.presentationEnded");
  }, [target, langCode, t]);

  useEffect(() => {
    if (!target) {
      return;
    }
    const end = () => {
      // Keep a readable end screen after the main React tree or the opener exits.
      target.mount.hidden = true;
      target.ended.hidden = false;
    };
    const close = () => setTarget(null);
    target.mount.hidden = false;
    target.ended.hidden = true;
    target.win.addEventListener("pagehide", close);
    target.owner.addEventListener("pagehide", end);
    return () => {
      target.win.removeEventListener("pagehide", close);
      target.owner.removeEventListener("pagehide", end);
      end();
    };
  }, [target]);

  return { target, open };
}

export function PresenterWindow({
  target,
  api,
  nextSlide,
  slide,
  total,
  timer,
  onStep,
  onEnd,
}: {
  target: PresenterTarget;
  api: ExcalidrawImperativeAPI;
  nextSlide?: ResolvedSlide;
  slide: ResolvedSlide;
  total: number;
  timer: ReactNode;
  onStep: (step: number | "first" | "last") => void;
  onEnd: () => void;
}) {
  const { t } = useI18n();
  const current = (slide.activeIndex ?? 0) + 1;

  useEffect(() => {
    const win = target.mount.ownerDocument.defaultView;
    if (!win) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.isComposing ||
        (event.key === " " &&
          event.target instanceof win.Element &&
          event.target.closest("button"))
      ) {
        return;
      }
      const step = getSlideStepForKey(event.key);
      if (step !== undefined) {
        onStep(step);
      } else if (event.key === "Escape" && !event.repeat) {
        onEnd();
      } else {
        return;
      }
      event.preventDefault();
    };
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [target, onStep, onEnd]);

  return createPortal(
    <div className="presenter">
      <header>
        <span>{t("presentation.presenterView")}</span>
        <div className="clock">
          <span>{t("presentation.elapsed")}</span>
          {timer}
        </div>
      </header>
      <div className="content">
        <div className="current">
          <div className="page" role="status">
            {t("presentation.progress", { current, total })}
          </div>
          <h1>{slide.title}</h1>
          <section className="notes" aria-label={t("presentation.notes")}>
            <h2>{t("presentation.notesHeading")}</h2>
            <p>
              {slide.notes.trim() ? slide.notes : t("presentation.noNotes")}
            </p>
          </section>
        </div>
        <section className="up-next" aria-label={t("presentation.next")}>
          <h2>{t("presentation.next")}</h2>
          {nextSlide ? (
            <>
              <SlideThumbnail
                key={nextSlide.frame.id}
                api={api}
                frame={nextSlide.frame}
                className="next-thumbnail"
                alt={nextSlide.title}
                eager
                sourceDocument={target.owner.document}
                childrenInFrame={api
                  .getSceneElements()
                  .filter((element) => element.frameId === nextSlide.frame.id)}
              />
              <strong>{nextSlide.title}</strong>
            </>
          ) : (
            <p>{t("presentation.lastSlide")}</p>
          )}
        </section>
      </div>
      <footer>
        <button
          type="button"
          className="end"
          aria-keyshortcuts="Escape"
          onClick={onEnd}
        >
          {t("presentation.exitPresentation")}
        </button>
        <nav aria-label={t("presentation.controls")}>
          <button
            type="button"
            aria-keyshortcuts="ArrowLeft PageUp"
            disabled={current === 1}
            onClick={() => onStep(-1)}
          >
            {t("presentation.previous")} <kbd aria-hidden="true">←</kbd>
          </button>
          <button
            type="button"
            className="next"
            aria-keyshortcuts="ArrowRight PageDown"
            disabled={current === total}
            onClick={() => onStep(1)}
          >
            {t("presentation.next")} <kbd aria-hidden="true">→</kbd>
          </button>
        </nav>
      </footer>
    </div>,
    target.mount,
  );
}
