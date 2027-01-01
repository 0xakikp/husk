import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useEffect, useRef, useState, useCallback } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  loadAccounts,
  saveAccounts,
  newAccountId,
  reorderAccounts,
  type TotpAccount,
} from "./store";
import { generateCode, parseSecretInput, generateQrDataUrl, parseTotpUri } from "./totp";
import { toast } from "@/toast";
import { cn } from "@/lib/utils";
import {
  PALETTE_CAPSULE,
  PALETTE_CHIP,
  PALETTE_ESC,
  PALETTE_FOOTER,
  PALETTE_HEADING,
  PALETTE_INPUT,
  PALETTE_ROW,
  PALETTE_SURFACE,
} from "@/components/paletteSurface";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFileBase64 } from "@/fs";
import jsQR from "jsqr";
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { copyMenuText } from "../components/copyMenuText";
import "./TotpDialog.css";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Search01Icon,
  Upload02Icon,
  Download02Icon,
  QrCodeIcon,
  PlusSignIcon,
  Cancel01Icon,
  PencilEdit02Icon,
  Copy01Icon,
} from "@hugeicons/core-free-icons";

/* ── Countdown progress bar ── */
function CountdownBar({ remaining }: { remaining: number }) {
  const pct = (remaining / 30) * 100;
  const color = remaining <= 5 ? "var(--destructive)" : remaining <= 10 ? "var(--status-warning)" : "var(--primary)";
  return (
    <div className="h-[3px] w-full overflow-hidden rounded-full bg-muted">
      <div
        className="totp-countdown"
        style={{ width: `${pct}%`, background: color }}
      />
    </div>
  );
}

/* ── QR display modal ── */
function QrModal({ account, onClose }: { account: TotpAccount; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    void generateQrDataUrl(account).then((value) => { if (current) setUrl(value); }, () => { if (current) setError(true); });
    return () => { current = false; };
  }, [account]);
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="totp-qr-backdrop" />
        <DialogPrimitive.Content className="totp-qr-dialog">
          <DialogPrimitive.Title>{account.issuer ? `${account.issuer} · ` : ""}{account.label}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="totp-qr-note">This QR code contains your sign-in secret. Keep it private.</DialogPrimitive.Description>
          {error ? <p role="alert">Could not display this QR code.</p> : url ? <img src={url} alt="Account setup QR code" /> : <span role="status">Generating…</span>}
          <DialogPrimitive.Close className="totp-quiet-button">Close</DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/* ── Account row ── */
