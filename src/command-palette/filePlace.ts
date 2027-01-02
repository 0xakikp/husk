import { isPathInWorkspace, normalizeWorkspacePath } from "../ai/workspaceScope";

export type FileRef = { path: string; host?: string };
export type PlaceContext = { root: string; home: string };

/** Shown text, and where in the full path each character came from (-1 for
 *  what was added: "~", "…"). A match in the path can then be marked in it. */
export type Place = { text: string; from: number[] };

export type FileView = {
  name: string;
  /** The whole path, absolute when the workspace is known, with its host if remote. */
  full: string;
  place: Place;
  nameAt: number;
  /** Where the path inside the workspace begins; 0 outside it. */
  insideAt: number;
};

/** A place longer than this loses folders from its middle. */
const PLACE_LENGTH = 36;

type Folder = { name: string; at: number };

const isWindowsPath = (path: string) => /^[A-Za-z]:[\\/]|^\\\\/.test(path);
const isAbsolute = (path: string) => path.startsWith("/") || isWindowsPath(path);

function folders(path: string, offset: number, windows: boolean): Folder[] {
  return [...path.matchAll(windows ? /[^\\/]+/g : /[^/]+/g)].map((match) => ({ name: match[0], at: offset + match.index }));
}

/** How many folders of `path` lead to `base`, when it is inside. */
function depthIn(path: string, base: string): number | null {
  const names = normalizeWorkspacePath(base).split("/").filter(Boolean);
  return names.length && isPathInWorkspace(path, base) ? names.length : null;
}

function write(...pieces: [text: string, at?: number][]): Place {
  return {
    text: pieces.map(([text]) => text).join(""),
    from: pieces.flatMap(([text, at = -1]) => Array.from({ length: text.length }, (_, index) => at < 0 ? -1 : at + index)),
  };
}

type Lead = [text: string, at?: number][];

/** Folders kept at the front of a shortened place: "~" already names a start. */
const headOf = (lead: Lead) => lead[0]?.[0] === "~" ? 0 : 1;

/** `lead` then the folders, or only the first and the last `tail` of them. */
function join(lead: Lead, list: Folder[], separator: string, tail = list.length): Place {
  const head = headOf(lead);
  const cut = head + tail < list.length;
  const pieces: [string, number?][] = [...lead];
  if (cut) {
    for (const folder of list.slice(0, head)) pieces.push([folder.name, folder.at], [separator]);
    pieces.push(["…"], [separator]);
  }
  (cut ? list.slice(-tail) : list).forEach((folder, index) => {
    if (index) pieces.push([separator, folder.at - 1]);
    pieces.push([folder.name, folder.at]);
  });
  return write(...pieces);
}

/** How many folders from the end a place has room for, at least its own. */
function roomFor(lead: Lead, list: Folder[]): number {
  const head = headOf(lead);
  const width = (names: Folder[]) => names.reduce((sum, folder) => sum + folder.name.length + 1, 0);
  const start = lead.reduce((sum, [text]) => sum + text.length, 0);
  if (start + width(list) - 1 <= PLACE_LENGTH) return list.length;
  let length = start + width(list.slice(0, head)) + 1;
  let tail = 0;
  while (head + tail + 1 < list.length) {
    length += width([list[list.length - 1 - tail]]);
    if (length > PLACE_LENGTH) break;
    tail++;
  }
  return Math.max(tail, 1);
}

/** The shown place first, then longer ones to tell same-named files apart.
 *  The longer ones are made only when two files need them. */
