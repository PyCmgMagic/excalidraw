import { newFrameElement } from "@excalidraw/element";
import { Excalidraw, useExcalidrawAPI } from "@excalidraw/excalidraw";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@excalidraw/excalidraw/tests/test-utils";
import { useEffect } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { appJotaiStore } from "../app-jotai";

import { PresentationOverlay } from "./PresentationOverlay";
import {
  exitPresentation,
  presentationSessionAtom,
  replacePresentationForDocument,
  startPresentation,
} from "./presentationState";
import {
  createDefaultPresentationConfig,
  syncPresentationConfig,
} from "./slideUtils";

const frames = ["One", "Two", "Three"].map((name, index) => ({
  ...newFrameElement({
    x: index * 300,
    y: 0,
    width: 100,
    height: 100,
    name,
  }),
  id: `frame-${index}`,
}));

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

describe("presentation overview", () => {
  let api: ExcalidrawImperativeAPI;

  beforeEach(async () => {
    replacePresentationForDocument(
      syncPresentationConfig(createDefaultPresentationConfig(), frames),
    );
    await render(
      <Excalidraw initialData={{ elements: frames }}>
        <CaptureAPI
          onReady={(value) => {
            api = value;
          }}
        />
        <PresentationOverlay />
      </Excalidraw>,
    );
    act(() => {
      startPresentation(api, "frame-0", false);
    });
  });

  afterEach(() => {
    act(() => exitPresentation(api, document));
  });

  it("opens as a modal layer, keeps arrow keys inside the grid and restores focus", async () => {
    const trigger = await screen.findByRole("button", {
      name: "Slide overview",
    });
    // Closed, the layer stays mounted for its exit animation but is inert.
    expect(
      screen.getByRole("dialog", { name: "Slide overview" }).closest("[inert]"),
    ).not.toBeNull();

    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", {
      name: "Slide overview",
    });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.closest("[inert]")).toBeNull();
    expect(trigger.closest("[inert]")).not.toBeNull();
    const slides = within(dialog).getAllByRole("button", { name: /^\d/ });
    expect(slides[0]).toHaveFocus();

    fireEvent.keyDown(slides[0], { key: "ArrowRight" });
    expect(slides[1]).toHaveFocus();
    expect(appJotaiStore.get(presentationSessionAtom).currentFrameId).toBe(
      "frame-0",
    );
    fireEvent.keyDown(slides[1], { key: "End" });
    expect(slides[2]).toHaveFocus();

    fireEvent.keyDown(slides[2], { key: "Escape" });
    expect(appJotaiStore.get(presentationSessionAtom).showOverview).toBe(false);
    expect(appJotaiStore.get(presentationSessionAtom).active).toBe(true);
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("jumps to the chosen slide and closes", async () => {
    fireEvent.click(
      await screen.findByRole("button", { name: "Slide overview" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Slide overview",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^3/ }));
    const session = appJotaiStore.get(presentationSessionAtom);
    expect(session.showOverview).toBe(false);
    expect(session.currentFrameId).toBe("frame-2");
  });
});
