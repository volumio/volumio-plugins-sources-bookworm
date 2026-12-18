'use strict';

// A fake NTS API: replaces the global fetch the plugin uses, and records each request.
const live = require('./fixtures/live.json');
const mixtapes = require('./fixtures/mixtapes.json');

exports.fakeNts = ({ down = false } = {}) => {
  const requests = [];
  const answers = { 'https://www.nts.live/api/v2/live': live, 'https://www.nts.live/api/v2/mixtapes': mixtapes };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (down) throw new Error('getaddrinfo ENOTFOUND www.nts.live');
    const body = answers[url];
    if (!body) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) };
  };
  return {
    requests,
    goDown: () => { down = true; },
  };
};
