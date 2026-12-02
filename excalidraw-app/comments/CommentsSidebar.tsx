import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useI18n } from "@excalidraw/excalidraw/i18n";
import { useExcalidrawAPI } from "@excalidraw/excalidraw";
import {
  eyeClosedIcon,
  eyeIcon,
  PinIcon,
} from "@excalidraw/excalidraw/components/icons";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, useAtom, useAtomValue } from "../app-jotai";

import {
  activeCommentIdAtom,
  commentAuthorAtom,
  commentDraftTextAtom,
  commentsFilterAtom,
  commentsHydratedAtom,
  commentsSceneKeyAtom,
  commentThreadsAtom,
  createCommentFromDraft,
  deleteComment,
  focusCommentOnCanvas,
  getSelectedCommentAnchor,
  importCommentThreads,
  isPlacingCommentAtom,
  pendingDraftAnchorAtom,
  replyToComment,
  showCommentPinsAtom,
  toggleResolveComment,
} from "./commentsState";
import {
  filterCommentThreads,
  formatCommentTimestamp,
  getCommentStats,
  resolveThreadScenePosition,
  serializeCommentsBundle,
} from "./commentUtils";
import { getCommentAuthorStorage, saveCommentAuthor } from "./storage";

import "./CommentsSidebar.scss";

import type { CommentThread, CommentsFilter } from "./types";

const storeOptions = { store: appJotaiStore };
const filters = ["all", "open", "resolved", "selected"] as const;

function CommentEditor({
  label,
  text,
  setText,
  onSubmit,
  onCancel,
  focusOnMount = false,
}: {
  label: string;
  text: string;
  setText: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  focusOnMount?: boolean;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusOnMount) {
      input.current?.focus();
    }
  }, [focusOnMount]);

  return (
    <form
      className="comments-sidebar__editor"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) {
          onSubmit();
          if (!onCancel) {
            input.current?.focus();
          }
        }
      }}
    >
      <textarea
        ref={input}
        rows={onCancel ? 3 : 1}
        aria-label={label}
        placeholder={
          onCancel ? t("comments.writeComment") : t("comments.writeReply")
        }
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.form?.requestSubmit();
          } else if (event.key === "Escape" && onCancel) {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="comments-sidebar__actions">
        <button type="submit" disabled={!text.trim()}>
          {onCancel ? t("comments.post") : t("comments.reply")}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            {t("comments.cancel")}
          </button>
        )}
      </div>
    </form>
  );
}

