/**
 * app 1.5 — the app tour: short hints after the first launch (Skip · Next · Finish), one feature at
 * a time, with the feature itself lit up when it is on screen.
 *
 * Steps (App Center → App Tour can switch each one off and change its title and text; without
 * plugin 2.31 the built-in texts below are used):
 *   credits → search → festival → categories → scanner → files → alerts → settings
 *
 * Screens mark the parts the tour points at with <TourTarget id="…">. A step whose part isn't on
 * screen (no festival running, a tab moved to the ☰ menu, Credits switched off…) is shown as a card
 * with a small picture of the feature instead, so the tour never points at nothing.
 *
 * Shown once per tour id (App Center's "Show the tour again to everyone" changes the id), and again
 * whenever someone taps Settings → "App tour".
 */
import { useSyncExternalStore } from 'react';
import { remote } from '../remote/remote';

export type TourStepKey = 'credits' | 'search' | 'festival' | 'categories' | 'scanner' | 'files' | 'alerts' | 'settings';
export type TourStep = { key: TourStepKey; on: boolean; title: string; text: string };
/** app-config "tour" (plugin 2.31+). null = App Center has none (older plugin): the built-in tour. */
export type TourConfig = { on: boolean; id: string; skip: string; next: string; done: string; steps: TourStep[] };

export const TOUR_KEYS: TourStepKey[] = ['credits', 'search', 'festival', 'categories', 'scanner', 'files', 'alerts', 'settings'];

/** Built-in texts (English; translated by the app's dictionaries like every other text). */
export const DEFAULT_STEPS: Record<TourStepKey, { title: string; text: string }> = {
  credits: { title: 'Free tools, with credits', text: 'Enjoy free tools with a credit-based usage system. Renew your credits by watching ads when available.' },
  search: { title: 'Search any tool', text: 'Quickly find any PDF, image, or document tool directly using the search bar.' },
  festival: { title: 'Festivals & updates', text: 'Find festival-related updates, creative content, and special updates here.' },
  categories: { title: 'Categories & tools', text: 'Explore different categories to quickly access all available tools.' },
  scanner: { title: 'Scanner: phone to PDF', text: 'Scan physical documents using your phone camera and convert them into PDF files.' },
  files: { title: 'Files: manage your documents', text: 'Easily manage your files, access converted documents, upload files, and save them to the cloud.' },
  alerts: { title: 'Alerts & notifications', text: 'Stay updated with daily notifications, new features, announcements, and important updates.' },
  settings: { title: 'Settings: manage everything', text: 'Manage your application preferences, account settings, and other app configurations from here.' },
};

const BUILT_IN_ID = 'v1';

/** The tour App Center wants now (built-in when the website sends none). */
export function tourConfig(): { on: boolean; id: string; skip: string; next: string; done: string; steps: { key: TourStepKey; title: string; text: string; custom: boolean }[] } {
  const c = remote.get().config?.tour ?? null;
  const byKey = new Map((c?.steps ?? []).map(s => [s.key, s]));
  const steps = TOUR_KEYS.flatMap(key => {
    const own = byKey.get(key);
    if (own && !own.on) return [];
    const title = own?.title?.trim() || '';
    const text = own?.text?.trim() || '';
    return [{ key, title: title || DEFAULT_STEPS[key].title, text: text || DEFAULT_STEPS[key].text, custom: !!(title || text) }];
  });
  return {
    on: c ? !!c.on : true,
    id: c?.id || BUILT_IN_ID,
    skip: c?.skip?.trim() || '',
    next: c?.next?.trim() || '',
    done: c?.done?.trim() || '',
    steps,
  };
}

/* ---------------------------------------------------------------- targets on screen */

export type Rect = { x: number; y: number; w: number; h: number };
type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };
const targets = new Map<string, () => Measurable | null>();

export function registerTarget(id: string, get: () => Measurable | null): () => void {
  targets.set(id, get);
  return () => {
    if (targets.get(id) === get) targets.delete(id);
  };
}

/** Where a marked part is on the screen now (null: not mounted, or empty, e.g. no festival). */
export function measureTarget(id: string): Promise<Rect | null> {
  const node = targets.get(id)?.();
  if (!node) return Promise.resolve(null);
  return new Promise(resolve => {
    let done = false;
    const t = setTimeout(() => {
      done = true;
      resolve(null);
    }, 400);
    try {
      node.measureInWindow((x, y, w, h) => {
        if (done) return;
        clearTimeout(t);
        resolve(w > 4 && h > 4 && Number.isFinite(x) && Number.isFinite(y) ? { x, y, w, h } : null);
      });
    } catch {
      clearTimeout(t);
      resolve(null);
    }
  });
}

/** Home's scroll view, so the tour can bring a part (Categories) into view. */
type Scroller = { scrollTo: (y: number) => void; y: () => number };
let scroller: Scroller | null = null;
export function registerScroller(s: Scroller | null): () => void {
  scroller = s;
  return () => {
    if (scroller === s) scroller = null;
  };
}
export function homeScroller(): Scroller | null {
  return scroller;
}

/* ---------------------------------------------------------------- running state */

type State = { active: boolean; forced: number };
let state: State = { active: false, forced: 0 };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => {
  state = { ...state, ...p };
  listeners.forEach(l => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useTourActive(): boolean {
  return useSyncExternalStore(subscribe, () => state.active);
}
export function useTourForced(): number {
  return useSyncExternalStore(subscribe, () => state.forced);
}
export function tourActive(): boolean {
  return state.active;
}
export function setTourActive(active: boolean) {
  if (state.active !== active) set({ active });
}

/** Whether this phone still has to see the current tour. */
export function tourDue(): boolean {
  const c = tourConfig();
  if (!c.on || !c.steps.length) return false;
  return remote.prefs().tour !== c.id;
}

/** Finished or skipped: not shown again until App Center starts a new tour. */
export function markTourSeen() {
  remote.setPrefs({ tour: tourConfig().id });
}

/** Settings → App tour: show it again now (on Home). */
export function replayTour() {
  set({ forced: Date.now() });
}
