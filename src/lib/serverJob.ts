/**
 * Runs a Fileora API tool on the processing server: upload → poll the status with the task's
 * token → download the result once.
 *
 *  1. Your VPS directly (App Center → API tools → "Processing server address for the app"):
 *     POST {api_base}/app/v1/jobs/{tool}. The server checks limits per phone (IP) and gives a
 *     token that only opens this one task. No key is in the app.
 *  2. The website (same as the website's own tool pages), when no address is set yet or the VPS
 *     can't be reached: POST {site}/wp-json/fileora/v1/jobs/{tool}. WordPress adds the key.
 *
 * App 1.2.5 (server 2.9): real progress. The upload reports how much is sent (XMLHttpRequest) and
 * starts again when no data gets through for 45 seconds; the server's step and percentage (when it
 * can measure one) are shown while it works; the download reports how much has arrived. A task that
 * was sent is remembered for up to 55 minutes, so its result can still be fetched after the app was
 * closed (resumeServerTool).
 */
import BlobUtil from 'react-native-blob-util';
import { SITE } from '../config';
import { apiBase } from '../remote/remote';
import { DATA, safeName, stripScheme } from '../store/files';
import { tr } from '../i18n/i18n';
import { readJsonSafe, writeJsonSafe } from './safeFile';
import { store } from '../store/store';

export type JobStatus = {
  status: 'queued' | 'running' | 'done' | 'failed'; ahead?: number; name?: string; size?: number; error?: string; kind?: string;
  text?: string; need?: string; note?: string;
  /** server 2.8: how many results, each result, the files that couldn't be processed, progress */
  count?: number; files?: { n: number; name: string; size: number; note?: string }[];
  failed?: { n: number; name: string; error: string; need?: string }[]; progress?: { done: number; total: number };
  /** server 2.9: the step (starting, converting, packaging, done) and a percentage only when it is measured */
  stage?: string; percent?: number;
  /** server 2.9: each file of the task (app 1.2.6 shows them as rows) */
  items?: { n?: number; name?: string; status?: string; error?: string }[];
};
/**
 * app 1.2.5: where a task is. f = 0…1, or null when it can't be measured (the screen then shows a
 * moving bar). Only "upload" and "download" depend on the phone's internet connection.
 */
export type ServerProgress = { phase: 'upload' | 'queued' | 'processing' | 'download' | 'reconnecting'; f: number | null; sent?: number; total?: number };
/** A task that was sent to the server, kept on the phone until its result is downloaded. */
export type SavedJob = { base: string; job: string; token: string; tool: string; names: string[]; at: number };
export type JobFile = { uri: string; name: string; mime: string };
/**
 * One result: path/name. 2.21: 2 results come as `files` (each downloaded on its own); 3 or more as one
 * ZIP (`zip`, the server's archive); `failed` lists the files the server couldn't process.
 */
export type JobResult = {
  path: string; name: string; text?: string; kind?: string; note?: string;
  files?: { path: string; name: string; note?: string }[];
  zip?: { path: string; name: string; count: number };
  failed?: { name: string; error: string }[];
};

class Unreachable extends Error {}
/** app 1.6: the task didn't reach the server (no connection, a stalled upload, the server not answering). */
export const isUnreachable = (e: unknown): boolean => e instanceof Unreachable;
/** app 1.4: the processing server refused the task because the credits are used up. */
export class CreditsUsedUp extends Error {}
/** app 1.4: credits.ts sets this to show the "used up" popup when the server refuses a task. */
let creditsRefused: () => void = () => {};
export function onCreditsRefused(fn: () => void) {
  creditsRefused = fn;
}

/** No data got through for this long during an upload: it is stopped and started again. */
export const STALL_MS = 45000;
/** Results stay on the server for about an hour; a saved task older than this isn't offered again. */
const KEEP_MS = 55 * 60000;

/* ---------- tasks remembered for "Get the results" after the app was closed ---------- */
const SAVED_FILE = `${DATA}/server-jobs.json`;
let savedCache: SavedJob[] | null = null;
async function savedList(): Promise<SavedJob[]> {
  if (!savedCache) {
    try {
      const d = await readJsonSafe<SavedJob[]>(SAVED_FILE);
      savedCache = Array.isArray(d) ? d : [];
    } catch {
      savedCache = [];
    }
  }
  savedCache = savedCache.filter(j => j && j.job && Date.now() - j.at < KEEP_MS);
  return savedCache;
}
async function keepSaved(list: SavedJob[]) {
  savedCache = list;
  try {
    await writeJsonSafe(SAVED_FILE, list);
  } catch {
    /* only a convenience */
  }
}
async function rememberJob(j: SavedJob) {
  const list = (await savedList()).filter(x => x.job !== j.job && x.tool !== j.tool);
  await keepSaved([...list, j]);
}
export async function forgetJob(job: string) {
  const list = await savedList();
  if (list.some(x => x.job === job)) await keepSaved(list.filter(x => x.job !== job));
}
/** The task for this tool that may still have a result on the server, or null. */
export async function savedJob(tool: string): Promise<SavedJob | null> {
  savedCache = null; // read again: the list may have been written by an earlier run of the app
  return (await savedList()).find(j => j.tool === tool) ?? null;
}

