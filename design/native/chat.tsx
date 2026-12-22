import React, { useEffect, useRef, useState } from "react";
import { MarkdownText } from "../../src/ai/MarkdownText";
import { parseComposerResponseParts } from "../../src/terminal/composerResponseParts";
export const titles = [
  "Cache edge cases",
  "Router test plan",
  "Review deployment notes",
  "Understand cache expiry",
];
const questions = [
  "Does the cache guard handle empty strings?",
  "Which tests should I add?",
  "What is left before deploying?",
  "When should I flush the cache?",
];
const answers = [
  "The guard in `src/router.ts` treats an empty string as a miss. Check for **undefined** instead so valid empty values return immediately.\n\n```ts\nconst hit = lookup(key)\nif (hit !== undefined) return hit\nreturn resolve(key)\n```",
  'Add a **regression test** for an empty result and a separate miss.\n\n```ts\nexpect(route("empty")).toBe("")\n```',
  "Verify the new guard before you stage any changes.\n- Run the router suite\n- Check the cache expiry policy\n- Review the patch",
  "Prefer **targeted invalidation** when a key changes. Keep unrelated keys warm.",
];
export function Fold({ state = "Idle" }: { state?: string }) {
  return (
    <span className="fold" data-state={state} aria-hidden>
      <svg viewBox="0 0 100 100" width="17" fill="currentColor">
        <path d="M7 68V43C7 20 20 7 44 7H59L39 27Q27 29 27 43V48Z" />
        <path d="M8 80L38 50Q42 46 42 40V36L72 6H94L67 33Q61 39 61 46V50L17 94H8Z" />
        <path d="M93 31V57C93 80 80 93 56 93H31L51 73H56C67 73 73 67 73 56V51Z" />
      </svg>
    </span>
  );
}
function Response({ text }: { text: string }) {
  return (
    <>
      {parseComposerResponseParts(text).map((part, i) =>
        part.kind === "code" ? (
          <section className="code" key={i}>
            <small>{part.lang === "ts" ? "TypeScript" : part.lang}</small>
            <pre tabIndex={0}>{part.code}</pre>
          </section>
        ) : (
          <MarkdownText key={i} text={part.text} />
        ),
      )}
    </>
  );
}
type Thread = { draft: string; context: string[]; turns: string[] };
export function Chat({
  index,
  visible,
  wide,
  toggle,
  close,
}: {
  index: number;
  visible: boolean;
  wide: boolean;
  toggle: () => void;
  close: () => void;
}) {
  const [threads, save] = useState<Thread[]>(() =>
    titles.map((_, i) => ({
      draft: "",
      context: i ? [] : ["router.ts", "Test fixture"],
      turns: [],
    })),
  );
  const [task, mode] = useState(false),
    [phase, stage] = useState("Idle");
  const [owner, assign] = useState(0),
    [decision, decide] = useState("Pending");
  const [expanded, expand] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const attach = useRef<HTMLDialogElement>(null),
    review = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const thread = threads[index];
  const running = ["Reading", "Streaming"].includes(phase);
  function update(fn: (x: Thread) => Thread) {
    save((prev) => prev.map((x, i) => (i === index ? fn(x) : x)));
  }
  useEffect(() => () => clearInterval(timer.current), []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = 0;
  }, [index]);
  useEffect(() => {
    if (owner === index && visible && running && log.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [thread.turns, visible, index, owner, running]);
  function send() {
    if (running) {
      clearInterval(timer.current);
      stage("Cancelled");
      return;
    }
    if (!thread.draft.trim()) return;
    assign(index);
    stage("Reading");
    update((t) => ({ ...t, turns: [...t.turns, t.draft, ""], draft: "" }));
    const reply =
      "Offline example: test an empty cached value separately from a missing key. " +
      (task
        ? "Review the proposed guard before applying any change."
        : "Nothing has been changed.");
    let pos = -12;
    timer.current = window.setInterval(() => {
      pos += 2;
      if (pos <= 0) return;
      stage("Streaming");
      update((t) => ({
        ...t,
        turns: [...t.turns.slice(0, -1), reply.slice(0, pos)],
      }));
      if (pos >= reply.length) {
        clearInterval(timer.current);
        stage(task ? "Review" : "Complete");
        if (task) decide("Pending");
      }
    }, 62);
  }
  return (
    <section className="chat" hidden={!visible}>
      <div className="head">
        <Fold state={phase} />
        <strong>Ask Glyph</strong>
        <small>relay / {titles[index]}</small>
        <button
          data-id="dock"
          disabled={wide && window.innerWidth < 960}
          title="Dock at widths of 960px or more"
          onClick={toggle}
        >
          {wide ? "Dock" : "Expand"}
        </button>
        <button aria-label="Close Ask Glyph" data-id="back" onClick={close}>
          ×
        </button>
      </div>
      <div className="thread" ref={log}>
        <div className="reading">
          <small>YOU</small>
          <p className="question">{questions[index]}</p>
          <div className="author">
            <Fold />
            Glyph <small>Code · fixture response</small>
          </div>
          <Response text={answers[index]} />
          {index === 0 && (
            <>
              <table>
                <thead>
                  <tr>
                    <th>Cached value</th>
                    <th>Current</th>
                    <th>Proposed</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>""</td>
                    <td>Resolve</td>
                    <td>Return hit</td>
                  </tr>
                  <tr>
                    <td>undefined</td>
                    <td>Resolve</td>
                    <td>Resolve</td>
                  </tr>
                </tbody>
              </table>
              <details>
                <summary>Context · 2 example sources</summary>router.ts / Test
                fixture · synthetic data
              </details>
            </>
          )}
          {thread.turns.map((text, i) => (
            <p className={i % 2 ? "answer" : "question"} key={i}>
              {text}
            </p>
          ))}
        </div>
      </div>
      <div className="command">
        <div className="progress" role="status">
          <Fold state={phase} /> {phase}{" "}
          <small>Simulated · offline{running && " · " + titles[owner]}</small>
          <button data-id="review" onClick={() => review.current?.showModal()}>
            Review guard · {decision} ↗
          </button>
        </div>
        <div className="compose">
          <div className="chips">
            <button
              data-id="attach"
              onClick={() => attach.current?.showModal()}
            >
              ＋ Context
            </button>
            {thread.context.map((c) => (
              <button
                key={c}
                aria-label={"Remove " + c}
                onClick={() =>
                  update((t) => ({
                    ...t,
                    context: t.context.filter((a) => a !== c),
                  }))
                }
              >
                {c} ×
              </button>
            ))}
          </div>
          <textarea
            aria-label="Ask Glyph message"
            placeholder="Ask about relay…"
            value={thread.draft}
            onChange={(e) => {
              const draft = e.target.value;
              update((t) => ({ ...t, draft }));
            }}
            onFocus={() => expand(true)}
            onBlur={() => expand(false)}
            className={expanded ? "writing" : ""}
            onKeyDown={(e) => {
              if (
                (e.metaKey || e.ctrlKey) &&
                e.key === "Enter" &&
                !e.nativeEvent.isComposing
              )
                send();
            }}
          />
          <div className="options">
            <select aria-label="Agent">
              <option>Code</option>
              <option>Review</option>
              <option>Docs</option>
            </select>
            <select aria-label="Provider and model">
              <option>Codex · GPT-5</option>
              <option>Claude Code · Sonnet</option>
              <option>Gemini CLI · Pro</option>
              <option>Kimi Code · K2</option>
              <option>API · GPT-5</option>
            </select>
            <button
              data-id="mode"
              aria-pressed={task}
              onClick={() => mode(!task)}
            >
              {task ? "Task" : "Ask"}
            </button>
            <button
              data-id="send"
              className="send"
              disabled={!running && !thread.draft.trim()}
              onClick={send}
            >
              {running ? "Stop" : "Send ↑"}
            </button>
          </div>
        </div>
      </div>
      <dialog ref={attach} aria-label="Context sources">
        <h2>Example context</h2>
        <p>Only synthetic references. No shell output is read.</p>
        {["router.ts", "Test fixture", "Cache notes"].map((c) => (
          <label key={c}>
            <input
              type="checkbox"
              checked={thread.context.includes(c)}
              onChange={() =>
                update((t) => ({
                  ...t,
                  context: t.context.includes(c)
                    ? t.context.filter((a) => a !== c)
                    : [...t.context, c],
                }))
              }
            />
            {c}
          </label>
        ))}
        <button data-id="done" onClick={() => attach.current?.close()}>
          Done
        </button>
      </dialog>
      <dialog ref={review} aria-label="Review simulated edit">
        <h2>relay / src/router.ts</h2>
        <p>Simulation only · no file will change.</p>
        <pre>
          − if (hit) return hit{"\n"}+ if (hit !== undefined) return hit
        </pre>
        {["Reject", "Approve once"].map((d) => (
          <button
            key={d}
            onClick={() => {
              decide(d === "Reject" ? "Rejected" : "Approved · not applied");
              if (!running) stage("Idle");
              review.current?.close();
            }}
          >
            {d}
          </button>
        ))}
      </dialog>
    </section>
  );
}
