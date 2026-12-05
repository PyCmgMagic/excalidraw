import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { hashElementsVersion } from "@excalidraw/element";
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
import { Select } from "../components/Select";
import { useConfirmDialog } from "../components/useConfirmDialog";
import { getCanvasFrames } from "../presentation/slideUtils";
import { exportReviewReport } from "../review/exportReviewReport";
import {
  filterThreadsByFrame,
  getFrameReviewStats,
  getNextUnresolvedThread,
  createFrameResolver,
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
  commentsSceneKeyAtom,
  commentThreadsAtom,
  createCommentFromDraft,
  deleteComment,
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
  searchCommentThreads,
  serializeCommentsBundle,
} from "./commentUtils";
import { getCommentAuthorStorage, saveCommentAuthor } from "./storage";

import "./CommentsSidebar.scss";

import type { CommentThread, CommentsFilter } from "./types";
import type { ConfirmRequest } from "../components/useConfirmDialog";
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
  unassignedReason,
  confirm,
}: {
  thread: CommentThread;
  api: ExcalidrawImperativeAPI;
  elementsMap: ReadonlyMap<string, ExcalidrawElement>;
  active: boolean;
  buttonId: string;
  onLeaveList: () => void;
  leavesOnToggle: boolean;
  unassignedReason: UnassignedReason | null;
  confirm: (request: ConfirmRequest) => Promise<boolean>;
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
          {t(
            thread.resolved
              ? "comments.filter.resolved"
              : "comments.filter.open",
          )}
        </span>
      </header>
      {unassignedReason && (
        <p className="comments-sidebar__unassigned">
          {t("frameReview.unassignedReason", {
            reason: getUnassignedReasonLabel(unassignedReason),
          })}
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
          onClick={async () => {
            const confirmed = await confirm({
              title: t("comments.deleteTitle", { number: thread.number }),
              message: t("comments.deleteConfirm", { number: thread.number }),
              confirmText: t("comments.delete"),
            });
            if (confirmed) {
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
  const pageSelect = useRef<HTMLButtonElement>(null);
  const tabsId = useId();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const threads = useAtomValue(commentThreadsAtom, storeOptions);
  const sceneKey = useAtomValue(commentsSceneKeyAtom, storeOptions);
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
  const [query, setQuery] = useState("");
  const [includeReportPreviews, setIncludeReportPreviews] = useState(true);
  const [openOnlyReport, setOpenOnlyReport] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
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
  const resolveFrame = useMemo(() => createFrameResolver(elements), [elements]);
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
  const pageOptions = useMemo(
    () => [
      { value: "", label: t("frameReview.allPages") },
      ...frames.map((frame, index) => ({
        value: frame.id,
        label: t("frameReview.pageOption", {
          title:
            frame.name?.trim() || t("frameReview.frame", { number: index + 1 }),
          count: frameStats.get(frame.id)?.open ?? 0,
        }),
      })),
      {
        value: REVIEW_UNASSIGNED_FRAME_ID,
        label: t("frameReview.pageOption", {
          title: t("frameReview.unassigned"),
          count: frameStats.get(null)?.open ?? 0,
        }),
      },
    ],
    [frames, frameStats, t],
  );
  const hasSelection = Object.keys(selectedIds).some((id) => {
    const element = elementsMap.get(id);
    return selectedIds[id] && element && !element.isDeleted;
  });
  const searchedThreads = useMemo(
    () => searchCommentThreads(pageThreads, query),
    [pageThreads, query],
  );
  const counts = useMemo(() => {
    const { total, open, resolved } = getCommentStats(searchedThreads);
    return {
      all: total,
      open,
      resolved,
      selected: filterCommentThreads(searchedThreads, "selected", selectedIds)
        .length,
    };
  }, [searchedThreads, selectedIds]);
  const visibleThreads = useMemo(
    () => filterCommentThreads(searchedThreads, filter, selectedIds),
    [searchedThreads, filter, selectedIds],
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
      const result = await importCommentThreads(
        await file.text(),
        targetScene,
        () =>
          confirm({
            title: t("comments.importDifferentTitle"),
            message: t("comments.importDifferent"),
            confirmText: t("comments.importJson"),
          }),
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
  const exportReport = async (scope: string | null = null) => {
    const doc = root.current?.ownerDocument;
    if (!api || !doc) {
      return;
    }
    setExportingReport(true);
    try {
      await exportReviewReport(api, threads, doc, {
        scope,
        openOnly: openOnlyReport,
        includePreviews: includeReportPreviews,
      });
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
        <button
          type="button"
          disabled={!api || !hydrated || exportingReport}
          title={t("frameReview.exportReportTitle")}
          onClick={() => void exportReport()}
        >
          {t(
            exportingReport
              ? "frameReview.exporting"
              : "frameReview.exportReport",
          )}
        </button>
        {reviewFrameId !== null && (
          <button
            type="button"
            disabled={!api || !hydrated || exportingReport}
            onClick={() => void exportReport(reviewFrameId)}
          >
            {t("frameReview.exportCurrentPage")}
          </button>
        )}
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
      <label className="comments-sidebar__report-option">
        <input
          type="checkbox"
          checked={openOnlyReport}
          disabled={exportingReport}
          onChange={(event) => setOpenOnlyReport(event.currentTarget.checked)}
        />
        {t("frameReview.openOnlyReport")}
      </label>
      <label className="comments-sidebar__report-option">
        <input
          type="checkbox"
          checked={includeReportPreviews}
          disabled={exportingReport}
          onChange={(event) =>
            setIncludeReportPreviews(event.currentTarget.checked)
          }
        />
        {t("frameReview.includePreviews")}
      </label>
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
              setQuery("");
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
        <div className="comments-sidebar__page-filter">
          <span id={`${tabsId}-page-label`}>{t("frameReview.page")}</span>
          <Select
            ref={pageSelect}
            aria-labelledby={`${tabsId}-page-label`}
            value={reviewFrameId ?? ""}
            options={pageOptions}
            onChange={(value) => {
              setReviewFrameId(value || null);
              appJotaiStore.set(activeCommentIdAtom, null);
            }}
          />
        </div>
        {([-1, 1] as const).map((direction) => (
          <button
            key={direction}
            type="button"
            disabled={!api || !hydrated || !counts.open}
            onClick={() => {
              const next = getNextUnresolvedThread(
                searchedThreads,
                activeId,
                direction,
              );
              if (api && next) {
                setFilter("open");
                focusReviewThread(api, next);
                focusAfterUpdate(next.id);
              }
            }}
          >
            {t(
              direction === 1
                ? "frameReview.nextOpen"
                : "frameReview.previousOpen",
            )}
          </button>
        ))}
      </div>
      <input
        type="search"
        aria-label={t("comments.search")}
        placeholder={t("comments.search")}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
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
            {query.trim()
              ? t("comments.noMatches")
              : t(`comments.empty.${filter}`)}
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
              unassignedReason={resolveFrame(thread).reason}
              confirm={confirm}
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
      {confirmDialog}
    </div>
  );
}

export default CommentsSidebar;
