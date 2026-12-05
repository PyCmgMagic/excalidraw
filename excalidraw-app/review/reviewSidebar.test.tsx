import { newFrameElement } from "@excalidraw/element";
import { Excalidraw, useExcalidrawAPI } from "@excalidraw/excalidraw";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@excalidraw/excalidraw/tests/test-utils";
import { vi } from "vitest";
import { useEffect } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore } from "../app-jotai";
import {
  activeCommentIdAtom,
  replaceCommentsForDocument,
} from "../comments/commentsState";
import { createCanvasCommentThread } from "../comments/commentUtils";
import { AppSidebar } from "../components/AppSidebar";
import {
  presentationSessionAtom,
  replacePresentationForDocument,
  startPresentation,
} from "../presentation/presentationState";
import {
  createDefaultPresentationConfig,
  syncPresentationConfig,
} from "../presentation/slideUtils";

import { exportReviewReport } from "./exportReviewReport";
import { REVIEW_UNASSIGNED_FRAME_ID } from "./frameReview";
import {
  resetReviewState,
  reviewFrame,
  reviewFrameIdAtom,
} from "./reviewState";

vi.mock("./exportReviewReport", () => ({
  exportReviewReport: vi.fn().mockResolvedValue(undefined),
}));

const frames = [
  {
    ...newFrameElement({ x: 0, y: 0, width: 100, height: 100, name: "Page A" }),
    id: "page-a",
  },
  {
    ...newFrameElement({
      x: 300,
      y: 0,
      width: 100,
      height: 100,
      name: "Page B",
    }),
    id: "page-b",
  },
];
const pin = (number: number, x: number, resolved = false) => ({
  ...createCanvasCommentThread({
    id: `thread-${number}`,
    replyId: `reply-${number}`,
    number,
    author: "Reviewer",
    content: `Review item ${number}`,
    sceneX: x,
    sceneY: 10,
    now: 1000,
  }),
  resolved,
});
const threads = [pin(1, 10), pin(2, 20, true), pin(3, 310), pin(4, -100)];

const openTab = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Library" }));
  fireEvent.mouseDown(await screen.findByRole("tab", { name }), { button: 0 });
  return within(await screen.findByRole("tabpanel", { name }));
};

const pageNames: Record<string, RegExp> = {
  "page-a": /^Page A/,
  "page-b": /^Page B/,
  [REVIEW_UNASSIGNED_FRAME_ID]: /^Unassigned/,
};
const selectPage = (panel: ReturnType<typeof within>, page: string) => {
  fireEvent.click(panel.getByRole("combobox", { name: "Page" }));
  fireEvent.click(
    within(panel.getByRole("listbox", { name: "Page" })).getByRole("option", {
      name: pageNames[page],
    }),
  );
};

const CaptureAPI = ({
  onReady,
}: {
  onReady: (api: ExcalidrawImperativeAPI) => void;
}) => {
  const api = useExcalidrawAPI();
  useEffect(() => {
    if (api) {
      onReady(api);
    }
  }, [api, onReady]);
  return null;
};

