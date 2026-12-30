#!/usr/bin/env node
// Controlled AI fixture for Glyph Dev sandbox evidence (Phase 07).
//
// An OpenAI-compatible endpoint for the production "Local / OpenAI-compatible"
// provider. Glyph's real client, streaming, cancellation, transcript and
// review paths run unchanged; only the reply text is canned. Every reply says
// it is a fixture. Binds 127.0.0.1 only, never forwards anything anywhere,
// and logs request shapes (not content) so evidence can be checked. With
// GLYPH_FIXTURE_DUMP=<file> it also appends each request's messages to that
// file, one JSON line each, to check exactly what Glyph sent (PHASE10B §6).
// With GLYPH_FIXTURE_REPLY=<file> a chat request is answered with that file's
// text, read at each request, so a native check can choose the command a reply
// proposes (PHASE10C §13). Pilot, review, draft and Task Mode requests keep
// their own replies, and an empty or missing file falls back to the canned ones.
//
//   [GLYPH_FIXTURE_CHUNK_MS=28] [GLYPH_FIXTURE_DUMP=file] [GLYPH_FIXTURE_REPLY=file] node design/phase07/tools/fixture-ai.mjs [port=1234]
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 1234);
// Pacing of the fixture's own stream, like a network model. A slower pace
// (GLYPH_FIXTURE_CHUNK_MS=120) leaves time to demonstrate cancellation.
const CHUNK_MS = Number(process.env.GLYPH_FIXTURE_CHUNK_MS ?? 28);

function chosenReply() {
  const file = process.env.GLYPH_FIXTURE_REPLY;
  if (!file) return null;
  try {
    const text = readFileSync(file, "utf8");
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

const REPLIES = [
  [
    "**Fixture response** · Glyph sandbox, no model involved.\n\n",
    "The router caches every key for the same period, so a miss and an empty result look identical. ",
    "Keep the cache, but give empty results their own short expiry:\n\n",
    "```ts\nconst ttl = value === \"\" ? 5_000 : 60_000;\ncache.set(key, value, ttl);\n```\n\n",
    "Then add a regression test for an empty result and a separate miss, and run the router suite before staging anything.",
  ].join(""),
  [
    "**Fixture response** · Glyph sandbox.\n\n",
    "1. Reproduce the failure with `pnpm test router`.\n",
    "2. Compare the cached and uncached paths for the same key.\n",
    "3. Keep unrelated keys warm while you invalidate the one that changed.\n\n",
    "Nothing has been changed; these are suggestions only.",
  ].join(""),
];

// Terminal Pilot (Production Guard, 2026-12-24): the planner gets one read-only
// step to propose, then "done" once a result comes back, so the step's
// approval card can be checked without the fixture running anything itself.
const PILOT_STEP = "```husk-pilot\n" + JSON.stringify({ action: "run", command: "pwd", reason: "Fixture: confirm the folder before anything else." }) + "\n```";
const PILOT_DONE = "```husk-pilot\n" + JSON.stringify({ action: "done", summary: "Fixture: the folder is confirmed. Nothing else to run." }) + "\n```";

// Task Mode (10A §19): the system context asks for a plan as a checklist, so
// a Task Mode request gets a reply that keeps one.
const TASK_REPLY = [
  "**Fixture response** · Glyph sandbox, Task Mode, no model involved.\n\n",
  "The router suite fails because an empty result and a miss share one cache expiry.\n\n",
  "Plan:\n",
  "- [x] Read the failing router test\n",
  "- [ ] Give empty results their own short expiry\n",
  "- [ ] Add a regression test for an empty result\n",
  "- [ ] Run the router suite\n\n",
  "Nothing has been changed yet; the next step is the expiry change.",
].join("");

// A later turn of the same task: the plan grows and three steps are marked
// done, so the task card's plan shows an update and has to scroll.
const TASK_FOLLOW_UP = [
  "**Fixture response** · Glyph sandbox, Task Mode, no model involved.\n\n",
  "Updated plan:\n",
  "- [x] Read the failing router test\n",
  "- [x] Find where the router sets the cache expiry\n",
  "- [x] Give empty results their own short expiry\n",
  "- [ ] Add a regression test for an empty result\n",
  "- [ ] Add a regression test for a separate miss\n",
  "- [ ] Run the router suite\n",
  "- [ ] Review the diff before staging\n\n",
  "The next step is the regression test for an empty result.",
].join("");

// Code review (10B §6, §7): canned findings that quote real added lines of
// the change in the request, or for selected code (no added lines) its
// unchanged lines, so Glyph's own checks keep them, plus one that quotes
// code not in the request, which Glyph must drop. Titles say "Fixture".
function reviewReply(messages) {
  const user = [...messages].reverse().find((message) => message?.role === "user")?.content ?? "";
  const text = typeof user === "string" ? user : JSON.stringify(user);
  const added = [];
  const selected = [];
  let path = "";
  let isSelection = false;
  for (const line of text.split("\n")) {
    const file = /^=== File: (.+) \((added|modified|renamed[^)]*|selected lines [^)]*)\) ===$/.exec(line);
    if (file) { path = file[1]; isSelection = file[2].startsWith("selected"); continue; }
    if (line.startsWith("=== File: ")) { path = ""; continue; }
    const code = isSelection ? /^\s*(\d+)   (.*)$/.exec(line) : /^\s*(\d+) \+ (.*)$/.exec(line);
    if (path && code && code[2].replace(/\s/g, "").length >= 8) (isSelection ? selected : added).push({ path, line: Number(code[1]), code: code[2] });
  }
  const quotable = added.length ? added : selected;
  const [first, second] = [quotable[0], quotable.find((entry) => entry.path !== quotable[0]?.path) ?? quotable[1]];
  const findings = [];
  if (first) findings.push({ severity: "medium", confidence: "medium", path: first.path, line: first.line, endLine: first.line, title: "Fixture: this line is a canned finding", explanation: "The Glyph sandbox fixture quotes the first added line, or for selected code its first line, so the finding can be checked. It is not a real review.", evidence: first.code, suggestion: "No change needed; this is a fixture." });
  findings.push({ severity: "high", confidence: "high", path: first?.path ?? "missing.ts", line: 1, endLine: 1, title: "Fixture: code that is not in the change", explanation: "Glyph must drop this finding because its evidence is not in the change.", evidence: "fixtureOnlyCodeThatIsNotInTheChange();", suggestion: "" });
  if (second) findings.push({ severity: "low", confidence: "low", path: second.path, line: second.line, endLine: second.line, title: "Fixture: a lower-confidence finding", explanation: "Shown folded, because its confidence is low.", evidence: second.code, suggestion: "" });
  return JSON.stringify({ summary: "Fixture review from the Glyph sandbox; no model involved.", findings });
}