function AccountRow({
  account,
  selected,
  onCopy,
  onDelete,
  onEdit,
  onShowQr,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  account: TotpAccount;
  selected?: boolean;
  onCopy: (code: string) => void;
  onDelete: (id: string) => void;
  onEdit: (id: string, label: string) => void;
  onShowQr: (account: TotpAccount) => void;
  onDragStart: (id: string) => void;
  onDragOver: (e: React.DragEvent, id: string) => void;
  onDrop: (e: React.DragEvent, id: string) => void;
}) {
  const gen = generateCode(account);
  const [editing, setEditing] = useState(false);
  const [editLabel, setEditLabel] = useState(account.label);
  const cancelEdit = useRef(false);
  const beginEdit = () => { cancelEdit.current = false; setEditLabel(account.label); setEditing(true); };

  return (
    <ContextMenu><ContextMenuTrigger asChild><div
      className={`totp-item ${selected ? "totp-item-selected" : ""}`}
      draggable
      onDragStart={() => onDragStart(account.id)}
      onDragOver={(e) => onDragOver(e, account.id)}
      onDrop={(e) => onDrop(e, account.id)}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-[12px] text-muted-foreground truncate"
            title={`${account.issuer ? `${account.issuer} · ` : ""}${account.label}`}
          >
            {account.issuer ? `${account.issuer} · ` : ""}
            {account.label}
          </span>
          <button
            type="button"
            className="totp-icon-action text-muted-foreground hover:text-foreground"
            title="Edit label"
            aria-label={`Edit ${account.label} label`}
            onClick={beginEdit}
          >
            <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.5} />
          </button>
        </div>
        {editing ? (
          <input
            autoFocus
            aria-label="Account label"
            data-totp-editing="true"
            value={editLabel}
            onChange={(e) => setEditLabel(e.target.value)}
            onBlur={() => {
              if (!cancelEdit.current) onEdit(account.id, editLabel.trim() || account.label);
              setEditing(false);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault(); e.stopPropagation(); cancelEdit.current = true;
                onEdit(account.id, editLabel.trim() || account.label);
                setEditing(false);
              } else if (e.key === "Escape") {
                e.preventDefault(); e.stopPropagation(); cancelEdit.current = true;
                setEditLabel(account.label);
                setEditing(false);
              }
            }}
            className="totp-label-input"
          />
        ) : (
          <button
            type="button"
            className="totp-code flex items-center gap-1.5"
            title="Click to copy"
            aria-label={`Copy code for ${account.label}`}
            disabled={!gen}
            onClick={() => gen && onCopy(gen.code)}
          >
            {gen ? `${gen.code.slice(0, 3)} ${gen.code.slice(3)}` : "------"}
            <HugeiconsIcon icon={Copy01Icon} size={12} strokeWidth={1.5} />
          </button>
        )}
        {gen ? <CountdownBar remaining={gen.remaining} /> : null}
      </div>
      <div className="flex flex-col items-end gap-0.5 shrink-0">
        <span className="totp-remaining whitespace-nowrap text-[11.5px]">{gen ? `${gen.remaining}s` : "!"}</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className="totp-icon-action text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            title="Show QR code"
            aria-label={`Show QR code for ${account.label}`}
            onClick={() => onShowQr(account)}
          >
            <HugeiconsIcon icon={QrCodeIcon} size={16} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="totp-icon-action text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            title="Edit label"
            aria-label={`Rename ${account.label}`}
            onClick={beginEdit}
          >
            <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="totp-icon-action text-destructive/70 hover:bg-destructive/15 hover:text-destructive transition-colors"
            title="Remove"
            aria-label={`Remove ${account.label}`}
            onClick={() => onDelete(account.id)}
          >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>

    </div></ContextMenuTrigger>
      <ContextMenuContent className="totp-context-menu">
        <ContextMenuItem disabled={!gen} onSelect={() => { if (gen) onCopy(gen.code); }}><HugeiconsIcon icon={Copy01Icon} size={12} />Copy code</ContextMenuItem>
        <ContextMenuItem onSelect={() => void copyMenuText(account.label, "Account label")}><HugeiconsIcon icon={Copy01Icon} size={12} />Copy label</ContextMenuItem>
        <ContextMenuItem onSelect={() => onShowQr(account)}><HugeiconsIcon icon={QrCodeIcon} size={12} />Show QR</ContextMenuItem>
        <ContextMenuItem onSelect={beginEdit}><HugeiconsIcon icon={PencilEdit02Icon} size={12} />Edit label</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={() => onDelete(account.id)}><HugeiconsIcon icon={Cancel01Icon} size={12} />Remove</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function TotpDialog({ onClose, variant = "modal" }: { onClose: () => void; variant?: "modal" | "dropdown" }) {
  const [accounts, setAccounts] = useState<TotpAccount[]>(() =>
    loadAccounts().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  );
  const [, setTick] = useState(0);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [qrAccount, setQrAccount] = useState<TotpAccount | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => saveAccounts(accounts), [accounts]);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const add = () => {
    const parsed = parseSecretInput(secret);
    if (!parsed) {
      setError("Enter a base32 secret or an otpauth:// URI");
      return;
    }
    const account: TotpAccount = {
      id: newAccountId(),
      label: (parsed.label || label).trim() || "Account",
      issuer: parsed.issuer,
      secret: parsed.secret,
      order: accounts.length,
    };
    if (!generateCode(account)) {
      setError("That secret isn't valid base32");
      return;
    }
    setAccounts((prev) => [...prev, account]);
    setLabel("");
    setSecret("");
    setError("");
    setAdding(false);
    toast({ title: "Account added", variant: "success", duration: 2000 });
  };

  const handleCopy = useCallback((code: string) => {
    void writeText(code).then(
      () => toast({ title: "Code copied to clipboard", variant: "success", duration: 2000 }),
      () => toast({ title: "Could not copy code", message: "Try copying it again.", variant: "error", duration: 3000 }),
    );
  }, []);

  const handleDelete = useCallback((id: string) => {
    setAccounts((prev) => prev.filter((a) => a.id !== id));
    toast({ title: "Account removed", variant: "info", duration: 2000 });
  }, []);

  const handleEdit = useCallback((id: string, newLabel: string) => {
    setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, label: newLabel } : a)));
  }, []);

  /* ── Drag-to-reorder ── */
  const handleDragStart = (id: string) => {
    dragIdRef.current = id;
  };
  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    if (!dragIdRef.current || dragIdRef.current === id) return;
    setAccounts((prev) => reorderAccounts(prev, dragIdRef.current!, id));
  };
  const handleDrop = (e: React.DragEvent, _id: string) => {
    e.preventDefault();
    dragIdRef.current = null;
  };

  /* ── Import / Export ── */
  const handleExport = async () => {
    const path = await save({
      filters: [{ name: "JSON", extensions: ["json"] }],
      defaultPath: "husk-totp-backup.json",
    });
    if (!path) return;
    const payload = JSON.stringify(accounts, null, 2);
    try {
      const { writeFile } = await import("@/fs");
      await writeFile(path, payload);
      toast({ title: "Exported successfully", variant: "success", duration: 3000 });
    } catch {
      toast({ title: "Export failed", variant: "error", duration: 3000 });
    }
  };

  const handleImport = async () => {
    const paths = await open({
      multiple: false,
      filters: [
        { name: "Backup files", extensions: ["json", "txt"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    if (!paths || Array.isArray(paths)) return;
    try {
      const { readFile } = await import("@/fs");
      const text = await readFile(paths);
      let imported: TotpAccount[] = [];

      // Check if file contains otpauth:// URIs (common backup format)
      if (text.trim().startsWith("otpauth://")) {
        const uris = text.split(/\r?\n/).filter((line) => line.trim().startsWith("otpauth://"));
        for (const uri of uris) {
          try {
            const parsed = parseTotpUri(uri.trim());
            if (parsed) imported.push(parsed);
          } catch {
            // skip invalid URIs
          }
        }
      } else {
        // Standard JSON backup
        const parsed = JSON.parse(text) as TotpAccount[];
        if (Array.isArray(parsed)) imported = parsed;
      }

      const valid = imported.filter(
        (a) => a.id && a.secret && typeof a.secret === "string" && a.secret.length >= 4,
      );
      if (valid.length === 0) throw new Error("No valid accounts found");
      setAccounts((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const newOnes = valid
          .filter((a) => !existingIds.has(a.id))
          .map((a, i) => ({ ...a, order: prev.length + i }));
        return [...prev, ...newOnes];
      });
      toast({ title: `Imported ${valid.length} account(s)`, variant: "success", duration: 3000 });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "Import failed", variant: "error", duration: 3000 });
    }
  };

  /* ── QR scan from image ── */
  const handleScanQr = async () => {
    const paths = await open({
      multiple: false,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (!paths || Array.isArray(paths)) return;
    try {
      const b64 = await readFileBase64(paths);
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error("Failed to load image"));
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const result = jsQR(imageData.data, canvas.width, canvas.height);
      if (!result) {
        toast({ title: "No QR code found in image", variant: "warning", duration: 3000 });
        return;
      }
      const parsed = parseSecretInput(result.data);
      if (!parsed) {
        toast({ title: "QR code does not contain a valid TOTP secret", variant: "warning", duration: 3000 });
        return;
      }
      const account: TotpAccount = {
        id: newAccountId(),
        label: (parsed.label || "Scanned Account").trim(),
        issuer: parsed.issuer,
        secret: parsed.secret,
        order: accounts.length,
      };
      if (!generateCode(account)) {
        toast({ title: "Invalid secret in QR code", variant: "error", duration: 3000 });
        return;
      }
      setAccounts((prev) => [...prev, account]);
      toast({ title: "Account added from QR", variant: "success", duration: 3000 });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "Scan failed", variant: "error", duration: 3000 });
    }
  };

  const filtered = accounts.filter(
    (a) =>
      a.label.toLowerCase().includes(search.toLowerCase()) ||
      (a.issuer ?? "").toLowerCase().includes(search.toLowerCase()),
  );

  /* Selection shortcuts belong to search, not every input/button in the dialog. */
  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.defaultPrevented || e.nativeEvent.isComposing || adding || qrAccount || filtered.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedId((prev) => {
          const idx = filtered.findIndex((a) => a.id === prev);
          return filtered[Math.min(idx + 1, filtered.length - 1)].id;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedId((prev) => {
          const idx = filtered.findIndex((a) => a.id === prev);
          return filtered[Math.max(idx - 1, 0)].id;
        });
      } else if (e.key === "Enter") {
        e.preventDefault();
        const target = filtered.find((a) => a.id === selectedId) || filtered[0];
        const gen = generateCode(target);
        if (gen) handleCopy(gen.code);
      }
  };

  useEffect(() => {
    dialogRef.current?.querySelector(".totp-item-selected")?.scrollIntoView?.({ block: "nearest" });
  }, [selectedId]);

  const content = (
    <>
      <div className="totp-search-header">
        <div className={PALETTE_CAPSULE} data-field="">
          <span className="totp-search-icon">
            <HugeiconsIcon icon={Search01Icon} strokeWidth={2} className="size-4" />
          </span>
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={onSearchKeyDown}
            placeholder="Search 2FA accounts…"
            aria-label="Search 2FA accounts"
            autoFocus
            className={PALETTE_INPUT}
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch("")}
              title="Clear"
              aria-label="Clear search"
              className="totp-icon-action text-muted-foreground transition-colors hover:text-foreground"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
            </button>
          ) : null}
          <span className="mx-0.5 h-4 w-px shrink-0 bg-border/50" />
          <button
            type="button"
            className="totp-icon-action text-muted-foreground transition-colors hover:text-foreground"
            title="Export accounts"
            aria-label="Export accounts"
            onClick={handleExport}
          >
            <HugeiconsIcon icon={Download02Icon} size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="totp-icon-action text-muted-foreground transition-colors hover:text-foreground"
            title="Import accounts"
            aria-label="Import accounts"
            onClick={handleImport}
          >
            <HugeiconsIcon icon={Upload02Icon} size={16} strokeWidth={1.75} />
          </button>
          <button type="button" className="totp-close" aria-label="Close authenticator" onClick={onClose}><kbd className={PALETTE_ESC}>Esc</kbd></button>
        </div>
      </div>

      <div className="totp-body">
        {accounts.length === 0 && !adding ? (
          <p className="px-2 py-6 text-center text-[12px] text-muted-foreground">
            No accounts yet — add a base32 secret, scan a QR code, or import a backup.
          </p>
        ) : (
          <div className="flex flex-col">
            {filtered.length > 0 ? <div className={PALETTE_HEADING}>Accounts</div> : null}
            {filtered.map((a) => (
              <AccountRow
                key={a.id}
                account={a}
                selected={a.id === selectedId}
                onCopy={handleCopy}
                onDelete={handleDelete}
                onEdit={handleEdit}
                onShowQr={setQrAccount}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
              />
            ))}
            {filtered.length === 0 && search && (
              <p className="text-center text-xs text-muted-foreground">No accounts match &quot;{search}&quot;</p>
            )}
          </div>
        )}

        {adding ? (
          <div className="totp-add">
            <label className="rb-field">
              <span>Label</span>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="GitHub"
              />
            </label>
            <label className="rb-field">
              <span>Secret or otpauth:// URI</span>
              <input
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="JBSWY3DPEHPK3PXP"
              />
            </label>
            {error ? <p role="alert" className="totp-error">{error}</p> : null}
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setError("");
                }}
              >
                Cancel
              </button>
              <button type="button" className="primary" onClick={add}>
                Add
              </button>
            </div>
          </div>
        ) : (
          /* Launcher rows, not buttons. Two bordered pills at the foot of a list
             of flat rows was the last thing reading as a different widget. */
          <div className="flex flex-col">
            <div className={PALETTE_HEADING}>Add</div>
            <button type="button" className={PALETTE_ROW} onClick={() => setAdding(true)}>
              <span className="totp-add-icon">
                <HugeiconsIcon icon={PlusSignIcon} size={12} strokeWidth={2} />
              </span>
              <span className="truncate">Add account</span>
              <span className={PALETTE_CHIP}>secret</span>
            </button>
            <button type="button" className={PALETTE_ROW} onClick={handleScanQr}>
              <span className="totp-add-icon">
                <HugeiconsIcon icon={QrCodeIcon} size={12} strokeWidth={2} />
              </span>
              <span className="truncate">Scan QR from image</span>
              <span className={PALETTE_CHIP}>image</span>
            </button>
          </div>
        )}
      </div>

      <div className={PALETTE_FOOTER}>
        <span className="shrink-0">↵ copy</span>
        <span className="shrink-0">↑↓ select</span>
        <span className="shrink-0">esc close</span>
        <span className="ml-auto min-w-0 truncate">
          {accounts.length === 0
            ? "no accounts"
            : `${filtered.length}${search ? ` of ${accounts.length}` : ""} account${filtered.length === 1 ? "" : "s"}`}
        </span>
      </div>
    </>
  );

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="totp-backdrop" />
        <DialogPrimitive.Content ref={dialogRef} aria-describedby={undefined}
          className={cn(PALETTE_SURFACE, "totp-dialog", variant === "dropdown" && "totp-dialog-dropdown")}
          onEscapeKeyDown={(event) => {
            // Radix listens in capture phase, before the label's own Escape
            // handler can cancel editing. Let it keep the account list open.
            if (event.isComposing || (event.target instanceof HTMLElement && event.target.hasAttribute("data-totp-editing"))) event.preventDefault();
          }}
          onOpenAutoFocus={(event) => { event.preventDefault(); searchRef.current?.focus(); }}>
          <DialogPrimitive.Title className="sr-only">Authenticator</DialogPrimitive.Title>
          {content}
          {qrAccount && <QrModal account={qrAccount} onClose={() => setQrAccount(null)} />}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