describe("page review through the sidebar", () => {
  let api: ExcalidrawImperativeAPI;

  beforeEach(async () => {
    resetReviewState();
    replaceCommentsForDocument(threads);
    replacePresentationForDocument(
      syncPresentationConfig(createDefaultPresentationConfig(), frames),
    );
    vi.mocked(exportReviewReport).mockClear();
    await render(
      <Excalidraw initialData={{ elements: frames }}>
        <CaptureAPI
          onReady={(value) => {
            api = value;
          }}
        />
        <AppSidebar />
      </Excalidraw>,
    );
  });

  it("combines the page selector with the existing keyboard-operated status tabs", async () => {
    const panel = await openTab("Canvas comments");
    selectPage(panel, "page-a");
    expect(panel.getAllByRole("article")).toHaveLength(2);
    const open = panel.getByRole("tab", { name: "Open (1)" });
    fireEvent.click(open);
    expect(panel.getAllByRole("article")).toHaveLength(1);
    expect(panel.getByText("Review item 1")).toBeInTheDocument();
    fireEvent.keyDown(open, { key: "ArrowRight" });
    expect(panel.getByRole("tab", { name: "Resolved (1)" })).toHaveFocus();
    expect(panel.getByText("Review item 2")).toBeInTheDocument();
    selectPage(panel, "page-b");
    expect(panel.getByRole("tab", { name: "Resolved (0)" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(panel.queryAllByRole("article")).toHaveLength(0);
  });

  it("operates the page selector from the keyboard without closing the sidebar", async () => {
    const panel = await openTab("Canvas comments");
    const selector = panel.getByRole("combobox", { name: "Page" });
    selector.focus();
    fireEvent.keyDown(selector, { key: "ArrowDown" });
    expect(selector).toHaveAttribute("aria-expanded", "true");
    const options = within(
      panel.getByRole("listbox", { name: "Page" }),
    ).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "All pages",
      "Page A (1 open)",
      "Page B (1 open)",
      "Unassigned (1 open)",
    ]);
    expect(selector).toHaveAttribute("aria-activedescendant", options[0].id);
    fireEvent.keyDown(selector, { key: "ArrowDown" });
    fireEvent.keyDown(selector, { key: "ArrowDown" });
    expect(selector).toHaveAttribute("aria-activedescendant", options[2].id);
    fireEvent.keyDown(selector, { key: "Enter" });
    expect(selector).toHaveAttribute("aria-expanded", "false");
    expect(selector).toHaveTextContent("Page B (1 open)");
    expect(panel.getAllByRole("article")).toHaveLength(1);

    fireEvent.keyDown(selector, { key: "u" });
    expect(selector).toHaveTextContent("Unassigned (1 open)");
    fireEvent.keyDown(selector, { key: "End" });
    fireEvent.keyDown(selector, { key: "Escape" });
    expect(selector).toHaveAttribute("aria-expanded", "false");
    expect(selector).toHaveTextContent("Unassigned (1 open)");
    expect(
      screen.getByRole("tabpanel", { name: "Canvas comments" }),
    ).toBeInTheDocument();
  });

  it("finds slides by speaker notes without changing presentation order", async () => {
    const panel = await openTab("Presentation slides");
    const notes = panel.getByLabelText("Speaker notes for Page B");
    fireEvent.change(notes, {
      target: { value: "Résumé of findings" },
    });
    const search = panel.getByRole("searchbox", { name: /Search slide/ });
    fireEvent.change(search, { target: { value: "ＲÉSUMÉ" } });
    expect(
      panel.queryByRole("button", { name: /Review Page A/ }),
    ).not.toBeInTheDocument();
    expect(
      panel.getByRole("button", { name: /Review Page B/ }),
    ).toBeInTheDocument();
    expect(
      panel.getByRole("button", { name: /Move Page B up/ }),
    ).toBeDisabled();
    fireEvent.change(search, { target: { value: "" } });
    expect(
      panel.getByRole("button", { name: /Review Page A/ }),
    ).toBeInTheDocument();
  });

  it("opens a slide's review with its page selected and keyboard focus on the selector", async () => {
    const panel = await openTab("Presentation slides");
    fireEvent.click(
      await panel.findByRole("button", {
        name: "Review Page A: 1 open comments",
      }),
    );
    const comments = within(
      await screen.findByRole("tabpanel", { name: "Canvas comments" }),
    );
    const selector = comments.getByRole("combobox", { name: "Page" });
    expect(selector).toHaveAttribute("data-value", "page-a");
    expect(selector).toHaveTextContent("Page A (1 open)");
    expect(selector).toHaveFocus();
    expect(comments.getAllByRole("article")).toHaveLength(2);
  });

  it("searches normalized comment numbers within a page and navigates the remaining matches", async () => {
    const panel = await openTab("Canvas comments");
    const search = panel.getByRole("searchbox", { name: /Search comments/ });
    fireEvent.change(search, { target: { value: "＃３" } });
    expect(panel.getAllByRole("article")).toHaveLength(1);
    fireEvent.click(
      panel.getByRole("button", { name: "Previous open comment" }),
    );
    expect(appJotaiStore.get(activeCommentIdAtom)).toBe("thread-3");
    selectPage(panel, "page-a");
    expect(panel.queryAllByRole("article")).toHaveLength(0);
    expect(panel.getByRole("button", { name: "Next Open" })).toBeDisabled();
  });

  it("exports the selected page with the chosen pending-only and text-only settings", async () => {
    const panel = await openTab("Canvas comments");
    selectPage(panel, "page-a");
    fireEvent.click(
      panel.getByRole("checkbox", { name: "Report only open comments" }),
    );
    fireEvent.click(
      panel.getByRole("checkbox", { name: "Include page previews in report" }),
    );
    fireEvent.click(
      panel.getByRole("button", { name: "Export selected page only" }),
    );
    await waitFor(() =>
      expect(exportReviewReport).toHaveBeenCalledWith(
        expect.anything(),
        threads,
        screen.getByRole("combobox", { name: "Page" }).ownerDocument,
        { scope: "page-a", openOnly: true, includePreviews: false },
      ),
    );
  });

  it("advances to the next unresolved thread after resolving the current one", async () => {
    const panel = await openTab("Canvas comments");
    fireEvent.click(panel.getByRole("button", { name: "Next Open" }));
    expect(appJotaiStore.get(activeCommentIdAtom)).toBe("thread-1");
    fireEvent.click(
      within(panel.getByRole("article", { name: "Comment #1" })).getByRole(
        "button",
        { name: "Resolve" },
      ),
    );
    fireEvent.click(panel.getByRole("button", { name: "Next Open" }));
    expect(appJotaiStore.get(activeCommentIdAtom)).toBe("thread-3");
    expect(
      panel.queryByRole("article", { name: "Comment #1" }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        panel.getByRole("button", {
          name: "Focus comment #3 on canvas",
        }),
      ).toHaveFocus(),
    );
  });

  it("asks in an editor dialog before deleting a comment", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const panel = await openTab("Canvas comments");
    const card = () => panel.queryByRole("article", { name: "Comment #1" });
    fireEvent.click(within(card()!).getByRole("button", { name: "Delete" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Delete comment #1?")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(card()).toBeInTheDocument();

    fireEvent.click(within(card()!).getByRole("button", { name: "Delete" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete",
      }),
    );
    await waitFor(() => expect(card()).not.toBeInTheDocument());
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("exits an active presentation before opening review for another page", async () => {
    act(() => {
      startPresentation(api, "page-a", false);
    });
    expect(appJotaiStore.get(presentationSessionAtom).active).toBe(true);
    expect(api.getAppState().viewModeEnabled).toBe(true);
    act(() => {
      reviewFrame(api, "page-b", document);
    });
    expect(appJotaiStore.get(presentationSessionAtom).active).toBe(false);
    expect(api.getAppState().viewModeEnabled).toBe(false);
    const panel = within(
      await screen.findByRole("tabpanel", { name: "Canvas comments" }),
    );
    expect(panel.getByRole("combobox", { name: "Page" })).toHaveAttribute(
      "data-value",
      "page-b",
    );
    expect(panel.getByText("Review item 3")).toBeInTheDocument();
  });

  it("moves a deleted page's review to Unassigned instead of leaving an empty stale filter", async () => {
    const panel = await openTab("Canvas comments");
    selectPage(panel, "page-a");
    API.setElements([{ ...frames[0], isDeleted: true }, frames[1]]);
    await waitFor(() =>
      expect(panel.getByRole("combobox", { name: "Page" })).toHaveAttribute(
        "data-value",
        REVIEW_UNASSIGNED_FRAME_ID,
      ),
    );
    expect(panel.getAllByRole("article")).toHaveLength(3);
    act(() => resetReviewState());
    expect(appJotaiStore.get(reviewFrameIdAtom)).toBeNull();
    expect(panel.getByRole("combobox", { name: "Page" })).toHaveTextContent(
      "All pages",
    );
  });

  it("exports all pages and threads even while a page and status filter are active", async () => {
    const panel = await openTab("Canvas comments");
    selectPage(panel, "page-a");
    fireEvent.click(panel.getByRole("tab", { name: "Open (1)" }));
    fireEvent.click(panel.getByRole("button", { name: "Export Report" }));
    await waitFor(() =>
      expect(exportReviewReport).toHaveBeenCalledWith(
        expect.anything(),
        threads,
        screen.getByRole("combobox", { name: "Page" }).ownerDocument,
        { scope: null, openOnly: false, includePreviews: true },
      ),
    );
    expect(
      panel.getByRole("button", { name: "Export JSON" }),
    ).toBeInTheDocument();
    expect(
      panel.getByRole("button", { name: "Import JSON" }),
    ).toBeInTheDocument();
  });
});
