// @vitest-environment happy-dom
import { act, StrictMode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revealComposerOption, shouldFoldComposerProse, useComposerInputSize, useComposerTranscript } from "./composerViewport";

let host: HTMLDivElement;
let root: Root;
let width: number;
let inputHeight: number;
let transcriptHeight: number;
let viewportHeight: number;
const observers: { callback: ResizeObserverCallback; targets: Set<Element>; disconnected: boolean }[] = [];
let transcriptApi: ReturnType<typeof useComposerTranscript>;
function Fixture({ input = "draft", fontSize = 13, revision = 0, sessionId = "one", open = true }) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  useComposerInputSize(textarea, input, open, 160, fontSize);
  transcriptApi = useComposerTranscript(transcript, sessionId, revision, false, null, open);
  return open ? <><textarea ref={textarea} defaultValue={input} /><div ref={transcript} onScroll={transcriptApi.onScroll} data-transcript /><button data-latest onClick={transcriptApi.followLatest} hidden={!transcriptApi.awayFromLatest}>Latest</button></> : null;
}
const render = async (props: Parameters<typeof Fixture>[0] = {}) => {
  await act(async () => root.render(<StrictMode><Fixture {...props} /></StrictMode>));
};
const notify = async (target: Element) => {
  await act(async () => {
    for (const observer of observers) {
      if (!observer.disconnected && observer.targets.has(target)) observer.callback([], {} as ResizeObserver);
    }
  });
};
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  observers.length = 0;
  width = 500; inputHeight = 30; transcriptHeight = 1000; viewportHeight = 300;
  vi.stubGlobal("ResizeObserver", class {
    entry: (typeof observers)[number];
    constructor(callback: ResizeObserverCallback) { this.entry = { callback, targets: new Set(), disconnected: false }; observers.push(this.entry); }
    observe(target: Element) { this.entry.targets.add(target); }
    disconnect() { this.entry.disconnected = true; }
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () { return { width } as DOMRect; });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) { return this.tagName === "TEXTAREA" ? inputHeight : transcriptHeight; });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => viewportHeight);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  expect(observers.every((observer) => observer.disconnected)).toBe(true);
  host.remove(); vi.unstubAllGlobals();
});

describe("responsive draft sizing", () => {
  it("reflows width/font changes, caps long drafts, and ignores its own height-only notifications", async () => {
    await render();
    const textarea = host.querySelector("textarea")!;
    expect(textarea.style.height).toBe("30px");
    inputHeight = 240;
    await notify(textarea);
    expect(textarea.style.height).toBe("30px");
    width = 280;
    await notify(textarea);
    expect(textarea.style.height).toBe("160px");
    expect(textarea.style.overflowY).toBe("auto");
    inputHeight = 90;
    await render({ fontSize: 16 });
    expect(textarea.style.height).toBe("90px");
    expect(textarea.style.overflowY).toBe("hidden");
    inputHeight = 45; width = 700;
    await notify(textarea);
    expect(textarea.style.height).toBe("45px");
  });

  it("disconnects observers when closed and measures a reopened draft", async () => {
    await render(); await render({ open: false });
    expect(observers.every((observer) => observer.disconnected)).toBe(true);
    inputHeight = 80;
    await render();
    expect(host.querySelector("textarea")!.style.height).toBe("80px");
  });

  it("fits a long full-screen draft to measured chrome and responds to height-only panel resizing without loops", async () => {
    let panelHeight = 320;
    let headerHeight = 65;
    inputHeight = 400;
    function ConstrainedFixture() {
      const panel = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null);
      useComposerInputSize(input, "long draft", true, 160, 13, panel);
      return <div ref={panel} data-panel style={{ display: "flex", flexDirection: "column", rowGap: "8px", paddingTop: "10px", paddingBottom: "12px" }}>
        <header /><div className="composer-messages" /><div data-input-wrapper>
          <textarea ref={input} style={{ minHeight: "42px", padding: "2px 0", border: 0, boxSizing: "content-box" }} />
        </div><footer />
      </div>;
    }
    const inputOuterHeight = () => {
      const input = host.querySelector("textarea");
      return Math.max(42, Number.parseFloat(input?.style.height ?? "") || 42) + 4;
    };
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      const height = this.tagName === "TEXTAREA" ? inputOuterHeight()
        : this.hasAttribute("data-panel") ? panelHeight
        : this.hasAttribute("data-input-wrapper") ? inputOuterHeight() + 86
        : this.tagName === "HEADER" ? headerHeight
        : this.tagName === "FOOTER" ? 26
        : this.classList.contains("composer-messages") ? Math.max(24, panelHeight - (headerHeight + 158) - inputOuterHeight()) : 0;
      return { width, height } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-panel") ? panelHeight : viewportHeight;
    });
    await act(async () => root.render(<StrictMode><ConstrainedFixture /></StrictMode>));
    const input = host.querySelector("textarea")!, panel = host.querySelector<HTMLElement>("[data-panel]")!;
    expect(input.style.height).toBe("45px");
    expect(input.style.overflowY).toBe("auto");
    expect(panel.querySelector(".composer-messages")!.getBoundingClientRect().height).toBe(48);
    panelHeight = 500;
    await notify(panel);
    expect(input.style.height).toBe("160px");
    panelHeight = 320;
    await notify(panel);
    expect(input.style.height).toBe("45px");
    const heightWrites = vi.fn();
    const mutations = new MutationObserver(heightWrites);
    mutations.observe(input, { attributes: true, attributeFilter: ["style"] });
    await notify(input);
    expect(heightWrites).not.toHaveBeenCalled();
    expect(mutations.takeRecords()).toHaveLength(0);
    mutations.disconnect();
    headerHeight = 75;
    await notify(panel.querySelector("header")!);
    expect(input.style.height).toBe("42px");
    headerHeight = 55;
    await notify(panel.querySelector("header")!);
    expect(input.style.height).toBe("55px");
  });
});

