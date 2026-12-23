/**
 * The app's own screen for every Fileora tool (no website, no web page in between).
 *
 * The tool's options, checks and processing come from the website's own tool code, bundled in
 * the app as the offline engine (src/engine): on-device tools run on this phone, even without
 * internet. API tools (Word to PDF, OCR, AI…) send the files to the Fileora processing server
 * (your VPS, or the website until App Center has the VPS address).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Alert from '../i18n/Alert';
import Text from '../i18n/Text';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import BlobUtil from 'react-native-blob-util';
import { RouteProp, StackActions, useNavigation, useRoute } from '@react-navigation/native';
import StackHeader from '../components/StackHeader';
import FileThumb from '../components/FileThumb';
import Icon from '../components/Icon';
import PressableScale from '../components/PressableScale';
import ResultSheet from '../components/ResultSheet';
import OptionField from '../components/tool/OptionField';
import PageGrid from '../components/tool/PageGrid';
import RegionEditor from '../components/tool/RegionEditor';
import ResultView from '../components/tool/ResultView';
import { afterTask, prepareInterstitial } from '../ads/ads';
import { toolById } from '../data/tools';
import { call, EngineError, Item, readOutput, RunResult } from '../engine/engine';
import { useToolSession } from '../engine/useToolSession';
import FileRows from '../components/FileRows';
import { applyProgress, applyStatus, failPart, FileRow, finishPart, newRows, resetPart } from '../lib/fileRows';
import { CreditsUsedUp, forgetJob, isUnreachable, JobFile, JobResult, JobStatus, LostConnection, NeedPassword, resumeServerTool, runServerTool, SavedJob, savedJob, SERVER_BATCH, ServerProgress } from '../lib/serverJob';
import { ConvHandle, convs } from '../lib/conversions';
import { askOffline, checkConnection, waitForOnline } from '../lib/net';
import Dialog from '../components/Dialog';
import { remote, settingShown, uiConfig } from '../remote/remote';
import { Accept, pickFiles, Picked } from '../lib/pick';
import { takePhoto } from '../lib/capture';
import { saveResult, stamp } from '../lib/output';
import { ZIP_FROM } from '../lib/downloads';
import { openRecord, shareRecord } from '../lib/openFile';
import { useKeepGoing } from '../lib/keepGoing';
import { formatBytes, safeName } from '../store/files';
import { FileRec, store } from '../store/store';
import { navigationRef, RootStackParamList } from '../navigation/types';
import { Theme } from '../theme';
import { type } from '../typography';
import { telemetry } from '../remote/telemetry';
import { busy as task } from '../lib/busy';
import Appear from '../components/Appear';
import { tr, trMsg } from '../i18n/i18n';
import { creditsNow } from '../credits/credits';
import Backdrop from '../components/Backdrop';

const PICK: Record<string, Accept> = { pdf: 'pdf', image: 'image', pdfimage: 'pdfimage', heic: 'heic', svg: 'svg', word: 'word', ppt: 'ppt', excel: 'excel', html: 'html', text: 'text' };
type Done = { title: string; files: FileRec[]; notes: Record<string, string>; extra: RunResult['result']; zips?: { rec: FileRec; count: number }[]; failed?: { name: string; error: string }[] };

/* the website's thumbStyle (CSS variables) as a native transform: rotation and flips */
function thumbTransform(css: string) {
  const v = (k: string) => {
    const m = new RegExp(`--${k}:\\s*(-?[\\d.]+)`).exec(css);
    return m ? parseFloat(m[1]) : null;
  };
  const rot = v('rot') ?? 0;
  const sx = v('sx') ?? 1;
  const sy = v('sy') ?? 1;
  const rs = v('rs') ?? 1;
  if (!rot && sx === 1 && sy === 1) return undefined;
  return [{ rotate: `${rot}deg` }, { scaleX: sx * rs }, { scaleY: sy * rs }];
}