let served = 0;
const sse = (res, payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (req.method === "GET" && url.pathname === "/v1/models") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "glyph-fixture", object: "model", owned_by: "fixture" }] }));
    return;
  }
  if (req.method !== "POST" || url.pathname !== "/v1/chat/completions") {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    let request = {};
    try { request = JSON.parse(body); } catch { /* shape logged below */ }
    const all = JSON.stringify(request.messages ?? []);
    const taskMode = all.includes("Glyph Task Mode");
    const review = all.includes("Glyph code review");
    const draft = all.includes("You write one git commit subject line");
    const pilot = all.includes("You are Terminal Pilot inside Glyph");
    const laterTurn = (request.messages ?? []).some((message) => message?.role === "assistant");
    const chosen = pilot || review || draft || taskMode ? null : chosenReply();
    const text = pilot ? (served++, all.includes("No Pilot commands have run yet") ? PILOT_STEP : PILOT_DONE)
      : review ? (served++, reviewReply(request.messages ?? []))
      : draft ? (served++, "Fixture draft from the Glyph sandbox")
      : taskMode ? (served++, laterTurn ? TASK_FOLLOW_UP : TASK_REPLY)
      : chosen !== null ? (served++, chosen) : REPLIES[served++ % REPLIES.length];
    const id = `fixture-${served}`;
    const model = request.model ?? "glyph-fixture";
    if (process.env.GLYPH_FIXTURE_DUMP) appendFileSync(process.env.GLYPH_FIXTURE_DUMP, `${JSON.stringify({ request: served, messages: request.messages ?? [] })}\n`);
    console.log(`[fixture] #${served} stream=${request.stream === true} messages=${request.messages?.length ?? 0} tools=${request.tools?.length ?? 0}${taskMode ? " task" : ""}${review ? " review" : ""}${draft ? " draft" : ""}${pilot ? " pilot" : ""}`);
    if (request.stream !== true) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id, object: "chat.completion", model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    const pieces = text.match(/.{1,7}/gs) ?? [];
    let index = 0;
    let closed = false;
    res.on("close", () => {
      if (!closed) console.log(`[fixture] #${served} cancelled by client after ${index}/${pieces.length} chunks`);
      closed = true;
    });
    const tick = () => {
      if (closed) return;
      if (index === 0) sse(res, { id, object: "chat.completion.chunk", model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] });
      if (index < pieces.length) {
        sse(res, { id, object: "chat.completion.chunk", model, choices: [{ index: 0, delta: { content: pieces[index++] }, finish_reason: null }] });
        setTimeout(tick, CHUNK_MS);
        return;
      }
      sse(res, { id, object: "chat.completion.chunk", model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
      res.write("data: [DONE]\n\n");
      closed = true;
      res.end();
    };
    // A short first-token wait, as a real endpoint has, so "Reading" is visible.
    setTimeout(tick, 600);
  });
}).listen(port, "127.0.0.1", () => console.log(`[fixture] Glyph AI fixture on http://127.0.0.1:${port}/v1`));