/** An upload that stopped: "network" (connection lost), "stall" (no data for STALL_MS), "cancelled". */
class UploadError extends Error {
  constructor(public kind: 'network' | 'stall' | 'cancelled', public sent: number) {
    super(kind);
  }
}

/**
 * POST a form with upload progress and a watchdog (fetch can't report upload progress).
 * Resolves with the answer's status and text, whatever the status.
 */
function sendForm(url: string, form: FormData, onSent: (sent: number, total: number) => void, signal?: { cancelled: boolean }): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    let last = Date.now();
    let sent = 0;
    let upDone = false;
    let why: 'stall' | 'cancelled' | '' = '';
    const timer = setInterval(() => {
      if (signal?.cancelled) {
        why = 'cancelled';
        x.abort();
      } else if (!upDone && Date.now() - last > STALL_MS) {
        why = 'stall';
        x.abort();
      }
    }, 1000);
    const end = () => clearInterval(timer);
    x.open('POST', url);
    x.setRequestHeader('Accept', 'application/json');
    // app 1.4: random install id, so the processing server can keep the credits count (no personal data)
    x.setRequestHeader('X-Fileora-Install', store.installId());
    if (x.upload) {
      x.upload.onprogress = (e: ProgressEvent) => {
        last = Date.now();
        if (e.lengthComputable && e.total > 0) {
          sent = e.loaded;
          if (e.loaded >= e.total) upDone = true; // all sent: now the server checks the files
          onSent(e.loaded, e.total);
        }
      };
    }
    x.onload = () => {
      end();
      resolve({ status: x.status, text: x.responseText ?? '' });
    };
    x.onerror = () => {
      end();
      reject(new UploadError('network', sent));
    };
    x.onabort = () => {
      end();
      reject(new UploadError(why === 'stall' ? 'stall' : 'cancelled', sent));
    };
    x.send(form);
  });
}

/** A task that needs the PDF's password: the screen asks for it and runs the task again with options.opw. */
export class NeedPassword extends Error {}

/**
 * The VPS gateway answered "not here" (FILEORA_APP_GATEWAY=0, an old server, or an HTML error page
 * from Nginx). Until app 1.0 this ended the task with "Not found." and only a later try (after the
 * App Center settings were read again) went through the website. Now the task goes on through the
 * website straight away, and the VPS is skipped for 10 minutes.
 */
let vpsSkipUntil = 0;
const VPS_SKIP_MS = 10 * 60000;
/** app 1.6: the processing server answered its health check: stop skipping it (apiWarm.ts). */
export function forgetVpsFailure() {
  vpsSkipUntil = 0;
}

async function json<T>(r: Response): Promise<T> {
  try {
    return (await r.json()) as T;
  } catch {
    throw new Error(tr('The server answered with HTTP {code}.', { code: r.status }));
  }
}

/** Where to send the task, in order: the VPS (if set), then the website. */
export function jobBases(): string[] {
  const site = `${SITE}/wp-json/fileora/v1`;
  const vps = apiBase();
  return vps && Date.now() >= vpsSkipUntil ? [`${vps}/app/v1`, site] : [site];
}

