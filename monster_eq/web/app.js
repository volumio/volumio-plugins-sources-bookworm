'use strict';

const $ = (id) => document.getElementById(id);
const COLORS = ['#ff8228', '#ffa528', '#ffc828', '#e6dc3c', '#aad746', '#5ad28c', '#3cc8b4', '#50c8ff', '#50a0ff', '#6482ff', '#9678ff', '#c878ff', '#f064c8', '#f06496', '#f05a6e'];
const POLL_MS = 4000;
let state;
let sliders = [];
let pending; // the change waiting while another one is on its way
let busy = false;
let touched = 0; // when a slider last moved: until a moment later, news from Volumio waits

async function ask(path, data) {
  try {
    const answer = await fetch(path, data && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    $('offline').hidden = true;
    return answer.ok ? await answer.json() : undefined;
  } catch {
    $('offline').hidden = false;
    return undefined;
  }
}

// While a slider moves, one change travels at a time and only the newest one waits.
async function change(data) {
  pending = { ...pending, ...data };
  if (data.gains) delete pending.preset;
  if (data.preset) delete pending.gains;
  if (busy) return;
  busy = true;
  let news;
  while (pending) {
    const next = pending;
    pending = undefined;
    news = await ask('api/state', next);
  }
  busy = false;
  if (news) show(news);
}

const label = (hz) => (hz < 1000 ? String(hz) : `${hz / 1000}k`);
const decibel = (g) => (g > 0 ? '+' : g < 0 ? '−' : '') + Math.abs(g).toLocaleString(state.language, { maximumFractionDigits: 1 });

function build() {
  const s = state.strings;
  document.documentElement.lang = state.language || 'en';
  $('reset').textContent = s.RESET;
  $('delete').textContent = s.DELETE_PRESET;
  $('save').textContent = s.SAVE_AS;
  $('offline').textContent = s.OFFLINE;
  $('enabled').ariaLabel = s.PAGE;
  $('save-dialog').querySelector('label').textContent = s.PRESET_NAME;
  $('save-dialog').querySelector('.main').textContent = s.SAVE;
  $('delete-dialog').querySelector('.main').textContent = s.DELETE;
  for (const b of document.querySelectorAll('.cancel')) {
    b.textContent = s.CANCEL;
    b.addEventListener('click', () => b.closest('dialog').close());
  }
  sliders = state.frequencies.map((hz, i) => {
    const band = document.createElement('label');
    band.className = 'band';
    band.style.setProperty('--c', COLORS[i]);
    const value = document.createElement('output');
    const input = Object.assign(document.createElement('input'), { type: 'range', min: -state.maxGain, max: state.maxGain, step: 0.5 });
    input.ariaLabel = `${label(hz)} Hz`;
    const name = document.createElement('span');
    name.textContent = label(hz);
    band.append(value, input, name);
    $('bands').append(band);
    const move = (gain) => {
      touched = Date.now();
      state.gains[i] = gain;
      state.preset = '';
      draw();
      change({ gains: state.gains.slice() });
    };
    input.addEventListener('input', () => move(Number(input.value)));
    input.addEventListener('dblclick', () => move(0));
    return { input, value };
  });
}

function show(news) {
  const first = !state;
  state = news;
  if (first) build();
  document.querySelector('main').hidden = false;
  draw();
}

function draw() {
  const s = state.strings;
  $('enabled').checked = state.enabled;
  document.body.classList.toggle('off', !state.enabled);
  const all = [...state.presets, ...state.mine.map((name) => ({ id: `my:${name}`, label: `★ ${name}`, mine: true }))];
  const chosen = all.find((p) => p.id === state.preset);
  $('status').textContent = state.enabled ? `${s.STATUS_ON} · ${chosen ? chosen.label : s.PRESET_CUSTOM}` : s.STATUS_OFF;
  // Kept in place when nothing changed, so the keyboard focus stays where it is.
  const key = JSON.stringify(all);
  if ($('presets').dataset.key !== key) {
    $('presets').dataset.key = key;
    $('presets').replaceChildren(...all.map((p) => {
      const b = document.createElement('button');
      b.textContent = p.label;
      b.dataset.id = p.id;
      b.classList.toggle('mine', Boolean(p.mine));
      b.addEventListener('click', () => change({ preset: p.id }));
      return b;
    }));
  }
  for (const b of $('presets').children) b.ariaPressed = String(b.dataset.id === state.preset);
  $('delete').hidden = !state.preset.startsWith('my:');
  state.gains.forEach((gain, i) => {
    sliders[i].input.value = gain;
    sliders[i].value.textContent = decibel(gain);
  });
  $('headroom').textContent = state.enabled && state.preamp < 0 ? s.HEADROOM.replace('{db}', Math.abs(state.preamp).toLocaleString(state.language)) : '';
  curve();
}

// The same filters as eq.js, drawn from 20 Hz to 20 kHz.
function level(f) {
  const rate = 96000;
  const w = (2 * Math.PI * f) / rate;
  const power = (a, b, c) => (a + b * Math.cos(w) + c * Math.cos(2 * w)) ** 2 + (b * Math.sin(w) + c * Math.sin(2 * w)) ** 2;
  return state.gains.reduce((db, gain, i) => {
    const A = 10 ** (gain / 40);
    const w0 = (2 * Math.PI * state.frequencies[i]) / rate;
    const alpha = Math.sin(w0) / (2 * state.q);
    const mid = -2 * Math.cos(w0);
    return db + 10 * Math.log10(power(1 + alpha * A, mid, 1 - alpha * A) / power(1 + alpha / A, mid, 1 - alpha / A));
  }, 0);
}

function curve() {
  const canvas = $('curve');
  const { clientWidth: w, clientHeight: h } = canvas;
  const scale = devicePixelRatio || 1;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  const range = state.maxGain + 4;
  const y = (db) => h / 2 - (Math.max(-range, Math.min(range, db)) / range) * (h / 2 - 4);
  const x = (f) => (Math.log(f / 20) / Math.log(1000)) * w;
  c.strokeStyle = '#34304a';
  c.fillStyle = '#aaa0c8';
  c.font = '11px system-ui, sans-serif';
  for (const f of [100, 1000, 10000]) {
    c.beginPath(); c.moveTo(x(f), 0); c.lineTo(x(f), h); c.stroke();
    c.fillText(label(f), x(f) + 4, h - 6);
  }
  for (const db of [-12, 0, 12]) {
    c.beginPath(); c.moveTo(0, y(db)); c.lineTo(w, y(db)); c.stroke();
    c.fillText(db > 0 ? `+${db}` : String(db).replace('-', '−'), 4, y(db) - 3);
  }
  c.beginPath();
  for (let px = 0; px <= w; px += 2) c.lineTo(px, y(level(20 * 1000 ** (px / w))));
  c.strokeStyle = '#ff963c';
  c.lineWidth = 2.5;
  c.stroke();
  c.lineTo(w, y(0)); c.lineTo(0, y(0));
  c.fillStyle = '#ff82282e';
  c.fill();
}

$('enabled').addEventListener('change', () => change({ enabled: $('enabled').checked }));
$('reset').addEventListener('click', () => change({ preset: 'flat' }));
$('save').addEventListener('click', () => {
  $('name').value = state.preset.startsWith('my:') ? state.preset.slice(3) : '';
  $('save-dialog').showModal();
});
$('save-dialog').querySelector('form').addEventListener('submit', async () => {
  const news = await ask('api/presets/save', { name: $('name').value });
  if (news) show(news);
});
$('delete').addEventListener('click', () => {
  $('delete-dialog').querySelector('p').textContent = `${state.strings.DELETE_QUESTION} “${state.preset.slice(3)}”`;
  $('delete-dialog').showModal();
});
$('delete-dialog').querySelector('form').addEventListener('submit', async () => {
  const news = await ask('api/presets/delete', { name: state.preset.slice(3) });
  if (news) show(news);
});
addEventListener('resize', () => state && curve());

// Another phone, or Volumio's settings page, may have changed something.
async function refresh() {
  if (document.hidden || busy || Date.now() - touched < 1500) return;
  const news = await ask('api/state');
  if (news && !busy && Date.now() - touched >= 1500) show(news);
}
refresh();
setInterval(refresh, POLL_MS);
document.addEventListener('visibilitychange', refresh);
