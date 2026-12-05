const fs = require("node:fs");
const path = require("node:path");

// A prepared, editable teaching example, imported through Open project.
const root = path.resolve(__dirname, "../..");
const now = Date.now();
let seed = 200;
const elements = [];
const base = (id, type, x, y, width, height, frameId = null) => ({
  id,
  type,
  x,
  y,
  width,
  height,
  frameId,
  angle: 0,
  strokeColor: "#334155",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  seed: seed++,
  version: 1,
  versionNonce: seed++,
  updated: now,
  isDeleted: false,
  locked: false,
  boundElements: null,
  link: null,
  roundness: null,
});
function text(id, content, x, y, size, frameId, color = "#1e293b") {
  const lines = content.split("\n");
  const width = Math.max(
    ...lines.map((line) =>
      [...line].reduce(
        (n, c) => n + (c.charCodeAt(0) > 255 ? size : size * 0.55),
        0,
      ),
    ),
  );
  elements.push({
    ...base(id, "text", x, y, width, lines.length * size * 1.25, frameId),
    text: content,
    originalText: content,
    fontSize: size,
    fontFamily: 2,
    lineHeight: 1.25,
    textAlign: "left",
    verticalAlign: "top",
    containerId: null,
    autoResize: true,
    strokeColor: color,
  });
}
function rect(id, x, y, w, h, frameId, fill, stroke = "#cbd5e1") {
  elements.push({
    ...base(id, "rectangle", x, y, w, h, frameId),
    backgroundColor: fill,
    strokeColor: stroke,
    roundness: { type: 3 },
  });
}
function arrow(id, x, y, w, frameId) {
  elements.push({
    ...base(id, "arrow", x, y, w, 0, frameId),
    points: [
      [0, 0],
      [w, 0],
    ],
    startBinding: null,
    endBinding: null,
    startArrowhead: null,
    endArrowhead: "arrow",
    elbowed: false,
  });
}
const frameA = "architecture",
  frameB = "review-plan";
elements.push({
  ...base(frameA, "frame", 0, 0, 1200, 675),
  name: "01 系统架构",
});
rect("paper-a", 1, 1, 1198, 673, frameA, "#ffffff", "#ffffff");
text(
  "eyebrow-a",
  "COURSE PROJECT  /  SYSTEM REVIEW",
  62,
  46,
  16,
  frameA,
  "#64748b",
);
text("title-a", "校园设备借用系统", 62, 92, 42, frameA);
text(
  "subtitle-a",
  "一次申请，串起审批、借用与归还",
  64,
  154,
  22,
  frameA,
  "#64748b",
);
for (const [i, name, desc, fill] of [
  [0, "学生端", "选择设备 · 提交申请", "#eff6ff"],
  [1, "借用服务", "权限校验 · 审批流转", "#eef2ff"],
  [2, "设备档案", "库存状态 · 归还记录", "#f5f3ff"],
]) {
  const x = 64 + i * 380;
  rect(`node-${i}`, x, 260, 310, 160, frameA, fill);
  text(`node-title-${i}`, name, x + 32, 292, 30, frameA);
  text(`node-desc-${i}`, desc, x + 32, 350, 20, frameA, "#64748b");
  if (i < 2) arrow(`flow-${i}`, x + 320, 340, 50, frameA);
}
rect("callout-a", 64, 492, 1072, 102, frameA, "#f8fafc", "#e2e8f0");
text("callout-title-a", "审阅重点", 88, 510, 21, frameA, "#4f46e5");
text(
  "callout-body-a",
  "先确认审批边界，再核对异常归还与库存一致性。",
  88,
  548,
  22,
  frameA,
);