async function submit(
  base: string,
  tool: string,
  files: JobFile[],
  options: Record<string, unknown>,
  url?: string,
  onProgress?: (p: ServerProgress) => void,
  signal?: { cancelled: boolean },
) {
  const form = new FormData();
  for (const f of files) {
    const uri = f.uri.startsWith('/') ? `file://${f.uri}` : f.uri;
    form.append('files[]', { uri, name: f.name, type: f.mime } as unknown as Blob);
  }
  if (url) form.append('url', url);
  form.append('options', JSON.stringify(options));
  let r: { status: number; text: string };
  onProgress?.({ phase: 'upload', f: 0 });
  try {
    r = await sendForm(`${base}/jobs/${tool}`, form, (sent, total) => onProgress?.({ phase: 'upload', f: Math.min(1, sent / total), sent, total }), signal);
  } catch (e) {
    if (e instanceof UploadError && e.kind === 'cancelled') throw new Error('Cancelled.');
    if (e instanceof UploadError && e.kind === 'stall') throw new Unreachable('The upload stopped because no data got through for a while. Check your internet connection and try again.');
    throw new Unreachable('The processing server can’t be reached. Check your internet connection.');
  }
  const vps = base.endsWith('/app/v1');
  // a gateway error from the VPS itself (down, restarting): try the next address
  if (r.status === 502 || r.status === 503 || r.status === 504) {
    if (vps) vpsSkipUntil = Date.now() + 60000;
    if (r.status !== 503 || vps) throw new Unreachable(tr('The processing server isn’t answering (HTTP {code}).', { code: r.status }));
  }
  // the gateway is off or not there (404/405/403/401, or not JSON): use the website instead
  let created: { job?: string; token?: string; error?: string; message?: string; need?: string };
  try {
    created = JSON.parse(r.text) as typeof created;
    if (!created || typeof created !== 'object') throw new Error('not an object');
  } catch {
    if (vps) {
      vpsSkipUntil = Date.now() + VPS_SKIP_MS;
      throw new Unreachable(tr('The processing server answered with HTTP {code}.', { code: r.status }));
    }
    throw new Error(tr('The server answered with HTTP {code}.', { code: r.status }));
  }
  // app 1.4: the processing server says the credits are used up (App Center → Credits → check on the server)
  if (r.status === 402 || created.need === 'credits') {
    creditsRefused();
    throw new CreditsUsedUp(created.error ?? 'Your credits are used up. Renew your credits to use the tools again.');
  }
  if (r.status === 426 && created.need === 'update') throw new Error(created.error ?? 'Please update the Fileora app.');
  if (vps && [401, 403, 404, 405, 410].includes(r.status)) {
    // "This tool isn't available in the app" only concerns this tool; anything else: the gateway is off
    if (!/tool/i.test(created.error ?? '')) vpsSkipUntil = Date.now() + VPS_SKIP_MS;
    throw new Unreachable(created.error ?? `HTTP ${r.status}`);
  }
  if (r.status === 503 && /connected/i.test(created.error ?? '')) throw new Unreachable(created.error ?? 'The server isn’t connected.');
  if (r.status !== 202 || !created.job || !created.token) throw new Error(created.error ?? created.message ?? tr('The server couldn’t accept this request (error {code}).', { code: r.status }));
  return { job: created.job, token: created.token };
}

export async function runServerTool(
  tool: string,
  files: JobFile[],
  options: Record<string, unknown>,
  onStatus: (s: JobStatus) => void,
  signal?: { cancelled: boolean },
  url?: string,
  onProgress?: (p: ServerProgress) => void,
): Promise<JobResult> {
  let base = '';
  let job = '';
  let token = '';
  let lastErr: Error | null = null;
  const bases = jobBases();
  for (let i = 0; i < bases.length && !base; i++) {
    const b = bases[i];
    // the last address gets a second try after a short pause (a first connection can time out)
    for (let attempt = 0; attempt < (i === bases.length - 1 ? 2 : 1) && !base; attempt++) {
      if (signal?.cancelled) throw new Error('Cancelled.');
      if (attempt) await new Promise<void>(res => setTimeout(() => res(), 1500));
      try {
        ({ job, token } = await submit(b, tool, files, options, url, onProgress, signal));
        base = b;
      } catch (e) {
        lastErr = e as Error;
        if (!(e instanceof Unreachable)) throw e;
      }
    }
  }
  if (!base) throw lastErr ?? new Error('The processing server can’t be reached.');
  await rememberJob({ base, job, token, tool, names: files.map(f => f.name).slice(0, SERVER_BATCH), at: Date.now() });
  return settle(job, follow(base, job, token, tool, onStatus, signal, onProgress, false));
}

/** The connection was lost while the server worked: the task stays saved for "Get the results". */
export class LostConnection extends Error {}

/** Done, failed or cancelled: the saved task is forgotten (nothing to fetch later). */
async function settle(job: string, run: Promise<JobResult>): Promise<JobResult> {
  try {
    const res = await run;
    await forgetJob(job);
    return res;
  } catch (e) {
    if (!(e instanceof LostConnection)) await forgetJob(job);
    throw e;
  }
}

/**
 * app 1.2.5: fetches the result of a task sent earlier (the app was closed or lost the connection).
 * Throws when the server no longer has it.
 */
export async function resumeServerTool(saved: SavedJob, onStatus: (s: JobStatus) => void, signal?: { cancelled: boolean }, onProgress?: (p: ServerProgress) => void): Promise<JobResult> {
  return settle(saved.job, follow(saved.base, saved.job, saved.token, saved.tool, onStatus, signal, onProgress, true));
}

