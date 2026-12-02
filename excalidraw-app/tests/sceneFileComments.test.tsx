import { clear, createStore } from "idb-keyval";

import { Excalidraw } from "@excalidraw/excalidraw";
import {
  actionLoadScene,
  actionSaveFileToDisk,
} from "@excalidraw/excalidraw/actions/actionExport";
import { loadFromBlob } from "@excalidraw/excalidraw/data/blob";
import * as filesystem from "@excalidraw/excalidraw/data/filesystem";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { UI } from "@excalidraw/excalidraw/tests/helpers/ui";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";

import { appJotaiStore } from "../app-jotai";
import {
  commentSceneFileData,
  commentThreadsAtom,
  createCommentFromDraft,
  includeCommentsInFileAtom,
  replyToComment,
  setCommentsScene,
} from "../comments/commentsState";

const mountEditor = (canvasId: string) =>
  render(
    <Excalidraw
      initialData={{ appState: { canvasId } }}
      sceneFileData={commentSceneFileData}
      onChange={(elements, state) => {
        if (state.canvasId) {
          void setCommentsScene(state.canvasId, undefined, false, elements);
        }
      }}
    />,
  );

it("opens a saved review in an empty browser and merges repeated imports", async () => {
  const canvasId = "saved-canvas";
  const saved: File[] = [];
  const save = vi
    .spyOn(filesystem, "fileSave")
    .mockImplementation(async (blob) => {
      saved.push(
        new File([await blob], "review.excalidraw", {
          type: "application/json",
        }),
      );
      return null;
    });
  const open = vi.spyOn(filesystem, "fileOpen");
  const onOpen = vi.spyOn(commentSceneFileData, "onOpen");
  const threads = () => appJotaiStore.get(commentThreadsAtom);
  try {
    const editor = await mountEditor(canvasId);
    await setCommentsScene(canvasId);
    const rectangle = UI.createElement("rectangle");
    const note = createCommentFromDraft(
      { anchorType: "canvas", sceneX: 18, sceneY: 21 },
      "Review the layout",
    )!;
    API.executeAction(actionSaveFileToDisk);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(
      (await loadFromBlob(saved[0], null, null)).customData,
    ).toBeUndefined();

    appJotaiStore.set(includeCommentsInFileAtom, true);
    API.executeAction(actionSaveFileToDisk);
    await waitFor(() => expect(saved).toHaveLength(2));
    editor.unmount();

    await setCommentsScene("fresh-empty-canvas");
    await clear(createStore("excalidraw-comments-db", "comments-store"));
    await mountEditor("fresh-empty-canvas");
    expect(window.h.elements).toHaveLength(0);
    expect(threads()).toHaveLength(0);
    open.mockResolvedValue(saved[1]);
    API.executeAction(actionLoadScene);
    await waitFor(() => {
      expect(window.h.state.canvasId).toBe(canvasId);
      expect(window.h.elements[0].id).toBe(rectangle.id);
      expect(threads()).toEqual([note]);
    });
    expect(appJotaiStore.get(includeCommentsInFileAtom)).toBe(false);

    act(() => replyToComment(note.id, "Updated in this browser"));
    API.executeAction(actionLoadScene);
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(2));
    await setCommentsScene(canvasId);
    expect(threads()).toHaveLength(1);
    expect(threads()[0].replies.map(({ content }) => content)).toEqual([
      "Review the layout",
      "Updated in this browser",
    ]);
  } finally {
    save.mockRestore();
    open.mockRestore();
    onOpen.mockRestore();
  }
});
