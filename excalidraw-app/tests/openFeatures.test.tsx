import { CommandPalette, Excalidraw } from "@excalidraw/excalidraw";
import { UI } from "@excalidraw/excalidraw/tests/helpers/ui";
import {
  fireEvent,
  render,
  screen,
  within,
} from "@excalidraw/excalidraw/tests/test-utils";

import { CommentPinsOverlay } from "../comments/CommentPinsOverlay";
import { AppSidebar } from "../components/AppSidebar";

const openFeatureTab = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Library" }));
  fireEvent.mouseDown(await screen.findByRole("tab", { name }), { button: 0 });
  const panel = await screen.findByRole("tabpanel", { name });
  expect(panel).not.toHaveTextContent(/14 days of\s*free trial/i);
  return within(panel);
};

describe("Open-source sidebar features", () => {
  beforeEach(async () => {
    await render(
      <Excalidraw>
        <AppSidebar />
        <CommentPinsOverlay />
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
