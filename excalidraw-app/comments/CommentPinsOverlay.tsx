import { useI18n } from "@excalidraw/excalidraw/i18n";
import {
  sceneCoordsToViewportCoords,
  useExcalidrawAPI,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { appJotaiStore, useAtom, useAtomValue } from "../app-jotai";

import {
  activeCommentIdAtom,
  commentDraftTextAtom,
  commentThreadsAtom,
  createCommentFromDraft,
  isPlacingCommentAtom,
  pendingDraftAnchorAtom,
  replyToComment,
  showCommentPinsAtom,
  toggleResolveComment,
} from "./commentsState";
import {
  formatCommentTimestamp,
  resolveThreadScenePosition,
} from "./commentUtils";

import "./CommentPinsOverlay.scss";

import type { CommentThread, PendingDraftAnchor } from "./types";

const store = { store: appJotaiStore };

const ThreadConversation = ({ thread }: { thread: CommentThread }) => {
  const { t } = useI18n();
  const [reply, setReply] = useState("");
  return (
    <>
      <ol className="comment-pin-replies" aria-label={t("comments.replies")}>
        {thread.replies.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{item.author}</strong>
              <time>{formatCommentTimestamp(item.createdAt)}</time>
            </div>
            <p>{item.content}</p>
          </li>
        ))}
      </ol>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (reply.trim()) {
            replyToComment(thread.id, reply);
            setReply("");
          }
        }}
      >
        <textarea
          aria-label={t("comments.replyTo", { number: thread.number })}
          placeholder={t("comments.writeReply")}
          rows={2}
          value={reply}
          onChange={(event) => setReply(event.target.value)}
        />
        <div className="comment-pin-actions">
          <button type="button" onClick={() => toggleResolveComment(thread.id)}>
            {thread.resolved ? t("comments.reopen") : t("comments.resolve")}
          </button>
          <button type="submit" disabled={!reply.trim()}>
            {t("comments.reply")}
          </button>
        </div>
      </form>
    </>
  );
};

