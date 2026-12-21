'use strict';

const https = require('https');
const { HttpError } = require('./fsutil');

function hostAllowed(hostname, hosts) {
  return hosts.some((h) => hostname === h || hostname.endsWith('.' + h));
}

/**
 * One https GET with limits. Resolves { body, type }. Rejects with an HttpError; an answer that means
 * "busy" (429 or 503) has `busy: true` and, when the server says so, `retryAfterMs`.
 *
 * options: maxBytes, allowHosts (the first address and every redirect must be on these hosts),
 *          binary, userAgent, service (name used in messages), headers (extra request headers; they
 *          are not passed on to another host after a redirect), tokenHint.
 */
function get(url, options) {
  const { maxBytes, redirects = 0, allowHosts, binary, userAgent, service, headers, tokenHint } = options;
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(url);
    } catch (err) {
      reject(new HttpError(502, 'Invalid address from ' + (service || 'the server')));
      return;
    }
    if (target.protocol !== 'https:') {
      reject(new HttpError(502, 'Only https addresses are used'));
      return;
    }
    if (allowHosts && !hostAllowed(target.hostname, allowHosts)) {
      reject(new HttpError(502, 'Unexpected address from ' + (service || 'the server') + ': ' + target.hostname));
      return;
    }
    const req = https.get(target, {
      headers: Object.assign({ 'User-Agent': userAgent || 'VolumioMediaTagManager', Accept: binary ? 'image/*' : 'application/json' }, headers || {}),
      timeout: 15000
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects >= 5) return reject(new HttpError(502, 'Too many redirects'));
        let next;
        try {
          next = new URL(res.headers.location, target);
        } catch (err) {
          return reject(new HttpError(502, 'Invalid redirect'));
        }
        return resolve(get(next.toString(), Object.assign({}, options, {
          redirects: redirects + 1,
          headers: next.hostname === target.hostname ? headers : undefined
        })));
      }
      if (res.statusCode === 404) {
        res.resume();
        return reject(new HttpError(404, 'Not found on ' + (service || 'the server')));
      }
      if (res.statusCode === 503 || res.statusCode === 429) {
        res.resume();
        const err = new HttpError(503, (service || 'The server') + ' is busy and asked us to wait');
        err.busy = true;
        const seconds = parseInt(res.headers['retry-after'], 10);
        if (Number.isFinite(seconds) && seconds >= 0) err.retryAfterMs = seconds * 1000;
        return reject(err);
      }
      if (res.statusCode === 401 || res.statusCode === 403) {
        res.resume();
        return reject(new HttpError(502, (service || 'The server') + ' refused the request (status ' + res.statusCode + ').'
          + (tokenHint ? ' Check the access token in the plugin settings.' : '')));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new HttpError(502, (service || 'The server') + ' answered with status ' + res.statusCode));
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) {
          req.destroy();
          reject(new HttpError(502, 'Response too large'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => resolve({ body: Buffer.concat(chunks), type: res.headers['content-type'] || '' }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new HttpError(504, (service || 'The server') + ' timed out')));
    req.on('error', (e) => reject(e instanceof HttpError ? e : new HttpError(502, 'Could not reach ' + (service || 'the server') + ': ' + e.message)));
  });
}

module.exports = { get, hostAllowed };
