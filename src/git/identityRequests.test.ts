import { afterEach, expect, it, vi } from "vitest";
import { onCommitIdentityRequest, requestCommitIdentity, takeCommitIdentityRequest } from "./identityRequests";

afterEach(() => { takeCommitIdentityRequest("/any"); });

it("hands a Command Center request to Source Control once, whatever it shows", () => {
  const heard = vi.fn(); const stop = onCommitIdentityRequest(heard);
  requestCommitIdentity();
  expect(heard).toHaveBeenCalledOnce();
  expect(takeCommitIdentityRequest(null)).toEqual({ kind: "details", root: null });
  expect(takeCommitIdentityRequest("/work/app")).toBeNull();
  stop(); requestCommitIdentity("form");
  expect(heard).toHaveBeenCalledOnce();
  expect(takeCommitIdentityRequest("/work/app")).toEqual({ kind: "form", root: null });
});

it("keeps a request that names a repository until Source Control shows one, then hands it over once", () => {
  requestCommitIdentity("account", "/work/app");
  // No repository shown (the workspace's list, or no folder): it waits.
  expect(takeCommitIdentityRequest(null)).toBeNull();
  expect(takeCommitIdentityRequest()).toBeNull();
  // Shown: handed over even to another repository, which then says so.
  expect(takeCommitIdentityRequest("/work/other")).toEqual({ kind: "account", root: "/work/app" });
  expect(takeCommitIdentityRequest("/work/app")).toBeNull();
  // A later request replaces a waiting one; an empty root names none.
  requestCommitIdentity("account", "/work/app"); requestCommitIdentity("account", "");
  expect(takeCommitIdentityRequest(null)).toEqual({ kind: "account", root: null });
});
