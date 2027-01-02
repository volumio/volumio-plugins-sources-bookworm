'use strict';
// Stereo 2 to 4 way active crossover for FusionDSP / CamillaDSP 4
const fs = require('fs');
const path = require('path');
const http = require('http');
const response = require('./response');
const PEQ_PORT = 10017;
const TYPES = { PK: 'Peaking', LS: 'Lowshelf', HS: 'Highshelf' };

const FIR_DIR = '/data/INTERNAL/FusionDsp/filters/';
const ORDERS = { LinkwitzRiley: [2, 4, 8], Butterworth: [1, 2, 3, 4, 5, 6, 7, 8], Bessel: [2, 3, 4, 5, 6, 7, 8] };
const filt = (type, freq) => ({ type, order: 4, freq });
const WAYS = [[0, 2000], [2000, 0], [5000, 0], [10000, 0]].map(([hp, lp], i) => ({
  gain: 0, delay: 0, invert: false, link: i > 0,
  hp: filt(hp ? 'LinkwitzRiley' : 'none', hp || 20), lp: filt(lp ? 'LinkwitzRiley' : 'none', lp || 20000)
}));
const DEFAULTS = { ways: 2, way: WAYS, peq: [], firl: 'None', firr: 'None', autopreamp: true };
const HEADROOM = 2; // headroom for the peaks added by the filters, in dB
const OUTPUTS = 8; // 4 stereo pairs, unused pairs stay silent

// converts settings from an earlier format (shared frequencies and slope)
function migrate(c) {
  if (c.f1 === undefined) return c;
  const n = c.ways || 2, order = c.slope || 4, f = [c.f1, c.f2 || 5000, c.f3 || 10000];
  const lr = freq => ({ type: 'LinkwitzRiley', order, freq });
  c.way = WAYS.map((d, i) => Object.assign({}, d, (c.way || [])[i], {
    hp: i ? lr(f[i - 1]) : d.hp,
    lp: i < n - 1 ? lr(f[i]) : filt('none', 20000),
    invert: (order === 2 && i % 2 === 1) !== !!((c.way || [])[i] || {}).invert
  }));
  ['f1', 'f2', 'f3', 'slope', 'master'].forEach(k => delete c[k]);
  return c;
}

function load(self) {
  let c = {};
  try { c = JSON.parse(self.config.get('crossover') || '{}'); } catch (e) { self.logger.error('Crossover: ' + e); }
  c = migrate(c);
  const way = WAYS.map((d, i) => JSON.parse(JSON.stringify(Object.assign({}, d, (c.way || [])[i]))));
  delete c.devchannels; // obsolete setting
  return Object.assign({}, DEFAULTS, c, { way });
}

function store(self, c) {
  const json = JSON.stringify(c);
  if (self.config.has('crossover')) self.config.set('crossover', json);
  else self.config.addConfigValue('crossover', 'string', json);
}

function num(v, min, max, name) {
  const n = Number(String(v).trim().replace(',', '.'));
  if (String(v).trim() === '' || !Number.isFinite(n) || n < min || n > max)
    throw new Error(name + ': enter a value between ' + min + ' and ' + max);
  return n;
}

function validate(c) {
  c.way.slice(0, c.ways).forEach((w, i) => {
    if (w.hp.type !== 'none' && w.lp.type !== 'none' && w.hp.freq >= w.lp.freq)
      throw new Error('Way ' + (i + 1) + ': low cut must be below high cut');
  });
}

function firFilter(file, dir) {
  const full = path.join(dir, path.basename(file));
  // $samplerate$ is replaced by CamillaDSP
  const ext = path.extname(file).toLowerCase();
  if (ext === '.wav') return { type: 'Conv', parameters: { type: 'Wav', filename: full, channel: 0 } };
  const format = { '.txt': 'TEXT', '.pcm': 'F32_LE', '.raw': 'F32_LE', '.dbl': 'F64_LE' }[ext];
  if (!format) throw new Error('Unsupported FIR format: ' + file);
  return { type: 'Conv', parameters: { type: 'Raw', filename: full, format } };
}

