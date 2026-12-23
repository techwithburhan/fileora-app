/**
 * App 1.6: the conversion manager (lib/conversions.ts), the internet check (lib/net.ts) and the
 * notification text (lib/convNotify.ts).
 */
jest.mock('react-native', () => ({ AppState: { currentState: 'background' }, Platform: { OS: 'android' }, NativeModules: {}, DeviceEventEmitter: { addListener: () => ({ remove: () => {} }), emit: () => {} }, Linking: { getInitialURL: async () => null, addEventListener: () => ({}) }, Share: {} }));
jest.mock('react-native-blob-util', () => ({ __esModule: true, default: { fs: { dirs: { DocumentDir: '/d', LibraryDir: '/l', CacheDir: '/c', DownloadDir: '/dl' } } } }));
jest.mock('react-native-pdf-thumbnail', () => ({ __esModule: true, default: {} }));
jest.mock('../src/store/files', () => ({ DATA: '/d/fileora', mimeOf: () => 'application/pdf', safeName: (n: string) => n }));
jest.mock('../src/lib/safeFile', () => ({ readJsonSafe: async () => null, writeJsonSafe: async () => {} }));
jest.mock('../src/store/store', () => ({ store: { get: () => ({ lang: 'en' }), set: () => {} }, useStore: (sel: (s: { lang: string }) => unknown) => sel({ lang: 'en' }) }));
jest.mock('../src/remote/remote', () => ({ apiBase: () => 'https://api.example.test' }));
jest.mock('../src/config', () => ({ SITE: 'https://site.example.test' }));
jest.mock('../src/i18n/Alert', () => ({ __esModule: true, default: { alert: jest.fn() }, Alert: { alert: jest.fn() } }));

import { convs, overallPercent, rowValue, stateFromRows, countsOf, isActive } from '../src/lib/conversions';
import { applyStatus, resetPart, newRows } from '../src/lib/fileRows';
import { checkConnection, waitForOnline, askOffline, SLOW_MS } from '../src/lib/net';
import { progressText, endedText } from '../src/lib/convNotify';
import Alert from '../src/i18n/Alert';

beforeEach(() => convs.reset());

const files = (n: number) => Array.from({ length: n }, (_, i) => `file-${i + 1}.pdf`);

describe('overall progress', () => {
  it('counts the upload as the first part, the server the middle and the download the end', () => {
    const rows = newRows(files(2).map(name => ({ name })));
    expect(overallPercent(rows)).toBe(0);
    expect(rowValue({ name: 'a', size: 1, status: 'uploading', progress: 100 })).toBeCloseTo(0.3);
    expect(rowValue({ name: 'a', size: 1, status: 'processing', progress: null })).toBe(0.5);
    expect(rowValue({ name: 'a', size: 1, status: 'downloading', progress: 50 })).toBeCloseTo(0.95);
    expect(rowValue({ name: 'a', size: 1, status: 'done', progress: 100 })).toBe(1);
    // a failed file has nothing more to wait for, so the bar can still reach 100
    expect(overallPercent([{ name: 'a', size: 0, status: 'failed', progress: null }, { name: 'b', size: 0, status: 'done', progress: 100 }])).toBe(100);
    expect(overallPercent([])).toBeNull();
  });

  it('names the step of the file that is furthest behind', () => {
    const rows = newRows(files(3).map(name => ({ name })));
    rows[0].status = 'done';
    rows[1].status = 'processing';
    rows[2].status = 'uploading';
    expect(stateFromRows(rows)).toBe('uploading');
    expect(stateFromRows(rows.map(r => ({ ...r, status: 'done' as const })))).toBe('saving');
  });
});

describe('the manager', () => {
  it('follows a task from start to the end and counts completed, pending and failed files', () => {
    const h = convs.begin({ tool: 'word2pdf', toolName: 'Word to PDF', names: files(4) })!;
    expect(h).not.toBeNull();
    expect(isActive(convs.get(h.id)!.state)).toBe(true);
    h.rows(() => newRows(files(4).map(name => ({ name }))));
    h.rows(r => applyStatus(r, [0, 1, 2, 3], { status: 'running', stage: 'converting', percent: 50 } as never));
    expect(convs.get(h.id)!.state).toBe('processing');
    h.done(3, ['file-4.pdf']);
    const c = convs.get(h.id)!;
    expect(c.state).toBe('done');
    expect(c.percent).toBe(100);
    expect(countsOf(c)).toEqual({ total: 4, done: 3, failed: 1, pending: 0 });
    expect(convs.active()).toHaveLength(0);
  });

  it('refuses a duplicate: the same tool with the same files while the first one runs', () => {
    const a = convs.begin({ tool: 'word2pdf', toolName: 'Word to PDF', names: files(2) });
    expect(a).not.toBeNull();
    expect(convs.begin({ tool: 'word2pdf', toolName: 'Word to PDF', names: files(2) })).toBeNull();
    // other files, or another tool, are fine
    expect(convs.begin({ tool: 'word2pdf', toolName: 'Word to PDF', names: files(3) })).not.toBeNull();
    expect(convs.begin({ tool: 'excel2pdf', toolName: 'Excel to PDF', names: files(2) })).not.toBeNull();
    // after it ended the same files may be converted again
    a!.done(2);
    expect(convs.begin({ tool: 'word2pdf', toolName: 'Word to PDF', names: files(2) })).not.toBeNull();
  });

  it('keeps the history when the screen changes and ignores updates after the end', () => {
    const h = convs.begin({ tool: 'pdf2word', toolName: 'PDF to Word', names: files(1) })!;
    h.fail('The server couldn’t process this file.');
    h.label('late update');
    h.set('uploading', 'late');
    const c = convs.get(h.id)!;
    expect(c.state).toBe('failed');
    expect(c.error).toContain('couldn’t');
    expect(c.rows[0].status).toBe('failed');
    expect(convs.latest()!.id).toBe(h.id);
  });

  it('marks a lost connection as stopped (the result can still be fetched) and cancel as cancelled', () => {
    const a = convs.begin({ tool: 'a', toolName: 'A', names: files(1) })!;
    a.interrupted('We lost the connection.');
    expect(convs.get(a.id)!.state).toBe('interrupted');
    const b = convs.begin({ tool: 'b', toolName: 'B', names: files(1) })!;
    b.cancel();
    expect(convs.get(b.id)!.state).toBe('cancelled');
  });

  it('retry resets only the part that is sent again', () => {
    const rows = newRows(files(3).map(name => ({ name })));
    rows[0].status = 'done';
    rows[1].status = 'uploading';
    const out = resetPart(rows, [1, 2]);
    expect(out[0].status).toBe('done');
    expect(out[1].status).toBe('waiting');
  });
});

