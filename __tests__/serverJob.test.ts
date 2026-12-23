/**
 * App 1.0: a server tool must work on the first tap even when the VPS app gateway is off.
 * Before, the gateway's 404 ("Not found.") ended the task; now the task goes to the website.
 */
jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: { dirs: { CacheDir: '/cache' }, writeFile: jest.fn(async () => {}), unlink: jest.fn(async () => {}) },
    config: () => ({ fetch: async () => ({ info: () => ({ status: 200 }), path: () => '/cache/out.pdf' }) }),
  },
}));
jest.mock('../src/config', () => ({ SITE: 'https://www.example.in' }));
jest.mock('../src/remote/remote', () => ({ apiBase: () => 'https://api.example.in' }));
jest.mock('../src/store/files', () => ({ DATA: '/data', safeName: (n: string) => n, stripScheme: (p: string) => p }));
const savedFile: { data: unknown } = { data: null };
jest.mock('../src/lib/safeFile', () => ({
  onFlush: () => {},
  readJsonSafe: async () => savedFile.data,
  writeJsonSafe: async (_p: string, d: unknown) => {
    savedFile.data = d;
  },
}));

import { runServerTool, jobBases, NeedPassword, resumeServerTool, savedJob, ServerProgress } from '../src/lib/serverJob';

const realSetInterval = globalThis.setInterval.bind(globalThis);

/**
 * app 1.2.5: uploads go through XMLHttpRequest (upload progress + watchdog). This stand-in answers
 * from the same mocked fetch, so every test sees one list of calls. stall = never answers.
 */
let xhrCount = 0;
let stallFirst = 0;
class FakeXHR {
  status = 0;
  responseText = '';
  upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  private url = '';
  private method = 'GET';
  private aborted = false;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader() {}
  abort() {
    if (this.aborted) return;
    this.aborted = true;
    this.onabort?.();
  }
  send() {
    const n = ++xhrCount;
    if (n <= stallFirst) return; // stalls: no progress, no answer (the watchdog aborts it)
    Promise.resolve().then(async () => {
      try {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
        this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
        const r = (await (globalThis as unknown as { fetch: (u: string, i: { method: string }) => Promise<{ status: number; json: () => Promise<unknown> }> }).fetch(this.url, { method: this.method })) as { status: number; json: () => Promise<unknown> };
        this.status = r.status;
        this.responseText = JSON.stringify(await r.json());
        this.onload?.();
      } catch {
        this.onerror?.();
      }
    });
  }
}
(globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = FakeXHR;

type Call = { url: string; method: string };
function mockFetch(answers: ((c: Call) => { status: number; body?: unknown } | undefined)[]) {
  const calls: Call[] = [];
  (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: { method?: string }) => {
    const c = { url, method: init?.method ?? 'GET' };
    calls.push(c);
    for (const a of answers) {
      const r = a(c);
      if (r) return { status: r.status, ok: r.status < 400, json: async () => r.body ?? {} };
    }
    throw new Error('network');
  });
  return calls;
}
const file = [{ uri: '/tmp/a.docx', name: 'a.docx', mime: 'application/msword' }];
const FastTimers = () => jest.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0; }) as unknown as typeof setTimeout);

beforeEach(() => {
  FastTimers();
  xhrCount = 0;
  stallFirst = 0;
  savedFile.data = null;
});
afterEach(() => jest.restoreAllMocks());

test('gateway off (404 "Not found.") -> the website runs the task, first try', async () => {
  const calls = mockFetch([
    c => (c.url.startsWith('https://api.example.in/app/v1/jobs/') && c.method === 'POST' ? { status: 404, body: { error: 'Not found.' } } : undefined),
    c => (c.url.endsWith('/wp-json/fileora/v1/jobs/word2pdf') && c.method === 'POST' ? { status: 202, body: { job: 'j1', token: 't1' } } : undefined),
    c => (c.url.includes('/wp-json/fileora/v1/jobs/j1?') ? { status: 200, body: { status: 'done', name: 'a.pdf', kind: 'file' } } : undefined),
  ]);
  const res = await runServerTool('word2pdf', file, {}, () => {});
  expect(res.name).toBe('a.pdf');
  expect(calls[0].url).toContain('api.example.in/app/v1/jobs/word2pdf');
  expect(calls[1].url).toContain('www.example.in/wp-json/fileora/v1/jobs/word2pdf');
  // the gateway is skipped for a while: the next task goes straight to the website
  expect(jobBases()).toEqual(['https://www.example.in/wp-json/fileora/v1']);
});

test('a locked PDF -> NeedPassword (the screen asks for it)', async () => {
  mockFetch([
    c => (c.method === 'POST' ? { status: 202, body: { job: 'j2', token: 't2' } } : undefined),
    c => (c.url.includes('/jobs/j2?') ? { status: 200, body: { status: 'failed', error: 'a.pdf is password-protected.', need: 'password' } } : undefined),
  ]);
  await expect(runServerTool('ocr', file, {}, () => {})).rejects.toBeInstanceOf(NeedPassword);
});