function ThreadCard({
  thread,
  api,
  elementsMap,
  active,
  buttonId,
  onLeaveList,
  leavesOnToggle,
}: {
  thread: CommentThread;
  api: ExcalidrawImperativeAPI;
  elementsMap: ReadonlyMap<string, ExcalidrawElement>;
  active: boolean;
  buttonId: string;
  onLeaveList: () => void;
  leavesOnToggle: boolean;
}) {
  const { t } = useI18n();
  const [reply, setReply] = useState("");
  const { targetElement, orphaned } = resolveThreadScenePosition(
    thread,
    elementsMap,
  );
  const anchorLabel = orphaned
    ? t("comments.elementRemoved")
    : targetElement
    ? t("comments.boundTo", {
        element: t(`element.${targetElement.type}`).toLowerCase(),
      })
    : t("comments.canvasPin");

  return (
    <article
      className={clsx("comments-sidebar__card", { "is-active": active })}
      aria-label={t("comments.numbered", { number: thread.number })}
    >
      <header className="comments-sidebar__card-header">
        <button
          type="button"
          id={buttonId}
          className="comments-sidebar__number"
          aria-label={t("comments.focus", { number: thread.number })}
          aria-current={active ? "true" : undefined}
          onClick={() => focusCommentOnCanvas(api, thread)}
        >
          #{thread.number}
        </button>
        <span
          className={clsx("comments-sidebar__anchor", {
            "is-orphaned": orphaned,
          })}
        >
          {anchorLabel}
        </span>
        <span className="comments-sidebar__status">
          {t(
            thread.resolved
              ? "comments.filter.resolved"
              : "comments.filter.open",
          )}
        </span>
      </header>
      <ol className="comments-sidebar__replies">
        {thread.replies.map((item) => (
          <li key={item.id}>
            <div className="comments-sidebar__byline">
              <strong>{item.author}</strong>
              <time title={new Date(item.createdAt).toLocaleString()}>
                {formatCommentTimestamp(item.createdAt)}
              </time>
            </div>
            <p>{item.content}</p>
          </li>
        ))}
      </ol>
      <CommentEditor
        label={t("comments.replyTo", { number: thread.number })}
        text={reply}
        setText={setReply}
        onSubmit={() => {
          replyToComment(thread.id, reply);
          setReply("");
        }}
      />
      <footer className="comments-sidebar__actions">
        <button
          type="button"
          onClick={() => {
            toggleResolveComment(thread.id);
            if (leavesOnToggle) {
              onLeaveList();
            }
          }}
        >
          {thread.resolved ? t("comments.reopen") : t("comments.resolve")}
        </button>
        <button
          type="button"
          className="comments-sidebar__delete"
          onClick={(event) => {
            const view = event.currentTarget.ownerDocument.defaultView;
            if (
              view?.confirm(
                t("comments.deleteConfirm", { number: thread.number }),
              )
            ) {
              deleteComment(thread.id);
              onLeaveList();
            }
          }}
        >
          {t("comments.delete")}
        </button>
      </footer>
    </article>
  );
}

