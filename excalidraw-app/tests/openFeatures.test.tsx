import { beforeEach } from "vitest";

import { CommandPalette, Excalidraw } from "@excalidraw/excalidraw";
import { UI } from "@excalidraw/excalidraw/tests/helpers/ui";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@excalidraw/excalidraw/tests/test-utils";

import { CommentPinsOverlay } from "../comments/CommentPinsOverlay";
import { setCommentsScene } from "../comments/commentsState";
import { AppSidebar } from "../components/AppSidebar";
import { PresentationOverlay } from "../presentation/PresentationOverlay";
import { activatePresentationCanvas } from "../presentation/presentationState";

const openFeatureTab = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Library" }));
  fireEvent.mouseDown(await screen.findByRole("tab", { name }), { button: 0 });
  const panel = await screen.findByRole("tabpanel", { name });
  expect(panel).not.toHaveTextContent(/14 days of\s*free trial/i);
  return within(panel);
};

describe("Open-source sidebar features", () => {
  beforeEach(async ({ task }) => {
    const canvasId = `open-features-${task.id}`;
    await Promise.all([
      setCommentsScene(canvasId),
      activatePresentationCanvas(canvasId, []),
    ]);
    await render(
      <Excalidraw initialData={{ appState: { canvasId } }}>
        <AppSidebar />
        <CommentPinsOverlay />
        <PresentationOverlay />
        <CommandPalette />
      </Excalidraw>,
    );
  });

  it("creates a canvas frame and lists it in presentation order", async () => {
    const panel = await openFeatureTab("Presentation slides");
    fireEvent.click(await panel.findByRole("button", { name: "New Slide" }));

    const list = await panel.findByRole("list", { name: "Slide order" });
    expect(within(list).getByText("Slide 1")).toBeInTheDocument();
    expect(window.h.elements).toMatchObject([
      { type: "frame", name: "Slide 1" },
    ]);
  });

  it("switches slides from either screen and ends the presenter window", async () => {
    const panel = await openFeatureTab("Presentation slides");
    const add = await panel.findByRole("button", { name: "New Slide" });
    fireEvent.click(add);
    fireEvent.click(add);
    const popup = document.body.appendChild(document.createElement("iframe"));
    const open = vi.spyOn(window, "open").mockReturnValue(popup.contentWindow);
    try {
      fireEvent.click(
        panel.getByRole("button", { name: "Start Presentation" }),
      );
      const launch = await screen.findByRole("button", {
        name: "Presenter view",
      });
      fireEvent.click(launch);
      const speaker = within(popup.contentDocument!.body);
      expect(
        await speaker.findByRole("heading", { name: "Slide 1" }),
      ).toBeVisible();
      fireEvent.keyDown(popup.contentDocument!, { key: "ArrowRight" });
      expect(
        await speaker.findByRole("heading", { name: "Slide 2" }),
      ).toBeVisible();
      fireEvent.keyDown(launch, { key: "Home" });
      expect(
        await speaker.findByRole("heading", { name: "Slide 1" }),
      ).toBeVisible();
      fireEvent.keyDown(launch, { key: "Escape" });
      expect(
        await speaker.findByRole("heading", { name: "Presentation ended" }),
      ).toBeVisible();
    } finally {
      open.mockRestore();
      popup.remove();
    }
  });

  it("exports speaker notes only when requested", async () => {
    const panel = await openFeatureTab("Presentation slides");
    fireEvent.click(await panel.findByRole("button", { name: "New Slide" }));
    fireEvent.click(await panel.findByText("Speaker Notes"));
    const notes = "Speaker-only details";
    fireEvent.change(
      panel.getByRole("textbox", { name: /Speaker notes for/ }),
      {
        target: { value: notes },
      },
    );
    const include = panel.getByRole("checkbox", {
      name: "Include speaker notes in handout",
    });
    expect(include).not.toBeChecked();

    const popup = document.body.appendChild(document.createElement("iframe"));
    const open = vi.spyOn(window, "open").mockReturnValue(popup.contentWindow);
    try {
      const button = panel.getByRole("button", { name: "Export Handout" });
      for (const speaker of [false, true]) {
        if (speaker) {
          fireEvent.click(include);
        }
        fireEvent.click(button);
        await waitFor(() =>
          expect(
            popup.contentDocument?.querySelector("section img"),
          ).toBeTruthy(),
        );
        expect(popup.contentDocument?.body.textContent?.includes(notes)).toBe(
          speaker,
        );
        popup.contentDocument?.body.replaceChildren();
      }
    } finally {
      open.mockRestore();
      popup.remove();
    }
  });

  it("posts and resolves a comment on the selected element", async () => {
    UI.createElement("rectangle");
    const panel = await openFeatureTab("Canvas comments");
    fireEvent.click(panel.getByRole("button", { name: "Comment Selected" }));
    fireEvent.change(
      panel.getByRole("textbox", { name: "Comment on selected element" }),
      { target: { value: "Align this rectangle with the heading" } },
    );
    fireEvent.click(panel.getByRole("button", { name: "Post" }));

    const thread = within(
      await panel.findByRole("article", { name: "Comment #1" }),
    );
    expect(
      thread.getByText("Align this rectangle with the heading"),
    ).toBeInTheDocument();
    expect(thread.getByText("Bound to rectangle")).toBeInTheDocument();
    fireEvent.click(thread.getByRole("button", { name: "Resolve" }));
    expect(thread.getByText("Resolved")).toBeInTheDocument();
    expect(
      panel.getByRole("tab", { name: "Resolved (1)" }),
    ).toBeInTheDocument();
  });

  it("dismisses the command palette before cancelling pin placement", async () => {
    const panel = await openFeatureTab("Canvas comments");
    fireEvent.click(panel.getByRole("button", { name: "Pin on Canvas" }));
    const placement = await screen.findByRole("button", {
      name: "Place comment pin on canvas",
    });
    fireEvent.keyDown(placement, { key: "p", ctrlKey: true, shiftKey: true });
    const palette = await screen.findByRole("dialog");
    fireEvent.keyDown(within(palette).getByRole("textbox"), { key: "Escape" });
    expect(palette).not.toBeInTheDocument();
    expect(placement).toBeInTheDocument();
    fireEvent.keyDown(placement, { key: "Escape" });
    expect(placement).not.toBeInTheDocument();
  });
});
