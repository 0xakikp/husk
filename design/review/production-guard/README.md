# Production Guard interim fixes evidence

Native captures from the isolated sandbox build on the synthetic `relay` workspace, in Carbon, with fixture shells and the AI fixture server only. The fixture logged each request, so what Glyph sent could be checked. The token in the terminal is a synthetic string, and no host was contacted. The fixes, the tests and the limits are in [PRODUCTION_GUARD.md](../../../docs/design-transformation/PRODUCTION_GUARD.md) §7. Images are 1× crops of window captures, with text metadata stripped.

| File | Shows |
|---|---|
| 01-active-pane-follows-keyboard-focus.png | Top: Terminal 3 is the active pane. Bottom: keyboard focus moved into Terminal 1 through the accessibility API, with no click, and Terminal 1 took the active role |
| 02-explain-holds-sensitive-output.png | Explain last error holds output with a bearer token behind "Analyze anyway". The fixture received no request until it was pressed |
| 03-suggest-leaves-sensitive-tail-out.png | Suggest command says the terminal's output was left out of the request. The request had no token. The red line is the fixture's canned multi-line reply being refused, as designed |
| 04-remote-diagnose-refuses-in-ssh.png | A stand-in SSH session to `fixture-relay` (a local subshell): Diagnose refuses to start because Glyph sees `ssh` as a running command. This is why the Pilot's SSH card could not be shown natively (§7, limits) |

## The 10C native checks (PHASE10C §13)

The same sandbox build, on synthetic folders under the sandbox home (`guard-fixture/prod` Production protected, `review` Reviewed execution, `dev` unassigned with a link `deploy -> ../prod`), a synthetic kubeconfig, and echo-only `kubectl` and `docker` shell functions. The AI fixture answered with commands written for each step and logged every request, which is how "nothing was sent" was checked. Nothing approved touched anything outside those folders. Results, fixes and limits are in [PHASE10C.md](../../../docs/design-transformation/PHASE10C.md) §13. Text metadata is stripped. Carbon, except 05.

| File | Shows |
|---|---|
| 05-permissions-four-appearances.png | Settings → Permissions with four assignments, in Carbon, Graphite, AMOLED Black and Light |
| 06-ask-glyph-protected-will-not-run.png | `ls` from Ask Glyph in the protected folder: Glyph will not run it; Insert at prompt, Copy and Cancel only |
| 07-approval-after-new-prompt-refused.png | `rm -rf build` in the trusted folder asked first; after Enter in the terminal, Approve said "Nothing ran. The terminal showed a new prompt since the review…" and showed the fresh card |
| 08-kubernetes-context-reviewed.png | `kubectl get pods` with the synthetic context `fixture-staging` assigned Reviewed execution: the card names the context and its namespace |
| 09-suggest-protected-insert-copy.png | Suggest command in the protected folder: Insert at prompt, Copy and Close only |
| 10-pilot-step-not-run-protected.png | Terminal Pilot's first step in the protected folder: not run, with Insert at prompt and Copy |
| 11-workflow-approval-after-new-prompt-refused.png | A saved workflow in the Reviewed folder: after Enter in the terminal, Approve and run workflow said nothing ran and why (fixed in this round; before, the runner had prepared the review again in silence) |
| 12-auto-apply-off-in-protected.png | The chat's workspace set to the protected folder: Auto-apply safe proposals is off and disabled, with the reason |
| 13-hidden-character-asks.png | `echo` with a zero-width space: shown as �, with the hidden-character note, and it asks instead of running |
| 14-zsh-comment-destructive.png | `ls # ; rm -rf build-fixture`: destructive, with the zsh `#` note. Not approved; the folder stayed |
| 15-retry-typed-not-run-reviewed.png | Retry on a failed `ls missing-fixture` in the Reviewed folder: the command waits at the prompt without Enter, with the toast "Typed at the prompt, not run" |
| 16-retry-refuses-hidden-characters.png | Retry on a failed command that contains a zero-width space: refused, nothing ran again |
| 17-reviewed-output-held.png | `ls` approved in the Reviewed folder: the result's placeholder says its output stays in the terminal; the next request carried none of it |
| 18-context-inspector-terminal-held.png | After `cat fixture.log` in the Reviewed folder: the context inspector lists the terminal under "Not attached", with the reason |
| 19-named-install-asks.png | `npm install fixture-package` asks in the trusted folder: install scripts run and Glyph cannot read them. Cancelled |
| 20-npm-test-runs-docker-privileged-asks.png | `npm test` (its script is `echo ok`) ran at once; `docker run --privileged fixture-image` asks |
| 21-link-into-protected-blocked.png | `cat deploy/app.conf` in the unassigned folder: blocked, because the link resolves into the protected folder |
| 22-protected-workflow-steps-typed.png | A two-step workflow in the protected folder: no Run; step 2 typed at the prompt stays marked Typed; typing step 1 while step 2 waits there is refused with the reason (fixed in this round) |
| 23-task-branch-changed-asks.png | Task provenance (PHASE10C §17): the branch changed from `main` to `fixture-feature` while the task ran, so Terminal steps' `pwd` asks, at Trusted development |