export default function ProcessScreen({ theme }: { theme: Theme }) {
  const nav = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Process'>>();
  // 1.5: "Done" after a task goes back to the tabs, on Files, where the new file is listed first
  const toFiles = () => nav.dispatch(StackActions.popTo('Tabs', { screen: 'Files' }));
  const tool = toolById(params.tool);
  const meta = useMemo(() => ({ id: params.tool, name: tool?.name ?? params.tool, desc: tool?.desc ?? '', exec: tool?.exec ?? 'browser' }), [params.tool, tool]);
  const S = useToolSession(meta);
  const { def, state, thumbs } = S;
  const [vals, setVals] = useState<Record<string, unknown>>({});
  const [opening, setOpening] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [serverLabel, setServerLabel] = useState<string | null>(null);
  // 1.2.5: how far a server task is (upload / waiting / on the server / download), and a task from earlier
  const [serverProg, setServerProg] = useState<ServerProgress | null>(null);
  const [saved, setSaved] = useState<SavedJob | null>(null);
  // 1.2.6: one row per file while a server task works (like the website)
  const [rows, setRows] = useState<FileRow[]>([]);
  // a locked PDF on a server tool: ask for its password and run again (plugin 2.18 / server 2.5)
  const [pwAsk, setPwAsk] = useState<string | null>(null);
  const pdfPw = useRef('');
  const [done, setDone] = useState<Done | null>(null);
  const [single, setSingle] = useState<FileRec | null>(null);
  const [scrollOn, setScrollOn] = useState(true);
  const cancel = useRef({ cancelled: false });
  // app 1.6: the conversion manager follows a server task (lib/conversions.ts); the task goes on when this screen is left
  const conv = useRef<ConvHandle | null>(null);
  const mounted = useRef(true);
  const autoRun = useRef(false);
  const runAgain = useRef<() => Promise<void>>(async () => {});
  const rev = useRef('');
  const preloaded = useRef(false);
  const keepGoing = useKeepGoing();

  // 1.2.5: a task sent before the app was closed may still have its result on the server
  useEffect(() => {
    let live = true;
    savedJob(params.tool)
      .then(j => live && setSaved(j))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [params.tool]);

  useEffect(() => {
    mounted.current = true;
    prepareInterstitial();
    store.logOpen(params.tool);
    return () => {
      mounted.current = false;
      // app 1.6: a server task that is running goes on in the background (Conversion screen, notification).
      // Before it has started, or for a task on the phone, leaving the screen still stops it.
      if (conv.current) convs.clearRetry(conv.current.id);
      else cancel.current.cancelled = true;
    };
  }, [params.tool]);

  // CI screenshots only (fileora://demo/result/<n>): the result screen with n sample files. Nothing is
  // saved or logged and the files don't exist, so opening one just fails quietly.
  useEffect(() => {
    const n = params.demo;
    if (!n) return;
    const rec = (i: number, name: string, mime = 'application/pdf'): FileRec => ({ id: `demo-${i}`, name, mime, size: 180000 + i * 3100, path: `/nonexistent/${name}`, source: 'processed' as FileRec['source'], tool: 'compress', createdAt: Date.now() });
    const files = n >= 3 ? [] : Array.from({ length: n }, (_, i) => rec(i, `sample-${i + 1}-compressed.pdf`));
    const zips = n >= 3 ? [{ rec: rec(999, 'fileora-compress-demo.zip', 'application/zip'), count: n - 1 }] : [];
    const failed = n >= 3 ? [{ name: 'locked.pdf', error: 'locked.pdf is password-protected.' }] : [];
    const notes: Record<string, string> = Object.fromEntries(files.map(f => [f.id, '2.1 MB → 640 KB (69% smaller)']));
    setDone({ title: n > 1 ? tr('{n} files are ready', { n: files.length || n - 1 }) : 'Your file is ready', files, notes, extra: null, zips, failed });
  }, [params.demo]);

  // option values: the person's edits stay local; values a tool sets itself (e.g. PDF details read from the file) come from the engine
  useEffect(() => {
    if (!state) return;
    const k = `${state.sid}:${state.rev}`;
    if (k !== rev.current) {
      rev.current = k;
      setVals(state.opts);
    }
  }, [state]);

  const addPicked = async (picked: Picked[]) => {
    if (!picked.length) return;
    setOpening('Opening…');
    try {
      const notes = await S.addFiles(picked, setOpening);
      if (notes.length) Alert.alert(meta.name, notes.join('\n\n'));
    } catch (e) {
      Alert.alert('Couldn’t open the file', e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(null);
    }
  };
  // files handed over from another screen ("Keep going", Files, Share to Fileora)
  useEffect(() => {
    if (!def || preloaded.current || (!params.fileIds?.length && !params.files?.length)) return;
    preloaded.current = true;
    const picked: Picked[] = (params.fileIds ?? [])
      .map(id => store.get().files.find(f => f.id === id))
      .filter((f): f is FileRec => !!f)
      .map(f => ({ key: f.id, name: f.name, size: f.size, path: f.path, mime: f.mime }));
    (params.files ?? []).forEach((f, i) => picked.push({ key: `in${i}-${Date.now()}`, name: f.name, size: f.size ?? 0, path: f.path, mime: f.mime }));
    addPicked(picked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def]);

  // app 1.6: Retry on the Conversion screen for a task of this screen: the failed files were chosen again, run now
  useEffect(() => {
    if (autoRun.current && state?.ok && !working) {
      autoRun.current = false;
      runAgain.current().catch(() => {});
    }
  }, [state?.rev, state?.ok, working]);

  if (!tool) return null;

  const items: Item[] = state?.items ?? [];
  const accept = def ? PICK[def.code && def.codeText?.pick ? def.codeText.pick : def.accept] : undefined;
  const maxFiles = def?.max || 0;
  const canAdd = !!def && (def.multi ? !maxFiles || items.length < maxFiles : true);
  const pickMore = async () => {
    if (!def || !accept) return;
    try {
      await addPicked(await pickFiles(accept, def.multi));
    } catch (e) {
      Alert.alert('Couldn’t open the file', e instanceof Error ? e.message : String(e));
    }
  };
  const photo = async () => {
    try {
      const imgs = await takePhoto();
      await addPicked(imgs.map((m, i) => ({ key: `cam${Date.now()}${i}`, name: m.name, size: m.size, path: m.path, mime: m.mime })));
    } catch (e) {
      Alert.alert('Camera', e instanceof Error ? e.message : String(e));
    }
  };
  const change = (fid: string, v: unknown) => {
    setVals(o => ({ ...o, [fid]: v }));
    S.setOpt(fid, v).catch(() => {});
  };
  const order = (ids: string[]) => S.setItems(ids).catch(() => {});
  const move = (i: number, d: number) => {
    const ids = items.map(x => x.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    order(ids);
  };

  const run = async () => {
    if (!state?.ok || working) return;
    // 1.4: every tool waits (the popup covers this screen too; this catches a tap in the same moment)
    if (creditsNow().blocked) {
      Alert.alert('Please renew credits', 'You have used all your credits. Renew them to use the tools again.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => nav.navigate('Tabs', { screen: 'Settings' }) },
      ]);
      return;
    }
    // app 1.6: a task on the server needs the internet. Not connected → ask first (Accept / Cancel); Accept
    // starts the task, which waits for the connection and goes on by itself when it is back.
    let offline = false;
    if (!onDevice) {
      const c = await checkConnection();
      if (!c.online) {
        if (!(await askOffline())) return;
        offline = true;
      }
    }
    const end = task.start(); // maintenance / force update wait for this task
    try {
      await runTask(offline);
    } finally {
      end();
    }
  };
  runAgain.current = run;
  /** the status line on this screen, and on the Conversion screen / notification (app 1.6) */
  const lab = (t: string) => {
    setServerLabel(t);
    conv.current?.label(t);
  };
  /** 1.2.5: what a server task is doing, from its status (server 2.9 sends the step and, when measured, a percentage) */
  const statusLabel = (s: JobStatus) =>
    s.status === 'queued'
      ? s.ahead
        ? tr('Waiting in line, {n} ahead of you', { n: s.ahead })
        : tr('Waiting in line')
      : s.status === 'running'
        ? s.stage === 'packaging'
          ? tr('Packing the results…')
          : tr('{verb} on the server…', { verb: tr(def?.verb ?? 'Working') }) +
            (typeof s.percent === 'number' && s.percent > 0 ? ` ${s.percent}%` : s.progress && s.progress.total > 1 ? ` ${s.progress.done + 1}/${s.progress.total}` : '')
        : tr('Downloading the result…');
  /** Upload and download progress (they depend on the phone's internet connection). */
  const showProg = (p: ServerProgress, pre = '') => {
    setServerProg(p);
    if (p.phase === 'reconnecting') {
      lab(pre + tr('Connection lost. Trying to reconnect…'));
    } else if (p.phase === 'upload')
      lab(
        pre +
          (p.f !== null && p.f < 1
            ? tr('Uploading {p}%', { p: Math.round(p.f * 100) }) + (p.total ? ` · ${formatBytes(p.sent ?? 0)} / ${formatBytes(p.total)}` : '')
            : tr('Checking your files on the server…')),
      );
    else if (p.phase === 'download') lab(pre + (p.f !== null ? tr('Downloading the result… {p}%', { p: Math.round(p.f * 100) }) : tr('Downloading the result…')));
  };
  type ServerAcc = { files: FileRec[]; zips: { rec: FileRec; count: number }[]; failed: { name: string; error: string }[]; notes: Record<string, string>; bytesIn: number };
  /** Saves one server result (a file, two files, or a ZIP) like the app always did; returns its text, if any. */
  const keepServerResult = async (res: JobResult, pi: number, nParts: number, acc: ServerAcc): Promise<string | undefined> => {
    lab('Saving…');
    conv.current?.set('saving', 'Saving…');
    setServerProg(null);
    acc.failed.push(...(res.failed ?? []));
    if (res.zip) {
      const zname = `fileora-${tool!.id}-${stamp()}${nParts > 1 ? `-part-${pi + 1}` : ''}.zip`;
      acc.zips.push({ rec: await saveResult({ name: zname, fromPath: res.zip.path, move: true, mime: 'application/zip', tool: tool!.id, bytesIn: acc.bytesIn, log: pi === 0 }), count: res.zip.count });
    } else {
      for (const [n, f] of (res.files ?? [{ path: res.path, name: res.name, note: res.note }]).entries()) {
        const rec = await saveResult({ name: f.name, fromPath: f.path, move: true, tool: tool!.id, bytesIn: acc.bytesIn, log: pi === 0 && n === 0 });
        acc.files.push(rec);
        if (f.note) acc.notes[rec.id] = f.note;
      }
    }
    return res.text;
  };
  /** the file rows on this screen, and on the Conversion screen (app 1.6) */
  const rowsM = (f: (r: FileRow[]) => FileRow[]) => {
    setRows(f);
    conv.current?.rows(f);
  };
  /** app 1.6: Cancel / Retry of the Conversion screen for the task this screen runs */
  const hook = (h: ConvHandle, signal: { cancelled: boolean }) => {
    h.onCancel(() => {
      signal.cancelled = true;
      h.cancel();
      if (mounted.current) setWorking(false);
    });
    h.onRetry(() => {
      if (!mounted.current) return;
      const failedNames = new Set(convs.get(h.id)?.rows.filter(r => r.status === 'failed').map(r => r.name) ?? []);
      const ids = items.filter(it => !failedNames.size || failedNames.has(it.name)).map(it => it.id);
      setDone(null);
      setSingle(null);
      if (navigationRef.getCurrentRoute()?.name === 'Conversion') nav.goBack();
      // only the files that failed go again (the others are already in Files)
      if (!ids.length || ids.length === items.length) setTimeout(() => run().catch(() => {}), 0);
      else {
        autoRun.current = true;
        order(ids);
      }
    });
  };
  /** app 1.6: the task ended; the screen no longer owns it */
  const endConv = (how: 'done' | 'cancel' | 'fail' | 'lost', a?: { results?: number; failed?: string[]; message?: string }) => {
    const h = conv.current;
    conv.current = null;
    if (!h) return;
    convs.clearRetry(h.id);
    if (how === 'done') h.done(a?.results ?? 0, a?.failed ?? []);
    else if (how === 'cancel') h.cancel();
    else if (how === 'lost') h.interrupted(a?.message ?? '');
    else h.fail(a?.message ?? '');
  };
  /** 1.2.5: "Get the results" for a task sent before the app was closed. */
  const runResume = async () => {
    const job = saved;
    if (!job || working || !tool) return;
    const signal = { cancelled: false };
    cancel.current = signal;
    setSaved(null);
    setWorking(true);
    setServerLabel(tr('Waiting in line'));
    setServerProg({ phase: 'queued', f: null });
    const idx = job.names.map((_, k) => k);
    setRows(newRows(job.names.map(name => ({ name }))));
    const h = convs.begin({ tool: tool.id, toolName: tool.name, names: job.names, state: 'queued', label: tr('Waiting in line') });
    if (h) {
      conv.current = h;
      hook(h, signal);
      h.rows(() => newRows(job.names.map(name => ({ name }))));
      nav.navigate('Conversion', { id: h.id });
    }
    const end = task.start();
    try {
      const acc: ServerAcc = { files: [], zips: [], failed: [], notes: {}, bytesIn: 0 };
      const res = await resumeServerTool(
        job,
        st => {
          if (signal.cancelled) return;
          lab(statusLabel(st));
          rowsM(rw => applyStatus(rw, idx, st));
        },
        signal,
        p => {
          if (signal.cancelled) return;
          showProg(p);
          rowsM(rw => applyProgress(rw, idx, p));
        },
      );
      conv.current?.set('saving', tr('Saving…'));
      const text = await keepServerResult(res, 0, 1, acc);
      setWorking(false);
      const ready = acc.files.length || acc.zips.reduce((n, z) => n + z.count, 0);
      setDone({ title: text ? 'Your text is ready' : ready > 1 ? tr('{n} files are ready', { n: ready }) : 'Your file is ready', files: acc.files, notes: acc.notes, extra: text ? { md: text, title: 'Your text is ready' } : null, zips: acc.zips, failed: acc.failed });
      if (acc.files.length === 1 && !acc.zips.length && !acc.failed.length && !text) setSingle(acc.files[0]);
      endConv('done', { results: ready, failed: acc.failed.map(f => f.name) });
    } catch (e) {
      setWorking(false);
      if (signal.cancelled) {
        endConv('cancel');
        return;
      }
      const m = e instanceof Error ? e.message : String(e);
      endConv(e instanceof LostConnection ? 'lost' : 'fail', { message: m });
      if (mounted.current) failAlert(m);
    } finally {
      end();
    }
  };
  /** 1.2.5: an error message with "Report a problem" (when App Center accepts reports from the app) */
  const failAlert = (m: string) => {
    const canReport = !!remote.get().config?.report && settingShown('report');
    Alert.alert(
      `${tool!.name} didn’t work`,
      m,
      canReport ? [{ text: 'Report a problem', onPress: () => nav.navigate('Report', { tool: tool!.id, error: m.slice(0, 255) }) }, { text: 'OK', style: 'cancel' }] : undefined,
    );
  };
  const forgetSaved = () => {
    if (saved) forgetJob(saved.job).catch(() => {});
    setSaved(null);
  };
  const runTask = async (offline = false) => {
    if (!def || !S.sid.current) return;
    const sid = S.sid.current;
    const bytesIn = items.reduce((s, i) => s + (i.size || 0), 0);
    const signal = { cancelled: false };
    cancel.current = signal;
    setWorking(true);
    setServerLabel(null);
    setServerProg(null);
    setRows([]);
    S.setProgress({ f: 0, label: def.server ? 'Getting the files ready' : 'Getting ready' });
    try {
      const r = await call<RunResult>('run', { sid }, 30 * 60000);
      if (signal.cancelled) return;
      const files: FileRec[] = [];
      const zips: { rec: FileRec; count: number }[] = [];
      let failed: { name: string; error: string }[] = [];
      const notes: Record<string, string> = {};
      let extra: RunResult['result'] = r.result ?? null;
      if (r.server) {
        const picked = (r.fids ?? []).map(fid => S.fileFor(fid)).filter((f): f is NonNullable<typeof f> => !!f);
        const up = picked.map(f => ({ uri: f.path, name: f.name, mime: f.mime }));
        const sizes = picked.map(f => f.size || 0);
        for (const u of r.upload ?? []) {
          const p = `${BlobUtil.fs.dirs.CacheDir}/${Date.now()}-${safeName(u.name)}`;
          await readOutput(u.oid, u.size, p);
          up.push({ uri: p, name: u.name, mime: u.type });
          sizes.push(u.size || 0);
        }
        const fileRows = newRows(up.map((f, i) => ({ name: f.name, size: sizes[i] })));
        setRows(fileRows);
        // app 1.6: the conversion manager follows this task: Conversion screen, bar, notification, no duplicates
        const h = convs.begin({ tool: tool.id, toolName: tool.name, names: up.map(f => f.name), sizes, state: offline ? 'waiting-net' : 'preparing', label: offline ? tr('Waiting for the internet…') : tr('Getting ready') });
        if (!h) {
          // the same tool is already converting these files: show that one instead of sending them again
          const dup = convs.active().find(c => c.tool === tool.id);
          setWorking(false);
          setServerLabel(null);
          setServerProg(null);
          if (dup) nav.navigate('Conversion', { id: dup.id });
          return;
        }
        conv.current = h;
        hook(h, signal);
        h.rows(() => fileRows);
        nav.navigate('Conversion', { id: h.id });
        if (offline) {
          // accepted without internet: wait here, the conversion starts by itself when it is back
          lab(tr('Waiting for the internet…'));
          const back = await waitForOnline(() => signal.cancelled);
          if (signal.cancelled) throw new Error('Cancelled.');
          if (!back) throw new Error(tr('There is still no internet connection. Connect to Wi‑Fi or mobile data and try again.'));
          h.set('uploading', tr('Uploading…'));
        }
        setServerLabel('Uploading…');
        setServerProg({ phase: 'upload', f: 0 });
        const options = { ...(r.options ?? {}), ...(pdfPw.current ? { opw: pdfPw.current } : {}) };
        // 2.21: big selections go in parts (the server takes up to SERVER_BATCH files per task); a part
        // that fails doesn't stop the others. 1–2 results are saved one by one, 3 or more as a ZIP.
        const parts: JobFile[][] = [];
        for (let i = 0; i < up.length; i += SERVER_BATCH) parts.push(up.slice(i, i + SERVER_BATCH));
        if (!parts.length) parts.push([]);
        const acc = { files, zips, failed, notes, bytesIn };
        for (const [pi, part] of parts.entries()) {
          const pre = parts.length > 1 ? `${pi + 1}/${parts.length} · ` : '';
          const idx = part.map((_, k) => pi * SERVER_BATCH + k); // this part's rows
          let res;
          try {
            // app 1.6: the connection dropped before this part went through → wait for it and send the part again (twice at most)
            for (let again = 0; ; again++) {
              try {
                res = await runServerTool(
                  tool.id,
                  part,
                  options,
                  st => {
                    if (signal.cancelled) return;
                    lab(pre + statusLabel(st));
                    rowsM(rw => applyStatus(rw, idx, st));
                  },
                  signal,
                  r.url,
                  p => {
                    if (signal.cancelled) return;
                    showProg(p, pre);
                    rowsM(rw => applyProgress(rw, idx, p));
                  },
                );
                break;
              } catch (e) {
                if (signal.cancelled || again >= 2 || !isUnreachable(e) || e instanceof CreditsUsedUp) throw e;
                if ((await checkConnection()).online && again >= 1) throw e;
                h.set('waiting-net', pre + tr('Waiting for the internet…'));
                lab(pre + tr('Waiting for the internet…'));
                const back = await waitForOnline(() => signal.cancelled, 5 * 60000);
                if (signal.cancelled || !back) throw e;
                rowsM(rw => resetPart(rw, idx));
                h.set('uploading', pre + tr('Uploading…'));
              }
            }
          } catch (e) {
            if (parts.length === 1 || e instanceof NeedPassword || signal.cancelled) throw e;
            const m = e instanceof Error ? e.message : String(e);
            part.forEach(f => failed.push({ name: f.name, error: m }));
            rowsM(rw => failPart(rw, idx, m));
            continue;
          }
          rowsM(rw => finishPart(rw, idx, res.failed ?? []));
          const text = await keepServerResult(res, pi, parts.length, acc);
          if (text) extra = { md: text, title: r.textTitle || 'Your text is ready' };
        }
        failed = acc.failed;
        if (!files.length && !zips.length) throw new Error(failed[0]?.error ?? 'The server couldn’t process these files.');
      } else {
        const outs = r.outputs ?? [];
        failed = r.failed ?? [];
        // 2.21: 1 or 2 results go straight to Downloads; 3 or more go there as one ZIP (several for
        // very large batches) and stay in the app one by one (Downloads → Processed)
        const zipped = outs.length >= ZIP_FROM;
        if (zipped) {
          S.setProgress({ f: 1, label: tr('Making the ZIP file') });
          try {
            const parts = await call<{ oid: string; size: number; count: number }[]>('zipParts', { oids: outs.map(o => o.oid), names: outs.map(o => o.name) }, 10 * 60000);
            for (const [i, p] of parts.entries()) {
              const name = `fileora-${tool.id}-${stamp()}${parts.length > 1 ? `-part-${i + 1}` : ''}.zip`;
              const tmp = `${BlobUtil.fs.dirs.CacheDir}/${Date.now()}-${name}`;
              await readOutput(p.oid, p.size, tmp);
              zips.push({ rec: await saveResult({ name, fromPath: tmp, move: true, mime: 'application/zip', tool: tool.id, log: false }), count: p.count });
            }
            call('outFree', { oids: parts.map(p => p.oid) }).catch(() => {});
          } catch {
            zips.length = 0; // no ZIP: every file is published on its own instead
          }
        }
        for (const [n, o] of outs.entries()) {
          S.setProgress({ f: 1, label: outs.length > 1 ? `Saving ${n + 1} of ${outs.length}` : 'Saving' });
          const tmp = `${BlobUtil.fs.dirs.CacheDir}/${Date.now()}-${n}-${safeName(o.name)}`;
          await readOutput(o.oid, o.size, tmp);
          const rec = await saveResult({ name: o.name, fromPath: tmp, move: true, tool: tool.id, bytesIn, log: n === 0, publish: !(zipped && zips.length) });
          files.push(rec);
          if (o.note) notes[rec.id] = o.note;
        }
        call('outFree', { oids: outs.map(o => o.oid) }).catch(() => {});
      }
      setWorking(false);
      if (mounted.current) await afterTask(); // App Center → Ads: maybe a full-screen ad first, within its limits (not when the person has left)
      const ready = files.length || zips.reduce((n, z) => n + z.count, 0);
      const title = extra?.title || (ready > 1 ? tr('{n} files are ready', { n: ready }) : 'Your file is ready');
      setDone({ title, files, notes, extra, zips, failed });
      if (files.length === 1 && !zips.length && !failed.length && !extra?.md && !extra?.text && !extra?.diff && !extra?.palette) setSingle(files[0]);
      endConv('done', { results: ready, failed: failed.map(f => f.name) });
    } catch (e) {
      setWorking(false);
      if (signal.cancelled || (e instanceof EngineError && e.message === 'cancelled')) {
        endConv('cancel');
        return;
      }
      const m = e instanceof Error ? e.message : String(e);
      telemetry.track('failed', tool.id, bytesIn, m);
      if (e instanceof NeedPassword) {
        // the password box is on this screen: take the Conversion screen away first
        endConv('cancel');
        if (navigationRef.getCurrentRoute()?.name === 'Conversion') nav.goBack();
        setPwAsk(m);
        return;
      }
      endConv(e instanceof LostConnection ? 'lost' : 'fail', { message: m });
      if (mounted.current) failAlert(m);
    }
  };
  const stop = () => {
    cancel.current.cancelled = true;
    endConv('cancel');
    if (S.sid.current) call('cancel', { sid: S.sid.current }).catch(() => {});
    setWorking(false);
  };
  const startOver = () => {
    pdfPw.current = '';
    setDone(null);
    setSingle(null);
    order([]);
  };

  const onDevice = def ? !def.server : tool.exec !== 'server';
  // App Center → Manage → Processing screen: detailed (bar and steps), simple (spinner) or off (spinner in the button)
  const progressMode = uiConfig().progress[onDevice ? 'browser' : 'server'];
  const transform = state?.thumbStyle ? thumbTransform(state.thumbStyle) : undefined;

  const fileCard = (it: Item, i: number) => {
    const local = S.fileFor(it.fid);
    const t = thumbs[it.id];
    const ord = !!def && (def.ordered || !!def.slots) && items.length > 1;
    return (
      <Animated.View key={it.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition.duration(220)}>
        {def?.slots ? <Text style={[type.overline, styles.slot, { color: theme.muted }]}>{def.slots[i] ?? ''}</Text> : null}
        <View style={[styles.file, { backgroundColor: theme.surface, borderColor: it.err ? theme.danger : theme.line }]}>
          <View style={[styles.thumb, { backgroundColor: theme.surface2 }]}>
            {t ? (
              <Image source={{ uri: t }} style={[styles.thumbImg, transform && { transform }]} resizeMode="contain" accessibilityIgnoresInvertColors />
            ) : local ? (
              <FileThumb path={local.path} mime={local.mime} name={local.name} theme={theme} size={52} />
            ) : (
              <Icon name="file" size={22} color={theme.muted} />
            )}
            {ord && !def?.slots ? (
              <View style={[styles.ord, { backgroundColor: theme.ink }]}>
                <Text style={[styles.ordText, { color: theme.bg }]}>{i + 1}</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.flex}>
            <Text style={[type.heading, { color: theme.ink }]} numberOfLines={2}>
              {it.name}
            </Text>
            <Text style={[type.caption, { color: it.err ? theme.danger : theme.muted }]} numberOfLines={2}>
              {it.ready || it.err ? it.meta : `${formatBytes(it.size)}, reading…`}
            </Text>
          </View>
          {ord && (
            <View style={styles.order}>
              <PressableScale onPress={() => move(i, -1)} disabled={i === 0} accessibilityLabel={tr('Move {name} up', { name: it.name })} hitSlop={6}>
                <Icon name="up" size={18} color={i === 0 ? theme.line : theme.ink2} />
              </PressableScale>
              <PressableScale onPress={() => move(i, 1)} disabled={i === items.length - 1} accessibilityLabel={tr('Move {name} down', { name: it.name })} hitSlop={6}>
                <Icon name="down" size={18} color={i === items.length - 1 ? theme.line : theme.ink2} />
              </PressableScale>
            </View>
          )}
          <PressableScale onPress={() => order(items.filter(x => x.id !== it.id).map(x => x.id))} accessibilityRole="button" accessibilityLabel={`Remove ${it.name}`} hitSlop={8} style={styles.x}>
            <Icon name="close" size={20} color={theme.ink} width={2.4} />
          </PressableScale>
        </View>
      </Animated.View>
    );
  };

  const inputArea = () => {
    if (!def || !state) return null;
    // Text to PDF uses the same box for plain text (any language), HTML Code to PDF for code
    const plain = !!def.codeText && def.codeText.pick === 'text';
    if (def.code)
      return (
        <View style={styles.block}>
          <Text style={[type.heading, { color: theme.ink }]}>{plain ? def.codeText?.label : 'Your HTML code'}</Text>
          <TextInput
            value={String(vals.html ?? '')}
            onChangeText={t => change('html', t)}
            multiline
            placeholder={def.codeText?.placeholder || '<!doctype html>\n<h1>Hello</h1>'}
            placeholderTextColor={theme.muted}
            autoCapitalize={plain ? 'sentences' : 'none'}
            autoCorrect={plain}
            spellCheck={plain}
            textAlignVertical="top"
            style={[styles.code, plain && styles.plainText, { color: theme.ink, backgroundColor: theme.surface, borderColor: theme.line }]}
            accessibilityLabel={plain ? def.codeText?.label : 'HTML code'}
          />
          <PressableScale onPress={pickMore} accessibilityRole="button" style={[styles.addMore, { backgroundColor: theme.surface2 }]}>
            <Icon name="file" size={18} color={theme.ink} />
            <Text style={[type.button, { color: theme.ink }]}>{def.codeText?.open || 'Open an .html file'}</Text>
          </PressableScale>
        </View>
      );
    if (def.accept === 'url')
      return (
        <View style={styles.block}>
          <Text style={[type.heading, { color: theme.ink }]}>Web address</Text>
          <TextInput
            value={String(vals.url ?? '')}
            onChangeText={t => change('url', t.trim())}
            placeholder={tr('https://example.com/article')}
            placeholderTextColor={theme.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={[styles.input, { color: theme.ink, backgroundColor: theme.surface, borderColor: theme.line }]}
            accessibilityLabel={tr('Web address')}
          />
          <Text style={[type.caption, { color: theme.muted }]}>The page is opened on the processing server and saved exactly as it appears there.</Text>
        </View>
      );
    if (!items.length) {
      const what = def.dropText || (def.slots ? `${def.slots.length} ${def.nouns}` : def.multi ? def.nouns : `${/^[aeiou]/i.test(def.noun) ? 'an' : 'a'} ${def.noun}`);
      return (
        <View style={styles.block}>
          <PressableScale onPress={pickMore} accessibilityRole="button" style={[styles.drop, { borderColor: theme.accent, backgroundColor: theme.accent + '12' }]}>
            <View style={[styles.dropIcon, { backgroundColor: theme.accent }]}>
              <Icon name="plus" size={26} color="#fff" width={2.6} />
            </View>
            <Text style={[type.section, styles.center, { color: theme.ink }]}>{tr('Choose {things}', { things: tr(what) })}</Text>
            <Text style={[type.bodySm, styles.center, { color: theme.muted }]}>
              {def.min > 1 ? tr('Select at least {n} files.', { n: def.min }) : 'From your phone, Google Drive or Downloads.'} {onDevice ? 'Processed on this phone.' : ''}
            </Text>
          </PressableScale>
          {def.camera && (
            <PressableScale onPress={photo} accessibilityRole="button" style={[styles.addMore, { backgroundColor: theme.surface2 }]}>
              <Icon name="camera" size={18} color={theme.ink} />
              <Text style={[type.button, { color: theme.ink }]}>Take a photo</Text>
            </PressableScale>
          )}
        </View>
      );
    }
    const head = (
      <View style={styles.listHead}>
        <Text style={[type.caption, styles.flex, { color: theme.muted }]}>
          {items.length} {items.length === 1 ? def.noun : def.nouns} · {formatBytes(items.reduce((a, f) => a + (f.size || 0), 0))}
        </Text>
        {def.ordered && items.length > 1 && !def.slots && (
          <PressableScale onPress={() => order([...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map(x => x.id))} hitSlop={8} accessibilityRole="button" style={[styles.pill, { borderColor: theme.line }]}>
            <Icon name="sort" size={14} color={theme.ink2} />
            <Text style={[type.caption, styles.bold, { color: theme.ink2 }]}>A to Z</Text>
          </PressableScale>
        )}
        {def.slots && items.length === 2 && (
          <PressableScale onPress={() => order(items.map(x => x.id).reverse())} hitSlop={8} accessibilityRole="button" style={[styles.pill, { borderColor: theme.line }]}>
            <Icon name="refresh" size={14} color={theme.ink2} />
            <Text style={[type.caption, styles.bold, { color: theme.ink2 }]}>Swap</Text>
          </PressableScale>
        )}
        <PressableScale onPress={() => order([])} hitSlop={8} accessibilityRole="button" style={[styles.pill, { borderColor: theme.line }]}>
          <Icon name="close" size={14} color={theme.danger} width={2.6} />
          <Text style={[type.caption, styles.bold, { color: theme.danger }]}>{def.multi ? 'Remove all' : 'Remove'}</Text>
        </PressableScale>
      </View>
    );
    const more = canAdd && (
      <PressableScale onPress={pickMore} accessibilityRole="button" style={[styles.addMore, { backgroundColor: theme.surface2 }]}>
        <Icon name={def.multi ? 'plus' : 'refresh'} size={18} color={theme.ink} />
        <Text style={[type.button, { color: theme.ink }]}>{def.multi ? (def.slots && def.slots[items.length] ? `Add: ${def.slots[items.length]}` : tr('Add more {things}', { things: tr(def.nouns) })) : 'Choose another file'}</Text>
      </PressableScale>
    );
    if (def.pages) {
      const it = items[0];
      return (
        <View style={styles.block}>
          {head}
          {state.pages ? (
            <PageGrid
              pages={state.pages}
              total={state.pageCount}
              thumbs={thumbs}
              theme={theme}
              onChange={p => S.setPages(p.map(x => ({ key: x.key, rot: x.rot }))).catch(() => {})}
              onReset={() => S.setPages(Array.from({ length: state.pageCount }, (_, i) => ({ key: `p${i}`, rot: 0 }))).catch(() => {})}
            />
          ) : (
            <>
              {fileCard(it, 0)}
              {!it.err && <Loading theme={theme} text="Loading pages…" />}
            </>
          )}
          {more}
        </View>
      );
    }
    if (def.regions) {
      const src = thumbs.source;
      return (
        <View style={styles.block}>
          {head}
          {state.regionsSkip || !state.source || state.source.err ? items.map(fileCard) : null}
          {state.regionsSkip ? (
            state.regionsNote ? <Text style={[type.caption, { color: theme.ink2 }]}>{state.regionsNote}</Text> : null
          ) : state.source?.err ? (
            <View style={[styles.note, { backgroundColor: theme.warnBg, borderColor: theme.warnLine }]}>
              <Icon name="info" size={18} color={theme.warnInk} />
              <Text style={[type.bodySm, styles.flex, { color: theme.ink }]}>{state.source.err}</Text>
            </View>
          ) : state.source?.ready && src && state.regions ? (
            <RegionEditor src={src} w={state.source.w} h={state.source.h} rects={state.regions} multi={def.regions.multi} note={def.regions.after} theme={theme} onChange={r => S.setRegions(r).catch(() => {})} onScrollLock={l => setScrollOn(!l)} />
          ) : (
            <Loading theme={theme} text="Preparing the preview…" />
          )}
          {more}
        </View>
      );
    }
    return (
      <View style={styles.block}>
        {head}
        {items.map(fileCard)}
        {more}
        {def.camera && (
          <PressableScale onPress={photo} accessibilityRole="button" style={[styles.addMore, { backgroundColor: theme.surface2 }]}>
            <Icon name="camera" size={18} color={theme.ink} />
            <Text style={[type.button, { color: theme.ink }]}>Take another photo</Text>
          </PressableScale>
        )}
      </View>
    );
  };

  // 1.2.5: a server task's own progress (upload, server percentage, download), or a moving bar
  const barF = serverLabel !== null ? (serverProg && serverProg.f !== null ? serverProg.f : null) : !S.progress || S.progress.f < 0 ? null : S.progress.f;
  // the internet note only while files go up or come down
  const netPhase = !onDevice && !!serverProg && (serverProg.phase === 'upload' || serverProg.phase === 'download');
  const shownOpts = (def?.opts ?? []).filter(f => f.id && state?.show[f.id] !== false && f.id !== 'url' && !(def?.code && f.id === 'html'));
  const progress = S.progress;

  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <StackHeader title={tool.name} theme={theme} onBack={() => nav.goBack()} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" scrollEnabled={scrollOn}>
        {S.error ? (
          <View style={[styles.note, { backgroundColor: theme.warnBg, borderColor: theme.warnLine }]}>
            <Icon name="info" size={20} color={theme.warnInk} />
            <Text style={[type.body, styles.flex, { color: theme.ink }]}>{S.error}</Text>
          </View>
        ) : !def || !state ? (
          <Loading theme={theme} text="Opening the tool…" />
        ) : done ? (
          <ResultView
            title={done.title}
            files={done.files}
            notes={done.notes}
            extra={done.extra ?? null}
            zips={done.zips ?? []}
            failed={done.failed ?? []}
            tool={tool.id}
            theme={theme}
            onOpen={openRecord}
            onShare={shareRecord}
            onNext={(id, f) => keepGoing(id, f)}
            onAgain={() => setDone(null)}
            onStartOver={startOver}
            onDone={toFiles}
          />
        ) : (
          <>
            {saved && !working && (
              <Appear duration={300} style={[styles.note, { backgroundColor: theme.accent + '1F', borderColor: theme.accent + '55' }]}>
                <Icon name="cloud" size={20} color={theme.accentInk} />
                <View style={[styles.flex, styles.resumeBody]}>
                  <Text style={[type.bodySm, { color: theme.ink }]}>
                    {tr('Your task from earlier ({names}) may still have its result on the server.', { names: saved.names.slice(0, 2).join(', ') + (saved.names.length > 2 ? '…' : '') })}
                  </Text>
                  <View style={styles.resumeRow}>
                    <PressableScale onPress={runResume} accessibilityRole="button" style={[styles.resumeBtn, { backgroundColor: theme.accent }]}>
                      <Text style={[type.button, { color: theme.onAccent }]}>Get the results</Text>
                    </PressableScale>
                    <PressableScale onPress={forgetSaved} accessibilityRole="button" hitSlop={8}>
                      <Text style={[type.button, { color: theme.link }]}>Dismiss</Text>
                    </PressableScale>
                  </View>
                </View>
              </Appear>
            )}
            <Appear duration={350} style={[styles.where, { backgroundColor: theme.surface, borderColor: theme.line }]}>
              <Icon name={onDevice ? 'phone' : 'cloud'} size={20} color={onDevice ? theme.accent : theme.link} />
              <Text style={[type.bodySm, styles.flex, { color: theme.ink2 }]}>
                {onDevice ? 'Runs on this phone, also offline. Your files are not uploaded.' : 'Sent over HTTPS to the Fileora processing server and deleted after download (or within 1 hour).'}
              </Text>
            </Appear>
            {def.tip || tool.desc ? <Text style={[type.bodySm, { color: theme.muted }]}>{def.tip || tool.desc}</Text> : null}
            {inputArea()}
            {shownOpts.length > 0 && (
              <View style={styles.opts}>
                <Text style={[type.section, { color: theme.ink }]}>Options</Text>
                {shownOpts.map(f => (
                  <OptionField
                    key={f.id}
                    f={f}
                    value={f.type === 'image' || f.type === 'signature' ? state.opts[f.id] : vals[f.id]}
                    help={state.help[f.id]}
                    theme={theme}
                    onChange={v => change(f.id, v)}
                    onImage={file => S.setImage(f.id, file).catch(e => Alert.alert('Picture', e instanceof Error ? e.message : String(e)))}
                    onSignature={v => S.signature(f.id, v).catch(e => Alert.alert('Signature', e instanceof Error ? e.message : String(e)))}
                    onScrollLock={l => setScrollOn(!l)}
                  />
                ))}
              </View>
            )}
            <PressableScale
              onPress={run}
              disabled={!state.ok || working}
              accessibilityRole="button"
              accessibilityState={{ disabled: !state.ok }}
              accessibilityHint={state.ok || !state.hint ? undefined : trMsg(state.hint)}
              style={[styles.go, { backgroundColor: state.ok || working ? theme.accent : theme.surface2 }]}>
              {working && progressMode === 'off' ? (
                <View style={styles.goBusy}>
                  <ActivityIndicator color={theme.onAccent} />
                  <Text style={[type.button, styles.goText, { color: theme.onAccent }]}>{def.verb}…</Text>
                </View>
              ) : (
                <Text style={[type.button, styles.goText, { color: state.ok ? theme.onAccent : theme.muted }]}>{def.cta}</Text>
              )}
            </PressableScale>
            <Text style={[type.caption, styles.center, { color: state.ok ? theme.muted : theme.ink2 }]}>
              {(state.hint && trMsg(state.hint)) || (onDevice ? 'Processed on your phone. Nothing is uploaded.' : 'Files are deleted from the server after download.')}
            </Text>
          </>
        )}
      </ScrollView>

      {(opening || (working && progressMode !== 'off')) && (
        <Appear duration={250} rise={false} exiting={FadeOut} style={[StyleSheet.absoluteFill, styles.busy]}>
          <View style={[styles.busyCard, { backgroundColor: theme.card }]} accessibilityLiveRegion="polite">
            {opening ? (
              <>
                <ActivityIndicator color={theme.accent} size="large" />
                <Text style={[type.heading, styles.center, { color: theme.ink }]}>{opening}</Text>
              </>
            ) : (
              <>
                <Text style={[type.section, styles.center, { color: theme.ink }]}>{def?.verb ?? 'Working'}…</Text>
                {progressMode === 'simple' ? (
                  <ActivityIndicator color={theme.accent} size="large" />
                ) : (
                  <>
                    <View style={[styles.bar, { backgroundColor: theme.surface2 }]}>
                      {barF === null ? (
                        <ActivityIndicator color={theme.accent} />
                      ) : (
                        <View style={[styles.barFill, { width: `${Math.round(Math.min(1, Math.max(0.04, barF)) * 100)}%`, backgroundColor: theme.accent }]} />
                      )}
                    </View>
                    <Text style={[type.bodySm, styles.center, { color: theme.ink2 }]}>{serverLabel ?? progress?.label ?? ''}</Text>
                  </>
                )}
                {netPhase && (
                  <View style={styles.netRow} accessibilityRole="text">
                    <Icon name="cloud" size={14} color={theme.muted} />
                    <Text style={[type.caption, { color: theme.muted }]}>File processing speed depends on your internet connection.</Text>
                  </View>
                )}
                {!onDevice && progressMode !== 'simple' && serverLabel !== null && <FileRows rows={rows} theme={theme} />}
                <Text style={[type.caption, styles.center, { color: theme.muted }]}>{onDevice ? 'Keep Fileora open until it finishes.' : 'Your files are processed securely, then deleted.'}</Text>
                <PressableScale onPress={stop} accessibilityRole="button" hitSlop={8}>
                  <Text style={[type.button, { color: theme.link }]}>Cancel</Text>
                </PressableScale>
              </>
            )}
          </View>
        </Appear>
      )}

      <Dialog
        visible={!!pwAsk}
        title="This PDF needs its password"
        message={pwAsk ?? ''}
        label="PDF password"
        secure
        okLabel="Try again"
        theme={theme}
        onCancel={() => setPwAsk(null)}
        onOk={text => {
          pdfPw.current = text;
          setPwAsk(null);
          run();
        }}
      />

      <ResultSheet
        file={single}
        tool={tool.id}
        theme={theme}
        onClose={() => setSingle(null)}
        onOpen={openRecord}
        onNext={(id, f) => keepGoing(id, f)}
        onDone={() => {
          setSingle(null);
          toFiles();
        }}
      />
    </View>
  );
}

function Loading({ theme, text }: { theme: Theme; text: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={theme.accent} />
      <Text style={[type.bodySm, { color: theme.muted }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  bold: { fontWeight: '700' },
  goText: { fontSize: 16.5 },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  where: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12 },
  block: { gap: 10 },
  drop: { borderWidth: 2, borderStyle: 'dashed', borderRadius: 20, padding: 24, alignItems: 'center', gap: 8, minHeight: 190, justifyContent: 'center' },
  dropIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, minHeight: 32 },
  slot: { marginBottom: 4, marginLeft: 4 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, padding: 10 },
  thumb: { width: 56, height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbImg: { width: 56, height: 56 },
  ord: { position: 'absolute', left: 3, top: 3, minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  ordText: { fontSize: 10.5, fontWeight: '800' },
  order: { gap: 8 },
  x: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  addMore: { flexDirection: 'row', gap: 8, minHeight: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, minHeight: 50, fontSize: 16 },
  plainText: { fontFamily: undefined, fontSize: 16, lineHeight: 23 },
  code: { borderWidth: 1, borderRadius: 14, padding: 12, minHeight: 240, maxHeight: 420, fontSize: 13, fontFamily: 'monospace' },
  note: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12, alignItems: 'flex-start' },
  netRow: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', flexWrap: 'wrap' },
  resumeBody: { gap: 10 },
  resumeRow: { flexDirection: 'row', alignItems: 'center', gap: 16, flexWrap: 'wrap' },
  resumeBtn: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  opts: { gap: 16, marginTop: 4 },
  goBusy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  go: { minHeight: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  loading: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', paddingVertical: 24 },
  busy: { backgroundColor: 'rgba(2,11,23,0.5)', alignItems: 'center', justifyContent: 'center', padding: 32 },
  busyCard: { borderRadius: 22, padding: 24, gap: 14, alignItems: 'center', minWidth: 260, maxWidth: 340, width: '100%' },
  bar: { height: 10, borderRadius: 5, width: '100%', overflow: 'hidden', justifyContent: 'center' },
  barFill: { height: 10, borderRadius: 5 },
});
