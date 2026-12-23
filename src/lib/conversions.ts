/**
 * App 1.6: one place that knows every conversion that is running or has just finished.
 *
 * Until 1.5 a conversion lived inside the tool's screen: leaving the screen cancelled it, and nothing
 * else in the app could tell how far it was. Now the tool's screen reports to this manager while it
 * works, and everything else reads from it:
 *   - the Conversion screen (circular progress, percentage, status, completed / pending / failed files)
 *   - the small bar on other screens ("Converting 3 of 7 · 42%")
 *   - the phone's notifications (convNotify.ts: progress while it runs, "ready" or "failed" at the end)
 *
 * It also stops a duplicate: the same tool with the same files can't be started twice at once.
 * Nothing here talks to the server; the upload, status and download stay in serverJob.ts.
 */
import { useSyncExternalStore } from 'react';
import { DATA } from '../store/files';
import { readJsonSafe, writeJsonSafe } from './safeFile';
import { FileRow, rowCounts } from './fileRows';

export type ConvState =
  | 'waiting-net' // accepted without internet: starts by itself when the connection is back
  | 'preparing'
  | 'uploading'
  | 'queued'
  | 'processing'
  | 'downloading'
  | 'saving'
  | 'done'
  | 'failed'
  | 'cancelled'
  | 'interrupted'; // the app was closed, or the connection was lost: the result may still be fetched

export const ACTIVE: ConvState[] = ['waiting-net', 'preparing', 'uploading', 'queued', 'processing', 'downloading', 'saving'];
export const isActive = (s: ConvState) => ACTIVE.includes(s);

export type Conv = {
  id: string;
  tool: string;
  toolName: string;
  /** one per file, in the order the rows are shown */
  names: string[];
  /** the file ids in Fileora for each name, when known (so "Retry" can open the tool with them) */
  fileIds: (string | null)[];
  state: ConvState;
  /** the status line, e.g. "Uploading 80%" or "Converting on the server… 40%" */
  label: string;
  /** 0–100 over all files; null when it can't be measured yet */
  percent: number | null;
  rows: FileRow[];
  startedAt: number;
  endedAt: number | null;
  error: string | null;
  /** how many result files were saved (a ZIP counts its files) */
  results: number;
  /** the user was away from the tool's screen when it ended */
  seenDone: boolean;
};

export type ConvCounts = { total: number; done: number; failed: number; pending: number };

/** A row's share of the whole task, 0…1: the upload is the first third, the server the middle, the download the end. */
export function rowValue(r: FileRow): number {
  const p = (r.progress ?? 0) / 100;
  switch (r.status) {
    case 'waiting':
      return 0;
    case 'uploading':
      return 0.3 * p;
    case 'queued':
      return 0.3;
    case 'processing':
      return r.progress === null ? 0.5 : 0.3 + 0.6 * p;
    case 'downloading':
      return 0.9 + 0.1 * p;
    default:
      return 1; // done or failed: nothing more to wait for
  }
}

/** Overall percentage of a task over its rows (0–100), or null before anything is known. */
export function overallPercent(rows: FileRow[]): number | null {
  if (!rows.length) return null;
  const sum = rows.reduce((s, r) => s + rowValue(r), 0);
  return Math.max(0, Math.min(100, Math.round((sum / rows.length) * 100)));
}

export function countsOf(c: Pick<Conv, 'rows' | 'names'>): ConvCounts {
  const n = c.rows.length || c.names.length;
  const k = rowCounts(c.rows);
  return { total: n, done: k.done, failed: k.failed, pending: Math.max(0, n - k.done - k.failed) };
}

/** Which state a set of rows is in, from the file that is furthest behind. */
export function stateFromRows(rows: FileRow[]): ConvState {
  const live = rows.filter(r => r.status !== 'done' && r.status !== 'failed');
  if (!live.length) return 'saving';
  const order: ConvState[] = ['preparing', 'uploading', 'queued', 'processing', 'downloading'];
  const of = (r: FileRow): ConvState => (r.status === 'waiting' ? 'preparing' : (r.status as ConvState));
  return live.map(of).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
}

/* ---------- the store ---------- */

type Listener = () => void;
const FILE = `${DATA}/conversions.json`;
const KEEP = 10;

let items: Conv[] = [];
const listeners = new Set<Listener>();
let seq = 0;
let loaded = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const retries = new Map<string, () => void>();
const cancels = new Map<string, () => void>();

function emit() {
  listeners.forEach(l => l());
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save();
  }, 800);
}
function save() {
  // only what is worth knowing after a restart: no rows, no file ids
  const slim = items.slice(0, KEEP).map(c => ({ ...c, rows: [] as FileRow[], fileIds: c.fileIds }));
  writeJsonSafe(FILE, slim).catch(() => {});
}
function put(id: string, change: (c: Conv) => Conv) {
  let hit = false;
  items = items.map(c => {
    if (c.id !== id) return c;
    hit = true;
    return change(c);
  });
  if (hit) emit();
}
const sameFiles = (a: string[], b: string[]) => a.length === b.length && a.every((n, i) => n === b[i]);

/** What a tool's screen holds while it runs a conversion. Every call is safe after the task has ended. */
export type ConvHandle = {
  id: string;
  /** the status line and the state, e.g. h.set('uploading', 'Uploading 80%') */
  set(state: ConvState, label?: string): void;
  /** the rows changed (the screen passes the same function it gives its own setRows) */
  rows(change: (r: FileRow[]) => FileRow[]): void;
  /** the status line only */
  label(label: string): void;
  done(results: number, failedNames?: string[]): void;
  fail(message: string): void;
  interrupted(message: string): void;
  cancel(): void;
  onRetry(fn: () => void): void;
  /** what the Cancel button of the Conversion screen does (stops the upload / waiting) */
  onCancel(fn: () => void): void;
};

