import { useState, useEffect, useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CheckmarkCircle01Icon,
  ArrowRight01Icon,
  CloudIcon,
} from "@hugeicons/core-free-icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Modal } from "@/components/Modal";
import { CompactButton, CompactForm, CompactInput, CompactLabel } from "@/components/compact-form";
import { getPrefs, setPrefs, testConnection } from "./api";
import { toast } from "@/toast";
import "./tailscale.css";

export function TailscaleSettingsDialog({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [apiKey, setApiKey] = useState("");
  // A key set earlier this session stays on the native side; empty keeps it.
  const [hasKey, setHasKey] = useState(false);
  const [tailnet, setTailnet] = useState("");
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const inFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getPrefs().then((prefs) => {
      if (cancelled) return;
      if (prefs) {
        setHasKey(prefs.has_key);
        setTailnet(prefs.tailnet);
      }
    }).catch(() => {
      if (!cancelled) toast({ title: "Could not load Tailscale settings", variant: "error" });
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const ready = (apiKey.trim() !== "" || hasKey) && tailnet.trim() !== "";

  const handleTest = async () => {
    if (inFlight.current || loading) return;
    if (!ready) {
      toast({ title: "Please fill in both fields", variant: "error" });
      return;
    }
    inFlight.current = true;
    setTesting(true);
    try {
      await setPrefs({ api_key: apiKey.trim(), tailnet: tailnet.trim() });
      const ok = await testConnection();
      if (ok) {
        toast({ title: "Connection successful!", variant: "success" });
        onSaved?.();
      } else {
        toast({ title: "Connection failed. Check your API key and tailnet name.", variant: "error" });
      }
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "Connection failed", variant: "error" });
    } finally {
      setTesting(false);
      inFlight.current = false;
    }
  };

  const handleSave = async () => {
    if (inFlight.current || loading) return;
    if (!ready) {
      toast({ title: "Please fill in both fields", variant: "error" });
      return;
    }
    inFlight.current = true;
    setSaving(true);
    try {
      await setPrefs({ api_key: apiKey.trim(), tailnet: tailnet.trim() });
      toast({ title: "Tailscale settings set for this session", variant: "success" });
      onSaved?.();
      onClose();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "Failed to save", variant: "error" });
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  };

  return (
    <Modal title="Tailscale settings" icon={CloudIcon} compact onClose={onClose} className="max-w-md">
      <CompactForm className="tailscale-settings">
        <div className="tailscale-settings-field">
          <CompactLabel htmlFor="tailnet-name">Tailnet</CompactLabel>
          <CompactInput
            id="tailnet-name"
            value={tailnet}
            onChange={(e) => setTailnet(e.target.value)}
            placeholder="your-tailnet.ts.net or your-tailnet"
            disabled={loading || testing || saving}
            autoCapitalize="none"
            spellCheck={false}
          />
          <p className="tailscale-settings-note">
            Your tailnet name (e.g., "example.ts.net" or just "example")
          </p>
        </div>

        <div className="tailscale-settings-field">
          <CompactLabel htmlFor="api-key">API key</CompactLabel>
          <CompactInput
            id="api-key"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={hasKey ? "Set for this session; enter a new key to replace it" : "tskey-api-..."}
            disabled={loading || testing || saving}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          <p className="tailscale-settings-note">
            Generate at{" "}
            <a
              href="https://login.tailscale.com/admin/settings/keys"
              rel="noopener noreferrer"
              className="text-primary hover:underline"
              onClick={(event) => {
                event.preventDefault();
                openUrl(event.currentTarget.href).catch(() => toast({ title: "Could not open the Tailscale admin console", variant: "error" }));
              }}
            >
              Tailscale admin console
            </a>
          </p>
        </div>
        <p className="tailscale-settings-note">Save &amp; test stores these settings before checking API access. Glyph keeps the key in memory until you quit; it is never written to disk or shown again.</p>
      </CompactForm>

      <div className="tailscale-settings-actions">
        <CompactButton
          onClick={handleTest}
          disabled={loading || testing || saving || !ready}
        >
          <HugeiconsIcon icon={CheckmarkCircle01Icon} size={14} className="mr-1.5" />
          {testing ? "Testing…" : "Save & test"}
        </CompactButton>
        <CompactButton
          variant="primary"
          onClick={handleSave}
          disabled={loading || testing || saving || !ready}
        >
          <HugeiconsIcon icon={ArrowRight01Icon} size={14} className="mr-1.5" />
          {saving ? "Saving..." : "Save"}
        </CompactButton>
      </div>
    </Modal>
  );
}
