// Test support only (never imported by the app): a stand-in for the parts
// of Monaco the language-server bridge uses. Tests mock "../editor/monacoEnv"
// with `fake.monaco` and inspect providers, markers and models through `fake`.

// Providers are called loosely by the test double.
type Fn = (...args: any[]) => any;

function create() {
  class Uri {
    constructor(readonly scheme: string, readonly path: string, readonly fragment = "") {}
    get fsPath() { return this.path; }
    toString() { return `${this.scheme}://${this.path}${this.fragment ? `#${this.fragment}` : ""}`; }
    static file(path: string) { return new Uri("file", path); }
    static from(parts: { scheme: string; path: string }) { return new Uri(parts.scheme, parts.path); }
    static parse(value: string) {
      const match = /^([a-z-]+):\/\/([^#]*)(?:#(.*))?$/.exec(value);
      if (!match) throw new Error(`bad uri ${value}`);
      return new Uri(match[1], match[2], match[3] ?? "");
    }
  }
  class Range {
    constructor(readonly startLineNumber: number, readonly startColumn: number, readonly endLineNumber: number, readonly endColumn: number) {}
  }
  type R = { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
  const models = new Map<string, Model>();
  class Model {
    value: string;
    language: string;
    version = 1;
    disposed = false;
    private content = new Set<(event: unknown) => void>();
    private disposing = new Set<() => void>();
    constructor(readonly uri: Uri, value: string, language: string) {
      this.value = value;
      this.language = language;
      models.set(uri.toString(), this);
    }
    getLanguageId() { return this.language; }
    getValue() { return this.value; }
    getEOL() { return this.value.includes("\r\n") ? "\r\n" : "\n"; }
    getVersionId() { return this.version; }
    getAlternativeVersionId() { return this.version; }
    isDisposed() { return this.disposed; }
    onDidChangeContent(fn: (event: unknown) => void) { this.content.add(fn); return { dispose: () => { this.content.delete(fn); } }; }
    onWillDispose(fn: () => void) { this.disposing.add(fn); return { dispose: () => { this.disposing.delete(fn); } }; }
    dispose() { for (const fn of [...this.disposing]) fn(); this.disposed = true; models.delete(this.uri.toString()); }
    offset(line: number, column: number) {
      const lines = this.value.split("\n");
      let offset = 0;
      for (let i = 0; i < line - 1; i += 1) offset += lines[i].length + 1;
      return offset + Math.min(column - 1, lines[line - 1]?.length ?? 0);
    }
    pushStackElement() {}
    pushEditOperations(_selections: unknown, operations: Array<{ range: R; text: string }>, _cursor?: unknown) {
      const changes = operations
        .map((op, index) => ({ op, index, start: this.offset(op.range.startLineNumber, op.range.startColumn), end: this.offset(op.range.endLineNumber, op.range.endColumn) }))
        .sort((a, b) => b.start - a.start || b.index - a.index);
      for (const change of changes) this.value = this.value.slice(0, change.start) + change.op.text + this.value.slice(change.end);
      this.version += 1;
      for (const fn of this.content) fn({ changes: changes.map((c) => ({ range: c.op.range, text: c.op.text })), isFlush: false, isEolChange: false });
      return null;
    }
    /** Replace a range the way typing does. */
    type(range: R, text: string) { this.pushEditOperations([], [{ range, text }]); }
    setValue(text: string) {
      this.value = text;
      this.version += 1;
      for (const fn of this.content) fn({ changes: [], isFlush: true, isEolChange: false });
    }
    getWordAtPosition(position: { lineNumber: number; column: number }) {
      const line = this.value.split("\n")[position.lineNumber - 1] ?? "";
      let start = position.column - 1, end = position.column - 1;
      while (start > 0 && /\w/.test(line[start - 1])) start -= 1;
      while (end < line.length && /\w/.test(line[end])) end += 1;
      return start === end ? null : { word: line.slice(start, end), startColumn: start + 1, endColumn: end + 1 };
    }
    getWordUntilPosition(position: { lineNumber: number; column: number }) {
      const word = this.getWordAtPosition(position);
      return word ? { word: word.word.slice(0, position.column - word.startColumn), startColumn: word.startColumn, endColumn: position.column } : { word: "", startColumn: position.column, endColumn: position.column };
    }
    getValueInRange(range: R) { return this.value.slice(this.offset(range.startLineNumber, range.startColumn), this.offset(range.endLineNumber, range.endColumn)); }
  }
  const providers: Array<{ kind: string; language: string; provider: Record<string, Fn>; disposed: boolean }> = [];
  const markers = new Map<Model, unknown[]>();
  const commands = new Map<string, Fn>();
  const openers: Array<{ openCodeEditor: Fn }> = [];
  const linkOpeners: Array<{ open: Fn }> = [];
  const register = (kind: string) => (language: string, provider: Record<string, Fn>) => {
    const entry = { kind, language, provider, disposed: false };
    providers.push(entry);
    return { dispose() { entry.disposed = true; } };
  };
  const languages = new Proxy({ FoldingRangeKind: { fromValue: (value: string) => ({ value }) } } as Record<string, unknown>, {
    get(target, name: string) {
      if (name in target) return target[name];
      const match = /^register(\w+)Provider$/.exec(name);
      return match ? register(match[1]) : undefined;
    },
  });
  const monaco = {
    Uri, Range, languages,
    editor: {
      getModel: (uri: Uri) => models.get(uri.toString()) ?? null,
      setModelLanguage: (model: Model, language: string) => { model.language = language; },
      setModelMarkers: (model: Model, _owner: string, list: unknown[]) => { markers.set(model, list); },
      createModel: (text: string, language: string, uri: Uri) => new Model(uri, text, language),
      registerEditorOpener: (opener: { openCodeEditor: Fn }) => { openers.push(opener); return { dispose() {} }; },
      registerLinkOpener: (opener: { open: Fn }) => { linkOpeners.push(opener); return { dispose() {} }; },
      registerCommand: (id: string, fn: Fn) => { commands.set(id, fn); return { dispose() {} }; },
      onDidCreateEditor: () => ({ dispose() {} }),
      getEditors: () => [],
    },
  };
  return { monaco, Model, Uri, Range, models, providers, markers, commands, openers, linkOpeners };
}

export const fake = create();
export type FakeModel = InstanceType<typeof fake.Model>;

/** Forget everything a test registered or created. */
export function resetFake() {
  for (const model of [...fake.models.values()]) model.dispose();
  fake.providers.length = 0;
  fake.markers.clear();
  fake.commands.clear();
  fake.openers.length = 0;
  fake.linkOpeners.length = 0;
}
