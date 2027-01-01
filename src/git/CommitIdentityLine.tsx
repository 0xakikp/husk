import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { UserIcon } from "@hugeicons/core-free-icons";
import { displayEntryName } from "../explorer/entryNames";
import { EXACT_INPUT } from "./exactInput";
import { accountSourceText, effectiveAccount, useAccountStore } from "../connections/accountAssignments";
import { activeLogin, identitiesMismatch, pushIdentity, pushIdentityText, pushMismatchText } from "./repositoryIdentities";
import { effectiveName, type IdentitiesRead } from "./RepositoryAccountLine";
import {
  checkAuthor, cleanedAddress, readCommitIdentity, removeRemoteCredentials, setRepositoryAuthor, signingWithoutKey,
  type CommitIdentity, type RemoteAddress, type Signing, type ValueSource,
} from "./commitIdentity";

/* "Commits as …" at the head of the commit composer: the author Git would record, and
   on request how commits are signed and remotes reached, with the problems
   Git itself would hit. Corrections are offered, never applied unasked. */

export type IdentityProblem =
  | { kind: "author-missing" }
  | { kind: "author-fallback"; email: string }
  | { kind: "signing-without-key" }
  | { kind: "remote-credentials"; remote: string; push: boolean };

export function identityProblems(identity: CommitIdentity): IdentityProblem[] {
  const problems: IdentityProblem[] = [];
  if (identity.author.status === "missing") problems.push({ kind: "author-missing" });
  if (identity.author.status === "fallback") problems.push({ kind: "author-fallback", email: identity.author.email });
  if (signingWithoutKey(identity.signing)) problems.push({ kind: "signing-without-key" });
  for (const remote of identity.remotes ?? []) {
    if (remote.fetch.some((address) => address.credentials)) problems.push({ kind: "remote-credentials", remote: remote.name, push: false });
    if (remote.pushConfigured && remote.push.some((address) => address.credentials)) problems.push({ kind: "remote-credentials", remote: remote.name, push: true });
  }
  return problems;
}

const show = displayEntryName;
const person = (name: string, email: string) => `${show(name)} <${show(email)}>`;

export function sourceText(source: ValueSource, field: "name" | "email"): string {
  if (source.kind === "environment") return `${field === "name" ? "GIT_AUTHOR_NAME" : "GIT_AUTHOR_EMAIL"} in the environment Glyph started with`;
  if (source.kind === "fallback") return field === "name" ? "your account name on this computer" : "the EMAIL variable, or a guess from this computer’s user and host names";
  const where = source.scope === "local" ? "this repository’s config" : source.scope === "worktree" ? "this worktree’s config"
    : source.scope === "global" ? "global config" : source.scope === "system" ? "system config" : `${source.scope} config`;
  return `${where} (${show(source.origin)})`;
}

export function signingText(signing: Signing): string {
  if (!signing.on) return "Not signed";
  const format = signing.format === "ssh" ? "SSH" : signing.format === "x509" ? "X.509" : "OpenPGP";
  if (!signing.key) return signing.keyCommand ? `Signed with ${format}, key from gpg.ssh.defaultKeyCommand` : signing.format === "ssh" ? `Signed with SSH, no key set` : `Signed with ${format}, default key`;
  // A literal public key is not secret, but long: name its kind only.
  const literal = /^key::/.test(signing.key) || /^(ssh-|ecdsa-|sk-)/.test(signing.key);
  return `Signed with ${format}, ${literal ? "a key written in config" : `key ${show(signing.key)}`}`;
}

const TRANSPORT: Record<RemoteAddress["transport"], string> = {
  https: "HTTPS", http: "HTTP, unencrypted", ssh: "SSH", git: "the Git protocol, unencrypted", file: "a folder on this computer", local: "a folder on this computer", other: "another transport",
};
export function addressText(address: RemoteAddress): string {
  const where = address.host && address.transport !== "local" && address.transport !== "file" ? `${show(address.host)} over ${TRANSPORT[address.transport]}` : TRANSPORT[address.transport];
  return address.credentials ? `${where}, with a password or token in the address` : where;
}

/* The line names the author; the address and where both come from are in
   the details. An address Git would take from outside its config stays on
   the line, beside its warning: it is what a commit would record. */
