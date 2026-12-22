import { invoke } from "@tauri-apps/api/core";
import { shells, cleanup, profile } from "./terminal";
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const find = (s: string) => document.querySelector<HTMLElement>(s);
const button = (id: string) => find('[data-id="' + id + '"]');
const click = async (id: string, ms = 330) => {
  const el = button(id);
  if (!el) throw Error("Missing button " + id);
  el.click();
  await wait(ms);
};
const assert = (ok: unknown, label: string) => {
  if (!ok) throw Error(label);
};
async function until(check: () => unknown, label: string) {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > 6500)
      throw Error(label + " " + find(".shell p")?.textContent);
    await wait(8);
  }
}
async function snap(name: string, frame = false) {
  await invoke("snapshot", { name, frame });
}
const term = (index = 0) => shells.get(index)!.term;
function text(i = 0) {
  const b = term(i).buffer.active;
  return Array.from({ length: Math.min(b.length, 55) }, (_, j) =>
    b.getLine(Math.max(0, b.length - 55) + j)?.translateToString(true),
  ).join("\n");
}
async function input(command: string, index = 0) {
  await until(
    () => shells.has(index) && text(index).includes("❯"),
    "shell " + index,
  );
  await until(() => {
    const b = term(index).buffer.active;
    return b
      .getLine(b.baseY + b.cursorY)
      ?.translateToString(true)
      .includes("❯");
  }, "ready for " + command);
  term(index).input(command + "\r");
  await wait(240);
}
const stats: Record<string, unknown> = {};
async function record(name: string, actions: () => Promise<void>) {
  const times: number[] = [];
  let done = false;
  const start = performance.now();
  const run = actions().finally(() => {
    done = true;
  });
  do {
    const before = performance.now();
    await snap(name + "-" + String(times.length).padStart(4, "0"), true);
    times.push(Math.round(before - start));
    await wait(Math.max(0, 40 + before - performance.now()));
  } while (!done && times.length < 300);
  await run;
  stats[name] = times;
}
function field(value: string) {
  const el = document.querySelector(".compose textarea") as HTMLTextAreaElement;
  el.focus();
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
export async function capture() {
  // Only --capture exits the app after this run. Don't mix physical input
  // with the scripted sequence in its temporary, real PTYs.
  const isolate = (event: Event) => {
    if (!event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const type of ["keydown", "beforeinput", "paste", "drop"]) {
    window.addEventListener(type, isolate, true);
  }
  try {
    stats.profile = profile;
    await until(() => shells.has(0) && text().includes("❯"), "no prompt");
    stats.readyMs = performance.now();
    assert(
      !text().includes("zcompile") && !text().includes("can't open"),
      "startup warnings",
    );
    term().focus();
    await wait(120);
    await snap("idle");
    await record("cursor", async () => {
      await wait(1800);
      for (const char of "git status --short --branch") {
        term().input(char);
        await wait(85);
      }
      term().input("\r");
      await until(() => text().includes("##"), "git status");
      await wait(600);
      term().blur();
      await wait(300);
      await snap("unfocused");
      await wait(600);
      term().focus();
      await wait(1200);
    });
    await input("echo 'Husk ✓ 世界'");
    await until(() => text().includes("Husk ✓ 世界"), "Unicode");
    await wait(250);
    await snap("git");
    term().paste("test-paste");
    await until(() => text().includes("test-paste"), "paste");
    term().input("\u0015");
    await wait(160);
    await input("clear");
    await wait(250);
    await input("ls -1");
    await until(() => text().includes("README.md"), "list");
    await wait(150);
    await snap("listing");
    await input("cat src/router.ts");
    await until(() => text().includes("return resolve"), "code");
    await input("sh scripts/test");
    await until(() => text().includes("36 passed"), "fixture output");
    await wait(380);
    stats.initial = [innerWidth, innerHeight, term().cols, term().rows];
    await snap("workspace");
    const identity = () => {
      const {
        fontFamily,
        fontSize,
        lineHeight,
        letterSpacing,
        cursorStyle,
        cursorBlink,
        theme,
      } = term().options;
      return JSON.stringify({
        fontFamily,
        fontSize,
        lineHeight,
        letterSpacing,
        cursorStyle,
        cursorBlink,
        theme,
      });
    };
    const before = identity();
    await click("type");
    await click("density");
    if (profile !== "legacy")
      assert(before === identity(), "UI changed terminal appearance");
    await snap("compact");
    await click("type");
    await click("density");
    const first = term();
    await click("inspect");
    if (profile === "core") {
      await until(
        () => find("[data-run]")?.textContent?.includes("Exit 0"),
        "command boundary",
      );
      const original = term();
      find("[data-run]")!.click();
      assert(
        term() === original && document.activeElement === original.textarea,
        "outline return",
      );
      stats.observedRuns = shells.get(0)!.runs.length;
    }
    await click("bookmark");
    await snap("outline");
    await click("inspect");
    await click("new");
    await input("ls -1 src", 1);
    await click("tab0");
    assert(term() === first && text().includes("36 passed"), "scrollback lost");
    await click("split");
    await input("cat README.md", 2);
    await input("ls -R src", 2);
    await wait(380);
    await snap("split");
    await click("focus");
    await snap("focus");
    await click("focus");
    await click("pane0");
    await click("palette");
    await snap("palette");
    document.querySelector<HTMLDialogElement>(".palette")!.close();
    await wait(240);
    assert(document.activeElement === term().textarea, "palette focus");
    await click("tab1");
    await click("pair");
    await snap("paired");
    if (profile !== "core") {
      await click("back");
      await input("for i in {1..2000}; do echo line-$i; done", 1);
      await until(() => text(1).includes("line-2000"), "long output");
      await wait(300);
      await snap("long");
      stats.passed = true;
      return;
    }
    await click("dock");
    await snap("ask");
    field("Review the missing case");
    await wait(220);
    await click("back");
    assert(document.activeElement === term(1).textarea, "return focus");
    find('button[aria-label="Scratch note"]')!.click();
    await wait(140);
    const editor = find(".editor textarea") as HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(editor, "local draft");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(140);
    await click("tab1");
    find('button[aria-label="Scratch note"]')!.click();
    await wait(160);
    assert(
      (find(".editor textarea") as HTMLTextAreaElement).value === "local draft",
      "editor draft",
    );
    await click("tab1");
    await click("ask");
    assert(
      (find(".compose textarea") as HTMLTextAreaElement).value ===
        "Review the missing case",
      "draft",
    );
    await click("back");
    await invoke("size", { width: 820, height: 565 });
    await wait(600);
    stats.small = [innerWidth, innerHeight, term(1).cols, term(1).rows];
    await input("stty size", 1);
    await until(
      () => text(1).includes(term(1).rows + " " + term(1).cols),
      "resize mismatch",
    );
    await wait(280);
    await snap("small");
    await click("ask");
    await snap("small-chat");
    await click("back");
    const smallCols = term(1).cols;
    await invoke("size", { width: 1520, height: 910 });
    await until(() => term(1).cols > smallCols, "large resize did not settle");
    await input("stty size", 1);
    await until(
      () => text(1).includes(term(1).rows + " " + term(1).cols),
      "large size mismatch",
    );
    await wait(330);
    stats.large = [innerWidth, innerHeight, term(1).cols, term(1).rows];
    await click("tab0");
    await snap("large");
    await invoke("size", { width: 1180, height: 730 });
    await wait(500);
    await click("tab1");
    await record("session", async () => {
      await wait(400);
      await click("side", 650);
      await click("side", 650);
      await click("split", 650);
      await click("pane0", 550);
      await click("pane1", 580);
      await click("focus", 400);
      await click("tab0", 480);
      await click("inspect", 800);
      await click("inspect", 450);
      await click("palette", 650);
      document.querySelector<HTMLDialogElement>(".palette")!.close();
      await wait(400);
    });
    await record("conversation", async () => {
      await click("pair", 600);
      await click("dock", 500);
      await click("attach", 600);
      await click("done", 400);
      await click("mode");
      await click("send", 4400);
      await click("review", 750);
      document.querySelector<HTMLDialogElement>(".chat dialog[open]")!.close();
      field("Cancel this example");
      await wait(180);
      await click("send", 750);
      await click("send", 400);
      assert(find(".progress")?.textContent?.includes("Cancelled"), "cancel");
      await click("back");
    });
    await click("tab1");
    await click("pane0");
    const echoes = [];
    for (const char of "abcdefghij") {
      const cursor = term(1).buffer.active.cursorX;
      const t = performance.now();
      term(1).input(char);
      await until(() => term(1).buffer.active.cursorX > cursor, "echo");
      echoes.push(Math.round(performance.now() - t));
    }
    stats.echoMs = echoes;
    term(1).input("\u0015");
    await wait(130);
    const t = performance.now();
    term(1).input("for i in {1..2000}; do echo line-$i; done\r");
    await until(() => text(1).includes("line-2000"), "output");
    stats.output2000Ms = Math.round(performance.now() - t);
    stats.scrollback = term(1).buffer.active.length;
    assert(term(1).buffer.active.length >= 2000, "scrollback length");
    const b = term(1).buffer.active;
    const row = Array.from({ length: b.length }, (_, i) => i).find(
      (i) => b.getLine(i)?.translateToString(true) === "line-2000",
    );
    assert(row !== undefined, "last line");
    term(1).select(0, row!, 9);
    assert(term(1).getSelection() === "line-2000", "selection");
    await wait(180);
    await snap("long");
    stats.passed = true;
    stats.retina = window.devicePixelRatio;
  } catch (e) {
    stats.error = String(e);
    await snap("failure");
  } finally {
    await cleanup();
    await invoke("finish", { report: JSON.stringify(stats) });
  }
}
