const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { execFileSync } = require('child_process');
const xo = require('../crossover');
const FusionDsp = require('../index');

// Needs the camilladsp binary: CAMILLADSP=/path npm test
const bin = process.env.CAMILLADSP;
const rate = 48000, N = 32768;
const base = () => Object.assign(JSON.parse(JSON.stringify(xo.DEFAULTS)), { autopreamp: false });

// configuration produced by the plugin itself, with files instead of the stream and the DAC
function generate(c, settings) {
  const values = Object.assign({ crossover: JSON.stringify(c), mergedeq: '' }, settings);
  const self = Object.create(FusionDsp.prototype);
  self.config = { get: k => values[k] };
  self.logger = { info() {}, debug() {}, error() {} };
  return self.getCamillaFiltersConfig('crossover', 1024, rate);
}

function run(c) {
  const cfg = generate(c, { testclipping: true, enableresampling: false })
    .replace('/dev/null', '/tmp/xo.out')
    .replace('/tmp/fusiondspfifo', '/tmp/xo.in')
    .replace('enable_rate_adjust: true', 'enable_rate_adjust: false')
    .replace(/ +extra_samples: \d+\n/, '');
  const input = Buffer.alloc(N * 8);
  input.writeInt32LE(1 << 30, 0);
  fs.writeFileSync('/tmp/xo.in', input);
  fs.writeFileSync('/tmp/xo.yml', cfg);
  execFileSync(bin, ['/tmp/xo.yml'], { stdio: 'pipe' });
  const out = fs.readFileSync('/tmp/xo.out');
  const frames = Math.floor(out.length / (4 * 8));
  return (ways, f) => {
    let re = 0, im = 0;
    for (let t = 0; t < frames; t++) {
      let x = 0;
      ways.forEach(w => { x += out.readInt32LE((t * 8 + 2 * w) * 4) / (1 << 30); });
      re += x * Math.cos(2 * Math.PI * f * t / rate);
      im += x * Math.sin(2 * Math.PI * f * t / rate);
    }
    return 20 * Math.log10(Math.hypot(re, im));
  };
}
test('linked LinkwitzRiley cuts sum flat', { skip: !bin }, () => {
  for (const ways of [2, 3, 4]) for (const order of [2, 4, 8]) {
    const c = base();
    const f = [100, 1000, 9000];
    c.ways = ways;
    c.way.forEach((w, i) => {
      w.hp = { type: i ? 'LinkwitzRiley' : 'none', order, freq: f[i - 1] || 20 };
      w.lp = { type: i < ways - 1 ? 'LinkwitzRiley' : 'none', order, freq: f[i] || 20000 };
      w.invert = order === 2 && i % 2 === 1;
    });
    const mag = run(c);
    for (const hz of [30, 100, 300, 1000, 3000, 9000, 15000]) {
      const db = mag([...Array(ways).keys()], hz);
      // 12 dB/oct: wider overlap between cuts
      assert.ok(Math.abs(db) < (order === 2 && ways > 2 ? 2 : 0.15), `${ways} ways, order ${order} ${hz} Hz : ${db.toFixed(2)} dB`);
    }
  }
});

test('-3 dB at the cut-off for Bessel and Butterworth', { skip: !bin }, () => {
  for (const type of ['Bessel', 'Butterworth']) for (const order of [2, 3, 5, 8]) {
    const c = base();
    c.way[0].lp = { type, order, freq: 500 };
    c.way[1].hp = { type, order, freq: 500 };
    const mag = run(c);
    for (const w of [0, 1]) assert.ok(Math.abs(mag([w], 500) + 3.01) < 0.1, `${type} ${order} : ${mag([w], 500)}`);
    assert.ok(Math.abs(mag([0], 50)) < 0.1);
  }
});

test('devices section written by FusionDSP, output to postDsp', () => {
  const yml = generate(base(), { testclipping: false, enableresampling: false });
  assert.match(yml, /playback:\n +type: Alsa\n +channels: 8\n +device: "postDsp"\n +format: S32_LE/);
});

test('graph matches the response measured in CamillaDSP', { skip: !bin }, () => {
  const response = require('../response');
  const cases = [['LinkwitzRiley', 2], ['LinkwitzRiley', 8], ['Butterworth', 3], ['Butterworth', 8], ['Bessel', 5]];
  for (const [type, order] of cases) {
    const c = base();
    c.ways = 4;
    const f = [150, 900, 5000];
    c.way.forEach((w, i) => {
      w.hp = { type: i ? type : 'none', order, freq: f[i - 1] || 20 };
      w.lp = { type: i < 3 ? type : 'none', order, freq: f[i] || 20000 };
      Object.assign(w, { gain: -i * 2, delay: i * 0.3, invert: i === 2 });
    });
    c.peq = xo.parsePeq([{ type: 'PK', freq: 700, gain: -5, q: 3 }, { type: 'LS', freq: 90, gain: 4, q: 0.7 }, { type: 'HS', freq: 7000, gain: -3, q: 0.9 }]);
    const mag = run(c);
    const freqs = [40, 150, 500, 900, 2000, 5000, 12000];
    const r = response.curves(xo.build(c, rate), 4, rate, freqs);
    freqs.forEach((hz, k) => {
      const check = (got, ways, what) => {
        const want = mag(ways, hz);
        if (want > -60) assert.ok(Math.abs(got + r.peq[k] - want) < 0.1, `${type} ${order} ${what} ${hz} Hz : ${got + r.peq[k]} / ${want}`);
      };
      for (let w = 0; w < 4; w++) check(r.ways[w][k], [w], 'way ' + (w + 1));
      check(r.sum[k], [0, 1, 2, 3], 'sum');
    });
  }
});

test('auto preamp on by default, no output above -2 dB', () => {
  assert.strictEqual(xo.DEFAULTS.autopreamp, true);
  const c = base();
  c.autopreamp = true;
  assert.strictEqual(xo.build(c, rate).filters.preamp.parameters.gain, -2);
  c.peq = xo.parsePeq([{ type: 'PK', freq: 9333, gain: 6, q: 20 }]);
  const p = xo.build(c, rate);
  assert.ok(p.filters.preamp.parameters.gain < -7.5);
  assert.deepStrictEqual(p.pipeline.slice(0, 2).map(s => s.names[0]), ['preamp', 'preamp']);
  c.peq = [];
  c.way.forEach(w => { w.gain = -10; });
  assert.strictEqual(xo.build(c, rate).filters.preamp, undefined);
});

test('preamp applied in CamillaDSP', { skip: !bin }, () => {
  const c = base();
  c.autopreamp = true;
  c.peq = xo.parsePeq([{ type: 'PK', freq: 100, gain: 6, q: 2 }]);
  const mag = run(c);
  assert.ok(Math.abs(mag([0], 100) + 2) < 0.2, String(mag([0], 100)));
});
