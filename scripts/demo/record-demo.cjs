const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../..");
const output = path.join(root, "output/playwright/2026-12-05-demo");
const url = process.argv[2] || "http://127.0.0.1:3001";
const fast = process.env.DEMO_FAST === "1";
const fixture = path.join(
  root,
  "docs/demo/course-review.excalidraw-project.json",
);
const segments = [],
  timeline = [],
  evidence = { source: "4dabcba4", actions: [], errors: [] };
let cumulative = 0;
const hold = (page, ms) => page.waitForTimeout(fast ? Math.min(ms, 150) : ms);

async function pointer(page) {
  // Recording aid only: follow actual pointer events without touching app state.
  await page.evaluate(() => {
    const marker = document.createElement("div");
    marker.id = "demo-pointer";
    marker.style.cssText =
      "position:fixed;left:-80px;top:-80px;width:24px;height:30px;pointer-events:none;z-index:2147483647;filter:drop-shadow(0 1px 2px #0006)";
    marker.innerHTML =
      '<svg viewBox="0 0 24 30" width="24" height="30"><path d="M3 2L3 24L9 18L13 28L17 26L13 17L22 17Z" fill="#5348d8" stroke="white" stroke-width="1.8"/></svg>';
    document.body.append(marker);
    document.addEventListener(
      "pointermove",
      (event) => {
        marker.style.left = `${event.clientX}px`;
        marker.style.top = `${event.clientY}px`;
      },
      true,
    );
    document.addEventListener(
      "pointerdown",
      () => {
        marker.style.filter = "drop-shadow(0 0 7px #6366f1)";
      },
      true,
    );
    document.addEventListener(
      "pointerup",
      () => {
        marker.style.filter = "drop-shadow(0 1px 2px #0006)";
      },
      true,
    );
  });
}
async function click(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: 15,
  });
  await hold(page, 220);
  await locator.click();
  await hold(page, 800);
}
async function download(page, button, filename) {
  const pending = page.waitForEvent("download");
  await click(page, button);
  const result = await pending;
  const target = path.join(output, filename);
  await result.saveAs(target);
  return target;
}
async function openProjects(page) {
  if (
    !(await page.getByRole("tab", { name: "项目", exact: true }).isVisible())
  ) {
    await click(
      page,
      page.getByRole("button", { name: "素材库", exact: true }),
    );
  }
  await click(page, page.getByRole("tab", { name: "项目", exact: true }));
}
async function openFile(page, file) {
  const pending = page.waitForEvent("filechooser");
  await click(
    page,
    page.getByRole("button", { name: "打开项目", exact: true }),
  );
  await (await pending).setFiles(file);
  await page
    .getByLabel("项目名称", { exact: true })
    .filter({ visible: true })
    .waitFor();
  await page.getByRole("status").filter({ hasText: "已保存到本地" }).waitFor();
  await page.waitForTimeout(1200);
}
async function segment(browser, name, work) {
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1000 },
    locale: "zh-CN",
    acceptDownloads: true,
    ...(fast
      ? {}
      : {
          recordVideo: {
            dir: path.join(output, "raw"),
            size: { width: 1920, height: 1000 },
          },
        }),
  });
  const started = Date.now(),
    page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => evidence.errors.push(error.message));
  await page.goto(url);
  await page.getByRole("button", { name: "素材库", exact: true }).waitFor();
  await page.waitForTimeout(1800);
  await pointer(page);
  const clipStart = (Date.now() - started) / 1000;
  const cues = [];
  function say(text) {
    cues.push({ start: (Date.now() - started) / 1000, text });
    console.log(`[${name}] ${text}`);
  }
  try {
    await work(page, say);
  } catch (error) {
    await page.screenshot({ path: path.join(output, `${name}-failure.png`) });
    await fs.writeFile(
      path.join(output, `${name}-failure.txt`),
      await page.locator("body").ariaSnapshot(),
    );
    throw error;
  }
  const clipEnd = (Date.now() - started) / 1000;
  await page.screenshot({ path: path.join(output, `${name}-final.png`) });
  if (!fast) {
    const video = page.video();
    await context.close();
    const videoPath = path.join(output, "raw", `${name}.webm`);
    await video.saveAs(videoPath);
    segments.push({ input: videoPath, clipStart, clipEnd });
  } else await context.close();
  for (let i = 0; i < cues.length; i++)
    timeline.push({
      start: cumulative + cues[i].start - clipStart,
      end: cumulative + (cues[i + 1]?.start ?? clipEnd) - clipStart,
      text: cues[i].text,
    });
  cumulative += clipEnd - clipStart;
}

