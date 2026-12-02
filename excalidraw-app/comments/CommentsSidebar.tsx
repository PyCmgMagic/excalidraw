import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { hashElementsVersion } from "@excalidraw/element";
import { useExcalidrawAPI } from "@excalidraw/excalidraw";
import {
  eyeClosedIcon,
  eyeIcon,
  PinIcon,
} from "@excalidraw/excalidraw/components/icons";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore, useAtom, useAtomValue } from "../app-jotai";
import { getCanvasFrames } from "../presentation/slideUtils";
import { exportReviewReport } from "../review/exportReviewReport";
import {
  filterThreadsByFrame,
  getFrameReviewStats,
  getNextUnresolvedThread,
  getThreadFrameAssignment,
  getUnassignedReasonLabel,
  REVIEW_UNASSIGNED_FRAME_ID,
} from "../review/frameReview";
import { focusReviewThread, reviewFrameIdAtom } from "../review/reviewState";

import {
  activeCommentIdAtom,
  commentAuthorAtom,
  commentDraftTextAtom,
  commentsFilterAtom,
  commentsHydratedAtom,
  commentThreadsAtom,
  createCommentFromDraft,
  deleteComment,
  getSelectedCommentAnchor,
  hydrateComments,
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
import type { UnassignedReason } from "../review/frameReview";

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
        placeholder={onCancel ? "Write a comment…" : "Write a reply…"}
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
          {onCancel ? "Post" : "Reply"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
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
  unassignedReason,
}: {
  thread: CommentThread;
  api: ExcalidrawImperativeAPI;
  elementsMap: ReadonlyMap<string, ExcalidrawElement>;
  active: boolean;
  buttonId: string;
  onLeaveList: () => void;
  leavesOnToggle: boolean;
  unassignedReason: UnassignedReason | null;
}) {
  const [reply, setReply] = useState("");
  const { targetElement, orphaned } = resolveThreadScenePosition(
    thread,
    elementsMap,
  );
  const anchorLabel = orphaned
    ? "Element removed"
    : targetElement
    ? `Bound to ${targetElement.type}`
    : "Canvas pin";

  return (
    <article
      className={clsx("comments-sidebar__card", { "is-active": active })}
      aria-label={`Comment #${thread.number}`}
    >
      <header className="comments-sidebar__card-header">
        <button
          type="button"
          id={buttonId}
          className="comments-sidebar__number"
          aria-label={`Focus comment #${thread.number} on canvas`}
          aria-current={active ? "true" : undefined}
          onClick={() => focusReviewThread(api, thread)}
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
          {thread.resolved ? "Resolved" : "Open"}
        </span>
      </header>
      {unassignedReason && (
        <p className="comments-sidebar__unassigned">
          Unassigned · {getUnassignedReasonLabel(unassignedReason)}
        </p>
      )}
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
        label={`Reply to comment #${thread.number}`}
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
          {thread.resolved ? "Reopen" : "Resolve"}
        </button>
        <button
          type="button"
          className="comments-sidebar__delete"
          onClick={(event) => {
            const view = event.currentTarget.ownerDocument.defaultView;
            if (
              view?.confirm(
                `Permanently delete comment #${thread.number} and all its replies?`,
              )
            ) {
              deleteComment(thread.id);
              onLeaveList();
            }
          }}
        >
          Delete
        </button>
      </footer>
    </article>
  );
}

