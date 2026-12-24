# Production Guard interim fixes evidence

Native captures from the isolated sandbox build on the synthetic `relay` workspace, in Carbon, with fixture shells and the AI fixture server only. The fixture logged each request, so what Glyph sent could be checked. The token in the terminal is a synthetic string, and no host was contacted. The fixes, the tests and the limits are in [PRODUCTION_GUARD.md](../../../docs/design-transformation/PRODUCTION_GUARD.md) §7. Images are 1× crops of window captures, with text metadata stripped.

| File | Shows |
|---|---|
| 01-active-pane-follows-keyboard-focus.png | Top: Terminal 3 is the active pane. Bottom: keyboard focus moved into Terminal 1 through the accessibility API, with no click, and Terminal 1 took the active role |
| 02-explain-holds-sensitive-output.png | Explain last error holds output with a bearer token behind "Analyze anyway". The fixture received no request until it was pressed |
| 03-suggest-leaves-sensitive-tail-out.png | Suggest command says the terminal's output was left out of the request. The request had no token. The red line is the fixture's canned multi-line reply being refused, as designed |
| 04-remote-diagnose-refuses-in-ssh.png | A stand-in SSH session to `fixture-relay` (a local subshell): Diagnose refuses to start because Glyph sees `ssh` as a running command. This is why the Pilot's SSH card could not be shown natively (§7, limits) |
