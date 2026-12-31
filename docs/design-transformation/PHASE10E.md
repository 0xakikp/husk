# Phase 10E · Local models

**Brief:** the Phase 12 audit brief, §5 (operator, 2026-12-31). It asks for runtime discovery, hardware and memory compatibility, model discovery and selection, download progress and cancellation, integrity verification, storage management, benchmarking, load and inference verification, clear readiness and failure states, and selection as an Ask Glyph provider. It also says: "Reuse existing runtimes and provider architecture. Determine the minimum reliable implementation required for release. Do not create a separate AI runtime unnecessarily or automatically download large models without authorization."

## 1. What existed (audited 2026-12-31)

- **The provider.** The `local` provider is OpenAI-compatible and keyless, with a configurable address. Its defaults are `http://localhost:1234/v1` and the model `lmstudio-local`.
- **Settings.** Settings → Models → Local had two typed fields, address and model id.
  - The hint for Ollama, `http://localhost:11434`, was wrong. The client adds `/chat/completions` to the address, and Ollama's OpenAI-compatible API is under `/v1`.
- **The Local card** always showed "local endpoint" with a ready dot, whether or not a server was running.
- **Ask Glyph's model picker** offered one local model, `lmstudio-local`, whatever the server served. A conversation could not choose another local model there.
- **Unused code.** `src/ai/localModels.ts` (`listModels`) existed, but nothing called it. It is now removed.
- **Reach.** The HTTP scope allows plain http to `localhost` and `127.0.0.1` only (`src-tauri/capabilities/default.json`). A model server elsewhere on the network cannot be reached. That is the existing boundary, and it is kept.

## 2. The release minimum

Glyph uses whatever runtime the person already runs on this Mac: Ollama, LM Studio, or any OpenAI-compatible server. It goes through its existing local provider. It does not download, store or verify model files, and it starts no server.

| Intended | In this release | How |
|---|---|---|
| Runtime discovery | Yes | *Find servers on this Mac* checks the configured address plus Ollama's and LM Studio's default addresses. Each check is one `GET /v1/models` with a 3-second limit. Opening the Local page checks the configured address. The runtime's name is a guess from the port. |
| Hardware and memory | Partial | Total memory comes from `system_vitals`. Each model whose size the runtime reports (Ollama's `/api/tags`) gets a verdict: fits, tight (60% of memory or more) or likely too large (90% or more). LM Studio and other servers report no size, so those models get no estimate. There is no GPU or context-length assessment. |
| Model discovery and selection | Yes | The served models are listed, with size, parameters and quantisation where the runtime reports them. *Make default* sets the address and the model. Ask Glyph's picker offers what the configured address served at its last check, plus the default and current models. |
| Download progress and cancellation | In the runtime | Download in LM Studio, or with `ollama pull`. Glyph says so beside the list of models. |
| Integrity verification | In the runtime | Ollama checks each layer's sha256 digest when it pulls, and LM Studio checks its own downloads. Glyph never handles model files. |
| Storage management | In the runtime | Remove models with `ollama rm` or in LM Studio. Glyph shows each model's size where the runtime reports it. |
| Benchmarking | Basic | *Test* times one short answer: the time to first text (the first test after a server starts includes loading the model) and characters per second. Token counts are not shown: these servers report usage only when asked, and changing every local request to ask was not worth the risk. |
| Load and inference verification | Yes | *Test* sends one fixed prompt with no context, tools or workspace. It goes through Ask Glyph's own client (`streamChat`) and can be stopped. |
| Readiness and failure states | Yes | The states are: not checked; ready; serves no models; not running (refused, or no answer within 3 seconds); not usable. "Not usable" covers HTTP 404 (with a hint to add `/v1`), 401 and 403, an answer that is not a model list, and an address not on this Mac. That last one is refused before anything is sent. The Local card shows the last state instead of assuming the connection is ready. |
| Selection as an Ask Glyph provider | Yes | The existing provider, with the picker fixed. |

## 3. Deferred: needs the operator's decision

- **Model management inside Glyph:** downloading models with progress and cancellation, removing them, and totals of disk use. This would drive Ollama's `/api/pull` and `/api/delete`. It cannot be verified here without installing a runtime and downloading a model, and both need authorization.
- **A token-based benchmark,** and a longer one.
- **More hardware detail:** GPU memory, and whether a context length fits.

## 4. Code

- `src/ai/localRuntime.ts`: discovery, the cache of what each address served (`glyph.ai.localModels.v1` in this device's storage: model names and sizes only, at most 8 addresses), the picker's local list, the memory verdict, and the timed test.
- `src/settings/files/LocalModelsBlock.tsx`: the Local page.
- `src/ai/modelOptions.ts`: `modelsFor` for the local provider.
- `src/settings/files/ModelsFile.tsx`: the Local card's state.
- The Settings window may now call `system_vitals` (read-only memory and load figures; `src-tauri/capabilities/settings-commands.json`).

## 5. Verification

- **Tests:**
  - `src/ai/localRuntime.test.ts` (16);
  - `src/settings/files/LocalModelsBlock.test.tsx` (6);
  - `src/ai/ModelSwitcher.test.tsx` (1 added);
  - `src/settings/files/ModelsFile.test.tsx` (1 added).
- **Mutations:** 18 of 18 caught; two were caught only after a test was added.
  - Discovery: the loopback-only address check, the `/v1` hint, localhost and 127.0.0.1 treated as one server, a user's stop reported as "not running", the cache not saved, and Ollama's sizes ignored.
  - Choosing a model: *Make default* without the address, the page not checking on open, a model shown as the default at the wrong server, and the picker ignoring the server's list.
  - The test: Stop not stopping, the prompt changed, and a cut-off answer counted as a failure.
  - Card and memory: the card ready with nothing checked, or ready with no models, and the memory thresholds.
- **Native:** run on a sandbox build in the Phase 12 native pass, against the OpenAI-compatible fixture on port 1234. Discovery found it, *Make default* chose it, *Test* got an answer, and *Stop* stopped a test. The fixture is a stand-in, labelled "LM Studio" by its port. No Ollama or LM Studio is installed on this Mac, so neither runtime has been verified.
