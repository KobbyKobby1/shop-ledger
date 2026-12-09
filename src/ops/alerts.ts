import { format } from 'util';

/**
 * Error alerts: every console.error also goes to ALERT_WEBHOOK_URL, so a
 * failure reaches your phone instead of sitting in the server logs.
 * The URL can be a Discord channel webhook (Server settings, Integrations,
 * Webhooks) or a Slack incoming webhook: both take this JSON. Unset, nothing
 * is sent.
 *
 * One fault often logs many lines at once (a database outage fails every
 * scheduled job), so the same error goes at most once per 15 minutes, and at
 * most 5 alerts go in any 10 minutes; the next alert after that says how many
 * were held back.
 */
const SAME_ERROR_MS = 15 * 60_000;
const WINDOW_MS = 10 * 60_000;
const PER_WINDOW = 5;

export function makeAlerter(url: string, label: string, send: (url: string, body: string) => Promise<unknown> = post, now = () => Date.now()) {
  const lastSent = new Map<string, number>();
  let windowStart = 0;
  let inWindow = 0;
  let held = 0;
  return (message: string): boolean => {
    const t = now();
    // The first line, without numbers, says which error it is ("Payment 4821: ..." and "Payment 4822: ..." are one).
    const key = message.split('\n')[0].replace(/\d+/g, '#').slice(0, 120);
    if (t - (lastSent.get(key) ?? -Infinity) < SAME_ERROR_MS) return false;
    if (t - windowStart >= WINDOW_MS) {
      windowStart = t;
      inWindow = 0;
    }
    if (inWindow >= PER_WINDOW) {
      held++;
      return false;
    }
    inWindow++;
    lastSent.set(key, t);
    const extra = held ? `\n(${held} more error${held === 1 ? '' : 's'} not sent, see the logs)` : '';
    held = 0;
    // On a phone the top of a stack trace is enough; the logs keep the rest.
    const short = message.split('\n').slice(0, 4).join('\n');
    const text = `⚠️ ${label}: ${short}`.slice(0, 1800) + extra;
    send(url, JSON.stringify({ content: text, text })).catch(() => {}); // an alert that fails must never cause another
    return true;
  };
}

async function post(url: string, body: string) {
  await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(5_000) });
}

let alerter: ((message: string) => boolean) | null = null;

/**
 * Something you should look at that isn't an error, such as a shop being
 * claimed: logged, and sent to the alert webhook when one is set.
 */
export function notifyAdmin(message: string): void {
  console.log(message);
  alerter?.(message);
}

/** Forwards console.error to the alert webhook, when one is set. */
export function installErrorAlerts(): void {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  const alert = makeAlerter(url, process.env.ALERT_LABEL || 'Shop Ledger');
  alerter = alert;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    original(...args);
    try {
      alert(format(...args));
    } catch {
      /* never let alerting break logging */
    }
  };
}