export const convs = {
  /**
   * Starts to follow a conversion. Returns null when the same tool is already converting the same
   * files (a double tap, or the screen opened twice): the caller must not start a second one.
   */
  begin(a: { tool: string; toolName: string; names: string[]; sizes?: number[]; fileIds?: (string | null)[]; state?: ConvState; label?: string }): ConvHandle | null {
    if (items.some(c => isActive(c.state) && c.tool === a.tool && sameFiles(c.names, a.names))) return null;
    const id = `c${Date.now().toString(36)}${(seq++).toString(36)}`;
    const rows: FileRow[] = a.names.map((name, i) => ({ name, size: Math.max(0, a.sizes?.[i] ?? 0), status: 'waiting', progress: null }));
    const c: Conv = {
      id,
      tool: a.tool,
      toolName: a.toolName,
      names: a.names,
      fileIds: a.fileIds ?? a.names.map(() => null),
      state: a.state ?? 'preparing',
      label: a.label ?? 'Getting ready',
      percent: 0,
      rows,
      startedAt: Date.now(),
      endedAt: null,
      error: null,
      results: 0,
      seenDone: false,
    };
    items = [c, ...items].slice(0, KEEP + 5);
    emit();
    return handleFor(id);
  },
  get: (id: string) => items.find(c => c.id === id) ?? null,
  all: () => items,
  active: () => items.filter(c => isActive(c.state)),
  /** The task that is running, or the one that finished last. */
  latest: () => items.find(c => isActive(c.state)) ?? items[0] ?? null,
  forTool: (tool: string) => items.find(c => c.tool === tool) ?? null,
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  retryOf: (id: string) => retries.get(id),
  cancelOf: (id: string) => cancels.get(id),
  /** the tool's screen was closed: its Retry no longer works (the Conversion screen opens the tool instead) */
  clearRetry(id: string) {
    retries.delete(id);
  },
  markSeen(id: string) {
    put(id, c => (c.seenDone ? c : { ...c, seenDone: true }));
  },
  remove(id: string) {
    items = items.filter(c => c.id !== id || isActive(c.state));
    retries.delete(id);
    cancels.delete(id);
    emit();
  },
  /** At app start: what was saved last time. A task that was running then can't be running now. */
  async load() {
    if (loaded) return;
    loaded = true;
    try {
      const d = await readJsonSafe<Conv[]>(FILE);
      if (!Array.isArray(d)) return;
      const old = d
        .filter(c => c && c.id && c.tool)
        .map(c => (isActive(c.state) ? { ...c, state: 'interrupted' as ConvState, label: 'The app was closed during this conversion.', percent: null, endedAt: c.endedAt ?? Date.now() } : c));
      // what started in this run stays in front
      items = [...items, ...old.filter(o => !items.some(c => c.id === o.id))].slice(0, KEEP + 5);
      emit();
    } catch {
      /* a convenience only */
    }
  },
  /** tests */
  reset() {
    items = [];
    retries.clear();
    cancels.clear();
    loaded = false;
    emit();
  },
};

function handleFor(id: string): ConvHandle {
  const ended = () => {
    const c = convs.get(id);
    return !c || !isActive(c.state);
  };
  return {
    id,
    set(state, label) {
      if (ended()) return;
      put(id, c => ({ ...c, state, label: label ?? c.label }));
    },
    label(label) {
      if (ended()) return;
      put(id, c => (c.label === label ? c : { ...c, label }));
    },
    rows(change) {
      if (ended()) return;
      put(id, c => {
        const rows = change(c.rows);
        if (rows === c.rows) return c;
        const pct = overallPercent(rows);
        // the state follows the rows unless the task waits for the internet or is saving
        const state = c.state === 'waiting-net' || c.state === 'saving' ? c.state : stateFromRows(rows);
        return { ...c, rows, percent: pct, state };
      });
    },
    done(results, failedNames = []) {
      if (ended()) return;
      put(id, c => {
        const rows = c.rows.map(r => (r.status === 'failed' ? r : failedNames.includes(r.name) ? { ...r, status: 'failed' as const, progress: null } : { ...r, status: 'done' as const, progress: 100 }));
        return { ...c, rows, state: 'done', label: 'Done', percent: 100, results, endedAt: Date.now(), error: null };
      });
    },
    fail(message) {
      if (ended()) return;
      put(id, c => {
        const rows = c.rows.map(r => (r.status === 'done' || r.status === 'failed' ? r : { ...r, status: 'failed' as const, progress: null, error: message }));
        return { ...c, rows, state: 'failed', label: 'Failed', endedAt: Date.now(), error: message };
      });
    },
    interrupted(message) {
      if (ended()) return;
      put(id, c => ({ ...c, state: 'interrupted', label: message, endedAt: Date.now(), error: message, percent: c.percent }));
    },
    cancel() {
      if (ended()) return;
      put(id, c => ({ ...c, state: 'cancelled', label: 'Cancelled', endedAt: Date.now() }));
    },
    onRetry(fn) {
      retries.set(id, fn);
    },
    onCancel(fn) {
      cancels.set(id, fn);
    },
  };
}

export function useConversions(): Conv[] {
  return useSyncExternalStore(convs.subscribe, convs.all);
}
export function useConversion(id?: string): Conv | null {
  const all = useConversions();
  return (id ? all.find(c => c.id === id) : undefined) ?? (id ? null : (all.find(c => isActive(c.state)) ?? all[0] ?? null));
}
