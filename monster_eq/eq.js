'use strict';

// The numbers of the equalizer: bands, ready-made presets, and the curve they give.

const FREQUENCIES = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
const Q = 2.145; // two thirds of an octave, the distance between two bands
const MAX_GAIN = 12;
const MAX_PRESETS = 50;

const PRESETS = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [6, 5.5, 5, 4, 3, 1.5, 0.5, 0, 0, 0, 0, 0, 0, 0, 0],
  voice: [-3, -2.5, -2, -1, 0, 0.5, 1.5, 2.5, 3, 3, 2.5, 1.5, 0.5, 0, -0.5],
  classical: [2, 2, 1.5, 1, 0, 0, 0, 0, 0, 0, 0.5, 1, 1.5, 2, 2.5],
  jazz: [2.5, 2.5, 2, 1.5, 0.5, -0.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2, 2],
  night: [-4, -3, -2, -1, 0, 0, 0.5, 1, 1, 1, 0.5, 0, -1, -2, -3],
};

/** The 15 gains, in steps of 0.1 dB and inside the limits, or undefined when they are not 15 numbers. */
function cleanGains(gains) {
  if (!Array.isArray(gains) || gains.length !== FREQUENCIES.length || !gains.every(Number.isFinite)) return undefined;
  return gains.map((g) => Math.round(Math.min(MAX_GAIN, Math.max(-MAX_GAIN, g)) * 10) / 10 || 0);
}

function cleanName(name) {
  if (typeof name !== 'string') return undefined;
  const clean = name.replace(/\p{C}/gu, '').trim().slice(0, 30).trim();
  return clean && clean !== '__proto__' ? clean : undefined;
}

/** The level in dB, at frequency f, of all the bands together: the same filters as src/monster_eq.c. */
function response(gains, f, rate) {
  let db = 0;
  const w = (2 * Math.PI * f) / rate;
  const power = (b0, b1, b2) => (b0 + b1 * Math.cos(w) + b2 * Math.cos(2 * w)) ** 2 + (b1 * Math.sin(w) + b2 * Math.sin(2 * w)) ** 2;
  gains.forEach((gain, i) => {
    if (gain === 0) return;
    const A = 10 ** (gain / 40);
    const w0 = (2 * Math.PI * Math.min(FREQUENCIES[i], (rate / 2) * 0.98)) / rate;
    const alpha = Math.sin(w0) / (2 * Q);
    const mid = -2 * Math.cos(w0);
    db += 10 * Math.log10(power(1 + alpha * A, mid, 1 - alpha * A) / power(1 + alpha / A, mid, 1 - alpha / A));
  });
  return db;
}

/** How much to turn everything down, in dB (0 or less), so that the highest point of the curve does not distort. */
function preamp(gains) {
  if (gains.every((g) => g <= 0)) return 0;
  let top = 0;
  for (const rate of [44100, 192000]) {
    for (let f = 15; f < 22000; f *= 1.03) top = Math.max(top, response(gains, f, rate));
  }
  return -Math.ceil(top * 10) / 10 || 0;
}

/** The file the filter reads: whole numbers only. Its format is described in src/monster_eq.c. */
function stateText(enabled, gains) {
  const bands = gains.map((g, i) => `${FREQUENCIES[i]} ${Math.round(g * 100)} ${Math.round(Q * 1000)}\n`);
  return `MEQ1 ${enabled ? 1 : 0} ${Math.round(preamp(gains) * 100)} ${gains.length}\n${bands.join('')}`;
}

module.exports = { FREQUENCIES, Q, MAX_GAIN, MAX_PRESETS, PRESETS, cleanGains, cleanName, response, preamp, stateText };