const authorLine = (identity: CommitIdentity) => identity.author.status === "missing" ? "No commit author set"
  : identity.author.status === "fallback" ? `Commits as ${person(identity.author.name, identity.author.email)} · not set in Git config`
  : `Commits as ${show(identity.author.name)}`;

type AuthorForm = { name: string; email: string; error: string | null; saving: boolean };
type Removal = { remote: string; push: boolean; address: string | null; error: string | null; busy: boolean };

/** Open the details ("details", from the Command Center) or the details with
 *  the author form ("form", from the commit question). */
export type IdentityRequest = "details" | "form";

export function CommitIdentityLine({ repoRoot, version, disabled, request, onRequestHandled, identities, onReloadIdentities }: {
  repoRoot: string;
  /** Changed after each commit attempt: read again. */
  version: number;
  disabled: boolean;
  /** Handled once, then cleared by the owner through `onRequestHandled`, so
   *  a remount (after a folder that is not a repository) never repeats it. */
  request: IdentityRequest | null;
  onRequestHandled: () => void;
  /** The GitHub account and how pushes sign in (PHASE10B §12), read by the
   *  owner; read again through `onReloadIdentities` when the details open. */
  identities?: IdentitiesRead | null;
  onReloadIdentities?: () => void;
}) {
  const store = useAccountStore();
  const [read, setRead] = useState<{ root: string; value: CommitIdentity | null; error: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [readVersion, setReadVersion] = useState(0);
  const [form, setForm] = useState<AuthorForm | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const detailsId = useId();
  const removalId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const removalRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    readCommitIdentity(repoRoot).then(
      (value) => { if (!cancelled) setRead({ root: repoRoot, value, error: null }); },
      (cause) => { if (!cancelled) setRead({ root: repoRoot, value: null, error: cause instanceof Error ? cause.message : String(cause) }); },
    );
    return () => { cancelled = true; };
  }, [repoRoot, version, readVersion]);
  // Another repository starts closed, with nothing half-done carried over.
  useEffect(() => { setOpen(false); setForm(null); setRemoval(null); }, [repoRoot]);

  const current = read?.root === repoRoot ? read : null;
  const identity = current?.value ?? null;
  const problems = identity ? identityProblems(identity) : [];

  const openForm = () => {
    const author = identity?.author;
    // A fallback email is exactly what this replaces: never offered back.
    setForm({ name: author && author.status !== "missing" ? author.name : "", email: author?.status === "set" ? author.email : "", error: null, saving: false });
    setRemoval(null);
  };
  useEffect(() => {
    if (!request) return;
    setOpen(true); setReadVersion((value) => value + 1); onReloadIdentities?.();
    if (request === "form") openForm();
    // Focus stays where the Command Center hands it back, as with "Open
    // source control": the palette is modal while the command runs, and it
    // restores focus after closing.
    else { setForm(null); setRemoval(null); toggleRef.current?.scrollIntoView?.({ block: "nearest" }); }
    onRequestHandled();
    // Only a new request opens the details.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);
  useEffect(() => { if (form && !form.saving && !form.error) nameRef.current?.focus(); }, [form !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (removal) removalRef.current?.focus(); }, [removal?.remote, removal?.push]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    // Opening reads again: config may have changed in a terminal.
    if (!open) { setReadVersion((value) => value + 1); onReloadIdentities?.(); }
    setOpen(!open); setForm(null); setRemoval(null);
  };
  const saveAuthor = async () => {
    if (!form || form.saving) return;
    const problem = checkAuthor(form.name, form.email);
    if (problem) { setForm({ ...form, error: problem }); return; }
    setForm({ ...form, saving: true, error: null });
    try {
      await setRepositoryAuthor(repoRoot, form.name, form.email);
      setForm(null); setReadVersion((value) => value + 1);
    } catch (cause) {
      setForm({ ...form, saving: false, error: cause instanceof Error ? cause.message : String(cause) });
    }
  };
  const askRemoval = async (remote: string, push: boolean) => {
    setForm(null);
    setRemoval({ remote, push, address: null, error: null, busy: true });
    try {
      const address = await cleanedAddress(repoRoot, remote, push);
      setRemoval({ remote, push, address, error: address ? null : `Glyph cannot remove it here. Edit ${remote}’s address in a terminal with git remote set-url.`, busy: false });
    } catch (cause) {
      setRemoval({ remote, push, address: null, error: cause instanceof Error ? cause.message : String(cause), busy: false });
    }
  };
  const confirmRemoval = async () => {
    if (!removal?.address || removal.busy) return;
    setRemoval({ ...removal, busy: true, error: null });
    try {
      await removeRemoteCredentials(repoRoot, removal.remote, removal.push);
      setRemoval(null); setReadVersion((value) => value + 1);
    } catch (cause) {
      setRemoval({ ...removal, busy: false, error: cause instanceof Error ? cause.message : String(cause) });
    }
  };
  const closeOnEscape = (close: () => void) => (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault(); event.stopPropagation(); close(); toggleRef.current?.focus();
  };

  const line = current?.error ? "Could not read the commit author" : identity ? authorLine(identity) : "Reading the commit author…";
  const count = problems.length;
  return <div className="git-identity">
    <button type="button" ref={toggleRef} className="git-identity-toggle" data-problem={count > 0 || undefined} aria-expanded={open} aria-controls={detailsId}
      title={identity && identity.author.status !== "missing" ? `${identity.author.status === "fallback" ? line : `Commits as ${person(identity.author.name, identity.author.email)}`}. Show where it comes from, signing and remotes.` : "Show the commit author, signing and remotes"} onClick={toggle}>
      <HugeiconsIcon icon={UserIcon} size={14} strokeWidth={1.7} aria-hidden="true" focusable="false" /><span className="git-identity-text">{line}</span><span className="git-identity-chevron" aria-hidden="true">⌄</span>{count > 0 && <span className="git-identity-count">{count === 1 ? "1 problem" : `${count} problems`}</span>}
    </button>
    {open && <div id={detailsId} className="git-identity-details" role="region" aria-label="Commit identity">
      {current?.error && <p className="git-warning" role="alert">{current.error}</p>}
      {identity && <>
        {problems.map((problem) => <div key={`${problem.kind}:${"remote" in problem ? `${problem.remote}:${problem.push}` : ""}`} className="git-identity-problem">
          <p className="git-warning">{problemText(problem)}</p>
          {(problem.kind === "author-missing" || problem.kind === "author-fallback") && !form &&
            <button type="button" className="git-text-button" disabled={disabled} onClick={openForm}>Set an author for this repository…</button>}
          {problem.kind === "remote-credentials" && !(removal?.remote === problem.remote && removal.push === problem.push) &&
            <button type="button" className="git-text-button" disabled={disabled} onClick={() => void askRemoval(problem.remote, problem.push)}>Remove it from the address…</button>}
        </div>)}
        {form && <form className="git-identity-form" aria-label="Author for this repository" noValidate onKeyDown={closeOnEscape(() => setForm(null))}
          onSubmit={(event) => { event.preventDefault(); void saveAuthor(); }}>
          <label>Name<input {...EXACT_INPUT} ref={nameRef} value={form.name} disabled={form.saving} onChange={(event) => setForm({ ...form, name: event.target.value, error: null })} /></label>
          <label>Email<input {...EXACT_INPUT} type="email" value={form.email} disabled={form.saving} onChange={(event) => setForm({ ...form, email: event.target.value, error: null })} /></label>
          <p className="git-operation-note">Saved in this repository’s config and shared by its worktrees. Your global config is not changed.</p>
          {form.error && <p className="git-warning" role="alert">{form.error}</p>}
          <div className="git-operation-confirm">
            <button type="submit" className="git-button" disabled={disabled || form.saving}>{form.saving ? "Saving…" : "Save for this repository"}</button>
            <button type="button" className="git-button" onClick={() => { setForm(null); toggleRef.current?.focus(); }}>Cancel</button>
          </div>
        </form>}
        {removal && <div className="git-operation-note git-push-ask" role="group" aria-labelledby={removalId} tabIndex={-1} ref={removalRef}
          onKeyDown={closeOnEscape(() => setRemoval(null))}>
          <p id={removalId}><strong>Remove the password or token from {show(removal.remote)}’s {removal.push ? "push " : ""}address?</strong>{" "}
            {removal.address ? <>It will be saved as <code>{show(removal.address)}</code>. Git then asks your credential helper or SSH when it needs to sign in.</> : removal.busy ? "Reading the address…" : null}</p>
          {removal.error && <p className="git-warning" role="alert">{removal.error}</p>}
          <div className="git-operation-confirm">
            {removal.address && <button type="button" className="git-button" disabled={disabled || removal.busy} onClick={() => void confirmRemoval()}>Remove password or token</button>}
            <button type="button" className="git-button" onClick={() => { setRemoval(null); toggleRef.current?.focus(); }}>Cancel</button>
          </div>
        </div>}
        <dl>
          <dt>Author</dt>
          <dd>{identity.author.status === "missing" ? "None: Git will refuse to commit"
            : <>{person(identity.author.name, identity.author.email)}<span className="git-identity-source">{authorSources(identity.author.nameSource, identity.author.emailSource)}</span></>}</dd>
          <dt>Signing</dt>
          <dd>{signingText(identity.signing)}{identity.signing.on && identity.signing.keySource ? <span className="git-identity-source">From {sourceText(identity.signing.keySource, "email")}</span> : null}</dd>
          <dt>Remotes</dt>
          <dd>{identity.remotes === null ? "Could not be read" : identity.remotes.length === 0 ? "None" : identity.remotes.map((remote) => <span key={remote.name} className="git-identity-remote">
            {show(remote.name)} · {remote.fetch.map(addressText).join("; ") || "no address"}
            {remote.pushConfigured && <> · push: {remote.push.map(addressText).join("; ")}</>}
          </span>)}</dd>
          {identities !== undefined && <AccountRows read={identities} store={store} />}
        </dl>
        {identity.author.status === "set" && !form &&
          <div><button type="button" className="git-text-button git-identity-change" disabled={disabled} onClick={openForm}>Change the author for this repository…</button></div>}
        <p className="git-operation-note">The commit author, a GitHub account and the way Git reaches a remote are separate. Glyph changes none of them without asking.</p>
      </>}
    </div>}
  </div>;
}

/** The GitHub account Glyph's requests use, and who a push signs in as. */
function AccountRows({ read, store }: { read: IdentitiesRead | null; store: ReturnType<typeof useAccountStore> }) {
  const identities = read?.value ?? null;
  const key = identities?.key ?? null;
  const host = key?.remote.host ?? null;
  const effective = identities && key && host ? effectiveAccount(key, host, activeLogin(identities.active, host), store) : null;
  const mismatch = identities ? identitiesMismatch(identities, store) : null;
  return <>
    <dt>GitHub</dt>
    <dd>{!read ? "Reading…" : read.error ? "Could not be read" : effective
      ? <>{effectiveName(effective, store.accounts)}<span className="git-identity-source">{accountSourceText(effective)[0].toUpperCase()}{accountSourceText(effective).slice(1)}. Used for Glyph’s GitHub requests only.</span></>
      : identities?.otherRemotes ? "No GitHub remote Glyph recognises" : "No GitHub remote"}</dd>
    {identities?.transport && <>
      <dt>Pushes</dt>
      <dd>{pushIdentityText(pushIdentity(identities.transport, identities.active), identities.transport, store.accounts)}
        {mismatch && <span className="git-warning">{pushMismatchText(mismatch, store.accounts)}</span>}</dd>
    </>}
  </>;
}

function authorSources(name: ValueSource, email: ValueSource): string {
  const nameFrom = sourceText(name, "name"), emailFrom = sourceText(email, "email");
  return nameFrom === emailFrom ? `From ${nameFrom}` : `Name from ${nameFrom}; email from ${emailFrom}`;
}

export function problemText(problem: IdentityProblem): string {
  switch (problem.kind) {
    case "author-missing": return "Git will refuse to commit here until an author name and email are set in Git config.";
    case "author-fallback": return `No email is set in Git config, so Git would record ${show(problem.email)}, taken from the EMAIL variable or guessed from this computer’s user and host names. Pushed commits keep it.`;
    case "signing-without-key": return "Commits here must be signed with an SSH key, but none is set (user.signingKey). Git will refuse to commit until one is set or commit.gpgSign is turned off.";
    case "remote-credentials": return `${show(problem.remote)}’s ${problem.push ? "push " : ""}address includes a password or token. Git keeps it as plain text in this repository’s config.`;
  }
}
