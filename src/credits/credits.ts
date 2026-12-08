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
import { AppState } from 'react-native';
import { store, useStore } from '../store/store';
import { apiBase, CreditsConfig, remote, useRemote } from '../remote/remote';
import { rewardUnit, watchRewarded } from '../ads/ads';
import { onCreditsRefused } from '../lib/serverJob';

import {
  current,
  fillCredits,
  fmtMB,
  lockCovers,
  periodKey,
  renewedBytes,
  view,
  warnDue,
  warnPeriod,
  CreditsView,
} from './creditsLogic';

export { current, fillCredits, fmtMB, lockCovers, periodKey, view };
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

/** Local renewal (no server check): the whole limit again, or the renew amount off the MB used. */
export function renew() {
  const cfg = cfgNow();
  if (!cfg) return;
  const c = current(store.getCredits(), cfg);
  store.setCredits({ ...c, bytes: renewedBytes(c.bytes, cfg) });
}

export function creditsNow(): CreditsView {
  return view(store.getCredits(), cfgNow());
}

/* ------------------------------------------------------------------------------------------------
 * app 1.4: the processing server keeps the count (App Center → Credits → "check on the server")
 * ---------------------------------------------------------------------------------------------- */

type ServerStatus = {
  on: boolean;
  used_bytes: number;
  full: boolean;
  limit_mb: number;
};

function serverMode(): string | null {
  const cfg = cfgNow();
  const base = apiBase();
  return cfg?.server && base ? `${base}/app/v1/credits` : null;
}

/** Reads the server's count and shows it (the server is right when it keeps the count). */
export async function syncCredits(): Promise<ServerStatus | null> {
  const url = serverMode();
  const cfg = cfgNow();
  if (!url || !cfg) return null;
  try {
    const r = await fetch(`${url}?t=${Date.now()}`, {
      headers: {
        Accept: 'application/json',
        'X-Fileora-Install': store.installId(),
      },
    });
    if (!r.ok) return null;
    const st = (await r.json()) as ServerStatus;
    if (!st || typeof st.used_bytes !== 'number') return null;
    const c = current(store.getCredits(), cfg);
    store.setCredits({ ...c, bytes: Math.max(0, st.used_bytes) });
    return st;
  } catch {
    return null; // offline: keep the phone's own count
  }
}

const sleep = (ms: number) =>
  new Promise<void>(res => setTimeout(() => res(), ms));

export type RenewResult = 'ok' | 'pending' | 'closed' | 'noad' | 'error';

/**
 * "Renew credits" (Settings, Ads screen and the popups). Rewarded video when App Center asks for one:
 * only a video watched to the end renews; closed early = nothing. With the server check on, the server
 * renews (after Google's signed confirmation when App Center requires it) and the app shows its count.
 */
export async function renewCredits(): Promise<RenewResult> {
  const cfg = cfgNow();
  if (!cfg) return 'error';
  const server = serverMode();
  const viaServer = async (): Promise<RenewResult> => {
    if (!server) {
      renew();
      return 'ok';
    }
    try {
      const r = await fetch(`${server}/renew`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-Fileora-Install': store.installId(),
        },
      });
      if (!r.ok) return 'error';
      await syncCredits();
      return 'ok';
    } catch {
      return 'error';
    }
  };
  if (cfg.renew_method !== 'reward' || !rewardUnit()) return viaServer();

  let earned = false;
  const r = await watchRewarded(
    () => {
      earned = true;
      if (!server) renew(); // phone count: renewed the moment Google grants the reward
    },
    { userId: store.installId(), customData: 'credits' },
  ).catch(() => 'noad' as const);
  if (!earned) {
    if (r === 'noad' && cfg.no_ad === 'renew') return viaServer();
    return r === 'closed' ? 'closed' : 'noad';
  }
  if (!server) return 'ok';
  if (!cfg.ssv) return viaServer();
  // Google sends its signed confirmation to the server within seconds: wait for it
  for (let i = 0; i < 10; i++) {
    await sleep(i < 3 ? 1500 : 2500);
    const st = await syncCredits();
    if (st && !st.full) return 'ok';
  }
  // still not there: keep checking in the background for a minute
  (async () => {
    for (let i = 0; i < 12; i++) {
      await sleep(5000);
      const st = await syncCredits();
      if (st && !st.full) return;
    }
  })();
  return 'pending';
}

/* ------------------------------------------------------------------------------------------------
 * app 1.4: popups — the screen that is open (for "tools wait") and the "running low" reminder
 * ---------------------------------------------------------------------------------------------- */

let route: string | undefined;
let refusedAt = 0;
const routeListeners = new Set<() => void>();
/** App.tsx tells which screen is open. */
export function setCreditsRoute(name: string | undefined) {
  if (name === route) return;
  route = name;
  routeListeners.forEach(l => l());
}
export function useCreditsRoute(): string | undefined {
  return useSyncExternalStore(
    l => {
      routeListeners.add(l);
      return () => routeListeners.delete(l);
    },
    () => route,
  );
}

let warnedThisStart = false;
export function warnShown() {
  const cfg = cfgNow();
  warnedThisStart = true;
  store.setCreditsWarn({ at: Date.now(), period: cfg ? warnPeriod(cfg) : '' });
}
export function useWarnDue(v: CreditsView): boolean {
  const w = useStore(s => s.creditsWarn);
  return warnDue(v, w, warnedThisStart);
}

let started = false;
/** Called once at app start: counts every finished task from now on, and reads the server's count. */
export function startCredits() {
  if (started) return;
  started = true;
  store.onDone((_tool, bytes) => {
    record(bytes);
    if (serverMode()) setTimeout(() => syncCredits(), 1500);
  });
  onCreditsRefused(() => {
    // the server says "used up" although the phone thought otherwise: take the server's count
    if (Date.now() - refusedAt < 3000) return;
    refusedAt = Date.now();
    syncCredits();
  });
  remote.subscribe(() => {
    if (serverMode()) syncCredits();
  });
  AppState.addEventListener('change', st => {
    if (st === 'active' && serverMode()) syncCredits();
  });
  setTimeout(() => syncCredits(), 3000);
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