async function follow(
  base: string,
  job: string,
  token: string,
  tool: string,
  onStatus: (s: JobStatus) => void,
  signal: { cancelled: boolean } | undefined,
  onProgress: ((p: ServerProgress) => void) | undefined,
  resumed: boolean,
): Promise<JobResult> {
  const headers = { 'X-Fileora-Token': token, Accept: 'application/json' };
  onProgress?.({ phase: 'queued', f: null });

  let st: JobStatus = { status: 'queued' };
  let wait = 900;
  let misses = 0;
  const started = Date.now();
  while (st.status !== 'done') {
    if (signal?.cancelled) {
      fetch(`${base}/jobs/${job}`, { method: 'DELETE', headers }).catch(() => {});
      throw new Error('Cancelled.');
    }
    if (Date.now() - started > 30 * 60000) throw new Error('This is taking too long. Try a smaller file.');
    await new Promise<void>(res => setTimeout(() => res(), wait));
    wait = Math.min(wait + 300, 3000);
    let r: Response;
    try {
      r = await fetch(`${base}/jobs/${job}?t=${Date.now()}`, { headers });
    } catch {
      // app 1.6: the screen can say "Reconnecting…" while the polls fail (about 2 minutes before giving up)
      if (misses === 0 || misses % 5 === 0) onProgress?.({ phase: 'reconnecting', f: null });
      if (++misses > 40) throw new LostConnection('We lost the connection to the server. Your result can still be fetched for a while: open this tool again and tap “Get the results”.');
      continue; // brief network hiccup: keep polling
    }
    if (r.status === 502 && ++misses <= 20) continue;
    if (resumed && (r.status === 404 || r.status === 401 || r.status === 410)) throw new Error('That result is no longer on the server. Please run the task again.');
    st = await json<JobStatus>(r);
    if (!r.ok && !st.status) throw new Error(st.error ?? 'We lost track of this task. Please run it again.');
    misses = 0;
    onStatus(st);
    onProgress?.(st.status === 'queued' ? { phase: 'queued', f: null } : { phase: 'processing', f: typeof st.percent === 'number' ? Math.max(0, Math.min(1, st.percent / 100)) : null });
    if (st.status === 'failed') {
      if (st.need === 'password') throw new NeedPassword(st.error ?? 'This PDF needs its password.');
      throw new Error(st.error ?? 'The server couldn’t process this file.');
    }
  }

  if (st.kind === 'text') {
    // e.g. AI summary: the text comes with the status; it is also saved as a .txt file
    const name = safeName(st.name ?? `${tool}-result.txt`);
    const path = `${BlobUtil.fs.dirs.CacheDir}/${Date.now()}-${name}`;
    await BlobUtil.fs.writeFile(path, st.text ?? '', 'utf8');
    return { path, name, text: st.text, kind: 'text', note: st.note };
  }
  const failed = (st.failed ?? []).map(f => ({ name: f.name, error: f.error }));
  const fetchTo = async (name: string, query: string, part = 0, parts = 1) => {
    const path = `${BlobUtil.fs.dirs.CacheDir}/${Date.now()}-${safeName(name)}`;
    onProgress?.({ phase: 'download', f: parts > 1 ? part / parts : 0 });
    const task = BlobUtil.config({ path }).fetch('GET', `${base}/jobs/${job}/file${query}`, { 'X-Fileora-Token': token });
    // react-native-blob-util: how much has arrived (total is -1 when the server doesn't say)
    const withProgress = task as unknown as { progress?: (cfg: { interval: number }, fn: (got: number, total: number) => void) => unknown };
    if (onProgress && typeof withProgress.progress === 'function') {
      withProgress.progress({ interval: 250 }, (got, total) => {
        const n = Number(got), t = Number(total);
        onProgress({ phase: 'download', f: t > 0 ? (part + Math.min(1, n / t)) / parts : null, sent: n, total: t > 0 ? t : undefined });
      });
    }
    const res = await task;
    const code = res.info().status;
    if (code !== 200) {
      await BlobUtil.fs.unlink(path).catch(() => {});
      throw new Error(code === 410 ? 'The result was already downloaded. Please run the task again.' : tr('Download failed (HTTP {code}).', { code }));
    }
    return stripScheme(res.path() ?? path);
  };
  const count = st.count ?? 1;
  const list = st.files ?? [];
  // 2 results: each one on its own (no ZIP for 1–2 files). "of" tells the website when all were sent.
  if (count === 2 && list.length === 2) {
    const got = [];
    for (const [i, f] of list.entries()) got.push({ path: await fetchTo(f.name, `?n=${f.n}&of=2`, i, 2), name: safeName(f.name), note: f.note });
    return { path: got[0].path, name: got[0].name, note: got[0].note, files: got, failed };
  }
  const name = safeName(st.name ?? `${tool}-result`);
  const path = await fetchTo(name, '');
  if (count >= 3) return { path, name, zip: { path, name, count }, failed, note: st.note };
  return { path, name, note: list[0]?.note ?? st.note, failed };
}

/** Very large selections go to the server in parts of this many files, one part after the other. */
export const SERVER_BATCH = 20;