describe("conversation scroll following", () => {
  it("follows streaming and resizing, but leaves older output and focus undisturbed", async () => {
    await render();
    const transcript = host.querySelector<HTMLDivElement>("[data-transcript]")!;
    const textarea = host.querySelector("textarea")!;
    expect(transcript.scrollTop).toBe(1000);
    textarea.focus();
    transcript.scrollTop = 200;
    await act(async () => transcript.dispatchEvent(new Event("scroll", { bubbles: true })));
    expect(transcriptApi.awayFromLatest).toBe(true);
    transcriptHeight = 1400;
    await render({ revision: 1 });
    await notify(transcript);
    expect(transcript.scrollTop).toBe(200);
    expect(document.activeElement).toBe(textarea);
    await act(async () => transcriptApi.followLatest());
    expect(transcript.scrollTop).toBe(1400);
    expect(transcriptApi.awayFromLatest).toBe(false);
    expect(document.activeElement).toBe(textarea);
    transcriptHeight = 1500;
    await render({ revision: 2 });
    expect(transcript.scrollTop).toBe(1500);
    transcript.scrollTop = 1000;
    await notify(transcript);
    expect(transcript.scrollTop).toBe(1500);
  });

  it("resumes near the bottom and resets following for another conversation", async () => {
    await render();
    const transcript = host.querySelector<HTMLDivElement>("[data-transcript]")!;
    transcript.scrollTop = 100;
    await act(async () => transcriptApi.onScroll());
    expect(transcriptApi.awayFromLatest).toBe(true);
    transcript.scrollTop = 680;
    await act(async () => transcriptApi.onScroll());
    expect(transcriptApi.awayFromLatest).toBe(false);
    transcript.scrollTop = 0;
    await act(async () => transcriptApi.onScroll());
    await render({ sessionId: "two" });
    expect(transcriptApi.awayFromLatest).toBe(false);
    expect(transcript.scrollTop).toBe(1000);
  });
});

it("keeps full-screen and streaming prose intact while folding completed dock explanations", () => {
  const long = Array.from({ length: 20 }, () => "A paragraph.").join("\n");
  expect(shouldFoldComposerProse(long, true, false)).toBe(false);
  expect(shouldFoldComposerProse(long, true, true)).toBe(false);
  expect(shouldFoldComposerProse(long, false, true)).toBe(false);
  expect(shouldFoldComposerProse(long, false, false)).toBe(true);
  expect(shouldFoldComposerProse("A short answer", false, false)).toBe(false);
});

it("reveals only an off-screen slash option without scrolling the conversation", () => {
  const list = document.createElement("div"), option = document.createElement("button");
  list.append(option);
  Object.defineProperties(list, { clientHeight: { value: 100 } });
  Object.defineProperties(option, { offsetTop: { value: 300 }, offsetHeight: { value: 40 } });
  revealComposerOption(option);
  expect(list.scrollTop).toBe(240);
  list.scrollTop = 320;
  revealComposerOption(option);
  expect(list.scrollTop).toBe(300);
  list.scrollTop = 280;
  revealComposerOption(option);
  expect(list.scrollTop).toBe(280);
});

describe("Latest response control", () => {
  it("stays hidden a few lines from the end so it never covers the newest reply", async () => {
    await render();
    const transcript = host.querySelector<HTMLDivElement>("[data-transcript]")!;
    // Mocked: scrollHeight 1000, clientHeight 300, so the end is at 700.
    transcript.scrollTop = 640; // 60px from the end
    await act(async () => transcriptApi.onScroll());
    expect(transcriptApi.awayFromLatest).toBe(false);
    transcript.scrollTop = 500; // 200px from the end
    await act(async () => transcriptApi.onScroll());
    expect(transcriptApi.awayFromLatest).toBe(true);
  });
});