// Bessel poles normalised to -3 dB (roots by Durand-Kerner)
function besselPoles(n) {
  const fact = k => (k > 1 ? k * fact(k - 1) : 1);
  const a = [];
  for (let k = 0; k <= n; k++) a.push(fact(2 * n - k) / (2 ** (n - k) * fact(k) * fact(n - k)));
  const mul = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
  const div = (x, y) => { const d = y[0] ** 2 + y[1] ** 2; return [(x[0] * y[0] + x[1] * y[1]) / d, (x[1] * y[0] - x[0] * y[1]) / d]; };
  const R = a[0] ** (1 / n);
  let r = Array.from({ length: n }, (_, k) => [R * Math.cos(2 * Math.PI * k / n + 0.4), R * Math.sin(2 * Math.PI * k / n + 0.4)]);
  for (let it = 0; it < 500; it++) {
    r = r.map((z, i) => {
      let p = [1, 0];
      for (let k = n - 1; k >= 0; k--) { p = mul(p, z); p[0] += a[k]; }
      let q = [1, 0];
      r.forEach((o, j) => { if (j !== i) q = mul(q, [z[0] - o[0], z[1] - o[1]]); });
      const d = div(p, q);
      return [z[0] - d[0], z[1] - d[1]];
    });
  }
  const mag = w => r.reduce((m, p) => m * Math.hypot(p[0], p[1]) / Math.hypot(p[0], w - p[1]), 1);
  let lo = 0, hi = 100;
  for (let it = 0; it < 100; it++) { const m = (lo + hi) / 2; if (mag(m) > Math.SQRT1_2) lo = m; else hi = m; }
  return r.map(p => [p[0] / lo, p[1] / lo]);
}

function crossoverFilters(f, high) {
  const kind = high ? 'Highpass' : 'Lowpass';
  if (f.type !== 'Bessel')
    return [{ type: 'BiquadCombo', parameters: { type: f.type + kind, freq: f.freq, order: f.order } }];
  return besselPoles(f.order).filter(p => p[1] > -1e-6).map(p => {
    const m = Math.hypot(p[0], p[1]);
    const freq = high ? f.freq / m : f.freq * m;
    return { type: 'Biquad', parameters: p[1] > 1e-6 ? { type: kind, freq, q: m / (-2 * p[0]) } : { type: kind + 'FO', freq } };
  });
}

// All-pass equivalent to the sum of both branches of a Linkwitz-Riley
function allpass(order, freq) {
  if (order === 2) return [{ type: 'AllpassFO', freq }];
  if (order === 4) return [{ type: 'Allpass', freq, q: 0.7071 }];
  return [{ type: 'Allpass', freq, q: 0.5412 }, { type: 'Allpass', freq, q: 1.3066 }];
}

