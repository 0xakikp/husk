// Convert only this test run's named WKWebView images. No screen recording.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const dir = path.resolve(process.argv[2]);
if (!/^core-evidence-[a-zA-Z0-9]+$/.test(path.basename(dir)))
  throw Error("Expected the CORE_OUTPUT directory");
const result = JSON.parse(process.argv[3]);
if (!result.passed) throw Error("Expected a successful capture");
if (!["core", "legacy", "reference"].includes(result.profile))
  throw Error("Missing capture profile");
const glyph = result.profile === "core" && result.observedRuns > 0;
const out = glyph
  ? path.join(__dirname, "../review/phase05")
  : path.join(__dirname, "../review/transformation/fidelity", result.profile);
fs.mkdirSync(out, { recursive: true });
const refined = result.profile === "core";
for (const name of [
  "idle",
  "unfocused",
  "listing",
  "git",
  "long",
  "workspace",
  "compact",
  "split",
  "focus",
  "paired",
  ...(refined ? ["small", "large"] : []),
  ...(glyph ? ["outline", "ask", "palette", "small-chat"] : []),
]) {
  execFileSync("sips", [
    "-s",
    "format",
    "png",
    path.join(dir, name + ".tiff"),
    "--out",
    path.join(out, name + ".png"),
  ]);
}
for (const name of glyph
  ? ["cursor", "session", "conversation"]
  : refined
    ? ["cursor", "session"]
    : ["cursor"]) {
  const frames = result[name];
  const playlist = frames
    .map((time, i) => {
      const file = path.join(
        dir,
        name + "-" + String(i).padStart(4, "0") + ".tiff",
      );
      const duration = ((frames[i + 1] ?? time + 40) - time) / 1000;
      return (
        "file 'file:" +
        file.replaceAll("'", "'\\''") +
        "'\nduration " +
        duration +
        "\n"
      );
    })
    .join("");
  execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-y",
      "-protocol_whitelist",
      "file,pipe",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      "pipe:0",
      "-vf",
      "fps=25,pad=ceil(iw/2)*2:ceil(ih/2)*2",
      "-pix_fmt",
      "yuv420p",
      "-c:v",
      "libx264",
      "-crf",
      "16",
      "-movflags",
      "+faststart",
      path.join(out, name + ".mp4"),
    ],
    { input: playlist },
  );
}
