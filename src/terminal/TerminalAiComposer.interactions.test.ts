import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// As committed: a Windows checkout may turn LF into CRLF.
const source = readFileSync(new URL("./TerminalAiComposer.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

it("routes New conversation to creation, not destructive clearing", () => {
  const header = source.slice(source.indexOf('<div className="composer-header">'), source.indexOf("{terminalWorkspaceMoved &&"));
  expect(header).toContain("onClick={createConversation}");
  expect(header).not.toContain("onClick={newSession}");
  expect(source).toContain('if (variant === "full") createFullComposerConversation(getSession(sessionId));');
  expect(source).toContain("else createDockedChat();");
  expect(source).toContain('desc: "Clear this conversation and its draft"');
});

it("connects slash selection to the input without taking keyboard focus", () => {
  expect(source).toContain('role="listbox" aria-label="Composer commands"');
  expect(source).toContain('role="option"');
  expect(source).toContain("aria-selected={idx === slashIndex}");
  expect(source).toContain("aria-activedescendant={slashOpen && filteredSlash[slashIndex]");
  expect(source).toContain("revealComposerOption(option)");
  expect(source).toContain('"--composer-slash-max-height"');
});

it("offers a non-resizing full-chat Latest overlay and reports clipboard errors", () => {
  const wrapper = source.slice(source.indexOf('<div ref={slashPaletteRef} className="composer-input-wrapper">'));
  expect(wrapper).toContain('variant === "full" && transcript.awayFromLatest && messages.length > 0 && !slashOpen');
  expect(wrapper).toContain('className="composer-latest-response" onMouseDown={(event) => event.preventDefault()}');
  expect(source).toContain('toast({ title: "Could not copy message", variant: "error" });');
  expect(source).toContain('full={variant === "full"} streaming={Boolean(msg.streaming)}');
});

it("restores focus only when the disappearing Latest control owned keyboard focus", () => {
  const control = source.slice(source.indexOf('className="composer-latest-response"'), source.indexOf('Latest response <span'));
  expect(control).toContain("const restoreInputFocus = document.activeElement === event.currentTarget;");
  expect(control.indexOf("const restoreInputFocus")).toBeLessThan(control.indexOf("transcript.followLatest();"));
  expect(control).toContain("if (restoreInputFocus) textareaRef.current?.focus({ preventScroll: true });");
});

it("consumes slash actions through the same handler for keyboard and mouse", () => {
  expect(source).toContain("onClick={() => chooseSlashCommand(idx)}");
  expect(source).toContain('else if (action === "choose") chooseSlashCommand(slashIndex);');
  const handler = source.slice(source.indexOf("const chooseSlashCommand ="), source.indexOf("useEffect(() =>", source.indexOf("const chooseSlashCommand =")));
  expect(handler).toContain('if (command.clearInput) setInput("");');
  expect(handler.indexOf('setInput("")')).toBeLessThan(handler.indexOf("command.run();"));
  expect(handler.slice(handler.indexOf("command.run();"))).not.toContain("setInput(");
  expect(handler).not.toContain("setTimeout");
  expect(handler).toContain("if (command.focusInput !== false) textareaRef.current?.focus({ preventScroll: true });");
});

it("preserves prompt-template/project content and leaves picker focus alone", () => {
  for (const id of ["/agent", "/attach", "/output", "/project"]) {
    const command = source.split("\n").find((line) => line.includes(`id: "${id}"`));
    expect(command).toContain("clearInput: true");
    expect(command).toContain("focusInput: false");
  }
  const template = source.slice(source.indexOf("templates.forEach((t) =>"), source.indexOf("agents.forEach((a) =>"));
  expect(template).toContain("run: () => setInput(t.prompt)");
  expect(template).not.toContain("clearInput: true");
  const agents = source.slice(source.indexOf("agents.forEach((a) =>"), source.indexOf("return base;", source.indexOf("agents.forEach((a) =>")));
  expect(agents).toContain("clearInput: true");
  expect(agents).toContain("run: () => setActiveAgent(a.id)");
  expect(source).toContain("prepareProjectLens(PROJECT_LENS_ORIENTATION_PROMPT, true)");
});

it("attaches a pane for Ask about this pane through the reviewed attach path, after focus settles", () => {
  const handler = source.slice(source.indexOf("return registerComposerOpen((text, options) => {"), source.indexOf("sessionId in deps is load-bearing"));
  expect(handler).toContain("if (options?.attachTerminal) {");
  expect(handler).toContain("setTerminalAttachRequest((count) => count + 1);");
  expect(handler).not.toContain("handleSend");
  const effect = source.slice(source.indexOf("if (terminalAttachRequest === handledTerminalAttach.current) return;"), source.indexOf("const sessionGroups = useMemo"));
  expect(effect).toContain("attachCurrentTerminal();");
  expect(effect).toContain("[terminalAttachRequest, attachCurrentTerminal]");
});

it("takes the keyboard on a focus request only through the ownership rules, or brings its detached chat forward", () => {
  const handler = source.slice(source.indexOf("return registerComposerFocus(() => {"), source.indexOf("}, []);", source.indexOf("return registerComposerFocus(() => {")));
  expect(source).toContain("if (!registerToggle) return;\n    return registerComposerFocus(() => {");
  expect(handler).toContain("if (chat) { if (chat.owner === owner) chat.focus(); return; }");
  expect(handler).toContain("if (!modalOwnsInput(panelRef.current)) textareaRef.current?.focus({ preventScroll: true });");
  expect(handler).not.toMatch(/setTimeout|setOpen/);
});

it("takes and returns the keyboard through the shared ownership rules, never on a timer", () => {
  const block = source.slice(source.indexOf("const returnFocusRef = useRef<HTMLElement | null>(null);"), source.indexOf("}, [open, registerSend]);"));
  expect(block).toContain("useLayoutEffect(() => {");
  expect(block).toContain("returnFocusRef.current = captureReturnFocus(panelRef.current);");
  expect(block).toContain("if (!modalOwnsInput(panelRef.current)) textareaRef.current?.focus({ preventScroll: true });");
  expect(block).toContain("if (surfaceOwnsInput(panelRef.current)) restoreInputOwner(previous, registerSend ? focusActiveTerminal : undefined);");
  expect(block).not.toContain("setTimeout");
  expect(source).not.toContain("setTimeout(() => textareaRef.current?.focus(), 80)");
});

it("sends to a provider only from the composer's own Enter or Send", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  expect(app).toContain("setAiQueryListener((query) => {\n      openComposer(query);");
  expect(app).not.toContain("sendToComposer(");
});

it("turns off autocorrect so commands are not rewritten and Escape is not swallowed", () => {
  const textarea = source.slice(source.indexOf('className="composer-textarea"'), source.indexOf("</div>", source.indexOf('className="composer-textarea"')));
  expect(textarea).toContain('autoCorrect="off"');
  expect(textarea).toContain('autoCapitalize="off"');
});

it("follows a saved side width that changes outside a drag, so keyboard resizing moves the panel", () => {
  const sync = source.slice(source.indexOf("const saved = prefs.aiComposerSideWidth;"), source.indexOf("}, [prefs.aiComposerSideWidth]);"));
  expect(sync).toContain("if (sideDraggingRef.current || typeof saved !== \"number\") return;");
  expect(sync).toContain("setSideWidth(saved);");
  const handle = source.slice(source.indexOf('className="composer-resize-handle-side"'), source.indexOf("{dragOver &&", source.indexOf('className="composer-resize-handle-side"')));
  expect(handle).toContain('role="separator"');
  expect(handle).toContain("tabIndex={0}");
  expect(handle).toContain("sideResizeKey(event.key, event.shiftKey, dockLeft ? \"left\" : \"right\", sideLayout.width, sideLayout.max)");
});

it("attaches a parked command and its draft to a detached chat instead of dropping them", () => {
  const open = source.slice(source.indexOf("return registerComposerOpen((text, options) => {"), source.indexOf("/* sessionId in deps is load-bearing"));
  expect(open).toContain("if (chat && chat.owner !== owner) return;");
  expect(open).toContain("if (!chat) setOpen(true);");
  expect(open).not.toContain("chat.focus(); return;");
  expect(open.indexOf("setAttachedRuns(")).toBeGreaterThan(0);
  expect(open.indexOf("setAttachedRuns(")).toBeLessThan(open.indexOf("chat?.focus();"));
  expect(open.indexOf("setInput(text);")).toBeLessThan(open.indexOf("chat?.focus();"));
});

it("routes every Run through the Production Guard review before writing", () => {
  // Only the three guarded call sites write a command.
  expect(source.match(/writeCommandToActiveTerminal\(/g)).toHaveLength(3);
  expect(source.match(/runComposerTerminalCommand\(/g)).toHaveLength(1);
  const review = source.slice(source.indexOf("const reviewAndRun = async"), source.indexOf("const runCommand = (command: string)"));
  expect(review).toContain("prepareExecutionReview(plan.command, askReviewOptions())");
  // Ask Glyph's Run, reviewed against the running task's repository (task provenance).
  const options = source.slice(source.indexOf("const askReviewOptions = ()"), source.indexOf("const reviewAndRun = async"));
  expect(options).toContain('return { path: "ask", terminalLabel: terminalLabel(), ...(task?.status === "running" && task.repository ? { expectRepository: task.repository.current } : {}) };');
  expect(review).toContain("const next = nextComposerRunStep(review);");
  expect(review.indexOf("const next = nextComposerRunStep(review);")).toBeLessThan(review.indexOf("writeCommandToActiveTerminal("));
  expect(review).toContain('if (next.kind === "write") { writeCommandToActiveTerminal(');
  const confirm = source.slice(source.indexOf("const confirmRun = async"), source.indexOf("const cancelRun = () =>"));
  expect(confirm).toContain('approval.review.decision.kind !== "approve"');
  expect(confirm).toContain("result = await reconfirmExecutionReview(approval.review, askReviewOptions())");
  expect(confirm.indexOf("reconfirmExecutionReview(approval.review")).toBeLessThan(confirm.indexOf("writeCommandToActiveTerminal("));
  expect(confirm).toContain("if (!result.ok || !isCurrentTerminalTarget(approval.target))");
  const supervised = source.slice(source.indexOf("const sendCommandToTerminal = "), source.indexOf("const reviewRequest = useRef(0);"));
  expect(supervised.indexOf("if (!supervisedWriteAllowed(planned.plan.command, options.review)) return \"blocked\";")).toBeGreaterThan(-1);
  expect(supervised.indexOf("supervisedWriteAllowed(")).toBeLessThan(supervised.indexOf("writeCommandToActiveTerminal("));
  expect(source).toContain("auto: mayAnalyzeAutomatically(getSession(sessionId).autoCommandFollowup !== false, review)");
  // The task continues in a changed repository only after a write that was approved and sent.
  expect(source).toContain('if (sent && review && task?.status === "running") recordTaskRepositoryFor(task.id, review, true);');
  expect(source.match(/recordTaskRepositoryFor\([^)]*, true\)/g)).toHaveLength(1);
});

/* Task provenance (Phase 10C): the repository is read when the task starts,
 * and the Pilot reviews its steps against the running task's record. */
it("records the task's repository at its start and hands the record to the Pilot", () => {
  const start = source.slice(source.indexOf("const startTaskMode = useCallback"), source.indexOf("const contextItems = useMemo"));
  expect(start).toContain("const repositoryRead = readRepositoryState(workspacePath);");
  expect(start).toContain("createAiTask(objective, workspacePath, { projectReady: Boolean(snapshot), repository })");
  expect(start.indexOf("const repository = await repositoryRead;")).toBeLessThan(start.indexOf("createAiTask("));
  expect(source).toContain('expectRepository={activeTask?.status === "running" ? activeTask.repository?.current ?? null : null}');
  // Automatic edits lapse for a reply after a change: the one flag that lets edits apply unreviewed.
  expect(source).toContain("&& (await autoApplyPolicyChecked(workspacePath)).allowed && !await taskEditsHeld();");
  expect(source.match(/autoApply: subscriptionAutoApplyActive/g)?.length).toBeGreaterThan(0);
  const held = source.slice(source.indexOf("const taskEditsHeld = useCallback"), source.indexOf("const setChatWorkspace = useCallback"));
  expect(held).toContain("const change = repositoryChange(task.repository.current, current);");
  expect(held).toContain('if (task?.status !== "running" || !task.repository) return null;');
});

/* Independent review of 92bd089 (Phase 10C): M1 and M2. */
it("drops a review whose terminal or folder changed while it ran, before deciding anything", () => {
  const review = source.slice(source.indexOf("const reviewAndRun = async"), source.indexOf("const runCommand = (command: string)"));
  const check = review.indexOf("if (!isCurrentTerminalTarget(target)) {");
  expect(check).toBeGreaterThan(review.indexOf("await prepareExecutionReview("));
  expect(check).toBeLessThan(review.indexOf("const next = nextComposerRunStep(review);"));
  expect(review.slice(check, review.indexOf("const next = nextComposerRunStep(review);"))).toContain("return;");
});

it("holds output the Guard flags out of the chat, with Share with AI on the result", () => {
  expect(source).toContain("hold: heldOutputReason(review),");
  const result = source.slice(source.indexOf('if (msg.kind === "command-result" || msg.kind === "integration-result") return ('), source.indexOf("const isUser = msg.role === \"user\";"));
  expect(result).toContain('{msg.kind === "command-result" ? <CommandResultShare sessionId={sessionId} messageId={msg.id} /> : null}');
});

it("stages a Production protected command only in the reviewed session, without Enter", () => {
  const stage = source.slice(source.indexOf("const stagePendingRun = async"), source.indexOf("const copyPendingRun = async"));
  expect(stage).toContain('approval.review.decision.kind !== "blocked" || !approval.review.decision.canStage');
  expect(stage).toContain("scope.scopeToken !== approval.review.binding.scopeToken || !isBindingCurrent(approval.review.binding).ok");
  expect(stage).toContain("await stageScreenCommand(leafId, scope, approval.plan.command);");
  expect(stage).not.toContain("writeCommandToActiveTerminal");
});

it("keeps AI edit auto-apply off where Production Guard does not trust the workspace", () => {
  expect(source).toContain("&& (await autoApplyPolicyChecked(workspacePath)).allowed && !await taskEditsHeld();");
  expect(source).toContain("aria-checked={subscriptionAutoApply && autoApplyGuard.allowed}");
});

/* Second review M1: held output is on screen in its terminal. */
it("attaches no scrollback from a terminal that shows held output, and offers to attach it anyway", () => {
  expect(source).toContain("const terminalHold = useHeldTerminalOutput(activeTerminalPtyId, sessionId);");
  const items = source.slice(source.indexOf("const contextItems = useMemo<AiContextItem[]>(() => {"), source.indexOf("const withheldContext = useMemo(() => {"));
  expect(items).toContain("if (includeTerminal && terminalMatchesScope && paneAllowsTerminal && !terminalHold) {");
  expect(items).toContain("sessionId, terminalHold]);");
  const withheld = source.slice(source.indexOf("const withheldContext = useMemo(() => {"), source.indexOf("const removeContextItem = useCallback("));
  expect(withheld).toContain("} else if (terminalHold) {");
  expect(withheld).toContain("reasons.push(TERMINAL_HELD_REASON);");
  const chip = source.slice(source.indexOf("{terminalHeldChip && ("), source.indexOf("{resumedChatNeedsTerminalChoice && ("));
  expect(chip).toContain("releaseHeldTerminalOutput(activeTerminalPtyId, sessionId)");
  expect(chip).toContain('aria-label="Terminal output held. Attach anyway, including the held output"');
  expect(source).toContain("{(chipItems.length > 0 || resumedChatNeedsTerminalChoice || terminalHeldChip) && (");
});

it("names no terminal beside Run in the full view, where none is in view, and reviews nothing there", () => {
  expect(source).toContain('const runTarget = useMemo(() => variant === "full" ? FULL_VIEW_RUN_TARGET : runTargetSummary(protectionAssignments, activeLeafId),');
  expect(source).toContain('text: "No terminal in view",');
  const run = source.slice(source.indexOf("const runCommand = (command: string) => {"), source.indexOf("const validateApprovalTarget"));
  expect(run).toContain('if (variant === "full") { notifyNoTerminalInView(); return; }');
  expect(run.indexOf("notifyNoTerminalInView()")).toBeLessThan(run.indexOf("planCommandRun(cmd)"));
});

it("names the workspace switches for assistive technology, not by their on/off text", () => {
  expect(source).toContain('role="switch"\n                      aria-label="Reviewable workspace edits"');
  expect(source).toContain('role="switch"\n                      aria-label="Auto-apply safe proposals"');
});

it("keeps Maximize and Restore in the persistent full-chat header, and guards Escape", () => {
  const header = source.slice(source.indexOf('<div className="composer-header">'), source.indexOf("{terminalWorkspaceMoved &&"));
  expect(header).toContain('{variant === "full" && onToggleMaximize && (');
  expect(header).toContain('aria-label={maximized ? "Restore workspace layout" : "Maximize Ask Glyph"}');
  expect(header).toContain("icon={maximized ? MinimizeScreenIcon : FullScreenIcon}");
  const escape = source.slice(source.indexOf("Escape restores a maximized Ask Glyph"), source.indexOf("}, [variant, maximized, onToggleMaximize"));
  for (const guard of ["event.defaultPrevented", "event.isComposing", "panelRef.current?.contains(target)", '[role="dialog"]', "agentDropdownOpen", "slashOpen", "previewChipId !== null", "busy || automaticBusy"]) {
    expect(escape, guard).toContain(guard);
  }
});

it("offers only Ask again on a reply that failed before any words, and states its notice beside a mark", () => {
  const foot = source.slice(source.indexOf('{!msg.streaming && <div className="msg-block-foot">'), source.indexOf("</div>}", source.indexOf('{!msg.streaming && <div className="msg-block-foot">')));
  expect(foot).toContain("{(isUser || msg.content.trim()) && <button");
  expect(foot).toContain("{!msg.streaming && msg.content.trim() && (");
  expect(foot).toContain('aria-label="Ask again"');
  expect(source).toContain('<p className="composer-workflow-status msg-notice" role="status">');
});

it("titles the panel in its identity capsule: still its heading, the Ask mark beside the name, the controls after it", () => {
  const header = source.slice(source.indexOf('<div className="composer-header">'), source.indexOf("{terminalWorkspaceMoved &&"));
  const title = header.slice(header.indexOf('<h2 className="composer-title"'), header.indexOf("</h2>") + "</h2>".length);
  expect(title).toContain('<h2 className="composer-title" onPointerEnter={titleWhenTruncated}>');
  expect(title).toContain("<GlyphActivity state={activity.state} size={16} />");
  expect(title).toContain('<span className="composer-title-text" data-identity-text="">{BRAND.ask}</span>');
  // No control inside the heading, and the header's controls still follow it.
  expect(title).not.toMatch(/<button|tabIndex|role=/);
  expect(header.indexOf("<h2")).toBeLessThan(header.indexOf('<div className="composer-header-actions">'));
  expect(source).toContain('import { titleWhenTruncated } from "../shell/PanelHeader";');
});

it("names every header control in the shared tooltip, labels Restore in words and keeps Taller apart from the AI tab", () => {
  const actions = source.slice(source.indexOf('<div className="composer-header-actions">'), source.indexOf("{terminalWorkspaceMoved &&"));
  expect(actions).not.toMatch(/\btitle=/);
  expect(actions.match(/<ComposerTip side="bottom"/g)?.length).toBeGreaterThanOrEqual(8);
  // Maximized, Restore is a word beside its glyph, with Escape and the Focus Mode chord.
  expect(actions).toContain('{maximized && <span aria-hidden="true">Restore</span>}');
  expect(actions).toContain("aria-keyshortcuts={maximized ? `Escape ${focusShortcutAria()}` : focusShortcutAria()}");
  // The bottom dock's height toggle is a chevron and a pressed state, never
  // a second full-screen glyph or a second "Expand chat".
  expect(actions).toContain("icon={expanded ? ArrowDown01Icon : ArrowUp01Icon}");
  expect(actions).toContain("aria-pressed={expanded}");
  expect(actions).not.toContain('aria-label="Expand chat"');
});

it("shows a failed project reading over a conversation, and never under another folder", () => {
  const refresh = source.slice(source.indexOf("const refreshProjectLens ="), source.indexOf("const prepareProjectLens ="));
  for (const settled of ["{\n        setProjectLens(snapshot);\n        setProjectLensError(null);", "setProjectLensError(error instanceof Error", "setProjectLensLoading(false)"]) {
    expect(refresh).toContain(`if (stillHere()) ${settled}`);
  }
  // A first reading that failed keeps the strip for local folders with workspace file tools on.
  expect(source).toContain("const localLensFailed = !lensHere && !remoteWorkspace && prefs.aiFileToolsEnabled && projectLensError !== null;");
  const strip = source.slice(source.indexOf("(lensHere || localLensFailed) ? ("), source.indexOf('className="composer-messages"'));
  expect(strip).toContain("error={projectLensError}");
  expect(strip).toContain("remoteHost={remoteWorkspace?.host}");
});

it("keeps one SSH folder object between renders, so its project is read once", () => {
  // Normalizing builds a new object each time; keyed on that, the reading
  // effect cleared its result and its error and started over on every render.
  expect(source).toContain("[remoteFolderHost, remoteFolderPath],");
  expect(source).not.toMatch(/const remoteWorkspace = normalizeRemoteWorkspace\(/);
});
