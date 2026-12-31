import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { streamChat } from "../../ai/client";
import { getProvider } from "../../ai/providers";
import { providerBaseURL, type StoredConfig } from "../../ai/store";
import {
  LOCAL_TEST_PROMPT,
  checkLocalServer,
  describeTest,
  findLocalServers,
  formatBytes,
  memoryFit,
  normaliseBaseURL,
  rememberLocalChecks,
  sameServer,
  testLocalModel,
  useLocalCatalog,
  type LocalModel,
  type LocalServerCheck,
} from "../../ai/localRuntime";
import { CfgAct, CfgComment, CfgRow, CfgSection, CfgStr, CfgText } from "../config/controls";

type TestState = { baseURL: string; model: string } & ({ state: "running" } | { state: "done"; ok: boolean; text: string });

const FIT_LABEL = {
  fits: "fits in this Mac's memory",
  tight: "tight for this Mac's memory",
  "too-large": "likely too large for this Mac's memory",
  unknown: "",
} as const;

function serverSummary(check: LocalServerCheck): string {
  if (check.state !== "ready") return check.detail;
  if (!check.models.length) return "Running, but it serves no models yet. Download one with the runtime, then check again.";
  return `${check.runtime} is running and serves ${check.models.length} model${check.models.length === 1 ? "" : "s"}.`;
}

function modelFacts(model: LocalModel, memoryMiB: number | undefined): string {
  const fit = FIT_LABEL[memoryFit(model.bytes, memoryMiB)];
  return [model.bytes ? formatBytes(model.bytes) : "", model.parameters ?? "", model.quantization ?? "", fit].filter(Boolean).join(" · ");
}

/** Settings → Models → Local: find a model server on this Mac, choose one of
 *  its models, and test it. Nothing is downloaded and no server is started. */
