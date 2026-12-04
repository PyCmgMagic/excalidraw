import { SVG_NS } from "@excalidraw/common";
import { newElement, newFrameElement } from "@excalidraw/element";

import {
  createCanvasCommentThread,
  createElementCommentThread,
} from "../comments/commentUtils";

import { appendReviewPins, collectReviewPins } from "./reviewPins";

const comment = (number: number) => ({
  id: String(number),
  number,
  replyId: `reply-${number}`,
  author: "Reviewer",
  content: "Review",
  now: 1,
});

it("projects both anchor types into a padded SVG using the current element position", () => {
  const frame = newFrameElement({ x: 1080, y: -100, width: 960, height: 540 });
  const target = newElement({
    type: "rectangle",
    x: 1200,
    y: 30,
    width: 50,
    height: 20,
    frameId: frame.id,
  });
  const bound = createElementCommentThread({ ...comment(1), element: target });
  const pins = collectReviewPins(
    [
      { ...bound, resolved: true, anchorOffset: { rx: 0.5, ry: 1 } },
      createCanvasCommentThread({ ...comment(2), sceneX: 1490, sceneY: 228 }),
      createCanvasCommentThread({ ...comment(3), sceneX: 0, sceneY: 0 }),
    ],
    [frame, { ...target, x: 1300 }],
  );
  // The exporter centers the frame in its viewBox. Here it has a nonzero
  // origin, 10 units of horizontal padding and 20 of vertical padding.
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "5 7 980 580");
  appendReviewPins(svg, frame, pins.get(frame.id)!);
  expect(
    [...svg.querySelectorAll("text")].map((label) => label.textContent),
  ).toEqual(["#1", "#2"]);
  expect(
    [...svg.querySelectorAll("circle")].map((dot) => [
      dot.getAttribute("cx"),
      dot.getAttribute("cy"),
    ]),
  ).toEqual([
    ["260", "177"],
    ["425", "355"],
  ]);
});

it("separates labels sharing a corner pin without shifting the anchor", () => {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  const frame = newFrameElement({ x: -80, y: 20, width: 100, height: 100 });
  appendReviewPins(
    svg,
    frame,
    [1, 2].map((number) => ({ number, x: -80, y: 20 })),
  );
  const bounds = [...svg.querySelectorAll("rect")].map((rect) => ({
    x: Number(rect.getAttribute("x")),
    y: Number(rect.getAttribute("y")),
    width: Number(rect.getAttribute("width")),
    height: Number(rect.getAttribute("height")),
  }));
  expect(bounds).toHaveLength(2);
  expect(bounds[1].y).toBeGreaterThanOrEqual(bounds[0].y + bounds[0].height);
  for (const b of bounds) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThan(100);
  }
  expect(
    [...svg.querySelectorAll("circle")].map((dot) => [
      dot.getAttribute("cx"),
      dot.getAttribute("cy"),
    ]),
  ).toEqual([
    ["0", "0"],
    ["0", "0"],
  ]);
});
