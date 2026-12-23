/* Phase 08C: output capture and bounding served only the removed "Remember
   this fix" feature and were removed with it. The scope tracker stays: it
   decides whether a terminal is local for the welcome banner. */
/** Dedicated provenance survives the registry's active-shell UI flag resetting
 * on OSC 133 D. Unknown or same-host SSH provenance fails closed. */
export class CommandOutputScopeTracker {
  private localHost: string | null = null;
  private cwdHost: string | null = null;
  private remoteEntered = false;
  private remoteConfirmed = false;
  private cwdUri: string | null = null;
  private generation = 0;

  observeCwd(uri: string, isRemote: boolean): boolean {
    if (this.cwdUri !== uri) this.generation++;
    this.cwdUri = uri;
    const host = /^file:\/\/([^/]+)\//.exec(uri)?.[1] ?? null;
    const changed = host !== this.cwdHost;
    this.cwdHost = host;
    if (!this.localHost && !isRemote && !this.remoteEntered) this.localHost = host;
    if (this.remoteEntered && this.localHost && host) {
      if (host !== this.localHost) this.remoteConfirmed = true;
      else if (this.remoteConfirmed) { this.remoteEntered = false; this.remoteConfirmed = false; }
    }
    return changed;
  }

  enterRemote(): void { this.generation++; this.remoteEntered = true; this.remoteConfirmed = false; }
  leaveRemote(): void { this.generation++; this.remoteEntered = false; this.remoteConfirmed = false; }
  getGeneration(): number { return this.generation; }

  /** undefined means there is not enough provenance to capture this run. */
  target(isRemote: boolean): string | null | undefined {
    if (!this.localHost || !this.cwdHost) return undefined;
    if (this.remoteEntered) return this.remoteConfirmed ? this.cwdHost : undefined;
    return !isRemote && this.cwdHost === this.localHost ? null : undefined;
  }
}