// filters, mixer and pipeline; the devices section comes from the existing code (index.js)
function build(c, samplerate, firdir) {
  validate(c);
  const n = c.ways;
  const out = Number(samplerate) || 44100;
  c.way.slice(0, n).forEach(w => [w.hp, w.lp].forEach(f => {
    if (f.type !== 'none' && f.freq >= out / 2) throw new Error('Cut-off frequency above Nyquist');
  }));
  const channels = OUTPUTS;
  const filters = {};
  const steps = [];
  const mapping = [];
  // identical LinkwitzRiley cuts between two adjacent ways
  const pairs = c.way.slice(0, n - 1).map((w, k) => {
    const a = w.lp, b = c.way[k + 1].hp;
    return a.type === 'LinkwitzRiley' && b.type === a.type && a.order === b.order && a.freq === b.freq ? a : null;
  });
  for (let i = 0; i < n; i++) {
    const w = c.way[i];
    const id = 'way' + (i + 1);
    const common = [];
    const add = (name, def) => { filters[name] = def; common.push(name); };
    ['hp', 'lp'].forEach(k => {
      if (w[k].type !== 'none') crossoverFilters(w[k], k === 'hp').forEach((d, j) => add(id + '_' + k + j, d));
    });
    // phase compensation of the other LinkwitzRiley pairs
    pairs.forEach((p, k) => {
      // every way outside the pair
      // at 12 dB/oct the all-pass inverts high frequencies: restore the sign of the upper ways
      if (p && p.order === 2 && k < i - 1) add(id + '_sign' + k, { type: 'Gain', parameters: { gain: 0, inverted: true } });
      if (p && (k > i || k < i - 1)) allpass(p.order, p.freq).forEach((d, j) => add(id + '_ap' + k + '_' + j, { type: 'Biquad', parameters: d }));
    });
    ['l', 'r'].forEach((side, s) => {
      const dest = i * 2 + s;
      const names = common.slice();
      if (w.delay > 0) {
        filters[id + '_delay'] = { type: 'Delay', parameters: { delay: w.delay, unit: 'ms' } };
        names.push(id + '_delay');
      }
      mapping.push({ dest, sources: [{ channel: s, gain: w.gain, inverted: w.invert }] });
      if (names.length) steps.push({ type: 'Filter', channels: [dest], names });
    });
  }
  // global correction, applied to the L and R inputs before the split
  const peqNames = c.peq.filter(p => p.freq < out / 2).map((p, k) => {
    filters['correction' + (k + 1)] = { type: 'Biquad', parameters: { type: TYPES[p.type], freq: p.freq, gain: p.gain, q: p.q } };
    return 'correction' + (k + 1);
  });
  const pre = ['l', 'r'].map((side, ch) => {
    const names = peqNames.slice();
    if (c['fir' + side] !== 'None') {
      filters['fir_' + side] = firFilter(c['fir' + side], firdir || FIR_DIR);
      names.push('fir_' + side);
    }
    return { type: 'Filter', channels: [ch], names };
  }).filter(step => step.names.length);
  const parts = {
    filters,
    mixers: { crossover: { channels: { in: 2, out: channels }, mapping } },
    pipeline: pre.concat([{ type: 'Mixer', name: 'crossover' }], steps)
  };
  if (c.autopreamp !== false) addPreamp(parts, c, out);
  return parts;
}

// attenuates the inputs by the highest gain of any output (FIR not included)
function addPreamp(parts, c, fs_) {
  const freqs = response.FREQS.concat(c.peq.map(p => p.freq),
    ...c.way.slice(0, c.ways).map(w => [w.hp.freq, w.lp.freq]));
  const r = response.curves(parts, c.ways, fs_, freqs);
  const peak = Math.max(...r.ways.map(way => Math.max(...way.map((v, k) => v + r.peq[k]))));
  const gain = Math.floor(-(peak + HEADROOM) * 10) / 10;
  if (gain >= 0) return;
  parts.filters.preamp = { type: 'Gain', parameters: { gain } };
  [1, 0].forEach(ch => {
    const step = parts.pipeline.find(s => s.type === 'Filter' && s.channels[0] === ch && s.names.every(n => /^(correction|fir_)/.test(n)));
    if (step) step.names.unshift('preamp');
    else parts.pipeline.unshift({ type: 'Filter', channels: [ch], names: ['preamp'] });
  });
}

// YAML fragments inserted in camilladsp.conf.yml (each value is JSON, which is valid YAML)
function sections(self, samplerate) {
  const p = build(load(self), samplerate);
  const map = o => Object.keys(o).map(k => '  ' + k + ': ' + JSON.stringify(o[k])).join('\n');
  return {
    filters: map(p.filters),
    mixers: 'mixers:\n' + map(p.mixers),
    pipeline: 'pipeline:\n' + p.pipeline.map(step => '  - ' + JSON.stringify(step)).join('\n')
  };
}

const outputChannels = () => OUTPUTS;

