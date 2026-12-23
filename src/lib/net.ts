/**
 * App 1.6: is the phone really online? "Connected to Wi‑Fi" doesn't mean the internet works, so the
 * app asks its own servers (the processing server first, then the website): any answer, even an
 * error page, proves the connection works. Nothing is sent but an empty request.
 *
 * - checkConnection(): online or not, and whether it is slow (the answer took long)
 * - askOffline(): the "not connected" confirmation (Accept / Cancel)
 * - waitForOnline(): resolves when the connection is back (used by a task that was accepted offline)
 */
import { SITE } from '../config';
import { apiBase } from '../remote/remote';
import Alert from '../i18n/Alert';

export type Connection = { online: boolean; slow: boolean; ms: number };

/** An answer slower than this counts as a slow connection. */
export const SLOW_MS = 2500;
const PROBE_MS = 5000;

/** Fetches a URL with a time limit; true when the server answered at all. */
export async function reachable(url: string, ms = PROBE_MS): Promise<boolean> {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), ms);
  try {
    await fetch(url, { method: 'GET', headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }, signal: ctl?.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** The addresses that prove the connection works: the processing server, then the website. */
export function probeUrls(): string[] {
  const vps = apiBase();
  return [...(vps ? [`${vps}/health`] : []), `${SITE}/wp-json/`];
}

/** Online when any of the addresses answers; the time of the first answer says how fast it is. */
export async function checkConnection(urls: string[] = probeUrls(), probe: (u: string, ms: number) => Promise<boolean> = reachable): Promise<Connection> {
  const t0 = Date.now();
  return new Promise<Connection>(resolve => {
    let left = urls.length;
    if (!left) return resolve({ online: false, slow: false, ms: 0 });
    for (const u of urls) {
      probe(u, PROBE_MS).then(ok => {
        if (ok) {
          const ms = Date.now() - t0;
          resolve({ online: true, slow: ms > SLOW_MS, ms });
        } else if (--left === 0) resolve({ online: false, slow: false, ms: Date.now() - t0 });
      });
    }
  });
}

/**
 * The confirmation shown when files are chosen for conversion and the phone isn't connected.
 * Accept → true (go on; the task then waits for the connection), Cancel → false (back to the screen).
 */
export function askOffline(): Promise<boolean> {
  return new Promise(resolve => {
    Alert.alert(
      'No internet connection',
      'Your device is not connected to the internet. Are you sure you want to continue?',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Accept', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/**
 * Resolves true when the connection is back, false when `stop()` says to stop or `maxMs` has passed.
 * Checks every few seconds.
 */
export async function waitForOnline(stop: () => boolean, maxMs = 10 * 60000, every = 4000, check: () => Promise<Connection> = () => checkConnection()): Promise<boolean> {
  const end = Date.now() + maxMs;
  while (!stop() && Date.now() < end) {
    if ((await check()).online) return true;
    await new Promise<void>(r => setTimeout(() => r(), every));
  }
  return false;
}