describe('internet check', () => {
  it('is online when any address answers, and says when it is slow', async () => {
    const fast = await checkConnection(['a', 'b'], async u => u === 'b');
    expect(fast.online).toBe(true);
    expect(fast.slow).toBe(false);
    const slow = await checkConnection(['a'], () => new Promise(r => setTimeout(() => r(true), 30)));
    expect(slow.online).toBe(true);
    expect(SLOW_MS).toBeGreaterThan(1000);
  });

  it('is offline when no address answers', async () => {
    expect((await checkConnection(['a', 'b'], async () => false)).online).toBe(false);
    expect((await checkConnection([], async () => true)).online).toBe(false);
  });

  it('waits until the connection is back, or until it is told to stop', async () => {
    let n = 0;
    const check = async () => ({ online: ++n >= 3, slow: false, ms: 1 });
    expect(await waitForOnline(() => false, 5000, 1, check)).toBe(true);
    expect(n).toBe(3);
    expect(await waitForOnline(() => true, 5000, 1, async () => ({ online: false, slow: false, ms: 1 }))).toBe(false);
    expect(await waitForOnline(() => false, 20, 5, async () => ({ online: false, slow: false, ms: 1 }))).toBe(false);
  });

  it('asks with the exact words and Accept / Cancel', async () => {
    (Alert.alert as jest.Mock).mockImplementationOnce((_t: string, _m: string, buttons: { text: string; onPress: () => void }[]) => buttons.find(b => b.text === 'Accept')!.onPress());
    expect(await askOffline()).toBe(true);
    const call = (Alert.alert as jest.Mock).mock.calls[0];
    expect(call[1]).toBe('Your device is not connected to the internet. Are you sure you want to continue?');
    expect(call[2].map((b: { text: string }) => b.text)).toEqual(['Cancel', 'Accept']);
    (Alert.alert as jest.Mock).mockImplementationOnce((_t: string, _m: string, buttons: { text: string; onPress: () => void }[]) => buttons.find(b => b.text === 'Cancel')!.onPress());
    expect(await askOffline()).toBe(false);
  });
});

describe('notification text', () => {
  it('shows the files done, the step and the percentage while it runs', () => {
    const h = convs.begin({ tool: 'pdf2word', toolName: 'PDF to Word', names: files(7) })!;
    h.rows(() => {
      const r = newRows(files(7).map(name => ({ name })));
      r.slice(0, 6).forEach(x => ((x.status = 'done'), (x.progress = 100)));
      r[6].status = 'processing';
      return r;
    });
    h.label('Converting on the server… 82%');
    const t = progressText(convs.active());
    expect(t.title).toBe('PDF to Word');
    expect(t.body).toBe('6 of 7 files · Converting on the server… 82%');
    expect(t.percent).toBeGreaterThan(80);
    // a task waiting for the internet shows a moving bar, not a percentage
    h.set('waiting-net', 'Waiting for the internet…');
    expect(progressText(convs.active()).percent).toBe(-1);
  });

  it('says ready, partly ready or failed when it ended', () => {
    const ok = convs.begin({ tool: 'a', toolName: 'Word to PDF', names: files(3) })!;
    ok.done(3);
    expect(endedText(convs.get(ok.id)!)).toEqual({ title: 'Word to PDF is ready', body: '3 files are ready' });
    const part = convs.begin({ tool: 'b', toolName: 'Excel to PDF', names: files(3) })!;
    part.done(2, ['file-3.pdf']);
    expect(endedText(convs.get(part.id)!)!.body).toBe('2 files are ready, 1 failed.');
    const bad = convs.begin({ tool: 'c', toolName: 'PDF to Excel', names: files(1) })!;
    bad.fail('x.pdf is password-protected.');
    expect(endedText(convs.get(bad.id)!)).toEqual({ title: 'PDF to Excel didn’t finish', body: 'x.pdf is password-protected.' });
    const no = convs.begin({ tool: 'd', toolName: 'D', names: files(1) })!;
    no.cancel();
    expect(endedText(convs.get(no.id)!)).toBeNull();
  });
});