// ---------- Volumio UI ----------
function configureUI(self, uiconf) {
  const active = self.config.get('selectedsp') === 'crossover';
  const c = load(self);
  let firs = [];
  try { firs = fs.readdirSync(FIR_DIR).filter(f => /\.(wav|txt|pcm|raw|dbl)$/i.test(f)); } catch (e) { self.logger.error('Crossover: ' + e); }
  if (active) startServer(self);
  const ips = self.commandRouter.executeOnPlugin('system_controller', 'network', 'getCachedIPAddresses', '');
  const url = 'http://' + (ips && ips.eth0 ? ips.eth0 : (ips && ips.wlan0) || 'volumio.local') + ':' + PEQ_PORT + '/';
  uiconf.sections.forEach((s, index) => {
    const m = /^xo_(general|correction)$/.exec(s.id);
    if (!m) {
      // in crossover mode, hide EQ, presets, import, DRC, etc.
      if (active && [1, 2, 3, 4, 5, 6, 7, 9, 11].includes(index)) s.hidden = true;
      return;
    }
    s.hidden = !active;
    s.content.forEach(f => {
      if (f.element === 'button') {
        f.onClick.url = url + (f.id === 'xo_table' ? 'peq' : '');
        return;
      }
      const key = f.id.replace(/^xo_/, '');
      let value = c[key];
      if (key === 'firl' || key === 'firr') f.options = ['None'].concat(firs).map(x => ({ value: x, label: x }));
      if (f.element === 'select') value = f.options.find(o => String(o.value) === String(value)) || { value, label: String(value) };
      f.value = value;
    });
  });
}

const val = v => (v && typeof v === 'object') ? v.value : v;

function apply(self, c) {
  validate(c);
  store(self, c);
  if (self.config.get('selectedsp') === 'crossover') self.createCamilladspfile();
}

// FIR and preamp choices, from the plugin settings
function save(self, data) {
  try {
    const c = load(self);
    c.firl = val(data.xo_firl);
    c.firr = val(data.xo_firr);
    c.autopreamp = val(data.xo_autopreamp) !== false;
    apply(self, c);
    self.refreshUI();
    self.commandRouter.pushToastMessage('success', 'Crossover', 'Settings applied');
  } catch (e) {
    self.commandRouter.pushToastMessage('error', 'Crossover', e.message);
  }
}

// settings sent by the crossover page
function parsePage(c, p) {
  c.ways = num(p.ways, 2, 4, 'Number of ways');
  for (let i = 0; i < c.ways; i++) {
    const src = (p.way || [])[i] || {}, w = c.way[i], n = 'Way ' + (i + 1) + ', ';
    w.gain = num(src.gain, -60, 12, n + 'gain');
    w.delay = num(src.delay, 0, 20, n + 'delay');
    w.invert = !!src.invert;
    w.link = i > 0 && !!src.link;
    ['hp', 'lp'].forEach(k => {
      const f = src[k] || {}, label = n + (k === 'hp' ? 'low cut ' : 'high cut ');
      if (f.type === 'none') { w[k].type = 'none'; return; }
      if (!Object.keys(ORDERS).includes(f.type)) throw new Error(label + 'type unknown');
      if (!ORDERS[f.type].includes(Number(f.order))) throw new Error(label + 'order not available');
      w[k] = { type: f.type, order: Number(f.order), freq: num(f.freq, 10, 22000, label + 'frequency') };
    });
    // link: only the frequency is taken from the previous high cut
    if (w.link && w.hp.type !== 'none' && c.way[i - 1].lp.type !== 'none') w.hp.freq = c.way[i - 1].lp.freq;
  }
  return c;
}

// ---------- Web pages ----------
function sampleRate(self) {
  return Number(self.config.get('enableresampling') ? self.config.get('resamplingset') : self.pushstateSamplerate) || 44100;
}

// curves of the values typed in the page, without saving or changing the sound
function preview(self, page) {
  const c = parsePage(load(self), page);
  const fs_ = sampleRate(self);
  return Object.assign({ samplerate: fs_, fir: c.firl !== 'None' || c.firr !== 'None' },
    response.curves(build(c, fs_), c.ways, fs_, response.FREQS));
}

function loadPresets(self) {
  let p = {};
  try { p = JSON.parse(self.config.get('crossover_presets') || '{}'); } catch (e) { self.logger.error('Crossover: ' + e); }
  return Object.assign(Object.create(null), p);
}

