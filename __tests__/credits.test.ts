import { current, fmtMB, MB, periodKey, view } from '../src/credits/creditsLogic';
import type { CreditsConfig } from '../src/remote/remote';

const cfg = (over: Partial<CreditsConfig> = {}): CreditsConfig => ({
  on: true, limit_mb: 500, ads_at_pct: 98, renew_mb: 500, reset: 'monthly', renew_method: 'instant', block: false, epoch: 1, house: null, ...over,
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
    expect(view(saved(500, cfg({ block: true })), cfg({ block: true }), day).blocked).toBe(true);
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
});