elements.push({
  ...base(frameB, "frame", 1320, 0, 1200, 675),
  name: "02 交付与验证",
});
rect("paper-b", 1321, 1, 1198, 673, frameB, "#ffffff", "#ffffff");
text("eyebrow-b", "DELIVERY  /  VERIFICATION", 1382, 46, 16, frameB, "#64748b");
text("title-b", "把反馈留在项目里", 1382, 92, 42, frameB);
text(
  "subtitle-b",
  "从演示到审阅，交接时保留上下文",
  1384,
  154,
  22,
  frameB,
  "#64748b",
);
for (const [i, title, desc] of [
  [0, "按页定位反馈", "批注与画框对应，逐条回复处理"],
  [1, "保存完整项目", "图形、图片、备注、批注一起带走"],
  [2, "导出审阅报告", "页面预览与讨论记录可独立查看"],
]) {
  rect(`step-${i}`, 1384, 244 + i * 112, 580, 88, frameB, "#f8fafc", "#e2e8f0");
  text(
    `step-number-${i}`,
    `0${i + 1}`,
    1406,
    264 + i * 112,
    26,
    frameB,
    "#6366f1",
  );
  text(`step-title-${i}`, title, 1464, 256 + i * 112, 23, frameB);
  text(`step-desc-${i}`, desc, 1464, 291 + i * 112, 17, frameB, "#64748b");
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="350" viewBox="0 0 420 350"><rect width="420" height="350" rx="24" fill="#eef2ff"/><text x="30" y="48" font-family="Arial" font-size="18" fill="#4338ca">REVIEW CHECKLIST</text><text x="30" y="90" font-family="Arial" font-size="34" fill="#1e293b">3 / 3</text><text x="30" y="120" font-family="Arial" font-size="15" fill="#64748b">SCENE · NOTES · COMMENTS</text><rect x="32" y="168" width="356" height="28" rx="8" fill="#c7d2fe"/><rect x="32" y="168" width="320" height="28" rx="8" fill="#6366f1"/><rect x="32" y="220" width="356" height="28" rx="8" fill="#c7d2fe"/><rect x="32" y="220" width="260" height="28" rx="8" fill="#818cf8"/><rect x="32" y="272" width="356" height="28" rx="8" fill="#c7d2fe"/><rect x="32" y="272" width="290" height="28" rx="8" fill="#a5b4fc"/></svg>`;
const imageId = "review-checklist-image";
elements.push({
  ...base("review-image", "image", 2010, 244, 420, 350, frameB),
  fileId: imageId,
  status: "saved",
  scale: [1, 1],
  crop: null,
});
function thread(id, number, elementId, x, y, content) {
  return {
    id,
    number,
    anchorType: "element",
    elementId,
    anchorOffset: { rx: 0.5, ry: 0.5 },
    sceneX: x,
    sceneY: y,
    resolved: false,
    createdAt: now,
    updatedAt: now,
    replies: [
      { id: `${id}-reply`, author: "示例审阅者", content, createdAt: now },
    ],
  };
}
const bundle = {
  type: "excalidraw-project",
  version: 1,
  documentId: "course-review-demo-2026",
  name: "校园设备借用系统 · 课程评审",
  exportedAt: now,
  scene: {
    elements,
    appState: {
      viewBackgroundColor: "#f8fafc",
      gridSize: 20,
      gridStep: 5,
      gridModeEnabled: false,
    },
    files: {
      [imageId]: {
        id: imageId,
        mimeType: "image/svg+xml",
        dataURL: `data:image/svg+xml;base64,${Buffer.from(svg).toString(
          "base64",
        )}`,
        created: now,
      },
    },
  },
  presentation: {
    version: 1,
    aspectRatio: "16:9",
    slideOrder: [frameA, frameB],
    slidesById: {
      [frameA]: {
        frameId: frameA,
        hidden: false,
        notes: "从学生申请出发，说明审批与设备状态之间的关系。",
      },
      [frameB]: {
        frameId: frameB,
        hidden: false,
        notes: "演示项目包交接，确认图片、备注和反馈一起恢复。",
      },
    },
    updatedAt: now,
  },
  comments: [
    thread(
      "review-approval",
      1,
      "node-1",
      599,
      340,
      "补充说明：审批失败后，设备库存是否保持不变？",
    ),
    thread(
      "review-delivery",
      2,
      "step-1",
      1674,
      400,
      "交付前请在独立浏览器中验证图片、备注和批注。",
    ),
  ],
};
const target = path.join(
  root,
  "docs/demo/course-review.excalidraw-project.json",
);
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(bundle, null, 2) + "\n");
console.log(target);
