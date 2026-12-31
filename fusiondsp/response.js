'use strict';
// Frequency response of the crossover filters (same formulas as CamillaDSP)

// normalised [b0, b1, b2, a1, a2] coefficients
function biquad(p, fs) {
  const w = 2 * Math.PI * p.freq / fs, cs = Math.cos(w), sn = Math.sin(w);
  const t = Math.tan(w / 2);
  if (p.type === 'LowpassFO') return [t / (1 + t), t / (1 + t), 0, (t - 1) / (t + 1), 0];
  if (p.type === 'HighpassFO') return [1 / (1 + t), -1 / (1 + t), 0, (t - 1) / (t + 1), 0];
  if (p.type === 'AllpassFO') { const a = (t - 1) / (t + 1); return [a, 1, 0, a, 0]; }
  const al = sn / (2 * p.q), A = Math.pow(10, (p.gain || 0) / 40), sq = 2 * Math.sqrt(A) * al;
  let b, a;
  switch (p.type) {
    case 'Lowpass': b = [(1 - cs) / 2, 1 - cs, (1 - cs) / 2]; a = [1 + al, -2 * cs, 1 - al]; break;
    case 'Highpass': b = [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2]; a = [1 + al, -2 * cs, 1 - al]; break;
    case 'Allpass': b = [1 - al, -2 * cs, 1 + al]; a = [1 + al, -2 * cs, 1 - al]; break;
    case 'Peaking': b = [1 + al * A, -2 * cs, 1 - al * A]; a = [1 + al / A, -2 * cs, 1 - al / A]; break;
    case 'Lowshelf':
      b = [A * (A + 1 - (A - 1) * cs + sq), 2 * A * (A - 1 - (A + 1) * cs), A * (A + 1 - (A - 1) * cs - sq)];
      a = [A + 1 + (A - 1) * cs + sq, -2 * (A - 1 + (A + 1) * cs), A + 1 + (A - 1) * cs - sq]; break;
    case 'Highshelf':
      b = [A * (A + 1 + (A - 1) * cs + sq), -2 * A * (A - 1 + (A + 1) * cs), A * (A + 1 + (A - 1) * cs - sq)];
      a = [A + 1 - (A - 1) * cs + sq, 2 * (A - 1 - (A + 1) * cs), A + 1 - (A - 1) * cs - sq]; break;
    default: throw new Error('Unknown filter: ' + p.type);
  }
  return [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]];
}

const butterQ = n => {
  const q = [];
  for (let k = 0; k < Math.floor(n / 2); k++) q.push(1 / (2 * Math.sin(Math.PI / n * (k + 0.5))));
  if (n % 2) q.push(null); // first order section
  return q;
};

function combo(p) {
  const [, family, kind] = /^(Butterworth|LinkwitzRiley)(Lowpass|Highpass)$/.exec(p.type);
  const qs = family === 'Butterworth' ? butterQ(p.order) : butterQ(p.order / 2).concat(butterQ(p.order / 2));
  return qs.map(q => (q === null ? { type: kind + 'FO', freq: p.freq } : { type: kind, freq: p.freq, q }));
}

// complex [re, im] value of a filter at w (radians per sample)
function filterAt(f, w, fs) {
  const mul = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
  if (f.type === 'Gain') {
    const g = (f.parameters.inverted ? -1 : 1) * Math.pow(10, f.parameters.gain / 20);
    return [g, 0];
  }
  if (f.type === 'Delay') {
    const d = Math.round(f.parameters.delay * fs / 1000);
    return [Math.cos(w * d), -Math.sin(w * d)];
  }
  const list = f.type === 'BiquadCombo' ? combo(f.parameters) : [f.parameters];
  return list.reduce((h, p) => {
    const [b0, b1, b2, a1, a2] = biquad(p, fs);
    const c1 = Math.cos(w), s1 = -Math.sin(w), c2 = Math.cos(2 * w), s2 = -Math.sin(2 * w);
    const n = [b0 + b1 * c1 + b2 * c2, b1 * s1 + b2 * s2];
    const d = [1 + a1 * c1 + a2 * c2, a1 * s1 + a2 * s2];
    const m = d[0] * d[0] + d[1] * d[1];
    return mul(h, [(n[0] * d[0] + n[1] * d[1]) / m, (n[1] * d[0] - n[0] * d[1]) / m]);
  }, [1, 0]);
}

const db = h => Math.max(-120, 20 * Math.log10(Math.hypot(h[0], h[1]) + 1e-12));

// parts: result of crossover.build; left channel, FIR excluded
function curves(parts, ways, fs, freqs) {
  const mul = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
  const chain = (channel, w, after) => {
    const at = parts.pipeline.findIndex(s => s.type === 'Mixer');
    const steps = after ? parts.pipeline.slice(at + 1) : parts.pipeline.slice(0, at);
    return steps.filter(s => s.channels[0] === channel)
      .reduce((h, s) => s.names.filter(n => !/^fir_/.test(n)).reduce((x, n) => mul(x, filterAt(parts.filters[n], w, fs)), h), [1, 0]);
  };
  const res = { freqs: [], peq: [], sum: [], ways: Array.from({ length: ways }, () => []) };
  freqs.filter(f => f < fs / 2).forEach(f => {
    const w = 2 * Math.PI * f / fs;
    const sum = [0, 0];
    for (let i = 0; i < ways; i++) {
      const source = parts.mixers.crossover.mapping.find(m => m.dest === 2 * i).sources[0];
      const gain = filterAt({ type: 'Gain', parameters: source }, w, fs);
      const h = mul(gain, chain(2 * i, w, true));
      sum[0] += h[0];
      sum[1] += h[1];
      res.ways[i].push(db(h));
    }
    res.freqs.push(f);
    res.peq.push(db(chain(0, w, false)));
    res.sum.push(db(sum));
  });
  return res;
}

const FREQS = Array.from({ length: 600 }, (_, i) => 10 * Math.pow(2000, i / 599));

module.exports = { curves, FREQS };