export function LocalModelsBlock({ config, onUpdate }: { config: StoredConfig; onUpdate: (patch: Partial<StoredConfig>) => void }) {
  const baseURL = providerBaseURL(config, "local");
  const catalog = useLocalCatalog();
  const last = catalog.find((entry) => sameServer(entry.baseURL, baseURL));
  const [checking, setChecking] = useState(false);
  const [found, setFound] = useState<LocalServerCheck[] | null>(null);
  const [memoryMiB, setMemoryMiB] = useState<number | undefined>();
  const [test, setTest] = useState<TestState | null>(null);
  const checkRun = useRef<AbortController | null>(null);
  const testRun = useRef<AbortController | null>(null);

  const check = (everywhere: boolean) => {
    checkRun.current?.abort();
    const controller = new AbortController();
    checkRun.current = controller;
    setChecking(true);
    const run = everywhere ? findLocalServers(baseURL, controller.signal) : checkLocalServer(baseURL, controller.signal).then((result) => [result]);
    void run.then((results) => {
      if (checkRun.current !== controller) return;
      rememberLocalChecks(results);
      setFound(everywhere ? results : null);
    }, () => undefined).finally(() => {
      if (checkRun.current === controller) setChecking(false);
    });
  };

  // Opening this page asks the configured address what it serves: one request
  // to this Mac, so the readiness shown is current rather than assumed.
  useEffect(() => {
    if (baseURL.trim()) check(false);
    void invoke<{ mem_total_mb?: number }>("system_vitals").then((vitals) => {
      if (typeof vitals?.mem_total_mb === "number" && vitals.mem_total_mb > 0) setMemoryMiB(vitals.mem_total_mb);
    }, () => undefined);
    return () => {
      checkRun.current?.abort();
      testRun.current?.abort();
    };
    // The page opens once per visit; later checks are the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runTest = (server: string, model: string) => {
    testRun.current?.abort();
    const controller = new AbortController();
    testRun.current = controller;
    setTest({ baseURL: server, model, state: "running" });
    const stream = (onDelta: (text: string) => void, signal: AbortSignal) => streamChat(
      { provider: getProvider("local"), model, apiKey: "", baseURL: server, maxOutputTokens: 256 },
      "Answer exactly as asked.",
      [{ role: "user", content: LOCAL_TEST_PROMPT }],
      onDelta,
      undefined,
      signal,
    );
    void testLocalModel(stream, controller.signal).then(
      (result) => {
        if (testRun.current !== controller) return;
        setTest({ baseURL: server, model, state: "done", ok: result.state === "passed", text: result.state === "passed" ? describeTest(result) : result.detail });
      },
      () => {
        if (testRun.current === controller) setTest({ baseURL: server, model, state: "done", ok: false, text: "Stopped. Nothing else was sent." });
      },
    );
  };

  const stopTest = () => testRun.current?.abort();
  const configuredModel = config.providerId === "local" ? config.model : "";
  const servers = found ?? (last ? [last.check] : []);

  return (
    <>
      <CfgComment>A model server already running on this Mac: Ollama, LM Studio, or another OpenAI-compatible server. No key is needed, and nothing leaves this Mac.</CfgComment>
      <CfgRow name="baseURL" comment="Ollama serves at http://localhost:11434/v1 and LM Studio at http://localhost:1234/v1. Glyph reaches localhost and 127.0.0.1 only.">
        <CfgText
          value={baseURL}
          onChange={(next) => onUpdate({ baseURL: next, providerId: "local" })}
          placeholder="http://localhost:11434/v1"
          widthCh={30}
        />
      </CfgRow>
      <CfgRow name="model" comment="Sent with each request, and the default for new conversations. It must be a model the server serves: choose one below.">
        <CfgText
          value={configuredModel}
          onChange={(model) => onUpdate({ model, providerId: "local" })}
          placeholder="model id"
          widthCh={22}
        />
      </CfgRow>
      <CfgRow name="server" comment={last ? serverSummary(last.check) : "Not checked yet."}>
        <CfgStr>{checking ? "Checking…" : !last ? "not checked" : last.check.state === "ready" ? `${last.check.runtime} · ready` : last.check.state === "absent" ? "not running" : "not usable"}</CfgStr>
        <CfgAct onClick={() => check(false)} disabled={checking || !baseURL.trim()}>Check</CfgAct>
        <CfgAct onClick={() => check(true)} disabled={checking}>Find servers on this Mac</CfgAct>
      </CfgRow>

      {servers.length ? <CfgSection name="servedModels" /> : null}
      {servers.map((server) => (
        <div key={server.baseURL} className="local-server" data-state={server.state} aria-label={`${server.runtime} at ${server.baseURL}`} role="group">
          <p className="local-server-head">
            <strong>{server.runtime}</strong> <span className="cfg-literal">{server.baseURL}</span>
          </p>
          {server.state !== "ready" || !server.models.length ? <p className="local-server-note">{serverSummary(server)}</p> : (
            <ul className="local-model-list">
              {server.models.map((model) => {
                const isDefault = sameServer(server.baseURL, baseURL) && configuredModel === model.id;
                const facts = modelFacts(model, memoryMiB);
                const testing = test?.state === "running" && test.model === model.id && sameServer(test.baseURL, server.baseURL);
                return (
                  <li key={model.id} className="local-model">
                    <span className="local-model-copy">
                      <span className="cfg-literal">{model.id}</span>
                      {facts ? <small>{facts}</small> : null}
                    </span>
                    {isDefault ? <span className="local-model-default">default</span> : (
                      <CfgAct onClick={() => onUpdate({ providerId: "local", baseURL: normaliseBaseURL(server.baseURL), model: model.id })}>Make default</CfgAct>
                    )}
                    {testing ? <CfgAct onClick={stopTest}>Stop</CfgAct> : <CfgAct onClick={() => runTest(server.baseURL, model.id)} disabled={test?.state === "running"}>Test</CfgAct>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
      {test ? (
        <p className="local-model-test" role="status" data-ok={test.state === "done" ? test.ok : undefined}>
          {test.state === "running"
            ? `Testing ${test.model}: loading it if needed, then asking for a short answer…`
            : `${test.model}: ${test.text}`}
        </p>
      ) : null}
      {servers.length ? (
        <CfgComment>
          Test sends one short prompt to the model on this Mac and times the answer; the first test after the server starts includes loading the model.
          Choose a model for one conversation from Ask Glyph's model picker.
        </CfgComment>
      ) : null}
      <CfgComment>
        Download, remove and update models with the runtime itself: in LM Studio, or with ollama pull and ollama rm. The runtime verifies each download and keeps the files; then press Check.
        {memoryMiB ? ` This Mac has ${Math.round(memoryMiB / 1024)} GB of memory; a model needs at least its file size, and more for long conversations.` : ""}
      </CfgComment>
    </>
  );
}
