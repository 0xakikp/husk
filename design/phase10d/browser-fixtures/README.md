# Developer browser fixtures

Pages for the native checks in [PHASE10D_BROWSER.md](../../../docs/design-transformation/PHASE10D_BROWSER.md) §10. Nothing here is installed or fetched; each page uses only its own files.

| Fixture | What it checks |
|---|---|
| `local-site/` | A local HTML preview: a stylesheet, an image, a relative link and a `fetch` of its own stylesheet load; a link one folder up, a hidden file, a web address, an e-mail link, a download, and a `fetch` outside the folder or of `.env` are refused; a request to the network is blocked by the page’s content policy; a new window inside the folder is offered as a new preview, one outside it is not. The page’s colours are its own. |
| `outside.html` | The target of `local-site`’s links that leave the folder. It exists so that a refusal proves the folder scope, not a missing file. It must never show in a preview of `local-site/index.html`. |
| `vite-react/` | A Vite + React development server on `127.0.0.1:5199`: server identification, live updates, console messages, an uncaught error and an unhandled rejection, camera, microphone, location and notification requests (each must be refused), Back and Forward, popups, downloads and refused addresses, and the viewport readout. |

Start the Vite fixture from the repository root, in a Glyph terminal (so the port strip sees it):

```sh
../node_modules/.bin/vite --config design/phase10d/browser-fixtures/vite-react/vite.config.mjs
```

It uses the shared `../node_modules` (Vite, `@vitejs/plugin-react`, React), keeps its dependency cache in the system’s temporary folder and listens on loopback only. Stop it with Ctrl+C.

To check that a symbolic link cannot lead out of a local preview, create one in the sandbox copy only, never in the repository:

```sh
ln -s ../outside.html design/phase10d/browser-fixtures/local-site/escape.html
```

For the hidden file request, create a synthetic `.env` the same way, in the sandbox copy only:

```sh
printf 'FIXTURE_ONLY=not-a-secret\n' > design/phase10d/browser-fixtures/local-site/.env
```
