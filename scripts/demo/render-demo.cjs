#!/usr/bin/env node
/* Render real browser footage with an independent caption strip. No npm deps. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function usage() {
  console.log(`node render-demo.cjs --input recording.webm --timeline captions.json --output demo.mp4
  [--clip-start 0] [--clip-end 180] [--evidence evidence-directory]
  [--ffmpeg ffmpeg.exe] [--ffprobe ffprobe.exe] [--bar-height 80] [--crf 18]
OR --segments segments.json instead of --input
Single input timeline: source seconds. Segments timeline: final concatenated seconds.
Caption JSON: [{"start":0,"end":4,"text":"中文操作说明"}]
Segments JSON: [{"input":"recording.webm","clipStart":1,"clipEnd":80}]
Optional timeline object: {"captions":[...],"chapters":[{"start":0,"title":"绘制"}]}`);
}
const args = process.argv.slice(2);
if (!args.length || args.includes("--help")) {
  usage();
  process.exit(0);
}
const opts = {};
for (let i = 0; i < args.length; i += 2) {
  if (!args[i].startsWith("--") || args[i + 1] === undefined)
    throw new Error(`Bad argument ${args[i]}`);
  opts[args[i].slice(2)] = args[i + 1];
}
if (
  !opts.output ||
  !opts.timeline ||
  (!opts.input && !opts.segments) ||
  (opts.input && opts.segments)
) {
  usage();
  throw new Error(
    "Specify output, timeline, and exactly one of input / segments",
  );
}
const configPath = path.join(__dirname, "tools.json");
const config = fs.existsSync(configPath)
  ? JSON.parse(fs.readFileSync(configPath, "utf8"))
  : {};
const ffmpeg =
  opts.ffmpeg || process.env.FFMPEG_PATH || config.ffmpeg || "ffmpeg";
const ffprobe =
  opts.ffprobe || process.env.FFPROBE_PATH || config.ffprobe || "ffprobe";
function execute(exe, argv, options = {}) {
  const result = spawnSync(exe, argv, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      `${path.basename(exe)} exited ${result.status}\n${result.stderr || ""}`,
    );
  return result.stdout;
}
function probe(file) {
  return JSON.parse(
    execute(ffprobe, [
      "-v",
      "error",
      "-show_format",
      "-show_streams",
      "-of",
      "json",
      file,
    ]),
  );
}
function finite(value, name) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${name} must be finite`);
  return n;
}
const output = path.resolve(opts.output);
const stem = output.replace(/\.[^.]+$/, "");
const evidence = path.resolve(opts.evidence || `${stem}-evidence`);
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.mkdirSync(evidence, { recursive: true });
const timelineData = JSON.parse(
  fs.readFileSync(path.resolve(opts.timeline), "utf8").replace(/^\uFEFF/, ""),
);
const sourceCaptions = Array.isArray(timelineData)
  ? timelineData
  : timelineData.captions;
if (!Array.isArray(sourceCaptions))
  throw new Error("Timeline must be an array or have captions array");
const segmentFile = opts.segments && path.resolve(opts.segments);
const rawSegments = segmentFile
  ? JSON.parse(fs.readFileSync(segmentFile, "utf8").replace(/^\uFEFF/, ""))
  : [
      {
        input: path.resolve(opts.input),
        clipStart: opts["clip-start"] || 0,
        clipEnd: opts["clip-end"],
      },
    ];
if (!Array.isArray(rawSegments) || !rawSegments.length)
  throw new Error("No segments");
const segments = rawSegments.map((segment, index) => {
  const input = path.resolve(
    segmentFile ? path.dirname(segmentFile) : process.cwd(),
    segment.input,
  );
  if (input === output) throw new Error("Output cannot replace input footage");
  const info = probe(input),
    video = info.streams.find((s) => s.codec_type === "video");
  if (!video) throw new Error(`No video in ${input}`);
  const sourceDuration = finite(
    info.format.duration || video.duration,
    `segment ${index} duration`,
  );
  const start = finite(segment.clipStart || 0, "clipStart");
  const end =
    segment.clipEnd === undefined
      ? sourceDuration
      : finite(segment.clipEnd, "clipEnd");
  if (start < 0 || end <= start || end > sourceDuration + 0.15)
    throw new Error(
      `Invalid segment ${index} bounds ${start}..${end} of ${sourceDuration}`,
    );
  return {
    input,
    start,
    end: Math.min(end, sourceDuration),
    duration: Math.min(end, sourceDuration) - start,
    width: video.width,
    height: video.height,
  };
});
const width = segments[0].width,
  rawHeight = segments[0].height;
if (segments.some((s) => s.width !== width || s.height !== rawHeight))
  throw new Error("All segments must have identical dimensions");
if (width % 2 || rawHeight % 2)
  throw new Error("Even input dimensions required for yuv420p");
const barHeight = finite(opts["bar-height"] || 80, "bar-height"),
  height = rawHeight + barHeight;
if (barHeight < 48 || height % 2)
  throw new Error("Caption strip needs an even height of at least 48px");
const duration = segments.reduce((sum, s) => sum + s.duration, 0);
const offset = segmentFile ? 0 : segments[0].start;
const captions = sourceCaptions
  .map((c) => ({
    start: Math.max(0, finite(c.start, "caption start") - offset),
    end: Math.min(duration, finite(c.end, "caption end") - offset),
    text: String(c.text || "").trim(),
  }))
  .filter((c) => c.end > c.start && c.text)
  .sort((a, b) => a.start - b.start);
if (!captions.length)
  throw new Error("No visible captions within selected footage");
for (let i = 1; i < captions.length; i++)
  if (captions[i].start < captions[i - 1].end - 0.005)
    throw new Error(`Overlapping captions at ${i}`);
function srtTime(seconds) {
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(
    Math.floor(ms / 60000) % 60,
  ).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(
    2,
    "0",
  )},${String(ms % 1000).padStart(3, "0")}`;
}
function assTime(seconds) {
  const cs = Math.round(seconds * 100);
  return `${Math.floor(cs / 360000)}:${String(
    Math.floor(cs / 6000) % 60,
  ).padStart(2, "0")}:${String(Math.floor(cs / 100) % 60).padStart(
    2,
    "0",
  )}.${String(cs % 100).padStart(2, "0")}`;
}
const srtPath = `${stem}.srt`;
fs.writeFileSync(
  srtPath,
  captions
    .map(
      (c, i) =>
        `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`,
    )
    .join("\n"),
  "utf8",
);
const assPath = path.join(evidence, "captions.ass");
const fontSize = Math.max(22, Math.round(width / 60));
const escapeAss = (text) =>
  text
    .replace(/\\/g, "＼")
    .replace(/{/g, "｛")
    .replace(/}/g, "｝")
    .replace(/\r?\n/g, "\\N");
const ass =
  `[Script Info]\nScriptType: v4.00+\nPlayResX: ${width}\nPlayResY: ${height}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Caption,Microsoft YaHei,${fontSize},&H00F4F4F6,&H00F4F4F6,&H00161820,&H00161820,0,0,0,0,100,100,0,0,1,0,0,5,40,40,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
  captions
    .map(
      (c) =>
        `Dialogue: 0,${assTime(c.start)},${assTime(
          c.end,
        )},Caption,,0,0,0,,{\\an5\\pos(${width / 2},${
          rawHeight + barHeight / 2
        })}${escapeAss(c.text)}`,
    )
    .join("\n") +
  "\n";
fs.writeFileSync(assPath, ass, "utf8");
const filterPath = path.join(evidence, "render-filter.txt");
// Keep filter asset names relative to an explicit cwd, avoiding drive-letter escaping.
const filter =
  segments
    .map(
      (s, i) =>
        `[${i}:v]trim=duration=${s.duration.toFixed(
          6,
        )},setpts=PTS-STARTPTS,fps=30,setsar=1[v${i}]`,
    )
    .join(";") +
  ";" +
  segments.map((s, i) => `[v${i}]`).join("") +
  `concat=n=${segments.length}:v=1:a=0[footage];[footage]scale=in_range=auto:out_range=tv,pad=${width}:${height}:0:0:color=0x171a23,ass=filename=captions.ass,format=yuv420p[out]`;
fs.writeFileSync(filterPath, filter, "utf8");
const ffArgs = ["-hide_banner", "-y", "-filter_complex_threads", "4"];
for (const s of segments)
  ffArgs.push(
    "-ss",
    s.start.toFixed(6),
    "-t",
    s.duration.toFixed(6),
    "-i",
    s.input,
  );
const chapters = (
  Array.isArray(timelineData) ? [] : timelineData.chapters || []
)
  .map((c) => ({
    start: Math.max(0, finite(c.start, "chapter start") - offset),
    title: String(c.title || "").replace(/[\r\n=;#]/g, " "),
  }))
  .filter((c) => c.start < duration)
  .sort((a, b) => a.start - b.start);
if (chapters.length) {
  const metaPath = path.join(evidence, "chapters.ffmeta");
  const metadata =
    ";FFMETADATA1\n" +
    chapters
      .map(
        (c, i) =>
          `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(
            c.start * 1000,
          )}\nEND=${Math.round(
            (chapters[i + 1]?.start || duration) * 1000,
          )}\ntitle=${c.title}\n`,
      )
      .join("");
  fs.writeFileSync(metaPath, metadata, "utf8");
  ffArgs.push(
    "-f",
    "ffmetadata",
    "-i",
    metaPath,
    "-map_metadata",
    String(segments.length),
    "-map_chapters",
    String(segments.length),
  );
} else ffArgs.push("-map_metadata", "-1", "-map_chapters", "-1");
ffArgs.push(
  "-filter_complex",
  filter,
  "-map",
  "[out]",
  "-an",
  "-c:v",
  "libx264",
  "-threads",
  "8",
  "-preset",
  "medium",
  "-crf",
  String(opts.crf || 18),
  "-pix_fmt",
  "yuv420p",
  "-color_range",
  "tv",
  "-movflags",
  "+faststart",
  "-t",
  duration.toFixed(6),
  output,
);
console.log(
  `Rendering ${segments.length} segment(s), ${duration.toFixed(
    2,
  )}s, ${width}×${height}; output ${output}`,
);
execute(ffmpeg, ffArgs, { cwd: evidence, stdio: "inherit" });
const result = probe(output),
  video = result.streams.find((s) => s.codec_type === "video");
if (
  video.codec_name !== "h264" ||
  video.pix_fmt !== "yuv420p" ||
  video.width !== width ||
  video.height !== height
)
  throw new Error("Output format verification failed");
console.log("Decoding full output to check media integrity...");
execute(ffmpeg, [
  "-hide_banner",
  "-v",
  "error",
  "-i",
  output,
  "-map",
  "0:v:0",
  "-f",
  "null",
  "-",
]);
const frameCount = Math.min(8, captions.length);
const sampleTimes = [
  ...new Set([
    Math.min(duration - 0.1, 1.5),
    ...Array.from({ length: frameCount }, (_, i) => {
      const c =
        captions[
          Math.round((i * (captions.length - 1)) / Math.max(1, frameCount - 1))
        ];
      return (c.start + c.end) / 2;
    }),
  ]),
];
for (let i = 0; i < sampleTimes.length; i++) {
  execute(ffmpeg, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    sampleTimes[i].toFixed(3),
    "-i",
    output,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    path.join(evidence, `frame-${String(i + 1).padStart(2, "0")}.jpg`),
  ]);
}
const report = {
  output,
  bytes: fs.statSync(output).size,
  duration: Number(result.format.duration),
  width,
  height,
  codec: video.codec_name,
  pixelFormat: video.pix_fmt,
  frameRate: video.avg_frame_rate,
  silent: !result.streams.some((s) => s.codec_type === "audio"),
  captions: captions.length,
  srt: srtPath,
  evidence,
  segments,
  sampleTimes,
  decodedWithoutError: true,
};
fs.writeFileSync(
  `${stem}.media.json`,
  JSON.stringify(report, null, 2) + "\n",
  "utf8",
);
console.log(JSON.stringify(report, null, 2));
