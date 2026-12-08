/**
 * App state kept on this phone only (DocumentDir/fileora/state.json): Fileora's files, scan
 * documents, the Recycle Bin, the tool-usage history that drives Recently used / Popular / the
 * charts, cloud connections and settings. These files and this history stay on the phone; only
 * anonymous counts (tool name, size, no file names) go to App Monitoring, and only while
 * Settings → "Share anonymous usage" is on (see src/remote/telemetry.ts).
 */
import { useSyncExternalStore } from 'react';
import BlobUtil from 'react-native-blob-util';
import { DATA, DIRS, ensureDirs, sizeOf, uniquePath } from './files';
import { telemetry } from '../remote/telemetry';
import { onFlush, readJsonSafe, writeJsonSafe } from '../lib/safeFile';

/** downloaded/processed: tools · scan + scan-image: Scanned Images tab · convert: Convert PDFs tab */
export type Source = 'downloaded' | 'processed' | 'scan' | 'scan-image' | 'convert';
export type FileRec = {
  id: string;
  name: string;
  mime: string;
  size: number;
  path: string;
  source: Source;
  tool?: string;
  pages?: number;
  createdAt: number;
  openedAt?: number;
  /** scan document this page or PDF belongs to */
  docId?: string;
  /** Recycle Bin */
  trashedAt?: number;
  origPath?: string;
};
/** A scanned document (Scanned Images tab): its pages are image files, in order, plus an optional PDF. */
export type ScanDoc = { id: string; name: string; pageIds: string[]; pdfId?: string; createdAt: number; openedAt?: number; trashedAt?: number };
export type UsageEvent = { t: number; type: 'open' | 'done'; tool: string; bytes?: number };
export type ThemePref = 'system' | 'light' | 'dark';
export type CloudId = 'gdrive' | 'jiocloud' | 'onedrive';
type State = {
  v: 2;
  loaded: boolean;
  theme: ThemePref;
  /** app 1.1: language chosen from the top bar ('' = the phone's language when Fileora has it) */
  lang: string;
  files: FileRec[];
  docs: ScanDoc[];
  bin: FileRec[];
  binDocs: ScanDoc[];
  events: UsageEvent[];
  clouds: Partial<Record<CloudId, { connectedAt: number }>>;
  /** app 1.2.7: text size chosen in Settings → Appearance (1 = normal; on top of the phone's own font size) */
  textSize: number;
  /** app 1.3: 2 = the text size default is Small (0.9); older saved state is moved over once */
  textSizeV: number;
  /** app 1.3: Credits (App Center → Credits): bytes of finished tasks in the current period */
  credits: Credits;
  /** app 1.4: random id of this install (no personal data); the processing server counts credits by it */
  installId: string;
  /** app 1.4: when the "credits running low" popup was last shown, and in which period */
  creditsWarn: { at: number; period: string };
};
/** app 1.3: what Credits keeps on this phone. period = "<reset>:<day/week/month key>", epoch = App Center's "new period" counter. */
export type Credits = { bytes: number; period: string; epoch: number };
/** app 1.3: the default text size after install: Small */
export const DEFAULT_TEXT_SIZE = 0.9;
/** app 1.2.7: the text sizes offered in Settings → Appearance → Text size */
export const TEXT_SIZES = [0.9, 1, 1.15, 1.3] as const;

