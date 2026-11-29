/**
 * App 1.2.6: the per-file rows on the processing card follow the upload, the server's status and the
 * download, like the website.
 */
import { applyDownload, applyProgress, applyStatus, applyUpload, failPart, finishPart, newRows, rowCounts } from '../src/lib/fileRows';

const three = () => newRows([{ name: 'w1.docx', size: 100 }, { name: 'w2.docx', size: 100 }, { name: 'w3.docx', size: 200 }]);
const all = [0, 1, 2];

test('all files wait at the start', () => {
  expect(three().map(r => r.status)).toEqual(['waiting', 'waiting', 'waiting']);
});

test('upload: the bytes sent tell which file is going up and how much of it', () => {
  // 400 bytes of files in a 440-byte form: 220 sent = 200 bytes of files
  const r = applyUpload(three(), all, 220, 440);
  expect(r.map(x => [x.status, x.progress])).toEqual([
    ['uploading', 100],
    ['uploading', 100],
    ['waiting', null],
  ]);
  const r2 = applyUpload(three(), all, 330, 440); // 300 bytes: the third file is half up
  expect(r2[2]).toMatchObject({ status: 'uploading', progress: 50 });
  expect(applyUpload(three(), all, 0, 440)[0]).toMatchObject({ status: 'uploading', progress: 0 });
});

test('upload finished: the files are in line', () => {
  expect(applyUpload(three(), all, 440, 440).map(x => x.status)).toEqual(['queued', 'queued', 'queued']);
  expect(applyProgress(three(), all, { phase: 'upload', f: 1 }).map(x => x.status)).toEqual(['queued', 'queued', 'queued']);
});

test('server status with items (server 2.9): done, processing, waiting, failed', () => {
  const r = applyStatus(three(), all, {
    status: 'running',
    percent: 40,
    items: [
      { n: 0, name: 'w1.docx', status: 'completed' },
      { n: 1, name: 'w2.docx', status: 'processing' },
      { n: 2, name: 'w3.docx', status: 'queued' },
    ],
  });
  expect(r.map(x => x.status)).toEqual(['done', 'processing', 'waiting']);
  expect(r[1].progress).toBeNull(); // the task's percentage isn't one file's percentage
  const f = applyStatus(r, all, { status: 'running', items: [{ n: 0, status: 'completed' }, { n: 1, status: 'failed', error: 'This file is damaged.' }, { n: 2, status: 'processing' }] });
  expect(f[1]).toMatchObject({ status: 'failed', error: 'This file is damaged.' });
});

test('one file: the server percentage is shown on its row', () => {
  const one = newRows([{ name: 'a.pdf', size: 10 }]);
  expect(applyStatus(one, [0], { status: 'running', percent: 45, items: [{ n: 0, status: 'processing' }] })[0]).toMatchObject({ status: 'processing', progress: 45 });
});

test('older servers: "done of total" only', () => {
  const r = applyStatus(three(), all, { status: 'running', progress: { done: 1, total: 3 } });
  expect(r.map(x => x.status)).toEqual(['done', 'processing', 'waiting']);
});

test('download keeps "Done" rows, then the part is finished; failed files stay failed', () => {
  let r = applyStatus(three(), all, { status: 'running', progress: { done: 1, total: 3 } });
  r = applyDownload(r, all, 0.5);
  expect(r.map(x => x.status)).toEqual(['done', 'downloading', 'downloading']);
  r = finishPart(r, all, [{ name: 'w3.docx', error: 'Locked file.' }]);
  expect(r.map(x => x.status)).toEqual(['done', 'done', 'failed']);
  expect(rowCounts(r)).toEqual({ total: 3, done: 2, failed: 1 });
  expect(finishPart(r, all, []).map(x => x.status)).toEqual(['done', 'done', 'failed']);
});

test('a part that fails marks only its own rows; later parts are untouched', () => {
  const rows = newRows(Array.from({ length: 4 }, (_, i) => ({ name: `f${i}.pdf`, size: 1 })));
  const r = failPart(rows, [0, 1], 'The server can’t be reached.');
  expect(r.map(x => x.status)).toEqual(['failed', 'failed', 'waiting', 'waiting']);
});

test('nothing changes → the same array (no extra redraws)', () => {
  const r = applyUpload(three(), all, 440, 440);
  expect(applyStatus(r, all, { status: 'queued' })).toBe(r);
});
