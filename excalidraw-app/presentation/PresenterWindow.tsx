import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "@excalidraw/excalidraw/i18n";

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

  function open(doc: Document) {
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
  }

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
  slide,
  total,
  timer,
  onStep,
  onEnd,
}: {
  target: PresenterTarget;
  slide: ResolvedSlide;
  total: number;
  timer: ReactNode;
  onStep: (step: number | "first" | "last") => void;
  onEnd: () => void;
}) {
  const { t } = useI18n();
  const current = (slide.activeIndex ?? 0) + 1;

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
      </div>
      <footer>
        <button type="button" className="end" onClick={onEnd}>
          {t("presentation.exitPresentation")}
        </button>
        <nav aria-label={t("presentation.controls")}>
          <button
            type="button"
            disabled={current === 1}
            onClick={() => onStep(-1)}
          >
            {t("presentation.previous")}
          </button>
          <button
            type="button"
            className="next"
            disabled={current === total}
            onClick={() => onStep(1)}
          >
            {t("presentation.next")}
          </button>
        </nav>
      </footer>
    </div>,
    target.mount,
  );
}