const FILE = `${DATA}/state.json`;
const TRASH = `${DATA}/trash`;
const MAX_EVENTS = 1000;
let state: State = { v: 2, loaded: false, theme: 'system', lang: '', files: [], docs: [], bin: [], binDocs: [], events: [], clouds: {}, textSize: DEFAULT_TEXT_SIZE, textSizeV: 2, credits: { bytes: 0, period: '', epoch: 0 }, installId: '', creditsWarn: { at: 0, period: '' } };
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  listeners.forEach(l => l());
}
function save() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!state.loaded) return Promise.resolve(); // never overwrite saved data before it was read
  const { v, theme, lang, files, docs, bin, binDocs, events, clouds } = state;
  return writeJsonSafe(FILE, { v, theme, lang, files, docs, bin, binDocs, events, clouds });
}
function persist() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
}
// app going to the background: write pending changes now
onFlush(() => (saveTimer ? save() : undefined));
function set(next: Partial<State>) {
  state = { ...state, ...next };
  emit();
  persist();
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function existing(list: FileRec[] | undefined): Promise<FileRec[]> {
  const out: FileRec[] = [];
  for (const f of list ?? []) if (await BlobUtil.fs.exists(f.path)) out.push(f);
  return out;
}

/** Moves a file into the bin folder; returns the bin record. */
async function toBin(f: FileRec, now: number): Promise<FileRec> {
  if (!(await BlobUtil.fs.isDir(TRASH))) await BlobUtil.fs.mkdir(TRASH).catch(() => {});
  const path = `${TRASH}/${f.id}-${f.name}`;
  await BlobUtil.fs.mv(f.path, path).catch(() => {});
  return { ...f, path, origPath: f.path, trashedAt: now };
}
async function fromBin(f: FileRec): Promise<FileRec> {
  const orig = f.origPath ?? `${DIRS.processed}/${f.name}`;
  const dir = orig.slice(0, orig.lastIndexOf('/'));
  if (!(await BlobUtil.fs.isDir(dir))) await BlobUtil.fs.mkdir(dir).catch(() => {});
  const path = (await BlobUtil.fs.exists(orig)) ? await uniquePath(dir, f.name) : orig;
  await BlobUtil.fs.mv(f.path, path);
  const rest: FileRec = { ...f, path, name: path.slice(path.lastIndexOf('/') + 1) };
  delete rest.trashedAt;
  delete rest.origPath;
  return rest;
}

export const store = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },

  async load() {
    if (state.loaded) return; // app 1.2.2: once per app run (see remote.load)
    await ensureDirs();
    try {
      const d = await readJsonSafe<Partial<State> & { v?: number }>(FILE);
      if (d) {
        // forget records whose file was removed outside the app
        let files = await existing(d.files);
        const bin = await existing(d.bin);
        let docs = (d.docs ?? []).map(doc => ({ ...doc, pageIds: doc.pageIds.filter(id => files.some(f => f.id === id)) }));
        if ((d.v ?? 1) < 2) {
          // 0.3: every scanned image was its own file, scanned PDFs had no document
          docs = [];
          files = files.map(f => {
            if (f.source === 'scan-image' && !f.docId) {
              const doc: ScanDoc = { id: uid(), name: f.name.replace(/\.[a-z]+$/i, ''), pageIds: [f.id], createdAt: f.createdAt };
              docs.push(doc);
              return { ...f, docId: doc.id };
            }
            return f.source === 'scan' && !f.docId ? { ...f, source: 'convert' as const } : f;
          });
        }
        state = {
          v: 2,
          loaded: true,
          theme: d.theme ?? 'system',
          lang: typeof d.lang === 'string' ? d.lang : '',
          files,
          docs: docs.filter(doc => doc.pageIds.length > 0),
          bin,
          binDocs: (d.binDocs ?? []).filter(doc => bin.some(f => f.docId === doc.id)),
          events: (d.events ?? []).slice(-MAX_EVENTS),
          clouds: d.clouds ?? {},
          // 1.3: Small is the default; state saved before 1.3 with the old default (Normal) moves to Small once
          textSize:
            typeof d.textSize === 'number' && (TEXT_SIZES as readonly number[]).includes(d.textSize) && !(d.textSizeV !== 2 && d.textSize === 1)
              ? d.textSize
              : DEFAULT_TEXT_SIZE,
          textSizeV: 2,
          credits: cleanCredits(d.credits),
          installId: typeof d.installId === 'string' && UUID.test(d.installId) ? d.installId : UUID.test(state.installId) ? state.installId : newInstallId(),
          creditsWarn:
            d.creditsWarn && typeof d.creditsWarn === 'object'
              ? { at: Number(d.creditsWarn.at) || 0, period: String(d.creditsWarn.period || '').slice(0, 40) }
              : { at: 0, period: '' },
        };
        emit();
        if ((d.v ?? 1) < 2 || d.textSizeV !== 2 || d.installId !== state.installId) persist();
        return;
      }
    } catch {
      // unexpected data: start fresh below (files on disk stay)
    }
    // Nothing readable: keep the damaged file aside instead of overwriting it, so it can be recovered.
    if (await BlobUtil.fs.exists(FILE)) await BlobUtil.fs.cp(FILE, `${FILE}.damaged-${Date.now()}`).catch(() => {});
    state = { ...state, loaded: true };
    emit();
  },

  setTheme(theme: ThemePref) {
    set({ theme });
  },
  setTextSize(textSize: number) {
    set({ textSize: (TEXT_SIZES as readonly number[]).includes(textSize) ? textSize : DEFAULT_TEXT_SIZE });
  },
  /** app 1.3: Credits (src/credits/credits.ts keeps the rules) */
  setCredits(credits: Credits) {
    set({ credits: cleanCredits(credits) });
  },
  getCredits(): Credits {
    return state.credits;
  },
  /** app 1.4 */
  installId(): string {
    if (!UUID.test(state.installId)) set({ installId: newInstallId() });
    return state.installId;
  },
  setCreditsWarn(w: { at: number; period: string }) {
    set({ creditsWarn: w });
  },
  setLang(lang: string) {
    set({ lang });
  },
  setCloud(id: CloudId, connected: boolean) {
    const clouds = { ...state.clouds };
    if (connected) clouds[id] = { connectedAt: Date.now() };
    else delete clouds[id];
    set({ clouds });
  },

  async addFile(f: Omit<FileRec, 'id' | 'createdAt' | 'size'> & { size?: number }): Promise<FileRec> {
    const rec: FileRec = { ...f, id: uid(), createdAt: Date.now(), size: f.size ?? (await sizeOf(f.path)) };
    set({ files: [rec, ...state.files] });
    return rec;
  },
  markOpened(id: string) {
    set({ files: state.files.map(f => (f.id === id ? { ...f, openedAt: Date.now() } : f)) });
  },
  /** Downloads → Opened → Delete all: empties the Opened list only; the files themselves stay. */
  clearOpened() {
    set({ files: state.files.map(f => (f.openedAt ? { ...f, openedAt: undefined } : f)) });
  },

  /* ---------- scan documents ---------- */
  addDoc(d: { name: string; pageIds: string[]; pdfId?: string }): ScanDoc {
    const doc: ScanDoc = { id: uid(), createdAt: Date.now(), ...d };
    const ids = new Set([...d.pageIds, ...(d.pdfId ? [d.pdfId] : [])]);
    set({ docs: [doc, ...state.docs], files: state.files.map(f => (ids.has(f.id) ? { ...f, docId: doc.id } : f)) });
    return doc;
  },
  updateDoc(id: string, patch: Partial<Pick<ScanDoc, 'name' | 'pageIds' | 'pdfId' | 'openedAt'>>) {
    const ids = new Set([...(patch.pageIds ?? []), ...(patch.pdfId ? [patch.pdfId] : [])]);
    set({
      docs: state.docs.map(d => (d.id === id ? { ...d, ...patch } : d)),
      files: ids.size ? state.files.map(f => (ids.has(f.id) ? { ...f, docId: id } : f)) : state.files,
    });
  },

  /* ---------- Recycle Bin ---------- */
  /** Moves a file to the Recycle Bin (it can be restored). */
  async trashFile(id: string) {
    const f = state.files.find(x => x.id === id);
    if (!f) return;
    const binned = await toBin(f, Date.now());
    let docs = state.docs;
    let binDocs = state.binDocs;
    const bin = [binned, ...state.bin];
    if (f.docId) {
      docs = docs.map(d => (d.id === f.docId ? { ...d, pageIds: d.pageIds.filter(p => p !== id), pdfId: d.pdfId === id ? undefined : d.pdfId } : d));
      const doc = docs.find(d => d.id === f.docId);
      if (doc && doc.pageIds.length === 0) {
        // the last page went: the whole document goes to the bin (with its PDF)
        await store.trashDoc(doc.id, { files: state.files.filter(x => x.id !== id), bin, docs });
        return;
      }
    }
    set({ files: state.files.filter(x => x.id !== id), bin, docs, binDocs });
  },
  /** Downloads → Downloaded / Processed → Delete all: moves exactly these files to the Recycle Bin. */
  async trashMany(ids: string[]) {
    for (const id of ids) await store.trashFile(id);
  },
  async trashDoc(docId: string, base?: { files: FileRec[]; bin: FileRec[]; docs: ScanDoc[] }) {
    const files0 = base?.files ?? state.files;
    const doc = (base?.docs ?? state.docs).find(d => d.id === docId);
    if (!doc) return;
    const now = Date.now();
    const mine = files0.filter(f => f.docId === docId);
    const binned: FileRec[] = [];
    for (const f of mine) binned.push(await toBin(f, now));
    set({
      files: files0.filter(f => f.docId !== docId),
      docs: (base?.docs ?? state.docs).filter(d => d.id !== docId),
      bin: [...binned, ...(base?.bin ?? state.bin)],
      binDocs: [{ ...doc, trashedAt: now }, ...state.binDocs],
    });
  },
  async restoreFile(id: string) {
    const f = state.bin.find(x => x.id === id);
    if (!f) return;
    const back = await fromBin(f);
    const liveDoc = back.docId ? state.docs.find(d => d.id === back.docId) : undefined;
    let docs = state.docs;
    if (liveDoc) {
      docs = docs.map(d =>
        d.id === liveDoc.id
          ? back.source === 'scan-image'
            ? { ...d, pageIds: [...d.pageIds, back.id] }
            : { ...d, pdfId: d.pdfId ?? back.id }
          : d,
      );
    }
    const rec = liveDoc || !back.docId ? back : { ...back, docId: undefined, source: back.source === 'scan' ? ('convert' as const) : back.source };
    if (!liveDoc && rec.source === 'scan-image') {
      // its document is gone: the page comes back as a one-page document
      const doc: ScanDoc = { id: uid(), name: rec.name.replace(/\.[a-z]+$/i, ''), pageIds: [rec.id], createdAt: Date.now() };
      set({ bin: state.bin.filter(x => x.id !== id), files: [{ ...rec, docId: doc.id }, ...state.files], docs: [doc, ...docs] });
      return;
    }
    set({ bin: state.bin.filter(x => x.id !== id), files: [rec, ...state.files], docs });
  },
  async restoreDoc(docId: string) {
    const doc = state.binDocs.find(d => d.id === docId);
    if (!doc) return;
    const restored: FileRec[] = [];
    for (const f of state.bin.filter(x => x.docId === docId)) restored.push(await fromBin(f).catch(() => f));
    const ok = restored.filter(f => !f.trashedAt);
    const live: ScanDoc = { ...doc };
    delete live.trashedAt;
    set({
      bin: state.bin.filter(x => x.docId !== docId),
      binDocs: state.binDocs.filter(d => d.id !== docId),
      files: [...ok, ...state.files],
      docs: [{ ...live, pageIds: live.pageIds.filter(p => ok.some(f => f.id === p)), pdfId: ok.some(f => f.id === live.pdfId) ? live.pdfId : undefined }, ...state.docs],
    });
  },
  async purgeFile(id: string) {
    const f = state.bin.find(x => x.id === id);
    if (f) await BlobUtil.fs.unlink(f.path).catch(() => {});
    set({ bin: state.bin.filter(x => x.id !== id) });
  },
  async purgeDoc(docId: string) {
    for (const f of state.bin.filter(x => x.docId === docId)) await BlobUtil.fs.unlink(f.path).catch(() => {});
    set({ bin: state.bin.filter(x => x.docId !== docId), binDocs: state.binDocs.filter(d => d.id !== docId) });
  },
  async emptyBin() {
    for (const f of state.bin) await BlobUtil.fs.unlink(f.path).catch(() => {});
    set({ bin: [], binDocs: [] });
  },

  /* ---------- usage ---------- */
  logOpen(tool: string) {
    telemetry.track('open', tool);
    set({ events: [...state.events, { t: Date.now(), type: 'open' as const, tool }].slice(-MAX_EVENTS) });
  },
  logDone(tool: string, bytes: number) {
    telemetry.track('done', tool, bytes);
    set({ events: [...state.events, { t: Date.now(), type: 'done' as const, tool, bytes }].slice(-MAX_EVENTS) });
    doneHooks.forEach(h => {
      try {
        h(tool, bytes);
      } catch {
        // a hook never stops the task from being saved
      }
    });
  },
  /** app 1.3: called after every finished task (Credits counts the MB). Returns an unsubscribe function. */
  onDone(h: (tool: string, bytes: number) => void) {
    doneHooks.add(h);
    return () => doneHooks.delete(h);
  },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A random UUID v4 for this install (Math.random is enough: it only has to be unique, not secret). */
function newInstallId(): string {
  const h = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  h[12] = '4';
  h[16] = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  const x = h.join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
const doneHooks = new Set<(tool: string, bytes: number) => void>();

function cleanCredits(c: unknown): Credits {
  const o = (c && typeof c === 'object' ? c : {}) as Partial<Credits>;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
  return { bytes: n(o.bytes), period: typeof o.period === 'string' ? o.period.slice(0, 40) : '', epoch: Math.floor(n(o.epoch)) };
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(state));
}