(async () => {
  await fs.mkdir(path.join(output, "raw"), { recursive: true });
  const browser = await chromium.launch();
  let savedFile, reportFile;
  try {
    await segment(browser, "01-create-present-review", async (page, say) => {
      say("赛道二 · Excalidraw 开源改进｜本地项目、演示与审阅");
      await hold(page, 4500);
      say("打开准备好的示例项目：两页画框、配图、讲稿与审阅意见");
      await openProjects(page);
      await openFile(page, fixture);
      await hold(page, 3500);
      await click(
        page,
        page.getByRole("tab", { name: "幻灯片演示", exact: true }),
      );
      await click(
        page,
        page.getByRole("button", {
          name: "在画布上定位「01 系统架构」",
          exact: true,
        }),
      );
      say("画框自动成为幻灯片；讲稿与页序都保存在项目里");
      const firstSlide = page.getByRole("listitem").filter({
        has: page.getByRole("button", {
          name: "在画布上定位「01 系统架构」",
          exact: true,
        }),
      });
      await click(page, firstSlide.locator("summary"));
      await page
        .getByLabel("「01 系统架构」的演讲者备注", { exact: true })
        .fill("先介绍学生申请与审批流程，再说明审批失败不会扣减库存。");
      await hold(page, 4000);
      await click(page, firstSlide.locator("summary"));
      say("按标题或讲稿搜索，快速找到要讲解的页面");
      await page
        .getByRole("searchbox", { name: "搜索幻灯片标题与讲稿" })
        .fill("交付");
      await hold(page, 3500);
      await page
        .getByRole("searchbox", { name: "搜索幻灯片标题与讲稿" })
        .fill("");
      await hold(page, 1000);
      say("开始放映：方向键翻页，G 打开总览，N 查看讲稿");
      await click(
        page,
        page.getByRole("button", { name: "开始放映", exact: true }),
      );
      await hold(page, 5500);
      await page.keyboard.press("ArrowRight");
      await hold(page, 5500);
      await page.keyboard.press("g");
      await hold(page, 4000);
      await page.keyboard.press("g");
      await page.keyboard.press("n");
      await hold(page, 4000);
      await page.keyboard.press("n");
      await page.keyboard.press("Escape");
      await hold(page, 2000);
      say("从演示页进入审阅，自动筛选这一页的批注");
      await click(
        page,
        page.getByRole("button", {
          name: "审阅「01 系统架构」：1 条待处理批注",
          exact: true,
        }),
      );
      await page
        .getByRole("textbox", { name: "审阅者", exact: true })
        .fill("演示作者");
      await click(
        page,
        page.getByRole("button", { name: "在画布上定位批注 #1", exact: true }),
      );
      await hold(page, 3500);
      say("回复并标记已解决；讨论记录仍留在原来的位置");
      await page
        .getByRole("textbox", { name: "回复批注 #1", exact: true })
        .fill("已确认：只有审批通过后才锁定设备，失败不扣减库存。");
      await click(
        page,
        page.getByRole("button", { name: "回复", exact: true }),
      );
      await hold(page, 3000);
      await click(
        page,
        page.getByRole("button", { name: "标记为已解决", exact: true }),
      );
      await hold(page, 3000);
      say("切换到全部页面，定位下一条待处理反馈");
      await page
        .getByRole("combobox", { name: "页面", exact: true })
        .selectOption("");
      await click(
        page,
        page.getByRole("button", { name: "下一个待处理", exact: true }),
      );
      await hold(page, 3500);
      say("导出带页面预览和完整讨论线程的 HTML 审阅报告");
      reportFile = await download(
        page,
        page.getByRole("button", { name: "导出审阅报告", exact: true }),
        "excalidraw-review.html",
      );
      const report = await fs.readFile(reportFile, "utf8");
      assert(report.includes("只有审批通过后才锁定设备"));
      assert(report.includes("data:image/svg+xml"));
      evidence.actions.push(
        "report includes actual reply and page SVG previews",
      );
      await hold(page, 3500);
      say("下载完整项目包：图形、配图、页序、讲稿与批注一起保存");
      await openProjects(page);
      savedFile = await download(
        page,
        page.getByRole("button", { name: "下载项目", exact: true }),
        "course-review-saved.excalidraw-project.json",
      );
      await hold(page, 4500);
      const saved = JSON.parse(await fs.readFile(savedFile, "utf8"));
      assert(saved.comments.find((thread) => thread.number === 1).resolved);
      assert.equal(
        saved.comments.find((thread) => thread.number === 1).replies.length,
        2,
      );
      assert.equal(Object.keys(saved.scene.files).length, 1);
      assert(
        saved.presentation.slidesById.architecture.notes.includes(
          "不会扣减库存",
        ),
      );
      evidence.actions.push(
        "download contains image, updated notes, resolved thread and reply",
      );
    });
    await segment(browser, "02-open-in-fresh-browser", async (page, say) => {
      say("在全新的浏览器环境打开刚下载的项目包");
      await hold(page, 2500);
      await openProjects(page);
      await openFile(page, savedFile);
      await hold(page, 3500);
      say("两页画框、配图和讲稿完整恢复，可以继续演示与编辑");
      await click(
        page,
        page.getByRole("tab", { name: "幻灯片演示", exact: true }),
      );
      await click(
        page,
        page.getByRole("button", {
          name: "在画布上定位「02 交付与验证」",
          exact: true,
        }),
      );
      await hold(page, 3500);
      const firstSlide = page.getByRole("listitem").filter({
        has: page.getByRole("button", {
          name: "在画布上定位「01 系统架构」",
          exact: true,
        }),
      });
      await click(page, firstSlide.locator("summary"));
      assert(
        (
          await page
            .getByLabel("「01 系统架构」的演讲者备注", { exact: true })
            .inputValue()
        ).includes("不会扣减库存"),
      );
      await hold(page, 3500);
      say("已解决的状态和新增回复也保留下来");
      await click(
        page,
        page.getByRole("button", {
          name: "审阅「01 系统架构」：0 条待处理批注",
          exact: true,
        }),
      );
      await page.getByRole("tab", { name: "全部（1）", exact: true }).click();
      await page
        .getByText("已确认：只有审批通过后才锁定设备，失败不扣减库存。", {
          exact: true,
        })
        .waitFor();
      await hold(page, 4000);
      await openProjects(page);
      const roundTripFile = await download(
        page,
        page.getByRole("button", { name: "下载项目", exact: true }),
        "course-review-reopened.excalidraw-project.json",
      );
      const first = JSON.parse(await fs.readFile(savedFile, "utf8"));
      const second = JSON.parse(await fs.readFile(roundTripFile, "utf8"));
      assert.deepEqual(second.comments, first.comments);
      assert.deepEqual(second.presentation, first.presentation);
      assert.deepEqual(second.scene.files, first.scene.files);
      assert.deepEqual(second.scene.elements, first.scene.elements);
      evidence.actions.push(
        "independent browser roundtrip: scene, images, presentation and comments are identical",
      );
      say("复制为独立项目；搜索最近项目，再返回原稿");
      await click(
        page,
        page.getByRole("button", { name: "复制项目", exact: true }),
      );
      await hold(page, 1500);
      await page
        .getByRole("textbox", { name: "项目名称", exact: true })
        .fill("校园设备借用系统 · 修改副本");
      await page
        .getByRole("list", { name: "最近项目", exact: true })
        .getByText("校园设备借用系统 · 修改副本", { exact: true })
        .waitFor();
      await page
        .getByRole("searchbox", { name: "搜索已保存项目" })
        .fill("课程评审");
      await hold(page, 3000);
      await click(
        page,
        page
          .getByRole("list", { name: "最近项目", exact: true })
          .getByRole("button")
          .filter({
            has: page.getByText("校园设备借用系统 · 课程评审", { exact: true }),
          }),
      );
      assert.equal(
        await page
          .getByRole("textbox", { name: "项目名称", exact: true })
          .inputValue(),
        "校园设备借用系统 · 课程评审",
      );
      await page.getByRole("searchbox", { name: "搜索已保存项目" }).fill("");
      await hold(page, 3500);
      evidence.actions.push(
        "project duplicate and recent-project search/open use normal UI",
      );
    });
    await segment(browser, "03-independent-report", async (page, say) => {
      await page.goto(pathToFileURL(reportFile).href);
      await pointer(page);
      const reportImages = await page
        .locator("img.frame")
        .evaluateAll((images) =>
          images.map((image) => ({
            complete: image.complete,
            width: image.naturalWidth,
          })),
        );
      assert.equal(reportImages.length, 2);
      assert(reportImages.every((image) => image.complete && image.width > 0));
      evidence.actions.push(
        "downloaded standalone report renders both frame SVG previews",
      );
      say("审阅报告是独立 HTML 文件，离开编辑器也能查看");
      await hold(page, 6000);
      await page
        .getByText("已确认：只有审批通过后才锁定设备，失败不扣减库存。", {
          exact: true,
        })
        .scrollIntoViewIfNeeded();
      say("页面图钉与讨论编号对应，回复和处理状态可追溯");
      await hold(page, 5500);
      await page
        .getByRole("heading", { name: "02 交付与验证", exact: true })
        .scrollIntoViewIfNeeded();
      await hold(page, 5000);
      say(
        "基于 Excalidraw / MIT；新增本地交接与审阅能力，AI 辅助开发已在 README 声明",
      );
      await page.keyboard.press("Control+Home");
      await hold(page, 6000);
    });
  } finally {
    await browser.close();
  }
  assert.deepEqual(evidence.errors, []);
  await fs.writeFile(
    path.join(output, "segments.json"),
    JSON.stringify(segments, null, 2),
  );
  await fs.writeFile(
    path.join(output, "timeline.json"),
    JSON.stringify(
      {
        captions: timeline,
        chapters: [
          { start: 0, title: "打开课程评审示例" },
          {
            start: timeline.find((cue) => cue.text.startsWith("画框自动"))
              .start,
            title: "幻灯片与讲稿",
          },
          {
            start: timeline.find((cue) => cue.text.startsWith("从演示页"))
              .start,
            title: "按页审阅与回复",
          },
          {
            start: timeline.find((cue) => cue.text.startsWith("下载完整"))
              .start,
            title: "完整项目交接",
          },
          {
            start: timeline.find((cue) => cue.text.startsWith("在全新的"))
              .start,
            title: "独立浏览器恢复",
          },
          {
            start: timeline.find((cue) => cue.text.startsWith("审阅报告是"))
              .start,
            title: "独立审阅报告",
          },
        ],
      },
      null,
      2,
    ),
  );
  await fs.writeFile(
    path.join(output, "verification.json"),
    JSON.stringify(
      {
        ...evidence,
        seconds: cumulative,
        recordedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log(`DONE ${cumulative.toFixed(1)} seconds`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
