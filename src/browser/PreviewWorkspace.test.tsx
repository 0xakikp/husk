// @vitest-environment happy-dom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mounts = vi.hoisted(() => new Map<string, number>());
vi.mock("./BrowserPanel", async () => {
  const { useEffect } = await import("react");
  return {
    BrowserPanel: ({ preview, placement }: { preview: { id: string }; placement: string }) => {
      useEffect(() => { mounts.set(preview.id, (mounts.get(preview.id) ?? 0) + 1); }, [preview.id]);
      return <div data-preview={preview.id} data-placement={placement} />;
    },
  };
});

import { MAIN_MIN, PreviewWorkspace, SIDE_MIN, SIDE_WIDTH_KEY, clampSideWidth, readOverlays, sideFits } from "./PreviewWorkspace";
import { isSidePreviewShowing, type Preview } from "./previewStore";
import { ToastContainer } from "../toast/ToastContainer";
import { dismissToast, toast } from "../toast/store";
import { FILL } from "./viewport";

let host: HTMLDivElement;
let root: Root;
let rowWidth = 1200;

const preview = (id: string, presentation: Preview["presentation"] = "tab"): Preview => ({
  id, source: { kind: "web", url: `http://localhost:${id === "a" ? 5173 : 3000}/` }, sourceVersion: 0, title: id, quick: false, presentation, viewport: FILL,
});

function Harness({ previews, activeId, focusMode = false, onSideShowing }: { previews: Preview[]; activeId: string | null; focusMode?: boolean; onSideShowing?: (showing: boolean) => void }) {
  const tab = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const parking = useRef<HTMLDivElement>(null);
  return (
    <div data-row>
      <div ref={tab} data-slot="tab" />
      <div ref={side} data-slot="side" />
      <div ref={parking} data-slot="parking" />
      <PreviewWorkspace previews={previews} activeId={activeId} tabSlotRef={tab} sideSlotRef={side} parkingRef={parking}
        occluded={false} focusMode={focusMode} onOpenPreview={vi.fn()} onClosePreview={vi.fn()} onSideShowing={onSideShowing} />
    </div>
  );
}

const render = (props: Parameters<typeof Harness>[0]) => act(async () => root.render(<Harness {...props} />));
const surface = (id: string) => host.querySelector<HTMLElement>(`[data-preview="${id}"]`)!;
const slotOf = (id: string) => surface(id).closest("[data-slot], .preview-side-host");

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  mounts.clear();
  rowWidth = 1200;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const width = this.hasAttribute("data-row") ? rowWidth : 0;
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: 600, width, height: 600, toJSON: () => ({}) };
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

it("keeps the side column between a minimum and room for the workspace", () => {
  expect(clampSideWidth(100, 1200)).toBe(SIDE_MIN);
  expect(clampSideWidth(5000, 1200)).toBe(1200 - MAIN_MIN);
  expect(clampSideWidth(Number.NaN, 1200)).toBe(480);
  expect(sideFits(SIDE_MIN + MAIN_MIN - 1)).toBe(false);
  expect(sideFits(SIDE_MIN + MAIN_MIN)).toBe(true);
});

it("shows the active preview in its tab, one beside the workspace, and parks the rest without reloading them", async () => {
  const previews = [preview("a"), preview("b", "side"), preview("c")];
  const onSideShowing = vi.fn();
  await render({ previews, activeId: "a", onSideShowing });
  expect(slotOf("a")?.getAttribute("data-slot")).toBe("tab");
  expect(surface("a").dataset.placement).toBe("tab");
  expect(slotOf("b")?.className).toBe("preview-side-host");
  expect(surface("b").dataset.placement).toBe("side");
  expect(slotOf("c")?.getAttribute("data-slot")).toBe("parking");
  expect(surface("c").dataset.placement).toBe("parked");
  expect(isSidePreviewShowing()).toBe(true);
  expect(onSideShowing).toHaveBeenLastCalledWith(true);

  // Focus Mode keeps the workspace to itself: the side preview waits parked.
  await render({ previews, activeId: "a", focusMode: true, onSideShowing });
  expect(host.querySelector(".preview-side")).toBeNull();
  expect(slotOf("b")?.getAttribute("data-slot")).toBe("parking");
  expect(surface("b").dataset.placement).toBe("parked");
  expect(isSidePreviewShowing()).toBe(false);
  expect(onSideShowing).toHaveBeenLastCalledWith(false);

  // Choosing another tab moves surfaces; none of them mounts again.
  await render({ previews, activeId: "c" });
  expect(slotOf("c")?.getAttribute("data-slot")).toBe("tab");
  expect(slotOf("a")?.getAttribute("data-slot")).toBe("parking");
  expect(slotOf("b")?.className).toBe("preview-side-host");
  expect([...mounts.values()]).toEqual([1, 1, 1]);
});