// save, load or delete a preset (ways, correction and FIR)
function preset(self, req) {
  const name = String(req.name || '').trim();
  if (!/^[\p{L}\p{N} _.-]{1,40}$/u.test(name) || name === '__proto__') throw new Error('Preset name: 1 to 40 letters, digits, spaces . _ -');
  const all = loadPresets(self);
  const write = () => {
    const json = JSON.stringify(all);
    if (self.config.has('crossover_presets')) self.config.set('crossover_presets', json);
    else self.config.addConfigValue('crossover_presets', 'string', json);
  };
  if (req.action === 'save') {
    const c = parsePage(load(self), req.settings);
    validate(c);
    all[name] = { ways: c.ways, way: c.way, peq: c.peq, firl: c.firl, firr: c.firr };
    write();
    return 'Preset "' + name + '" saved';
  }
  if (!all[name]) throw new Error('Preset not found');
  if (req.action === 'load') {
    apply(self, Object.assign(load(self), all[name]));
    return 'Preset "' + name + '" loaded and applied';
  }
  if (req.action !== 'delete') throw new Error('Unknown action');
  delete all[name];
  write();
  return 'Preset "' + name + '" deleted';
}

function parsePeq(list) {
  if (!Array.isArray(list) || list.length > 60) throw new Error('60 filters maximum');
  return list.map((p, k) => {
    const n = 'Row ' + (k + 1) + ', ';
    if (!Object.keys(TYPES).includes(p.type)) throw new Error(n + 'unknown type');
    return { type: p.type, freq: num(p.freq, 10, 22000, n + 'frequency'), gain: num(p.gain, -30, 12, n + 'gain'), q: num(p.q, 0.1, 20, n + 'Q') };
  });
}

let server = null;
function startServer(self) {
  if (server) return;
  server = http.createServer((req, res) => {
    const reply = (code, body, type) => {
      res.writeHead(code, { 'Content-Type': (type || 'application/json') + '; charset=utf-8' });
      res.end(type ? body : JSON.stringify(body));
    };
    if (!self.isTrustedRequest(req, PEQ_PORT)) return reply(403, { message: 'Cross-origin requests are not allowed' });
    const page = { '/': 'crossover.html', '/peq': 'peq.html' }[req.url];
    if (req.method === 'GET' && page) return reply(200, fs.readFileSync(path.join(__dirname, page)), 'text/html');
    if (!['/api/xo', '/api/peq', '/api/response', '/api/presets'].includes(req.url)) return reply(404, { message: 'Not found' });
    if (req.method === 'GET' && req.url === '/api/presets') return reply(200, Object.keys(loadPresets(self)).sort());
    const xo = req.url === '/api/xo';
    if (req.method === 'GET') {
      const c = load(self);
      if (!xo) return reply(200, c.peq);
      return reply(200, { ways: c.ways, way: c.way, orders: ORDERS, volumeEnabled: self.commandRouter.executeOnPlugin('audio_interface', 'alsa_controller', 'getConfigParam', 'mixer_type') !== 'None' });
    }
    // requiring JSON blocks submissions from another site
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(400, { message: 'Request refused' });
    let body = '';
    req.on('data', d => { body += d; if (body.length > 20000) req.destroy(); });
    req.on('end', () => {
      try {
        if (req.url === '/api/response') return reply(200, preview(self, JSON.parse(body)));
        if (req.url === '/api/presets') return reply(200, { message: preset(self, JSON.parse(body)) });
        const c = load(self);
        if (xo) parsePage(c, JSON.parse(body));
        else c.peq = parsePeq(JSON.parse(body));
        apply(self, c);
        reply(200, { message: xo ? 'Settings applied' : c.peq.length + ' filter(s) saved' });
      } catch (e) {
        reply(400, { message: e.message });
      }
    });
  });
  server.on('error', e => { self.logger.error('Crossover: ' + e); server = null; });
  server.listen(PEQ_PORT);
  server.unref(); // does not keep the process alive by itself
}

function stopServer() {
  if (server) server.close();
  server = null;
}

module.exports = { parsePeq, parsePage, startServer, stopServer, build, sections, outputChannels, configureUI, save, DEFAULTS };