function placesOf({ path, host }: FileRef, { root, home }: PlaceContext): (Omit<FileView, "place"> & { places: (() => Place)[] }) | null {
  const windows = !host && (isWindowsPath(path) || (!isAbsolute(path) && (isWindowsPath(root) || (path.includes("\\") && !path.includes("/")))));
  // A path ending in a separator is not a file.
  if (!path || (windows ? /[\\/]$/ : /\/$/).test(path)) return null;
  const separator = windows && (path + root).includes("\\") ? "\\" : "/";
  const workspace = host ? "" : root.replace(windows ? /[\\/]+$/ : /\/+$/, "");
  const prefix = host ? `${host}:` : workspace && !isAbsolute(path) ? workspace + separator : "";
  const full = prefix + path;
  // Everything after the host, as a path of its own.
  const start = host ? prefix.length : 0;
  const list = folders(full.slice(start), start, windows);
  const file = list.pop();
  if (!file) return null;

  const inRoot = host ? null : depthIn(full, root);
  const inHome = host ? null : depthIn(full, home);
  const lead = full.slice(0, list[0]?.at ?? file.at);
  const whole: [Lead, Folder[]] = [lead ? [[lead, 0]] : [], list];
  const short: typeof whole = inHome === null ? whole
    : [inHome < list.length ? [["~"], [separator, list[inHome].at - 1]] : [["~"]], list.slice(inHome)];

  const places: (() => Place)[] = [];
  const addFrom = ([leading, rest]: typeof whole) => {
    for (let tail = rest.length ? roomFor(leading, rest) : 0; tail <= rest.length; tail++) places.push(() => join(leading, rest, separator, tail));
  };
  if (inRoot !== null) {
    // At the workspace's root, its own name; deeper, the folder inside it.
    addFrom([[], list.slice(inRoot < list.length ? inRoot : inRoot - 1)]);
    places.push(() => join([], list.slice(inRoot - 1), separator));
  }
  addFrom(short);
  places.push(() => join(...whole, separator));
  return { name: file.name, full, nameAt: file.at, insideAt: inRoot === null ? 0 : (list[inRoot] ?? file).at, places };
}

/** How each file reads in the palette. Inside the workspace the place is its
 *  folder there, or the workspace's own name at its root; elsewhere the folder
 *  with home as "~"; a remote file keeps its host. Files that would look the
 *  same get longer places until they differ. Null for what is not a file. */
export function fileViews(files: readonly FileRef[], context: PlaceContext): (FileView | null)[] {
  const rows = files.map((file) => {
    const found = placesOf(file, context);
    if (!found) return null;
    const { places, ...view } = found;
    return { view: { ...view, place: places[0]() }, longer: places.slice(1) };
  });
  for (let changed = true; changed;) {
    changed = false;
    const shown = new Map<string, NonNullable<typeof rows[number]>[]>();
    for (const row of rows) {
      if (!row) continue;
      const look = `${row.view.name}\n${row.view.place.text}`;
      const same = shown.get(look);
      if (same) same.push(row); else shown.set(look, [row]);
    }
    for (const same of shown.values()) {
      if (same.every((row) => row.view.full === same[0].view.full)) continue;
      for (const { view, longer } of same) {
        const before = view.place.text;
        while (view.place.text === before && longer.length) view.place = longer.shift()!();
        if (view.place.text !== before) changed = true;
      }
    }
  }
  return rows.map((row) => row && row.view);
}

/** Where a query matched a file row. The name comes first, then the path
 *  inside the workspace, then the whole path; letters in order come last. */
export function fileMatches(view: FileView, query: string, indicesOf: (text: string, query: string) => number[]): { name: number[]; place: number[] } {
  const wanted = query.toLowerCase();
  const starts = [view.nameAt, view.insideAt, 0];
  const start = starts.find((at) => view.full.slice(at).toLowerCase().includes(wanted))
    ?? starts.find((at) => indicesOf(view.full.slice(at), query).length);
  if (!wanted || start === undefined) return { name: [], place: [] };
  const hits = new Set(indicesOf(view.full.slice(start), query).map((index) => index + start));
  return {
    name: [...hits].filter((index) => index >= view.nameAt).map((index) => index - view.nameAt),
    place: view.place.from.flatMap((source, index) => source >= 0 && hits.has(source) ? [index] : []),
  };
}
