/**
 * App 1.2.6: one row per file on the processing card, like the website (plugin 2.25): Waiting,
 * Uploading 40 %, In line, Processing (with a percentage only when the server measured one),
 * Downloading, Done, Failed. Pure functions (tested in __tests__/fileRows.test.ts); the screen keeps
 * the rows in state and replaces them with what these return.
 *
 * Files go to the server in parts of up to SERVER_BATCH; `idx` is the row numbers of one part, in the
 * order its files are in the upload form.
 */

export type RowStatus = 'waiting' | 'uploading' | 'queued' | 'processing' | 'downloading' | 'done' | 'failed';
export type FileRow = { name: string; size: number; status: RowStatus; progress: number | null; error?: string };

/** What a server status can say about the files of one task (server 2.9 sends `items`). */
export type PartStatus = {
  status: 'queued' | 'running' | 'done' | 'failed' | 'expired' | 'cancelled' | string;
  items?: { n?: number; name?: string; status?: string; error?: string }[];
  progress?: { done: number; total: number };
  percent?: number;
  failed?: { n?: number; name: string; error: string }[];
};

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export function newRows(files: { name: string; size?: number }[]): FileRow[] {
  return files.map(f => ({ name: f.name, size: Math.max(0, f.size || 0), status: 'waiting', progress: null }));
}

function patch(rows: FileRow[], i: number, change: Partial<FileRow>): FileRow[] {
  if (i < 0 || i >= rows.length) return rows;
  const cur = rows[i];
  if (cur.status === 'failed' && change.status !== 'failed') return rows; // a failed file stays failed
  const next = { ...cur, ...change };
  if (next.status === cur.status && next.progress === cur.progress && next.error === cur.error) return rows;
  const out = rows.slice();
  out[i] = next;
  return out;
}

/**
 * Upload progress of one part. The form sends its files one after the other, so the bytes sent so far
 * tell which file is going up and how much of it (the form's own overhead is spread evenly).
 */
export function applyUpload(rows: FileRow[], idx: number[], sent: number, total: number): FileRow[] {
  const sizes = idx.map(i => rows[i]?.size || 0);
  const payload = sizes.reduce((a, b) => a + b, 0);
  if (total > 0 && sent >= total) return idx.reduce((r, i) => patch(r, i, { status: 'queued', progress: null }), rows);
  const done = payload > 0 && total > 0 ? (sent / total) * payload : 0;
  let offset = 0;
  return idx.reduce((r, i, k) => {
    const size = sizes[k];
    const f = size > 0 ? (done - offset) / size : done > offset ? 1 : 0;
    offset += size;
    if (f <= 0) return patch(r, i, { status: k === 0 ? 'uploading' : 'waiting', progress: k === 0 ? 0 : null });
    return patch(r, i, { status: 'uploading', progress: clamp(Math.min(1, f) * 100) });
  }, rows);
}

/** A status answer for one part's task. */
export function applyStatus(rows: FileRow[], idx: number[], st: PartStatus): FileRow[] {
  if (st.status === 'queued') return idx.reduce((r, i) => patch(r, i, { status: 'queued', progress: null }), rows);
  if (st.status === 'failed' || st.status === 'expired' || st.status === 'cancelled') return rows; // the caller reports the error
  let out = rows;
  if (Array.isArray(st.items) && st.items.length) {
    st.items.forEach((it, k) => {
      const i = idx[typeof it.n === 'number' ? it.n : k];
      if (i === undefined) return;
      if (it.status === 'completed' || it.status === 'done') out = patch(out, i, { status: 'done', progress: 100 });
      else if (it.status === 'failed') out = patch(out, i, { status: 'failed', progress: null, error: it.error });
      else if (it.status === 'processing' || it.status === 'running')
        out = patch(out, i, { status: 'processing', progress: idx.length === 1 && typeof st.percent === 'number' && st.percent > 0 ? clamp(st.percent) : null });
      else out = patch(out, i, { status: 'waiting', progress: null });
    });
  } else if (st.status === 'running') {
    // older servers: only "done of total" for the task, or nothing
    const p = st.progress && st.progress.total === idx.length ? st.progress.done : -1;
    idx.forEach((i, k) => {
      if (p < 0) out = patch(out, i, { status: 'processing', progress: idx.length === 1 && typeof st.percent === 'number' && st.percent > 0 ? clamp(st.percent) : null });
      else if (k < p) out = patch(out, i, { status: 'done', progress: 100 });
      else if (k === p) out = patch(out, i, { status: 'processing', progress: null });
      else out = patch(out, i, { status: 'waiting', progress: null });
    });
  }
  if (st.status === 'done') {
    (st.failed ?? []).forEach(f => {
      const i = typeof f.n === 'number' ? idx[f.n] : idx.find(j => out[j]?.name === f.name && out[j].status !== 'failed');
      if (i !== undefined) out = patch(out, i, { status: 'failed', progress: null, error: f.error });
    });
  }
  return out;
}

/** The part's results are coming down (f = 0…1, or null when the size isn't known). */
export function applyDownload(rows: FileRow[], idx: number[], f: number | null): FileRow[] {
  // files the server already reported as done keep "Done" (the card's own line shows the download)
  return idx.reduce((r, i) => (r[i] && r[i].status !== 'failed' && r[i].status !== 'done' ? patch(r, i, { status: 'downloading', progress: f === null ? null : clamp(f * 100) }) : r), rows);
}

/** The part is saved on the phone: its files are done, except those the server reported as failed. */
export function finishPart(rows: FileRow[], idx: number[], failed: { name: string; error: string }[] = []): FileRow[] {
  let out = rows;
  const left = failed.slice();
  idx.forEach(i => {
    const k = left.findIndex(f => f.name === out[i]?.name);
    if (k >= 0) {
      out = patch(out, i, { status: 'failed', progress: null, error: left[k].error });
      left.splice(k, 1);
    } else out = patch(out, i, { status: 'done', progress: 100 });
  });
  return out;
}

/** The whole part failed (for example the server couldn't be reached). */
export function failPart(rows: FileRow[], idx: number[], error: string): FileRow[] {
  return idx.reduce((r, i) => patch(r, i, { status: 'failed', progress: null, error }), rows);
}

/** Upload / download progress from the server task (app 1.2.5 ServerProgress). */
export function applyProgress(rows: FileRow[], idx: number[], p: { phase: string; f: number | null; sent?: number; total?: number }): FileRow[] {
  if (p.phase === 'upload') return p.total ? applyUpload(rows, idx, p.sent ?? 0, p.total) : applyUpload(rows, idx, (p.f ?? 0) >= 1 ? 1 : 0, 1);
  if (p.phase === 'download') return applyDownload(rows, idx, p.f);
  return rows; // waiting and processing come from the status (applyStatus)
}

export function rowCounts(rows: FileRow[]) {
  return { total: rows.length, done: rows.filter(r => r.status === 'done').length, failed: rows.filter(r => r.status === 'failed').length };
}

/** A part is sent again (the connection was lost before it went through): its files start from the beginning. */
export function resetPart(rows: FileRow[], idx: number[]): FileRow[] {
  const out = rows.slice();
  idx.forEach(i => {
    if (out[i]) out[i] = { ...out[i], status: 'waiting', progress: null, error: undefined };
  });
  return out;
}