export const CommentPinsOverlay = ({
  hidden = false,
}: {
  hidden?: boolean;
}) => {
  const { t, langCode } = useI18n();
  const api = useExcalidrawAPI();
  const threads = useAtomValue(commentThreadsAtom, store);
  const showPins = useAtomValue(showCommentPinsAtom, store);
  const [activeId, setActiveId] = useAtom(activeCommentIdAtom, store);
  const [placing, setPlacing] = useAtom(isPlacingCommentAtom, store);
  const [draft, setDraft] = useAtom(pendingDraftAnchorAtom, store);
  const [draftText, setDraftText] = useAtom(commentDraftTextAtom, store);
  const [popoverId, setPopoverId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<
    string | PendingDraftAnchor | null
  >(null);
  const root = useRef<HTMLDivElement>(null);
  const placement = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<string, HTMLButtonElement>());
  const placementTrigger = useRef<HTMLElement | null>(null);
  const restorePlacementFocus = useRef(false);

  const thread =
    showPins &&
    !placing &&
    draft?.anchorType !== "element" &&
    activeId === popoverId
      ? threads.find((item) => item.id === popoverId)
      : undefined;
  const canvasDraft =
    draft?.anchorType === "canvas" && !placing && !thread ? draft : null;
  const closing =
    dismissed !== null &&
    (dismissed === canvasDraft || dismissed === thread?.id);

  useEffect(() => {
    if (hidden || placing || !showPins || activeId !== popoverId) {
      setPopoverId(null);
    }
  }, [activeId, hidden, placing, popoverId, showPins]);

  // Keep panning and element drags out of React's render path. Both canvas
  // events can fire in a single frame, including for in-place element edits.
  useLayoutEffect(() => {
    const win = root.current?.ownerDocument.defaultView;
    if (
      hidden ||
      !api ||
      !win ||
      (!placing && !canvasDraft && (!showPins || !threads.length))
    ) {
      return;
    }
    let frame: number | null = null;
    // sync() runs on every pan/zoom frame: translate each label only once.
    const status = {
      open: t("comments.filter.open").toLowerCase(),
      resolved: t("comments.filter.resolved").toLowerCase(),
    };
    const labels = new Map<string, string>();
    const getPinLabel = (item: CommentThread, orphaned: boolean) => {
      const key = `${orphaned ? "o" : "p"}:${item.id}`;
      let label = labels.get(key);
      if (label === undefined) {
        label = t(
          orphaned ? "comments.orphanedPinLabel" : "comments.pinLabel",
          {
            number: item.number,
            status: item.resolved ? status.resolved : status.open,
          },
        );
        labels.set(key, label);
      }
      return label;
    };
    const sync = () => {
      frame = null;
      const state = api.getAppState();
      const elements = api.getSceneElementsMapIncludingDeleted();
      const view = win.visualViewport;
      const left = Math.max(state.offsetLeft, view?.offsetLeft ?? 0);
      const top = Math.max(state.offsetTop, view?.offsetTop ?? 0);
      const right = Math.min(
        state.offsetLeft + state.width,
        (view?.offsetLeft ?? 0) + (view?.width ?? win.innerWidth),
      );
      const bottom = Math.min(
        state.offsetTop + state.height,
        (view?.offsetTop ?? 0) + (view?.height ?? win.innerHeight),
      );
      const card = panel.current;
      const width = card?.offsetWidth ?? 0;
      const height = card?.offsetHeight ?? 0;
      if (placement.current) {
        const offsets = api.getViewportOffsets({ padding: 0 });
        const captureLeft = Math.max(
          left,
          state.offsetLeft + (offsets.left ?? 0),
        );
        const captureRight = Math.min(
          right,
          state.offsetLeft + state.width - (offsets.right ?? 0),
        );
        Object.assign(placement.current.style, {
          left: `${captureLeft}px`,
          top: `${top}px`,
          width: `${Math.max(0, captureRight - captureLeft)}px`,
          height: `${bottom - top}px`,
        });
      }
      let anchor =
        canvasDraft && sceneCoordsToViewportCoords(canvasDraft, state);
      for (const item of threads) {
        const pin = pins.current.get(item.id);
        if (!pin) {
          continue;
        }
        const pos = resolveThreadScenePosition(item, elements);
        const point = sceneCoordsToViewportCoords(
          { sceneX: pos.x, sceneY: pos.y },
          state,
        );
        if (item === thread) {
          anchor = point;
        }
        const label = getPinLabel(item, pos.orphaned);
        if (pin.title !== label) {
          pin.title = label;
          pin.setAttribute("aria-label", label);
          pin.toggleAttribute("data-orphaned", pos.orphaned);
        }
        const visible =
          point.x >= left &&
          point.x < right &&
          point.y >= top &&
          point.y < bottom;
        pin.hidden = !visible;
        if (visible) {
          pin.toggleAttribute("data-align-end", point.x > right - 60);
          pin.toggleAttribute("data-align-top", point.y < top + 34);
          pin.style.transform = `translate3d(${point.x}px, ${point.y}px, 0)`;
        }
      }
      if (card && anchor) {
        const margin = 8;
        const gap = 18;
        const desiredX =
          anchor.x + gap + width <= right - margin
            ? anchor.x + gap
            : anchor.x - width - gap;
        const x = Math.max(
          left + margin,
          Math.min(right - margin - width, desiredX),
        );
        const y = Math.max(
          top + margin,
          Math.min(bottom - margin - height, anchor.y - gap),
        );
        card.style.maxWidth = `${Math.max(0, right - left - 2 * margin)}px`;
        card.style.maxHeight = `${Math.max(0, bottom - top - 2 * margin)}px`;
        card.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        card.style.setProperty(
          "--comment-origin-x",
          `${Math.min(width, Math.max(0, anchor.x - x))}px`,
        );
        card.style.setProperty(
          "--comment-origin-y",
          `${Math.min(height, Math.max(0, anchor.y - y))}px`,
        );
      }
    };
    const schedule = () => {
      if (frame === null) {
        frame = win.requestAnimationFrame(sync);
      }
    };
    sync();
    const stopChange = api.onChange(schedule);
    const stopScroll = api.onScrollChange(schedule);
    win.addEventListener("resize", schedule);
    win.visualViewport?.addEventListener("resize", schedule);
    win.visualViewport?.addEventListener("scroll", schedule);
    const observer = win.ResizeObserver && new win.ResizeObserver(schedule);
    if (panel.current) {
      observer?.observe(panel.current);
    }
    return () => {
      stopChange();
      stopScroll();
      observer?.disconnect();
      win.removeEventListener("resize", schedule);
      win.visualViewport?.removeEventListener("resize", schedule);
      win.visualViewport?.removeEventListener("scroll", schedule);
      if (frame !== null) {
        win.cancelAnimationFrame(frame);
      }
    };
  }, [
    api,
    canvasDraft,
    hidden,
    langCode,
    placing,
    showPins,
    t,
    thread,
    threads,
  ]);

  useLayoutEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!hidden && placing && doc?.defaultView && placement.current) {
      const trigger = doc.activeElement;
      placementTrigger.current =
        trigger instanceof doc.defaultView.HTMLElement ? trigger : null;
      placement.current.querySelector("button")?.focus();
    }
  }, [hidden, placing]);

  const threadId = thread?.id;
  useLayoutEffect(() => {
    if (restorePlacementFocus.current && !placing && !draft) {
      restorePlacementFocus.current = false;
      placementTrigger.current?.focus({ preventScroll: true });
    } else if (!hidden && !closing) {
      panel.current
        ?.querySelector(canvasDraft ? "textarea" : "button")
        ?.focus({ preventScroll: true });
    }
  }, [canvasDraft, threadId, hidden, closing, placing, draft]);

  useEffect(() => {
    if (!dismissed) {
      return;
    }
    const win = root.current?.ownerDocument.defaultView;
    const timeout = win?.setTimeout(
      () => {
        if (
          typeof dismissed !== "string" &&
          appJotaiStore.get(pendingDraftAnchorAtom) === dismissed
        ) {
          setDraft(null);
        } else if (typeof dismissed === "string") {
          setPopoverId((id) => (id === dismissed ? null : id));
        }
        setDismissed(null);
      },
      win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 125,
    );
    return () => win?.clearTimeout(timeout);
  }, [dismissed, setDraft]);

  const close = () => {
    if (placing || canvasDraft) {
      restorePlacementFocus.current = true;
      if (placing) {
        setPlacing(false);
      } else if (canvasDraft) {
        setDismissed(canvasDraft);
      }
    } else if (thread) {
      setDismissed(thread.id);
      pins.current.get(thread.id)?.focus({ preventScroll: true });
    }
  };

  useEffect(() => {
    const container = root.current;
    if (hidden || !container || (!placing && !canvasDraft && !thread)) {
      return;
    }
    const doc = container.ownerDocument;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !closing &&
        !event.isComposing &&
        !api?.getAppState().openDialog &&
        (placing || event.composedPath().includes(container))
      ) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const onLeave = (event: Event) => {
      if (thread && !closing && !event.composedPath().includes(container)) {
        setDismissed(thread.id);
      }
    };
    doc.addEventListener("keydown", onKey, true);
    doc.addEventListener("pointerdown", onLeave, true);
    doc.addEventListener("focusin", onLeave, true);
    return () => {
      doc.removeEventListener("keydown", onKey, true);
      doc.removeEventListener("pointerdown", onLeave, true);
      doc.removeEventListener("focusin", onLeave, true);
    };
  });

  return (
    <div
      className="comment-pins-overlay"
      ref={root}
      hidden={hidden}
      onKeyDown={(event) => event.stopPropagation()}
      onKeyUp={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {!hidden && api && (
        <>
          {showPins &&
            !placing &&
            threads.map((item) => (
              <button
                type="button"
                key={item.id}
                ref={(node) => {
                  if (node) {
                    pins.current.set(item.id, node);
                  } else {
                    pins.current.delete(item.id);
                  }
                }}
                className={clsx("comment-pin", {
                  "comment-pin--active": activeId === item.id,
                  "comment-pin--resolved": item.resolved,
                })}
                aria-haspopup="dialog"
                aria-expanded={thread?.id === item.id && !closing}
                onClick={() => {
                  if (thread?.id === item.id && !closing) {
                    close();
                  } else {
                    setActiveId(item.id);
                    setPopoverId(item.id);
                    setDismissed(null);
                  }
                }}
              >
                <span>
                  {item.resolved && "✓ "}#{item.number}
                </span>
              </button>
            ))}
          {placing && (
            <div className="comment-pin-placement" ref={placement}>
              <button
                type="button"
                className="comment-pin-placement__capture"
                aria-label={t("comments.placePin")}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const point =
                    event.detail === 0
                      ? {
                          clientX: rect.left + rect.width / 2,
                          clientY: rect.top + rect.height / 2,
                        }
                      : event;
                  const { x, y } = viewportCoordsToSceneCoords(
                    point,
                    api.getAppState(),
                  );
                  setPopoverId(null);
                  setDismissed(null);
                  setDraft({ anchorType: "canvas", sceneX: x, sceneY: y });
                  setPlacing(false);
                }}
              />
              <div className="comment-pin-placement__instruction">
                <span>{t("comments.placementHint")}</span>
                <button type="button" onClick={close}>
                  {t("comments.cancel")}
                </button>
              </div>
            </div>
          )}
          {(canvasDraft || thread) && (
            <div
              className="comment-pin-panel"
              ref={panel}
              role="dialog"
              aria-label={
                canvasDraft
                  ? t("comments.newCanvas")
                  : t("comments.numbered", { number: thread?.number ?? "" })
              }
              data-closing={closing || undefined}
              inert={closing}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.currentTarget.querySelector("form")?.requestSubmit();
                }
              }}
            >
              <header>
                <strong>
                  {canvasDraft
                    ? t("comments.newComment")
                    : t("comments.numbered", { number: thread?.number ?? "" })}
                </strong>
                <button
                  type="button"
                  onClick={close}
                  aria-label={
                    canvasDraft
                      ? t("comments.cancelComment")
                      : t("comments.closeComment")
                  }
                >
                  ×
                </button>
              </header>
              {canvasDraft ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const added = createCommentFromDraft(
                      canvasDraft,
                      draftText,
                    );
                    if (added) {
                      setDismissed(null);
                      setPopoverId(added.id);
                    }
                  }}
                >
                  <textarea
                    value={draftText}
                    aria-label={t("comments.comment")}
                    rows={3}
                    placeholder={t("comments.writeComment")}
                    onChange={(event) => setDraftText(event.target.value)}
                  />
                  <div className="comment-pin-actions">
                    <button type="submit" disabled={!draftText.trim()}>
                      {t("comments.post")}
                    </button>
                  </div>
                </form>
              ) : (
                thread && <ThreadConversation key={thread.id} thread={thread} />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default CommentPinsOverlay;
