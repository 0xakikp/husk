// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { ToastContainer } from "./ToastContainer";
import { toast } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement | null = null;
afterEach(() => { host?.remove(); host = null; });

it("keeps a polite live region mounted and announces errors as alerts", async () => {
  host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<ToastContainer />));
  const region = host.querySelector(".toast-container");
  expect(region?.getAttribute("aria-live")).toBe("polite");
  expect(region?.getAttribute("aria-label")).toBe("Notifications");
  await act(async () => { toast({ variant: "error", title: "Upload failed" }); toast({ variant: "success", title: "Saved" }); });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Upload failed");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Saved");
  await act(async () => root.unmount());
});
