/**
 * App 1.6: connects to the processing server when the app opens (and when it comes back to the front),
 * so the first conversion doesn't have to find out that the server is down. A healthy answer also clears
 * the "skip the processing server for 10 minutes" note left by an earlier failure (serverJob.ts), so a
 * short outage doesn't push the app onto the slower website route for longer than needed.
 * Nothing is uploaded: one empty request to the server's health address.
 */
import { checkConnection, Connection } from './net';
import { forgetVpsFailure } from './serverJob';

let last: Connection | null = null;

export async function warmUpApi(): Promise<Connection> {
  const c = await checkConnection();
  last = c;
  if (c.online) forgetVpsFailure();
  return c;
}

/** What the last check found (null before the first one). */
export const lastConnection = () => last;