test('a first connection that fails is tried again', async () => {
  let n = 0;
  mockFetch([
    c => (c.method === 'POST' && n++ === 0 ? { status: 502 } : undefined),
    c => (c.method === 'POST' ? { status: 202, body: { job: 'j3', token: 't3' } } : undefined),
    c => (c.url.includes('/jobs/j3?') ? { status: 200, body: { status: 'done', name: 'b.pdf', kind: 'file' } } : undefined),
  ]);
  const res = await runServerTool('pdf2word', file, {}, () => {});
  expect(res.name).toBe('b.pdf');
});

test('reports upload progress, the server percentage, and forgets the task when done', async () => {
  mockFetch([
    c => (c.method === 'POST' ? { status: 202, body: { job: 'j4', token: 't4' } } : undefined),
    c => (c.url.includes('/jobs/j4?') ? { status: 200, body: { status: 'done', name: 'c.pdf', kind: 'file', stage: 'done', percent: 100 } } : undefined),
  ]);
  const seen: ServerProgress[] = [];
  const res = await runServerTool('pdf2word', file, {}, () => {}, undefined, undefined, p => seen.push(p));
  expect(res.name).toBe('c.pdf');
  expect(seen.filter(p => p.phase === 'upload').map(p => p.f)).toEqual([0, 0.5, 1]);
  expect(seen.some(p => p.phase === 'processing' && p.f === 1)).toBe(true);
  expect(seen.some(p => p.phase === 'download')).toBe(true);
  expect(await savedJob('pdf2word')).toBeNull();
});

test('a stalled upload is started again (watchdog)', async () => {
  let t = 1_000_000_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => (t += 20000));
  jest.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void) => realSetInterval(fn, 2)) as unknown as typeof setInterval);
  stallFirst = 1; // the first upload stalls; the next try (the website, or its second try) works
  mockFetch([
    c => (c.method === 'POST' ? { status: 202, body: { job: 'j5', token: 't5' } } : undefined),
    c => (c.url.includes('/jobs/j5?') ? { status: 200, body: { status: 'done', name: 'd.pdf', kind: 'file' } } : undefined),
  ]);
  const res = await runServerTool('pdf2word', file, {}, () => {});
  expect(res.name).toBe('d.pdf');
  expect(xhrCount).toBe(2);
});

test('a task from earlier: its result can be fetched again (Get the results)', async () => {
  savedFile.data = [{ base: 'https://api.example.in/app/v1', job: 'j6', token: 't6', tool: 'ocr', names: ['scan.pdf'], at: Date.now() }];
  const saved = await savedJob('ocr');
  expect(saved?.job).toBe('j6');
  mockFetch([c => (c.url.includes('/jobs/j6?') ? { status: 200, body: { status: 'done', name: 'scan-ocr.pdf', kind: 'file' } } : undefined)]);
  const res = await resumeServerTool(saved!, () => {});
  expect(res.name).toBe('scan-ocr.pdf');
  expect(await savedJob('ocr')).toBeNull();
});

test('a task from earlier that the server no longer has: a clear message, and it is forgotten', async () => {
  savedFile.data = [{ base: 'https://api.example.in/app/v1', job: 'j7', token: 't7', tool: 'ocr', names: ['scan.pdf'], at: Date.now() }];
  const saved = await savedJob('ocr');
  mockFetch([c => (c.url.includes('/jobs/j7?') ? { status: 404, body: { error: 'Not found.' } } : undefined)]);
  await expect(resumeServerTool(saved!, () => {})).rejects.toThrow('no longer on the server');
  expect(await savedJob('ocr')).toBeNull();
});

test('app 1.6: polls that fail briefly say "reconnecting", then the task finishes', async () => {
  let polls = 0;
  const calls = mockFetch([
    c => (c.method === 'POST' ? { status: 202, body: { job: 'j8', token: 't8' } } : undefined),
    c => (c.url.includes('/jobs/j8?') && ++polls > 3 ? { status: 200, body: { status: 'done', name: 'r.pdf', kind: 'file' } } : undefined), // the first 3 polls fail (network error)
  ]);
  const seen: ServerProgress[] = [];
  const res = await runServerTool('pdf2word', file, {}, () => {}, undefined, undefined, p => seen.push(p));
  expect(res.name).toBe('r.pdf');
  expect(seen.some(p => p.phase === 'reconnecting')).toBe(true);
  expect(calls.filter(c => c.url.includes('/jobs/j8?')).length).toBe(4);
});

test('app 1.6: an outage of about two minutes is survived (40 failed polls), a longer one keeps the task for "Get the results"', async () => {
  let polls = 0;
  mockFetch([
    c => (c.method === 'POST' ? { status: 202, body: { job: 'j9', token: 't9' } } : undefined),
    c => (c.url.includes('/jobs/j9?') && ++polls > 38 ? { status: 200, body: { status: 'done', name: 'r2.pdf', kind: 'file' } } : undefined),
  ]);
  expect((await runServerTool('pdf2word', file, {}, () => {})).name).toBe('r2.pdf');
  mockFetch([
    c => (c.method === 'POST' ? { status: 202, body: { job: 'j10', token: 't10' } } : undefined), // every poll fails
  ]);
  await expect(runServerTool('ocr', file, {}, () => {})).rejects.toThrow('lost the connection');
  expect((await savedJob('ocr'))?.job).toBe('j10'); // kept: the result can still be fetched later
});
