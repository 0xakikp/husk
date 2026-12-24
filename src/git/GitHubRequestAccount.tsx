import { useEffect, useState } from "react";
import { useAccountStore, type EffectiveAccount } from "../connections/accountAssignments";
import { repositoryRequestAccount, requestAccountText } from "./githubCli";

/* "Reads as …": the account Glyph's GitHub requests for a repository use,
   and where it comes from (PHASE10B §12). `used` is the account a finished
   request ran as; before one, the account it will use. */
export function GitHubRequestAccount({ repoRoot, host, used }: { repoRoot: string; host: string | null; used?: EffectiveAccount }) {
  const store = useAccountStore();
  const [read, setRead] = useState<{ key: string; value: EffectiveAccount | null } | null>(null);
  const key = `${repoRoot}\0${host ?? ""}`;
  useEffect(() => {
    let cancelled = false;
    repositoryRequestAccount(repoRoot, host).then(
      (value) => { if (!cancelled) setRead({ key, value }); },
      () => { if (!cancelled) setRead({ key, value: null }); },
    );
    return () => { cancelled = true; };
    // `store`: an assignment changed elsewhere (Settings, another window).
  }, [key, repoRoot, host, store]);
  const current = read?.key === key ? read : null;
  const shown = used ?? current?.value ?? null;
  return <>{shown ? `Reads as ${requestAccountText(shown)}.` : current ? "Glyph could not read which GitHub account this repository uses." : "Reading which GitHub account this repository uses…"}</>;
}