export function CommentsSidebar() {
  const api = useExcalidrawAPI();
  const root = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const pinButton = useRef<HTMLButtonElement>(null);
  const pageSelect = useRef<HTMLSelectElement>(null);
  const tabsId = useId();
  const threads = useAtomValue(commentThreadsAtom, storeOptions);
  const hydrated = useAtomValue(commentsHydratedAtom, storeOptions);
  const activeId = useAtomValue(activeCommentIdAtom, storeOptions);
  const [filter, setFilter] = useAtom(commentsFilterAtom, storeOptions);
  const [reviewFrameId, setReviewFrameId] = useAtom(
    reviewFrameIdAtom,
    storeOptions,
  );
  const [placing, setPlacing] = useAtom(isPlacingCommentAtom, storeOptions);
  const [showPins, setShowPins] = useAtom(showCommentPinsAtom, storeOptions);
  const [author, setAuthor] = useAtom(commentAuthorAtom, storeOptions);
  const [draft, setDraft] = useAtom(pendingDraftAnchorAtom, storeOptions);
  const [draftText, setDraftText] = useAtom(commentDraftTextAtom, storeOptions);
  const [scene, setScene] = useState<{
    elements: readonly ExcalidrawElement[];
    version: number;
    ready: boolean;
  }>({ elements: [], version: 0, ready: false });
  const elements = scene.elements;
  const [exportingReport, setExportingReport] = useState(false);
  const [selectedIds, setSelectedIds] = useState<
    Readonly<Record<string, boolean>>
  >({});

  useEffect(() => {
    const sidebar = root.current;
    void hydrateComments(sidebar?.ownerDocument);
    // The editor treats wheel events on any textarea as canvas navigation.
    const scrollSidebar = (event: WheelEvent) => event.stopPropagation();
    sidebar?.addEventListener("wheel", scrollSidebar, { passive: true });
    return () => sidebar?.removeEventListener("wheel", scrollSidebar);
  }, []);
  useEffect(() => {
    if (!api) {
      return;
    }
    const readElements = (next: readonly ExcalidrawElement[]) => {
      const version = hashElementsVersion(next);
      setScene((previous) =>
        previous.ready &&
        previous.elements === next &&
        previous.version === version
          ? previous
          : { elements: next, version, ready: true },
      );
    };
    readElements(api.getSceneElementsIncludingDeleted());
    setSelectedIds(api.getAppState().selectedElementIds);
    return api.onChange((sceneElements, appState) => {
      readElements(sceneElements);
      setSelectedIds(appState.selectedElementIds);
    });
  }, [api]);
  const elementsMap = useMemo(
    () => new Map(scene.elements.map((element) => [element.id, element])),
    [scene],
  );
  const frames = useMemo(() => getCanvasFrames(scene.elements), [scene]);
  const frameStats = useMemo(
    () => getFrameReviewStats(threads, scene.elements),
    [threads, scene],
  );
  const pageThreads = useMemo(
    () => filterThreadsByFrame(threads, scene.elements, reviewFrameId),
    [threads, scene, reviewFrameId],
  );
  useEffect(() => {
    if (reviewFrameId !== null) {
      pageSelect.current?.focus();
    }
  }, [reviewFrameId]);
  useEffect(() => {
    if (
      scene.ready &&
      reviewFrameId !== null &&
      reviewFrameId !== REVIEW_UNASSIGNED_FRAME_ID &&
      !frames.some((frame) => frame.id === reviewFrameId)
    ) {
      setReviewFrameId(REVIEW_UNASSIGNED_FRAME_ID);
    }
  }, [frames, reviewFrameId, scene.ready, setReviewFrameId]);
  const hasSelection = Object.keys(selectedIds).some((id) => {
    const element = elementsMap.get(id);
    return selectedIds[id] && element && !element.isDeleted;
  });
  const counts = useMemo(() => {
    const { total, open, resolved } = getCommentStats(pageThreads);
    return {
      all: total,
      open,
      resolved,
      selected: filterCommentThreads(pageThreads, "selected", selectedIds)
        .length,
    };
  }, [pageThreads, selectedIds]);
  const visibleThreads = useMemo(
    () => filterCommentThreads(pageThreads, filter, selectedIds),
    [pageThreads, filter, selectedIds],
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
    if (!doc || !view || !api) {
      return;
    }
    try {
      const file = new view.Blob([serializeCommentsBundle(threads)], {
        type: "application/json",
      });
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
      api.setToast({ message: "Comments exported" });
    } catch {
      api.setToast({ message: "Could not export comments" });
    }
  };
  const importFile = async (file?: File) => {
    if (!file || !api) {
      return;
    }
    try {
      const result = importCommentThreads(await file.text());
      api.setToast({
        message: result.ok
          ? `Comments imported · ${result.addedCount} added, ${result.updatedCount} updated`
          : result.error,
      });
    } catch {
      api.setToast({ message: "Could not read the comments file" });
    }
  };
  const exportReport = async () => {
    const doc = root.current?.ownerDocument;
    if (!api || !doc) {
      return;
    }
    setExportingReport(true);
    try {
      await exportReviewReport(api, threads, doc);
    } finally {
      setExportingReport(false);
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
        Reviewer
        <input
          type="text"
          value={author}
          disabled={!hydrated}
          onChange={(event) => setAuthor(event.target.value)}
          onBlur={(event) => {
            const name = event.currentTarget.value.trim() || "Reviewer";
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
          disabled={!api || !!draft}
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
          {PinIcon} Pin on Canvas
        </button>
        <button
          type="button"
          ref={selectedButton}
          disabled={!api || !hasSelection || !!draft}
          title={
            hasSelection ? undefined : "Select an element on the canvas first"
          }
          onClick={() => {
            const anchor = api && getSelectedCommentAnchor(api);
            if (anchor) {
              setPlacing(false);
              setDraft(anchor);
            }
          }}
        >
          Comment Selected
        </button>
        <button
          type="button"
          className="comments-sidebar__eye"
          aria-label="Show pins"
          aria-pressed={showPins}
          title={showPins ? "Hide pins" : "Show pins"}
          onClick={() => setShowPins(!showPins)}
        >
          {showPins ? eyeIcon : eyeClosedIcon}
        </button>
        <button type="button" disabled={!api || !hydrated} onClick={exportFile}>
          Export JSON
        </button>
        <button
          type="button"
          disabled={!api || !hydrated}
          onClick={() => fileInput.current?.click()}
        >
          Import JSON
        </button>
        <button
          type="button"
          disabled={!api || !hydrated || exportingReport}
          title="Export all pages and comments as an HTML report"
          onClick={exportReport}
        >
          {exportingReport ? "Exporting…" : "Export Report"}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json"
          hidden
          aria-label="Import comments JSON"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void importFile(file);
          }}
        />
      </div>
      {draft && (
        <CommentEditor
          label={
            draft.anchorType === "element"
              ? "Comment on selected element"
              : "Comment on canvas pin"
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
              if (
                !filterThreadsByFrame([thread], elements, reviewFrameId).length
              ) {
                setReviewFrameId(null);
              }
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
      <div className="comments-sidebar__review-controls">
        <label className="comments-sidebar__page-filter">
          Page
          <select
            ref={pageSelect}
            value={reviewFrameId ?? ""}
            onChange={(event) => {
              setReviewFrameId(event.currentTarget.value || null);
              appJotaiStore.set(activeCommentIdAtom, null);
            }}
          >
            <option value="">All pages</option>
            {frames.map((frame, index) => (
              <option key={frame.id} value={frame.id}>
                {frame.name?.trim() || `Frame ${index + 1}`} (
                {frameStats.get(frame.id)?.open ?? 0} open)
              </option>
            ))}
            <option value={REVIEW_UNASSIGNED_FRAME_ID}>
              Unassigned ({frameStats.get(null)?.open ?? 0} open)
            </option>
          </select>
        </label>
        <button
          type="button"
          disabled={!api || !hydrated || !counts.open}
          onClick={() => {
            const next = getNextUnresolvedThread(pageThreads, activeId);
            if (api && next) {
              setFilter("open");
              focusReviewThread(api, next);
              focusAfterUpdate(next.id);
            }
          }}
        >
          Next Open
        </button>
      </div>
      <div
        role="tablist"
        aria-label="Filter comments"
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
            {value[0].toUpperCase() + value.slice(1)} ({counts[value]})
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
            No {filter === "all" ? "" : `${filter} `}comments.
          </p>
        )}
        {api &&
          visibleThreads.map((thread, index) => (
            <ThreadCard
              key={thread.id}
              thread={thread}
              api={api}
              elementsMap={elementsMap}
              active={activeId === thread.id}
              unassignedReason={
                getThreadFrameAssignment(thread, elements).reason
              }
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