export function CommentsSidebar() {
  const { t } = useI18n();
  const api = useExcalidrawAPI();
  const root = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importTarget = useRef<string | null>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const pinButton = useRef<HTMLButtonElement>(null);
  const tabsId = useId();
  const threads = useAtomValue(commentThreadsAtom, storeOptions);
  const sceneKey = useAtomValue(commentsSceneKeyAtom, storeOptions);
  const hydrated = useAtomValue(commentsHydratedAtom, storeOptions);
  const activeId = useAtomValue(activeCommentIdAtom, storeOptions);
  const [filter, setFilter] = useAtom(commentsFilterAtom, storeOptions);
  const [placing, setPlacing] = useAtom(isPlacingCommentAtom, storeOptions);
  const [showPins, setShowPins] = useAtom(showCommentPinsAtom, storeOptions);
  const [author, setAuthor] = useAtom(commentAuthorAtom, storeOptions);
  const [draft, setDraft] = useAtom(pendingDraftAnchorAtom, storeOptions);
  const [draftText, setDraftText] = useAtom(commentDraftTextAtom, storeOptions);
  const [elements, setElements] = useState<readonly ExcalidrawElement[]>([]);
  const [selectedIds, setSelectedIds] = useState<
    Readonly<Record<string, boolean>>
  >({});

  useEffect(() => {
    const sidebar = root.current;
    // The editor treats wheel events on any textarea as canvas navigation.
    const scrollSidebar = (event: WheelEvent) => event.stopPropagation();
    sidebar?.addEventListener("wheel", scrollSidebar, { passive: true });
    return () => sidebar?.removeEventListener("wheel", scrollSidebar);
  }, []);
  useEffect(() => {
    if (!api) {
      return;
    }
    setElements(api.getSceneElementsIncludingDeleted());
    setSelectedIds(api.getAppState().selectedElementIds);
    return api.onChange((sceneElements, appState) => {
      setElements(sceneElements);
      setSelectedIds(appState.selectedElementIds);
    });
  }, [api]);
  const elementsMap = useMemo(
    () => new Map(elements.map((element) => [element.id, element])),
    [elements],
  );
  const hasSelection = Object.keys(selectedIds).some((id) => {
    const element = elementsMap.get(id);
    return selectedIds[id] && element && !element.isDeleted;
  });
  const counts = useMemo(() => {
    const { total, open, resolved } = getCommentStats(threads);
    return {
      all: total,
      open,
      resolved,
      selected: filterCommentThreads(threads, "selected", selectedIds).length,
    };
  }, [threads, selectedIds]);
  const visibleThreads = useMemo(
    () => filterCommentThreads(threads, filter, selectedIds),
    [threads, filter, selectedIds],
  );

  const focusAfterUpdate = (threadId?: string) => {
    const doc = root.current?.ownerDocument;
    doc?.defaultView?.requestAnimationFrame(() => {
      const target =
        threadId && doc.getElementById(`${tabsId}-thread-${threadId}`);
      (
        target ||
        root.current?.querySelector<HTMLElement>(
          '[role="tab"][aria-selected="true"]',
        )
      )?.focus();
    });
  };

  const exportFile = () => {
    const doc = root.current?.ownerDocument;
    const view = doc?.defaultView;
    if (
      !doc ||
      !view ||
      !api ||
      !sceneKey ||
      sceneKey !== appJotaiStore.get(commentsSceneKeyAtom)
    ) {
      return;
    }
    try {
      const file = new view.Blob(
        [serializeCommentsBundle(threads, Date.now(), sceneKey)],
        {
          type: "application/json",
        },
      );
      const url = view.URL.createObjectURL(file);
      const link = doc.createElement("a");
      try {
        link.href = url;
        link.download = "excalidraw-comments.json";
        doc.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        view.setTimeout(() => view.URL.revokeObjectURL(url), 1000);
      }
      api.setToast({ message: t("comments.exported") });
    } catch {
      api.setToast({ message: t("comments.exportFailed") });
    }
  };
  const importFile = async (targetScene: string | null, file?: File) => {
    if (!file || !api) {
      return;
    }
    try {
      const result = importCommentThreads(
        await file.text(),
        targetScene,
        () =>
          !!root.current?.ownerDocument.defaultView?.confirm(
            t("comments.importDifferent"),
          ),
      );
      api.setToast({
        message: result.ok
          ? t("comments.imported", {
              added: result.addedCount,
              updated: result.updatedCount,
            })
          : result.error,
      });
    } catch {
      api.setToast({ message: t("comments.readFailed") });
    }
  };

  return (
    <div
      className="comments-sidebar"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== "Escape") {
          event.stopPropagation();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === " ") {
          event.stopPropagation();
        }
      }}
    >
      <label className="comments-sidebar__author">
        {t("comments.reviewer")}
        <input
          type="text"
          value={author}
          placeholder={t("comments.reviewer")}
          disabled={!hydrated}
          onChange={(event) => setAuthor(event.target.value)}
          onBlur={(event) => {
            const name = event.currentTarget.value.trim();
            setAuthor(name);
            saveCommentAuthor(
              name,
              getCommentAuthorStorage(event.currentTarget.ownerDocument),
            );
          }}
        />
      </label>
      <div className="comments-sidebar__actions">
        <button
          type="button"
          ref={pinButton}
          disabled={!api || !sceneKey || !!draft}
          aria-pressed={placing}
          onClick={() => {
            if (
              !placing &&
              api?.getEditorInterface().formFactor === "phone" &&
              root.current?.closest(".sidebar")
            ) {
              // The phone sidebar covers the canvas and unmounts its trigger.
              root.current.closest<HTMLElement>(".excalidraw")?.focus();
              api.toggleSidebar({ name: null, force: false });
            }
            setPlacing(!placing);
          }}
        >
          {PinIcon} {t("comments.pinOnCanvas")}
        </button>
        <button
          type="button"
          ref={selectedButton}
          disabled={!api || !sceneKey || !hasSelection || !!draft}
          title={hasSelection ? undefined : t("comments.selectFirst")}
          onClick={() => {
            const anchor = api && getSelectedCommentAnchor(api);
            if (anchor) {
              setPlacing(false);
              setDraft(anchor);
            }
          }}
        >
          {t("comments.commentSelected")}
        </button>
        <button
          type="button"
          className="comments-sidebar__eye"
          aria-label={t("comments.showPins")}
          aria-pressed={showPins}
          title={t(showPins ? "comments.hidePins" : "comments.showPins")}
          onClick={() => setShowPins(!showPins)}
        >
          {showPins ? eyeIcon : eyeClosedIcon}
        </button>
        <button type="button" disabled={!api || !hydrated} onClick={exportFile}>
          {t("comments.exportJson")}
        </button>
        <button
          type="button"
          disabled={!api || !hydrated}
          onClick={() => {
            importTarget.current = sceneKey;
            fileInput.current?.click();
          }}
        >
          {t("comments.importJson")}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json"
          hidden
          aria-label={t("comments.importFile")}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void importFile(importTarget.current, file);
          }}
        />
      </div>
      {draft && (
        <CommentEditor
          label={
            draft.anchorType === "element"
              ? t("comments.draftElement")
              : t("comments.draftCanvas")
          }
          text={draftText}
          setText={setDraftText}
          focusOnMount={draft.anchorType === "element"}
          onSubmit={() => {
            const thread = createCommentFromDraft(
              draft,
              draftText,
              api?.getSceneElementsMapIncludingDeleted(),
            );
            if (thread) {
              if (!filterCommentThreads([thread], filter, selectedIds).length) {
                setFilter("all");
              }
              focusAfterUpdate(thread.id);
            }
          }}
          onCancel={() => {
            setDraft(null);
            const trigger =
              draft.anchorType === "element" ? selectedButton : pinButton;
            root.current?.ownerDocument.defaultView?.requestAnimationFrame(() =>
              trigger.current?.focus(),
            );
          }}
        />
      )}
      <div
        role="tablist"
        aria-label={t("comments.filterLabel")}
        className="comments-sidebar__filters"
      >
        {filters.map((value, index) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`${tabsId}-${value}`}
            aria-selected={value === filter}
            aria-controls={`${tabsId}-threads`}
            tabIndex={value === filter ? 0 : -1}
            onClick={() => setFilter(value)}
            onKeyDown={(event) => {
              let next: CommentsFilter;
              switch (event.key) {
                case "ArrowRight":
                  next = filters[(index + 1) % filters.length];
                  break;
                case "ArrowLeft":
                  next = filters[(index + filters.length - 1) % filters.length];
                  break;
                case "Home":
                  next = "all";
                  break;
                case "End":
                  next = "selected";
                  break;
                default:
                  return;
              }
              event.preventDefault();
              event.stopPropagation();
              setFilter(next);
              event.currentTarget.ownerDocument
                .getElementById(`${tabsId}-${next}`)
                ?.focus();
            }}
          >
            {t("comments.filterCount", {
              filter: t(`comments.filter.${value}`),
              count: counts[value],
            })}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${tabsId}-threads`}
        aria-labelledby={`${tabsId}-${filter}`}
        className="comments-sidebar__threads"
      >
        {hydrated && !visibleThreads.length && (
          <p className="comments-sidebar__empty">
            {t(`comments.empty.${filter}`)}
          </p>
        )}
        {api &&
          visibleThreads.map((thread, index) => (
            <ThreadCard
              key={JSON.stringify([sceneKey, thread.id])}
              thread={thread}
              api={api}
              elementsMap={elementsMap}
              active={activeId === thread.id}
              buttonId={`${tabsId}-thread-${thread.id}`}
              leavesOnToggle={filter === "resolved" || filter === "open"}
              onLeaveList={() =>
                focusAfterUpdate(
                  (visibleThreads[index + 1] ?? visibleThreads[index - 1])?.id,
                )
              }
            />
          ))}
      </div>
    </div>
  );
}

export default CommentsSidebar;
