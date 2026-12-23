/**
 * App 1.6: tells the phone what the conversions are doing.
 *
 * Android: while a conversion runs, a progress notification stays in the status bar (and Android keeps
 * Fileora working in the background, see ConversionService.kt); when it ends while the person is in
 * another app, a "ready" / "didn't finish" notification is shown. Tapping either opens the Conversion screen.
 *
 * iOS: apps can't show a progress notification of their own or keep working for long in the background.
 * iOS gives the app only a short time after it is left; the server goes on with the task, and when the
 * person comes back the app fetches the result (resume, App 1.2.5) and the Conversion screen shows where it is.
 * A "ready" notification on iOS needs a push from the server, which is not part of this version.
 */
import { AppState } from 'react-native';
import { tr } from '../i18n/i18n';
import { Conv, convs, countsOf, isActive } from './conversions';
import { native } from './native';

const PROGRESS_EVERY_MS = 1000;

let serviceOn = false;
let lastKey = '';
let lastAt = 0;
const told = new Set<string>();
const bootedAt = Date.now();

const dataFor = (c: Conv) => JSON.stringify({ open: 'conversion', id: c.id });

/** The title, text and percentage of the progress notification (several conversions → one line). */
export function progressText(active: Conv[]): { title: string; body: string; percent: number } {
  if (active.length > 1) {
    const pcts = active.map(c => c.percent).filter((p): p is number => p !== null);
    return { title: 'Fileora', body: tr('{n} conversions are running', { n: active.length }), percent: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : -1 };
  }
  const c = active[0];
  const k = countsOf(c);
  const line = c.state === 'waiting-net' ? tr('Waiting for the internet…') : c.label ? tr(c.label) : tr('Converting files');
  const files = k.total > 1 ? tr('{done} of {total} files', { done: k.done, total: k.total }) + ' · ' : '';
  return { title: c.toolName, body: files + line, percent: c.state === 'waiting-net' || c.percent === null ? -1 : c.percent };
}

/** The notification for a conversion that has ended, or null when it needs none. */
export function endedText(c: Conv): { title: string; body: string } | null {
  const k = countsOf(c);
  if (c.state === 'done') {
    if (k.failed && !k.done) return { title: tr('{tool} didn’t finish', { tool: c.toolName }), body: c.error || tr('{n} files failed. Open Fileora to retry.', { n: k.failed }) };
    if (k.failed) return { title: tr('{tool} finished', { tool: c.toolName }), body: tr('{done} files are ready, {failed} failed.', { done: k.done, failed: k.failed }) };
    return { title: tr('{tool} is ready', { tool: c.toolName }), body: k.total > 1 ? tr('{n} files are ready', { n: k.total }) : tr('Your file is ready') };
  }
  if (c.state === 'failed' || c.state === 'interrupted') return { title: tr('{tool} didn’t finish', { tool: c.toolName }), body: (c.error || tr('The conversion stopped.')).slice(0, 140) };
  return null; // cancelled: the person did that
}

function sync() {
  const active = convs.active();
  if (active.length) {
    const t = progressText(active);
    const key = `${active.length}|${t.title}|${t.body}|${t.percent}`;
    if (!serviceOn) {
      serviceOn = true;
      lastKey = key;
      lastAt = Date.now();
      native.conversionStart(t.title, t.body, t.percent, dataFor(active[0])).catch(() => {});
    } else if (key !== lastKey && Date.now() - lastAt >= PROGRESS_EVERY_MS) {
      lastKey = key;
      lastAt = Date.now();
      native.conversionUpdate(t.title, t.body, t.percent, dataFor(active[0])).catch(() => {});
    }
  } else if (serviceOn) {
    serviceOn = false;
    lastKey = '';
    native.conversionStop().catch(() => {});
  }
  // a conversion ended: tell the person when they are in another app
  for (const c of convs.all()) {
    if (isActive(c.state) || told.has(c.id) || !c.endedAt || c.endedAt < bootedAt) continue;
    told.add(c.id);
    const t = endedText(c);
    if (!t || AppState.currentState === 'active') continue;
    native.showNotification({ id: `conv-${c.id}`, title: t.title, body: t.body, quiet: false, private: false, data: dataFor(c) }).catch(() => {});
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** Call once at start. Progress changes are passed on at most once a second; the end of a task at once. */
export function startConvNotify(): () => void {
  const off = convs.subscribe(() => {
    const ending = convs.all().some(c => !isActive(c.state) && !told.has(c.id) && !!c.endedAt && c.endedAt >= bootedAt);
    if (ending || !serviceOn || convs.active().length === 0) return sync();
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      sync();
    }, PROGRESS_EVERY_MS);
  });
  return () => {
    off();
    if (timer) clearTimeout(timer);
    timer = null;
    if (serviceOn) native.conversionStop().catch(() => {});
    serviceOn = false;
  };
}