it("shows a side preview in its tab when the window is too narrow for both", async () => {
  rowWidth = SIDE_MIN + MAIN_MIN - 1;
  await render({ previews: [preview("a"), preview("b", "side")], activeId: "b" });
  expect(host.querySelector(".preview-side")).toBeNull();
  expect(slotOf("b")?.getAttribute("data-slot")).toBe("tab");
  rowWidth = 1200;
  await act(async () => { window.dispatchEvent(new Event("resize")); });
  expect(slotOf("b")?.className).toBe("preview-side-host");
});

it("resizes the side column from the keyboard and remembers its width", async () => {
  await render({ previews: [preview("b", "side")], activeId: null });
  const seam = host.querySelector<HTMLElement>('[role="separator"]')!;
  expect(seam.getAttribute("aria-valuenow")).toBe("480");
  const press = (key: string) => act(async () => { seam.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
  await press("ArrowLeft");
  expect(seam.getAttribute("aria-valuenow")).toBe("504");
  expect(localStorage.getItem(SIDE_WIDTH_KEY)).toBe("504");
  await press("Home");
  expect(seam.getAttribute("aria-valuenow")).toBe(String(1200 - MAIN_MIN));
  await press("End");
  expect(seam.getAttribute("aria-valuenow")).toBe(String(SIDE_MIN));
  await press("ArrowRight");
  expect(seam.getAttribute("aria-valuenow")).toBe(String(SIDE_MIN));
});

it("treats Glyph's menus, dialogs and notices that ask for a decision as covering the page", () => {
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
    const at = Number(this.dataset.at ?? -1);
    return at < 0
      ? { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }
      : { x: at, y: 0, left: at, top: 0, right: at + 10, bottom: 10, width: 10, height: 10, toJSON: () => ({}) };
  });
  document.body.insertAdjacentHTML("beforeend", `
    <div role="menu" data-at="1"></div>
    <div role="dialog" data-at="2"></div>
    <div aria-hidden="true"><div role="menu" data-at="3"></div></div>
    <div class="browser-panel"><div role="listbox" data-at="4"></div></div>
    <div class="toast-container">
      <div class="toast" role="status" data-at="5"><div class="toast-actions"><button>Preview</button></div></div>
      <div class="toast" role="status" data-at="6">Copied</div>
      <div class="toast toast-error" role="group" data-at="7">Upload failed</div>
      <div class="toast toast-warning" data-at="8">Review the warning</div>
      <div class="toast" data-at="9"><button class="toast-count">+2</button></div>
      <div class="toast toast-error" inert aria-hidden="true" data-at="10">Leaving</div>
    </div>`);
  try {
    expect(readOverlays().map((rect) => rect.left)).toEqual([1, 2, 5, 7, 8, 9]);
  } finally {
    document.querySelectorAll("[data-at], .toast-container, [aria-hidden='true'], .browser-panel").forEach((element) => element.remove());
  }
});

it("finds a real offer notice, and not a plain confirmation, as covering the page", async () => {
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
    const at = this.classList.contains("toast") ? 700 : -1;
    return at < 0
      ? { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }
      : { x: at, y: 500, left: at, top: 500, right: at + 300, bottom: 560, width: 300, height: 60, toJSON: () => ({}) };
  });
  await act(async () => root.render(<ToastContainer />));
  let copied = "";
  await act(async () => { copied = toast({ variant: "success", title: "Address copied", duration: 0 }); });
  expect(readOverlays()).toEqual([]);
  let offer = "";
  await act(async () => {
    offer = toast({ variant: "info", title: "Preview this?", duration: 0, actions: [{ label: "Preview", onClick: () => {} }] });
  });
  expect(readOverlays()).toEqual([{ left: 700, top: 500, right: 1000, bottom: 560 }]);
  await act(async () => { dismissToast(copied); dismissToast(offer); });
});
