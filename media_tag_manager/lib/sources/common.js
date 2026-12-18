'use strict';

const { HttpError } = require('../fsutil');

const MAX_ATTEMPTS = 4; // the first try and three retries
const MAX_WAIT_MS = 15000;
const MAX_COVER = 8 * 1024 * 1024;

/** Keeps requests at least `gapMs` apart. */
class Pacer {
  constructor(gapMs) {
    this.gap = gapMs;
    this.next = 0;
  }

  wait() {
    const now = Date.now();
    const wait = Math.max(0, this.next - now);
    this.next = Math.max(now, this.next) + this.gap;
    return new Promise((resolve) => setTimeout(resolve, wait));
  }
}

/**
 * Run `attempt`; when the service says it is busy (err.busy), wait as long as it asks (or back off) and try again.
 */
async function withRetry({ service, attempt, pace, sleep, logger }) {
  for (let n = 1; ; n += 1) {
    if (pace) await pace();
    try {
      return await attempt();
    } catch (err) {
      if (!(err && err.busy)) throw err;
      if (n >= MAX_ATTEMPTS) {
        throw new HttpError(503, service + ' is busy right now. It limits the requests of all its users, and the plugin already tried '
          + n + ' times. Wait a minute and try again.');
      }
      const backoff = 2000 * (2 ** (n - 1));
      const wait = Math.min(MAX_WAIT_MS, err.retryAfterMs || backoff) + Math.floor(Math.random() * 400);
      if (logger) logger.info(service + ' is busy, waiting ' + Math.round(wait / 1000) + ' s (attempt ' + n + ' of ' + MAX_ATTEMPTS + ')');
      await sleep(wait);
    }
  }
}

/**
 * Download a cover. The address comes from the service's answer, so it must be https on one of `hosts`.
 * Returns { data (base64), mime } for a JPEG or PNG, or null when there is none.
 */
async function fetchCover({ url, hosts, service, httpGet, userAgent, headers, retry }) {
  if (!url) return null;
  try {
    const res = await retry(() => httpGet(url, { maxBytes: MAX_COVER, allowHosts: hosts, binary: true, userAgent, service, headers }));
    const mime = String(res.type || '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png'].includes(mime)) return null;
    return { data: res.body.toString('base64'), mime };
  } catch (err) {
    if (err instanceof HttpError && (err.status === 404 || /Unexpected address/.test(err.message))) return null;
    throw err;
  }
}

module.exports = { Pacer, withRetry, fetchCover, MAX_ATTEMPTS };
