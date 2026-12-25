// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/* Settings → Permissions · Production Guard (Phase 10C), over an in-memory
 * preferences double that validates assignments the way the real store does. */

const store = vi.hoisted(() => ({ prefs: {} as Record<string, unknown>, listeners: new Set<() => void>() }));
vi.mock("../preferences", async () => {
  const { useSyncExternalStore } = await import("react");
  const { validateProtectionAssignments } = await import("../../guard/policy");
  const subscribe = (listener: () => void) => { store.listeners.add(listener); return () => { store.listeners.delete(listener); }; };
  return {
    getPrefs: () => store.prefs,
    usePrefs: () => useSyncExternalStore(subscribe, () => store.prefs),
    subscribePrefs: subscribe,
    setPrefs: (patch: Record<string, unknown>) => {
      store.prefs = { ...store.prefs, ...patch, productionGuardAssignments: validateProtectionAssignments(patch.productionGuardAssignments ?? store.prefs.productionGuardAssignments) };
      store.listeners.forEach((listener) => listener());
    },
  };
});

import { PermissionsFile } from "./PermissionsFile";

let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  store.prefs = { aiContextBudgetKb: 32, aiDefaultIncludeTerminal: false, aiDefaultIncludeFile: false, aiDefaultIncludeSelection: false, aiFileToolsEnabled: false, aiMcpToolsEnabled: true, productionGuardAssignments: [] };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const render = () => act(async () => root.render(createElement(PermissionsFile)));
const form = () => container.querySelector<HTMLFormElement>('form[aria-label="Assign a protection level"]')!;
const field = (label: string) => [...form().querySelectorAll("label")].find((item) => item.querySelector("span")?.textContent === label)!.querySelector<HTMLInputElement | HTMLSelectElement>("input, select")!;
async function choose(element: HTMLSelectElement | HTMLInputElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const submit = () => act(async () => { form().requestSubmit(); });
const assigned = () => store.prefs.productionGuardAssignments;

it("explains the three levels and the defaults, findable from Settings search", async () => {
  await render();
  const levels = container.querySelector('[data-setting-key="productionGuard"]')!;
  expect([...levels.querySelectorAll(".guard-level")].map((badge) => badge.textContent)).toEqual(["Production protected", "Reviewed execution", "Trusted development"]);
  expect(levels.textContent).toContain("AI never runs a command here");
  expect(container.textContent).toContain("Commands you type yourself are never affected.");
  expect(container.textContent).toContain("an SSH host, Kubernetes context, cloud profile, Terraform workspace or other target is Reviewed execution");
  expect(container.querySelector('[data-setting-key="productionGuardAssignments"]')).not.toBeNull();
  expect(container.textContent).toContain("No targets are assigned.");
});

it("assigns a folder by keyboard and lists it", async () => {
  await render();
  await choose(field("Folder"), "/srv/app/");
  await choose(field("Level"), "protected");
  await submit();
  expect(assigned()).toEqual([{ kind: "workspace", value: "/srv/app", level: "protected" }]);
  const row = container.querySelector(".guard-assignment")!;
  expect(row.textContent).toContain("Workspace folder");
  expect(row.textContent).toContain("/srv/app");
  expect(row.querySelector("select")!.getAttribute("aria-label")).toBe("Protection level for Workspace folder /srv/app");
  expect(container.querySelector('[role="status"]')!.textContent).toBe("Workspace folder /srv/app is now Production protected.");
  expect((field("Folder") as HTMLInputElement).value).toBe("");
});

it("explains a value it cannot store and keeps the draft", async () => {
  await render();
  await choose(field("Folder"), "srv/app");
  await submit();
  expect(assigned()).toEqual([]);
  const error = form().querySelector('[role="alert"]')!;
  expect(error.textContent).toBe("Enter an absolute folder path, such as /srv/app.");
  expect(field("Folder").getAttribute("aria-invalid")).toBe("true");
  expect(field("Folder").getAttribute("aria-describedby")).toBe(error.id);
  expect((field("Folder") as HTMLInputElement).value).toBe("srv/app");
});

it("assigns a cloud profile with its provider and another target with its category", async () => {
  await render();
  await choose(field("Target") as HTMLSelectElement, "cloud-profile");
  await choose(field("Provider") as HTMLSelectElement, "gcloud");
  await choose(field("Name"), "billing-prod");
  await choose(field("Level") as HTMLSelectElement, "reviewed");
  await submit();
  await choose(field("Target") as HTMLSelectElement, "other");
  await choose(field("Category") as HTMLSelectElement, "database");
  await choose(field("Name"), "orders-db.example.invalid");
  await submit();
  expect(assigned()).toEqual([
    { kind: "cloud-profile", value: "billing-prod", scope: "gcloud", level: "reviewed" },
    { kind: "other", value: "orders-db.example.invalid", scope: "database", level: "reviewed" },
  ]);
  expect([...container.querySelectorAll(".guard-assignment-kind")].map((item) => item.textContent)).toEqual(["Google Cloud project or configuration", "Database host"]);
});

it("changes a level in place and removes an assignment, keeping the keyboard in the section", async () => {
  store.prefs.productionGuardAssignments = [
    { kind: "ssh-host", value: "relay.example.invalid", level: "reviewed" },
    { kind: "kubernetes-context", value: "staging", level: "trusted" },
  ];
  await render();
  const first = container.querySelector<HTMLSelectElement>('select[aria-label="Protection level for SSH host relay.example.invalid"]')!;
  await choose(first, "protected");
  expect(assigned()).toEqual([
    { kind: "ssh-host", value: "relay.example.invalid", level: "protected" },
    { kind: "kubernetes-context", value: "staging", level: "trusted" },
  ]);
  const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Remove Kubernetes context staging"]')!;
  remove.focus();
  await act(async () => remove.click());
  expect(assigned()).toEqual([{ kind: "ssh-host", value: "relay.example.invalid", level: "protected" }]);
  expect(container.querySelector('[role="status"]')!.textContent).toBe("Removed Kubernetes context staging. It uses the default again.");
  expect(document.activeElement).toBe(field("Target"));
});
