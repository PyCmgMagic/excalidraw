import { newFrameElement } from "@excalidraw/element";
import { defaultLang, setLanguage } from "@excalidraw/excalidraw/i18n";

import { createCanvasCommentThread } from "../comments/commentUtils";

import { REVIEW_UNASSIGNED_FRAME_ID } from "./frameReview";
import { buildReviewReportHtml, escapeReviewHtml } from "./reviewReport";

const frame = {
  ...newFrameElement({
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    name: "First page",
  }),
  id: "first",
};
const comment = (id: string, x: number) =>
  createCanvasCommentThread({
    id,
    replyId: `${id}-reply`,
    number: x === 10 ? 1 : 2,
    author: "Alice",
    content: "Align this label",
    sceneX: x,
    sceneY: 10,
    now: 1000,
  });

describe("standalone review report", () => {
  it("includes all pages, ordered replies and resolved state, plus unassigned comments", () => {
    const thread = {
      ...comment("in-frame", 10),
      resolved: true,
      replies: [
        ...comment("in-frame", 10).replies,
        { id: "reply-2", author: "Bob", content: "Done", createdAt: 2000 },
      ],
    };
    const html = buildReviewReportHtml({
      elements: [frame, { ...frame, id: "empty", x: 200, name: "Empty page" }],
      threads: [comment("outside", -20), thread],
      frameSvgs: new Map([
        [frame.id, '<svg xmlns="http://www.w3.org/2000/svg" />'],
      ]),
      generatedAt: 3000,
    });
    const doc = new DOMParser().parseFromString(html, "text/html");
    const sections = [...doc.querySelectorAll("section")];
    expect(
      sections.map((section) => section.querySelector("h2")?.textContent),
    ).toEqual(["First page", "Empty page", "Unassigned"]);
    expect(sections[0].textContent).toContain("0 open · 1 resolved");
    expect(sections[0].textContent).toContain("Resolved");
    expect(sections[0].textContent).toContain("Bob");
    expect(sections[0].textContent).toContain("Done");
    expect(sections[1].textContent).toContain("No comments.");
    expect(sections[2].textContent).toContain("Outside all frames");
    expect(doc.querySelectorAll("article")).toHaveLength(2);
    expect(doc.querySelector("img")?.getAttribute("src")).toMatch(
      /^data:image\/svg\+xml;charset=utf-8,/,
    );
  });

  it("links to pages in presentation order and preserves that link in a scoped export", () => {
    const later = { ...frame, id: "later", x: 200, name: "Later" };
    const options = {
      elements: [frame, later],
      threads: [comment("first-comment", 10), comment("second-comment", 205)],
      frameSvgs: new Map(),
      frameOrder: [later.id, frame.id, "missing-frame"],
    };
    const full = new DOMParser().parseFromString(
      buildReviewReportHtml(options),
      "text/html",
    );
    expect(
      [...full.querySelectorAll("nav a")].map((link) => link.textContent),
    ).toEqual(["Later", "First page", "Unassigned"]);
    full.querySelectorAll("nav a").forEach((link) => {
      const anchor = link.getAttribute("href")!.slice(1);
      expect(full.getElementById(anchor)).not.toBeNull();
    });
    const html = buildReviewReportHtml({ ...options, scope: frame.id });
    const scoped = new DOMParser().parseFromString(html, "text/html");
    expect(scoped.querySelector("section")?.id).toBe("page-2");
    expect(scoped.querySelectorAll("nav a")).toHaveLength(1);
    expect(scoped.querySelectorAll("article")).toHaveLength(1);
    expect(scoped.querySelector("article")?.getAttribute("aria-label")).toBe(
      "Comment #1",
    );
  });

  it("can export only unassigned comments without leaking unrelated canvas previews", () => {
    const html = buildReviewReportHtml({
      elements: [frame],
      threads: [
        comment("first-comment", 10),
        comment("unassigned-comment", -10),
      ],
      frameSvgs: new Map([[frame.id, "<svg/>"]]),
      scope: REVIEW_UNASSIGNED_FRAME_ID,
    });
    const scoped = new DOMParser().parseFromString(html, "text/html");
    expect(scoped.querySelector("section")?.id).toBe("unassigned");
    expect(scoped.querySelectorAll("article")).toHaveLength(1);
    expect(scoped.querySelector("img")).toBeNull();
  });

  it("renders hostile titles, authors, replies and SVG as inert text or images", () => {
    const attack = '<img src=x onerror="alert(1)"><script>alert(2)</script>&';
    const thread = comment("hostile", 10);
    thread.replies[0] = {
      ...thread.replies[0],
      author: attack,
      content: attack,
    };
    const html = buildReviewReportHtml({
      elements: [{ ...frame, name: attack }],
      threads: [thread],
      frameSvgs: new Map([[frame.id, `<svg><script>alert(3)</script></svg>`]]),
      title: attack,
      generatedAt: 1000,
    });
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.title).toBe(attack);
    expect(doc.querySelector("section h2")?.textContent).toBe(attack);
    expect(doc.querySelector("strong")?.textContent).toBe(attack);
    expect(doc.querySelector(".replies p")?.textContent).toBe(attack);
    expect(doc.querySelectorAll("script, [onerror], [onclick]")).toHaveLength(
      0,
    );
    expect(doc.querySelectorAll("img")).toHaveLength(1);
    expect(doc.querySelector("img")?.getAttribute("src")).toContain(
      "%3Cscript%3E",
    );
    expect(
      doc
        .querySelector('meta[http-equiv="Content-Security-Policy"]')
        ?.getAttribute("content"),
    ).toContain("default-src 'none'");
  });

  it("keeps orphaned element threads in Unassigned rather than their old frame", () => {
    const thread = {
      ...comment("orphan", 10),
      anchorType: "element" as const,
      elementId: "removed",
    };
    const doc = new DOMParser().parseFromString(
      buildReviewReportHtml({
        elements: [frame],
        threads: [thread],
        frameSvgs: new Map(),
      }),
      "text/html",
    );
    expect(doc.querySelector("section")?.textContent).toContain("No comments.");
    expect(doc.querySelector("section:last-child")?.textContent).toContain(
      "Element removed",
    );
    expect(doc.querySelectorAll("article")).toHaveLength(1);
  });

  it("escapes both quote styles and markup characters", () => {
    expect(escapeReviewHtml("&<>\"'")).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("exports report labels and unassigned reasons in the active language", async () => {
    try {
      await setLanguage({ code: "zh-CN", label: "简体中文" });
      const doc = new DOMParser().parseFromString(
        buildReviewReportHtml({
          elements: [frame],
          threads: [comment("outside", -20)],
          frameSvgs: new Map(),
        }),
        "text/html",
      );
      expect(doc.documentElement.lang).toBe("zh-CN");
      expect(doc.title).toBe("画布审阅");
      expect(doc.querySelector("section:last-child h2")?.textContent).toBe(
        "未归页",
      );
      expect(doc.body.textContent).toContain("1 条待处理 · 0 条已解决");
      expect(doc.body.textContent).toContain("批注位于所有画框之外");
    } finally {
      await setLanguage(defaultLang);
    }
  });
});
