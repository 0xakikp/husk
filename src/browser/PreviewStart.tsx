import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Clock01Icon, FolderOpenIcon, ServerStack01Icon } from "@hugeicons/core-free-icons";
import { listPorts, type PortListener } from "../ports/api";
import { serverName, useAllPorts } from "../terminal/portStore";
import { addressForField } from "./address";
import { forgetRecentPreviews, useRecentPreviews, type PreviewSource } from "./previewStore";

/**
 * A preview with no address yet. Everything here is already known to Glyph
 * (servers the terminals printed, recent previews) or found only when asked
 * (Scan listening ports reads this Mac's open ports; it sends nothing).
 * Nothing loads, and nothing leaves this Mac, until someone picks an address.
 */
export function PreviewStart({ onOpen, onPickFile }: {
  onOpen: (source: PreviewSource) => void;
  onPickFile: () => void;
}) {
  const detected = useAllPorts();
  const recent = useRecentPreviews();
  const [scan, setScan] = useState<{ state: "idle" | "scanning" | "done" | "failed"; found: PortListener[] }>({ state: "idle", found: [] });

  const servers = detected.flatMap((record) => record.urls.slice(0, 1).map((url) => ({
    url,
    name: serverName(record.command) ?? "Local server",
    command: record.command,
  })));
  const known = new Set(servers.map((server) => portOf(server.url)));
  const scanned = scan.found.filter((listener) => isLocalListener(listener) && !known.has(String(listener.port)));

  const runScan = async () => {
    setScan({ state: "scanning", found: [] });
    try {
      const found = await listPorts();
      const seen = new Set<number>();
      setScan({ state: "done", found: found.filter((listener) => !seen.has(listener.port) && !!seen.add(listener.port)).sort((a, b) => a.port - b.port) });
    } catch {
      setScan({ state: "failed", found: [] });
    }
  };

  return (
    <div className="preview-start">
      <div className="preview-start-inner">
        <h2>New preview</h2>
        <p className="preview-start-lede">Type an address above, or choose one below. Nothing loads until you do.</p>

        <section aria-labelledby="preview-start-servers">
          <h3 id="preview-start-servers"><HugeiconsIcon icon={ServerStack01Icon} size={13} strokeWidth={1.75} aria-hidden="true" />Local servers</h3>
          {servers.length ? (
            <ul>
              {servers.map((server) => (
                <li key={server.url}>
                  <button type="button" onClick={() => onOpen({ kind: "web", url: server.url })}>
                    <span className="preview-start-name">{server.name}</span>
                    <span className="preview-start-address">{addressForField(server.url)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="preview-start-empty">No terminal has printed a local server address yet.</p>}
          {scanned.length ? (
            <ul aria-label="Listening ports on this Mac">
              {scanned.map((listener) => {
                const url = `http://localhost:${listener.port}/`;
                return (
                  <li key={listener.port}>
                    <button type="button" onClick={() => onOpen({ kind: "web", url })}>
                      <span className="preview-start-name">{listener.command || "Listening port"}</span>
                      <span className="preview-start-address">localhost:{listener.port}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <div className="preview-start-actions">
            <button type="button" className="preview-start-link" onClick={() => void runScan()} disabled={scan.state === "scanning"}>
              {scan.state === "scanning" ? "Scanning…" : "Scan listening ports"}
            </button>
            {scan.state === "done" && !scanned.length ? <span role="status">No other local ports are listening.</span> : null}
            {scan.state === "failed" ? <span role="status">Glyph could not read the listening ports.</span> : null}
          </div>
        </section>

        <section aria-labelledby="preview-start-files">
          <h3 id="preview-start-files"><HugeiconsIcon icon={FolderOpenIcon} size={13} strokeWidth={1.75} aria-hidden="true" />Local files</h3>
          <p className="preview-start-empty">A local page can read only the files in its own folder.</p>
          <div className="preview-start-actions">
            <button type="button" className="preview-start-link" onClick={onPickFile}>Open an HTML file…</button>
          </div>
        </section>

        {recent.length ? (
          <section aria-labelledby="preview-start-recent">
            <h3 id="preview-start-recent"><HugeiconsIcon icon={Clock01Icon} size={13} strokeWidth={1.75} aria-hidden="true" />Recent</h3>
            <ul>
              {recent.map((entry) => {
                const address = entry.source.kind === "web" ? entry.source.url : entry.source.path;
                return (
                  <li key={address}>
                    <button type="button" onClick={() => onOpen(entry.source)}>
                      <span className="preview-start-name">{entry.title || addressForField(address)}</span>
                      <span className="preview-start-address">{entry.source.kind === "web" ? addressForField(address) : address}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="preview-start-actions">
              <button type="button" className="preview-start-link" onClick={forgetRecentPreviews}>Clear recent</button>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function portOf(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.port || (parsed.protocol === "https:" ? "443" : "80");
  } catch {
    return "";
  }
}

/** A listener a local preview can reach: on loopback or on every address. */
function isLocalListener(listener: PortListener): boolean {
  const address = listener.address.replace(/^\[|\]$/g, "").toLowerCase();
  return ["*", "0.0.0.0", "::", "127.0.0.1", "::1", "localhost"].includes(address) || address.startsWith("127.");
}
