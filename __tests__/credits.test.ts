import { current, fillCredits, fmtMB, lockCovers, MB, periodKey, renewedBytes, view, warnDue, warnPeriod } from '../src/credits/creditsLogic';
import type { CreditsConfig } from '../src/remote/remote';

const cfg = (over: Partial<CreditsConfig> = {}): CreditsConfig => ({
  on: true, limit_mb: 500, ads_at_pct: 98, renew_mb: 500, reset: 'monthly', renew_method: 'instant', block: false, epoch: 1, house: null,
  renew_full: true, no_ad: 'wait',
  warn: { on: true, pct: 80, every: 'period', hours: 6, title: null, text: null, btn: null },
  lock: { on: false, scope: 'tools', title: null, text: null, btn: null },
  popup: { accent: '#2A63C9', style: 'glass' }, show_banner: true, show_adbox: true, server: false, ssv: false, ...over,
});
const day = new Date(2026, 11, 7, 12, 0); // Monday 7 Dec 2026
const saved = (mb: number, c = cfg()) => ({ bytes: mb * MB, period: periodKey(c.reset, day), epoch: c.epoch });

describe('Credits (app 1.3)', () => {
  test('period keys: day, Monday-based week, month, never', () => {
    expect(periodKey('daily', day)).toBe('daily:2026-12-07');
    expect(periodKey('weekly', new Date(2026, 11, 13))).toBe('weekly:2026-12-07'); // Sunday belongs to Monday 7th
    expect(periodKey('weekly', new Date(2026, 11, 14))).toBe('weekly:2026-12-14');
    expect(periodKey('monthly', day)).toBe('monthly:2026-12');
    expect(periodKey('never', day)).toBe('never');
  });

  test('labels come from App Center numbers, not hard-coded ones', () => {
    const v = view(saved(120), cfg(), day);
    expect(v.limit).toBe(500);
    expect(v.threshold).toBe(490); // floor(500 * 98%)
    expect(fmtMB(v.left)).toBe('380');
    expect(v.atThreshold).toBe(false);
    const w = view(saved(120, cfg({ limit_mb: 1000, ads_at_pct: 90 })), cfg({ limit_mb: 1000, ads_at_pct: 90 }), day);
    expect(w.threshold).toBe(900);
    expect(fmtMB(w.left)).toBe('880');
  });

  test('ads are due from the threshold; full and blocked only at 100% with pause on', () => {
    expect(view(saved(489), cfg(), day).atThreshold).toBe(false);
    expect(view(saved(490), cfg(), day).atThreshold).toBe(true);
    expect(view(saved(500), cfg(), day).blocked).toBe(false);
    const locked = cfg({ lock: { on: true, scope: 'tools', title: null, text: null, btn: null } });
    expect(view(saved(500, locked), locked, day).blocked).toBe(true);
  });

  test('a new month, a changed reset period or a new App Center period starts at 0', () => {
    const s = saved(300);
    expect(current(s, cfg(), new Date(2027, 0, 1)).bytes).toBe(0);
    expect(current(s, cfg({ reset: 'weekly' }), day).bytes).toBe(0);
    expect(current(s, cfg({ epoch: 2 }), day).bytes).toBe(0);
    expect(current(s, cfg(), day).bytes).toBe(300 * MB);
  });

  test('off or missing config shows nothing', () => {
    expect(view(saved(10), null, day).on).toBe(false);
    expect(view(saved(10), cfg({ on: false }), day).on).toBe(false);
  });

  test('MB formatting', () => {
    expect(fmtMB(0)).toBe('0');
    expect(fmtMB(3.46)).toBe('3.4');
    expect(fmtMB(9.99)).toBe('9.9');
    expect(fmtMB(512.4)).toBe('512');
  });

  test('1.4: renew gives the whole limit, or the renew amount', () => {
    expect(renewedBytes(400 * MB, cfg())).toBe(0);
    expect(renewedBytes(400 * MB, cfg({ renew_full: false, renew_mb: 100 }))).toBe(300 * MB);
    expect(renewedBytes(50 * MB, cfg({ renew_full: false, renew_mb: 100 }))).toBe(0);
  });

  test('1.4: low-credit popup: from App Center %, as often as App Center says, never once used up', () => {
    const v = view(saved(420), cfg(), day); // 84%
    const never = { at: 0, period: '' };
    expect(warnDue(v, never, false, day)).toBe(true);
    expect(warnDue(v, { at: day.getTime(), period: warnPeriod(cfg(), day) }, false, day)).toBe(false);
    expect(warnDue(view(saved(300), cfg(), day), never, false, day)).toBe(false); // 60% < 80%
    expect(warnDue(view(saved(500), cfg(), day), never, false, day)).toBe(false); // used up: lock popup instead
    const hourly = cfg({ warn: { on: true, pct: 80, every: 'hours', hours: 6, title: null, text: null, btn: null } });
    const vh = view(saved(420, hourly), hourly, day);
    expect(warnDue(vh, { at: day.getTime() - 5 * 3600000, period: '' }, false, day)).toBe(false);
    expect(warnDue(vh, { at: day.getTime() - 7 * 3600000, period: '' }, false, day)).toBe(true);
    const start = cfg({ warn: { on: true, pct: 80, every: 'start', hours: 6, title: null, text: null, btn: null } });
    expect(warnDue(view(saved(420, start), start, day), never, true, day)).toBe(false);
  });

  test('1.4: used-up popup covers tool screens (or the whole app)', () => {
    const tools = cfg({ lock: { on: true, scope: 'tools', title: null, text: null, btn: null } });
    const full = view(saved(500, tools), tools, day);
    expect(lockCovers(full, 'Process')).toBe(true);
    expect(lockCovers(full, 'Scanner')).toBe(true);
    expect(lockCovers(full, 'Files')).toBe(false);
    expect(lockCovers(view(saved(400, tools), tools, day), 'Process')).toBe(false);
    const app = cfg({ lock: { on: true, scope: 'app', title: null, text: null, btn: null } });
    expect(lockCovers(view(saved(500, app), app, day), 'Files')).toBe(true);
    expect(lockCovers(view(saved(500), cfg(), day), 'Process')).toBe(false); // lock off
  });

  test('1.4: App Center texts get the numbers', () => {
    expect(fillCredits('{used} of {limit} MB, {left} left', view(saved(120), cfg(), day))).toBe('120 of 500 MB, 380 left');
  });
});
