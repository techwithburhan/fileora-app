/**
 * app 1.3 — Credits rules without React or storage (tested in __tests__/credits.test.ts):
 * the period a date belongs to, the usage in the current period, and every number Settings shows.
 */
import type { Credits } from '../store/store';
import type { CreditsConfig, CreditsReset } from '../remote/remote';

export const MB = 1024 * 1024;

const pad = (n: number) => String(n).padStart(2, '0');

/** "<reset>:<key>" of the period that contains `d` (phone's local time). Weeks start on Monday. */
export function periodKey(reset: CreditsReset, d = new Date()): string {
  if (reset === 'never') return 'never';
  if (reset === 'monthly')
    return `monthly:${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (reset === 'daily')
    return `daily:${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
      d.getDate(),
    )}`;
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return `weekly:${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(
    m.getDate(),
  )}`;
}

/** The saved usage as it stands in the current period (0 after a reset or a new App Center period). */
export function current(
  saved: Credits,
  cfg: CreditsConfig,
  now = new Date(),
): Credits {
  const period = periodKey(cfg.reset, now);
  if (saved.period !== period || saved.epoch !== cfg.epoch)
    return { bytes: 0, period, epoch: cfg.epoch };
  return saved;
}

export type CreditsView = {
  on: boolean;
  limit: number;
  used: number;
  left: number;
  /** MB at which ads start */
  threshold: number;
  pct: number;
  /** share of the limit used, 0–100 */
  share: number;
  /** ads + banner are due */
  atThreshold: boolean;
  /** the whole limit is used */
  full: boolean;
  /** server tools wait (App Center's "pause at 100%" and the limit is used) */
  blocked: boolean;
  renew: number;
  cfg: CreditsConfig | null;
};

const OFF: CreditsView = {
  on: false,
  limit: 0,
  used: 0,
  left: 0,
  threshold: 0,
  pct: 0,
  share: 0,
  atThreshold: false,
  full: false,
  blocked: false,
  renew: 0,
  cfg: null,
};

export function view(
  saved: Credits,
  cfg: CreditsConfig | null | undefined,
  now = new Date(),
): CreditsView {
  if (!cfg || !cfg.on) return OFF;
  const c = current(saved, cfg, now);
  const used = c.bytes / MB;
  const threshold = Math.floor((cfg.limit_mb * cfg.ads_at_pct) / 100);
  const full = used >= cfg.limit_mb;
  return {
    on: true,
    limit: cfg.limit_mb,
    used,
    left: Math.max(0, cfg.limit_mb - used),
    threshold,
    pct: cfg.ads_at_pct,
    share: Math.min(100, (used / cfg.limit_mb) * 100),
    atThreshold: used >= threshold,
    full,
    blocked: full && cfg.block,
    renew: cfg.renew_mb,
    cfg,
  };
}

/** MB for labels: one decimal below 10 MB ("3.4"), whole numbers above ("512"). */
export function fmtMB(mb: number): string {
  if (mb > 0 && mb < 10)
    return (Math.floor(mb * 10) / 10).toFixed(1).replace(/\.0$/, '');
  return String(Math.round(mb));
}
