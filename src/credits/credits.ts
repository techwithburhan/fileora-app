/**
 * app 1.3 — Credits (App Center → Credits, plugin 2.29+): a free allowance of processing, in MB.
 *
 * Every finished task adds the size of its files to "MB used" (counted on this phone only; only the
 * number is kept, never file names). From App Center's "Ads start at (%)" the app shows the
 * "Please renew credits" banner and an ad box in Settings. "Renew credits" takes App Center's renew
 * amount off the MB used (after a rewarded ad when App Center asks for one and an ad unit is set).
 * MB used goes back to 0 at the start of each day / week (Monday) / month, as App Center says, or when
 * App Center starts a new period for everyone. Nothing is hard-coded: limit, threshold, renew amount
 * and reset come from the settings the app downloads.
 */
import { useSyncExternalStore } from 'react';
import { Credits, store, useStore } from '../store/store';
import {
  CreditsConfig,
  CreditsReset,
  remote,
  useRemote,
} from '../remote/remote';

import {
  current,
  fmtMB,
  MB,
  periodKey,
  view,
  CreditsView,
} from './creditsLogic';

export { current, fmtMB, periodKey, view };
export type { CreditsView };

function cfgNow(): CreditsConfig | null {
  return remote.get().config?.credits ?? null;
}

/** Adds a finished task's bytes (called through store.onDone, see start()). */
export function record(bytes: number) {
  const cfg = cfgNow();
  if (!cfg || !(bytes > 0)) return;
  const c = current(store.getCredits(), cfg);
  store.setCredits({ ...c, bytes: c.bytes + bytes });
}

/** "Renew credits": the renew amount comes off the MB used. */
export function renew() {
  const cfg = cfgNow();
  if (!cfg) return;
  const c = current(store.getCredits(), cfg);
  store.setCredits({ ...c, bytes: Math.max(0, c.bytes - cfg.renew_mb * MB) });
}

export function creditsNow(): CreditsView {
  return view(store.getCredits(), cfgNow());
}

let started = false;
/** Called once at app start: counts every finished task from now on. */
export function startCredits() {
  if (started) return;
  started = true;
  store.onDone((_tool, bytes) => record(bytes));
}

/* a tick at midnight-ish so an open Settings screen notices a new day/week/month */
const tickers = new Set<() => void>();
let tick = 0;
let timer: ReturnType<typeof setInterval> | null = null;
function subscribeTick(l: () => void) {
  tickers.add(l);
  if (!timer)
    timer = setInterval(() => {
      tick++;
      tickers.forEach(t => t());
    }, 60000);
  return () => {
    tickers.delete(l);
    if (!tickers.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useCredits(): CreditsView {
  const saved = useStore(s => s.credits);
  const cfg = useRemote(s => s.config?.credits ?? null);
  useSyncExternalStore(subscribeTick, () => tick); // re-render once a minute (a new day/week/month resets)
  return view(saved, cfg);
}
