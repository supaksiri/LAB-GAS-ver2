/* ============================================================
   SMART GAS LAB — script.js
   ห้องปฏิบัติการเสมือนกฎของแก๊ส 4 กฎ
   พัฒนาโดย นายธนพงศ์ ชาชิโย คุณครูโรงเรียนทรายทองวิทยา
   ============================================================ */
'use strict';

/* ============================================================
   MODULE 0 — CONSTANTS & UTILITIES
   ============================================================ */
const STORAGE_KEY = 'smartGasLab.v1';
const DATA_VERSION = 1;
const MAX_POINTS = 5;

const MOLES_REF = { min: 0.002, max: 0.026 };
const VOL_REF = { min: 80, max: 640 };
const PRESSURE_REF = { min: 0.4, max: 2.6 };

const $ = (id) => document.getElementById(id);

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function normalize(v, lo, hi) {
  if (hi === lo) return 0;
  return clamp((v - lo) / (hi - lo), 0, 1);
}

function isFiniteNumber(v) { return typeof v === 'number' && isFinite(v); }

/* Seeded random — mulberry32 */
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function newSeed() { return Math.floor(Math.random() * 2147483647) + 1; }

/* ============================================================
   MODULE 1 — APP STATE & STORAGE
   ============================================================ */
function defaultState() {
  return {
    version: DATA_VERSION,
    studentProfile: null,
    experiments: {
      BOYLE: { points: [], completed: false, answer: null },
      CHARLES: { points: [], completed: false, answer: null },
      GAY_LUSSAC: { points: [], completed: false, answer: null },
      AVOGADRO: { points: [], completed: false, answer: null }
    },
    settings: { animationEnabled: true, soundEnabled: false }
  };
}

let appState = defaultState();

const Storage = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return Storage.migrate(parsed);
    } catch (err) {
      console.warn('ข้อมูลใน localStorage เสียหาย ใช้ค่าเริ่มต้นแทน', err);
      return defaultState();
    }
  },
  migrate(data) {
    const base = defaultState();
    if (!data || typeof data !== 'object') return base;
    if (data.version !== DATA_VERSION) {
      // Migration แบบง่าย: เก็บโปรไฟล์ไว้ รีเซ็ตส่วนที่ไม่เข้ากัน
      base.studentProfile = data.studentProfile || null;
      return base;
    }
    base.studentProfile = data.studentProfile || null;
    if (data.settings && typeof data.settings === 'object') {
      base.settings.animationEnabled = data.settings.animationEnabled !== false;
      base.settings.soundEnabled = !!data.settings.soundEnabled;
    }
    if (data.experiments && typeof data.experiments === 'object') {
      Object.keys(base.experiments).forEach((k) => {
        const src = data.experiments[k];
        if (src && Array.isArray(src.points)) {
          base.experiments[k].points = src.points.slice(0, MAX_POINTS);
          base.experiments[k].completed = !!src.completed;
          base.experiments[k].answer = (typeof src.answer === 'number') ? src.answer : null;
        }
      });
    }
    return base;
  },
  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (err) {
      console.warn('บันทึกข้อมูลไม่สำเร็จ', err);
    }
  },
  clearAll() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (err) { /* ignore */ }
    appState = defaultState();
  }
};

/* ============================================================
   MODULE 2 — LAW CONFIGURATION
   ============================================================ */
const QUIZ_OPTIONS = [
  'เมื่อจำนวนโมลและอุณหภูมิคงที่ ความดันแปรผกผันกับปริมาตร',
  'เมื่อจำนวนโมลและความดันคงที่ ปริมาตรแปรผันตรงกับอุณหภูมิในหน่วยเคลวิน',
  'เมื่อปริมาตรและจำนวนโมลคงที่ ความดันแปรผันตรงกับอุณหภูมิในหน่วยเคลวิน',
  'เมื่ออุณหภูมิและความดันคงที่ ปริมาตรแปรผันตรงกับจำนวนโมล'
];

/* คอลัมน์ตาราง / แกนกราฟ ใช้สถานะเต็มของจุด (state) ในการคำนวณ */
const COLS = {
  V: { key: 'V', label: 'V', unit: 'mL', dec: 1, calc: (s) => s.volumeMl },
  P: { key: 'P', label: 'P', unit: 'atm', dec: 3, calc: (s) => s.pressureAtm },
  T: { key: 'T', label: 'T', unit: 'K', dec: 0, calc: (s) => s.temperatureK },
  n: { key: 'n', label: 'n', unit: 'mol', dec: 4, calc: (s) => s.molesMol },
  PV: { key: 'PV', label: 'PV', unit: '', dec: 1, calc: (s) => s.pressureAtm * s.volumeMl },
  invV: { key: 'invV', label: '1/V', unit: '1/mL', dec: 4, calc: (s) => s.volumeMl ? 1 / s.volumeMl : NaN },
  invP: { key: 'invP', label: '1/P', unit: '1/atm', dec: 3, calc: (s) => s.pressureAtm ? 1 / s.pressureAtm : NaN },
  invT: { key: 'invT', label: '1/T', unit: '1/K', dec: 5, calc: (s) => s.temperatureK ? 1 / s.temperatureK : NaN },
  invn: { key: 'invn', label: '1/n', unit: '1/mol', dec: 1, calc: (s) => s.molesMol ? 1 / s.molesMol : NaN },
  VoverT: { key: 'VoverT', label: 'V/T', unit: 'mL/K', dec: 3, calc: (s) => s.temperatureK ? s.volumeMl / s.temperatureK : NaN },
  ToverV: { key: 'ToverV', label: 'T/V', unit: 'K/mL', dec: 3, calc: (s) => s.volumeMl ? s.temperatureK / s.volumeMl : NaN },
  PoverT: { key: 'PoverT', label: 'P/T', unit: 'atm/K', dec: 5, calc: (s) => s.temperatureK ? s.pressureAtm / s.temperatureK : NaN },
  ToverP: { key: 'ToverP', label: 'T/P', unit: 'K/atm', dec: 1, calc: (s) => s.pressureAtm ? s.temperatureK / s.pressureAtm : NaN },
  VoverN: { key: 'VoverN', label: 'V/n', unit: 'mL/mol', dec: 0, calc: (s) => s.molesMol ? s.volumeMl / s.molesMol : NaN },
  NoverV: { key: 'NoverV', label: 'n/V', unit: 'mol/mL', dec: 5, calc: (s) => s.volumeMl ? s.molesMol / s.volumeMl : NaN }
};

const LAWS = {
  BOYLE: {
    key: 'BOYLE', nameTh: 'กฎของบอยล์', nameEn: "Boyle's Law",
    objective: 'ศึกษาความสัมพันธ์ระหว่างความดันกับปริมาตรของแก๊ส เมื่อจำนวนโมลและอุณหภูมิคงที่',
    independent: 'ปริมาตร (V)', dependent: 'ความดัน (P)', controlled: 'อุณหภูมิ (T), จำนวนโมล (n)',
    dependentKey: 'pressureAtm',
    controls: [
      { key: 'volumeMl', label: 'ปริมาตร (V)', unit: 'mL', min: 20, max: 100, step: 1, def: 80, role: 'independent' },
      { key: 'temperatureK', label: 'อุณหภูมิ (T)', unit: 'K', min: 250, max: 400, step: 1, def: 300, role: 'controlled' },
      { key: 'molesMol', label: 'จำนวนโมล (n)', unit: 'mol', min: 0.002, max: 0.010, step: 0.001, def: 0.004, role: 'controlled' }
    ],
    independentKey: 'volumeMl',
    columns: ['V', 'P', 'PV', 'invV', 'invP'],
    axisDefault: { x: 'V', y: 'P' },
    quizCorrect: 0
  },
  CHARLES: {
    key: 'CHARLES', nameTh: 'กฎของชาร์ล', nameEn: "Charles's Law",
    objective: 'ศึกษาความสัมพันธ์ระหว่างปริมาตรกับอุณหภูมิของแก๊ส เมื่อจำนวนโมลและความดันคงที่',
    independent: 'อุณหภูมิ (T)', dependent: 'ปริมาตร (V)', controlled: 'ความดัน (P), จำนวนโมล (n)',
    dependentKey: 'volumeMl',
    controls: [
      { key: 'temperatureK', label: 'อุณหภูมิ (T)', unit: 'K', min: 250, max: 400, step: 1, def: 300, role: 'independent' },
      { key: 'pressureAtm', label: 'ความดัน (P)', unit: 'atm', min: 0.8, max: 1.2, step: 0.05, def: 1.0, role: 'controlled' },
      { key: 'molesMol', label: 'จำนวนโมล (n)', unit: 'mol', min: 0.008, max: 0.016, step: 0.001, def: 0.012, role: 'controlled' }
    ],
    independentKey: 'temperatureK',
    columns: ['T', 'V', 'VoverT', 'ToverV', 'invT', 'invV'],
    axisDefault: { x: 'T', y: 'V' },
    quizCorrect: 1
  },
  GAY_LUSSAC: {
    key: 'GAY_LUSSAC', nameTh: 'กฎของเกย์-ลูสแซก', nameEn: "Gay-Lussac's Law",
    objective: 'ศึกษาความสัมพันธ์ระหว่างความดันกับอุณหภูมิของแก๊ส เมื่อปริมาตรและจำนวนโมลคงที่',
    independent: 'อุณหภูมิ (T)', dependent: 'ความดัน (P)', controlled: 'ปริมาตร (V), จำนวนโมล (n)',
    dependentKey: 'pressureAtm',
    controls: [
      { key: 'temperatureK', label: 'อุณหภูมิ (T)', unit: 'K', min: 250, max: 400, step: 1, def: 300, role: 'independent' },
      { key: 'volumeMl', label: 'ปริมาตร (V)', unit: 'mL', min: 100, max: 500, step: 10, def: 250, role: 'controlled' },
      { key: 'molesMol', label: 'จำนวนโมล (n)', unit: 'mol', min: 0.006, max: 0.014, step: 0.001, def: 0.010, role: 'controlled' }
    ],
    independentKey: 'temperatureK',
    columns: ['T', 'P', 'PoverT', 'ToverP', 'invT', 'invP'],
    axisDefault: { x: 'T', y: 'P' },
    quizCorrect: 2
  },
  AVOGADRO: {
    key: 'AVOGADRO', nameTh: 'กฎของอาโวกาโดร', nameEn: "Avogadro's Law",
    objective: 'ศึกษาความสัมพันธ์ระหว่างปริมาตรของแก๊สกับจำนวนโมล เมื่ออุณหภูมิและความดันคงที่',
    independent: 'จำนวนโมล (n)', dependent: 'ปริมาตร (V)', controlled: 'อุณหภูมิ (T), ความดัน (P)',
    dependentKey: 'volumeMl',
    controls: [
      { key: 'molesMol', label: 'จำนวนโมล NaHCO₃ (n)', unit: 'mol', min: 0.005, max: 0.025, step: 0.001, def: 0.010, role: 'independent' },
      { key: 'temperatureK', label: 'อุณหภูมิ (T)', unit: 'K', min: 288, max: 318, step: 1, def: 298, role: 'controlled' },
      { key: 'pressureAtm', label: 'ความดัน (P)', unit: 'atm', min: 0.9, max: 1.1, step: 0.05, def: 1.0, role: 'controlled' }
    ],
    independentKey: 'molesMol',
    columns: ['n', 'V', 'VoverN', 'NoverV', 'invn', 'invV'],
    axisDefault: { x: 'n', y: 'V' },
    quizCorrect: 3
  }
};

const LAW_KEYS = ['BOYLE', 'CHARLES', 'GAY_LUSSAC', 'AVOGADRO'];
const LAW_DOM = { BOYLE: 'boyle', CHARLES: 'charles', GAY_LUSSAC: 'gaylussac', AVOGADRO: 'avogadro' };

/* ============================================================
   MODULE 3 — SCIENTIFIC CALCULATION ENGINE
   ============================================================ */
const ScientificEngine = {
  gasConstant: 0.082057,

  pressure({ moles, temperature, volumeMl }) {
    const vL = volumeMl / 1000;
    if (vL <= 0) return NaN;
    return (moles * this.gasConstant * temperature) / vL;
  },

  volume({ moles, temperature, pressure }) {
    if (pressure <= 0) return NaN;
    const vL = (moles * this.gasConstant * temperature) / pressure;
    return vL * 1000;
  },

  moles({ pressure, volumeMl, temperature }) {
    if (temperature <= 0) return NaN;
    const vL = volumeMl / 1000;
    return (pressure * vL) / (this.gasConstant * temperature);
  },

  /* controls = { volumeMl, temperatureK, pressureAtm, molesMol } (ค่าที่มาจาก slider) */
  calculateState(lawType, controls) {
    const state = {
      lawType: lawType,
      temperatureK: controls.temperatureK,
      pressureAtm: controls.pressureAtm,
      volumeMl: controls.volumeMl,
      molesMol: controls.molesMol
    };
    if (lawType === 'BOYLE' || lawType === 'GAY_LUSSAC') {
      state.pressureAtm = this.pressure({
        moles: state.molesMol, temperature: state.temperatureK, volumeMl: state.volumeMl
      });
    } else if (lawType === 'CHARLES' || lawType === 'AVOGADRO') {
      state.volumeMl = this.volume({
        moles: state.molesMol, temperature: state.temperatureK, pressure: state.pressureAtm
      });
    }
    return state;
  },

  validateState(state) {
    if (!state) return { valid: false, message: 'ไม่มีข้อมูลสถานะ' };
    if (!isFiniteNumber(state.temperatureK) || state.temperatureK < 1) {
      return { valid: false, message: 'อุณหภูมิต้องไม่ต่ำกว่า 1 K' };
    }
    if (!isFiniteNumber(state.volumeMl) || state.volumeMl <= 0) {
      return { valid: false, message: 'ปริมาตรต้องมากกว่า 0' };
    }
    if (!isFiniteNumber(state.molesMol) || state.molesMol <= 0) {
      return { valid: false, message: 'จำนวนโมลต้องมากกว่า 0' };
    }
    if (!isFiniteNumber(state.pressureAtm) || state.pressureAtm <= 0) {
      return { valid: false, message: 'ความดันต้องมากกว่า 0' };
    }
    return { valid: true, message: '' };
  },

  formatValue(value, decimals) {
    if (!isFiniteNumber(value)) return '–';
    return value.toFixed(decimals);
  }
};

/* ============================================================
   MODULE 4 — DERIVED VISUAL STATE
   ============================================================ */
function deriveEquipmentState(state) {
  return {
    syringePlungerRatio: normalize(state.volumeMl, 20, 100),
    balloonScale: 0.42 + 0.58 * normalize(state.volumeMl, VOL_REF.min, VOL_REF.max),
    waterTemperatureRatio: normalize(state.temperatureK, 250, 400),
    gaugeRatio: normalize(state.pressureAtm, PRESSURE_REF.min, PRESSURE_REF.max),
    reactionIntensity: normalize(state.molesMol, MOLES_REF.min, MOLES_REF.max)
  };
}

function deriveParticleState(state, seed) {
  const count = clamp(Math.round(12 + 48 * normalize(state.molesMol, MOLES_REF.min, MOLES_REF.max)), 12, 60);
  const speedFactor = Math.sqrt(state.temperatureK / 300);
  const collisionFactor = normalize(state.pressureAtm, PRESSURE_REF.min, PRESSURE_REF.max);
  return {
    displayCount: count,
    speedFactor: speedFactor,
    collisionFactor: collisionFactor,
    seed: seed || newSeed()
  };
}

function deriveParticleBounds(state, w, h) {
  const pad = 14;
  const iw = w - pad * 2;
  const ih = h - pad * 2;
  if (state.lawType === 'BOYLE') {
    const wf = 0.28 + 0.72 * normalize(state.volumeMl, 20, 100);
    const bw = iw * wf;
    return { x: pad, y: pad, w: bw, h: ih };
  }
  if (state.lawType === 'GAY_LUSSAC') {
    const s = 0.72;
    return { x: pad + (iw * (1 - s)) / 2, y: pad + (ih * (1 - s)) / 2, w: iw * s, h: ih * s };
  }
  // CHARLES / AVOGADRO — บอลลูนขยายตามปริมาตร
  const s = 0.42 + 0.58 * normalize(state.volumeMl, VOL_REF.min, VOL_REF.max);
  return { x: pad + (iw * (1 - s)) / 2, y: pad + (ih * (1 - s)) / 2, w: iw * s, h: ih * s };
}

/* ============================================================
   MODULE 5 — PARTICLE ENGINE
   ============================================================ */
class ParticleEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.bounds = { x: 10, y: 10, w: canvas.width - 20, h: canvas.height - 20 };
    this.speedFactor = 1;
    this.collisionFactor = 0.3;
    this.seed = newSeed();
    this.count = 24;
    this.running = false;
    this.rafId = null;
    this.flashes = [];
    this.enabled = true;
    this.baseSpeed = 0.9;
  }

  resize() {
    const cw = this.canvas.clientWidth || this.canvas.width;
    const ch = this.canvas.clientHeight || this.canvas.height;
    if (cw > 0 && ch > 0) {
      this.canvas.width = Math.round(cw);
      this.canvas.height = Math.round(ch);
    }
  }

  setBounds(bounds) {
    this.bounds = bounds;
    for (const p of this.particles) {
      p.x = clamp(p.x, bounds.x + p.r, bounds.x + bounds.w - p.r);
      p.y = clamp(p.y, bounds.y + p.r, bounds.y + bounds.h - p.r);
    }
  }

  buildParticles() {
    const rng = makeRng(this.seed);
    const arr = [];
    const b = this.bounds;
    for (let i = 0; i < this.count; i++) {
      const angle = rng() * Math.PI * 2;
      arr.push({
        x: b.x + p_r() + rng() * Math.max(1, b.w - 2 * p_r()),
        y: b.y + p_r() + rng() * Math.max(1, b.h - 2 * p_r()),
        vx: Math.cos(angle),
        vy: Math.sin(angle),
        r: 5
      });
    }
    this.particles = arr;
    function p_r() { return 5; }
  }

  setState(ps) {
    const needRebuild = (ps.seed && ps.seed !== this.seed) || (ps.displayCount !== this.count);
    if (ps.seed) this.seed = ps.seed;
    if (typeof ps.displayCount === 'number') this.count = ps.displayCount;
    this.speedFactor = ps.speedFactor;
    this.collisionFactor = ps.collisionFactor;
    if (needRebuild || this.particles.length === 0) {
      this.buildParticles();
    }
  }

  captureState() {
    return { seed: this.seed, displayCount: this.count, speedFactor: this.speedFactor, collisionFactor: this.collisionFactor };
  }

  restoreState(ps) {
    this.seed = ps.seed;
    this.count = ps.displayCount;
    this.speedFactor = ps.speedFactor;
    this.collisionFactor = ps.collisionFactor;
    this.buildParticles();
  }

  step() {
    const b = this.bounds;
    const speed = this.baseSpeed * this.speedFactor;
    for (const p of this.particles) {
      p.x += p.vx * speed;
      p.y += p.vy * speed;
      let hit = false;
      if (p.x - p.r < b.x) { p.x = b.x + p.r; p.vx = Math.abs(p.vx); hit = true; }
      if (p.x + p.r > b.x + b.w) { p.x = b.x + b.w - p.r; p.vx = -Math.abs(p.vx); hit = true; }
      if (p.y - p.r < b.y) { p.y = b.y + p.r; p.vy = Math.abs(p.vy); hit = true; }
      if (p.y + p.r > b.y + b.h) { p.y = b.y + b.h - p.r; p.vy = -Math.abs(p.vy); hit = true; }
      if (hit && this.collisionFactor > 0.5 && Math.random() < this.collisionFactor * 0.4) {
        this.flashes.push({ x: p.x, y: p.y, life: 1 });
      }
    }
  }

  draw() {
    const ctx = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    // ขอบเขตแก๊ส
    const b = this.bounds;
    ctx.fillStyle = 'rgba(200, 228, 250, 0.35)';
    ctx.strokeStyle = 'rgba(120, 175, 225, 0.55)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fill();
    ctx.stroke();
    // แฟลชการชนผนัง
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      ctx.fillStyle = `rgba(255, 170, 90, ${f.life * 0.5})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 9 * (1.2 - f.life), 0, Math.PI * 2);
      ctx.fill();
      f.life -= 0.08;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
    // อนุภาค (ขนาดคงที่เสมอ)
    for (const p of this.particles) {
      const g = ctx.createRadialGradient(p.x - 1.5, p.y - 1.5, 1, p.x, p.y, p.r);
      g.addColorStop(0, '#8fd0ff');
      g.addColorStop(1, '#2483e0');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  loop() {
    if (!this.running) return;
    if (this.enabled) this.step();
    this.draw();
    this.rafId = requestAnimationFrame(() => this.loop());
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.rafId = requestAnimationFrame(() => this.loop());
  }

  stop() {
    this.running = false;
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
  }

  destroy() {
    this.stop();
    this.particles = [];
    this.flashes = [];
  }
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ============================================================
   MODULE 6 — EQUIPMENT SVG RENDERERS
   ============================================================ */
function svgDefs() {
  return `<defs>
    <linearGradient id="glassG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.85"/>
      <stop offset="45%" stop-color="#dcecf9" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#c3ddf2" stop-opacity="0.7"/>
    </linearGradient>
    <linearGradient id="gasG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#bfe3ff"/>
      <stop offset="100%" stop-color="#8fc6f5"/>
    </linearGradient>
    <linearGradient id="metalG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#e8eef4"/>
      <stop offset="100%" stop-color="#aebdcc"/>
    </linearGradient>
  </defs>`;
}

function drawBoyle(state, es) {
  const x0 = 55, maxW = 165, barY = 120, barH = 66;
  const gasW = 26 + es.syringePlungerRatio * maxW;
  const plungerX = x0 + gasW;
  const ang = -120 + es.gaugeRatio * 240;
  const gx = 55, gy = 60, gr = 30;
  const nx = gx + Math.cos((ang - 90) * Math.PI / 180) * (gr - 8);
  const ny = gy + Math.sin((ang - 90) * Math.PI / 180) * (gr - 8);
  return `<svg viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="กระบอกฉีดยาและเครื่องวัดความดัน">
    ${svgDefs()}
    <circle cx="${gx}" cy="${gy}" r="${gr}" fill="#ffffff" stroke="#aebdcc" stroke-width="3"/>
    <circle cx="${gx}" cy="${gy}" r="${gr - 6}" fill="#f4f9ff" stroke="#d5e6f5" stroke-width="1"/>
    <text x="${gx}" y="${gy + gr + 14}" text-anchor="middle" font-size="11" fill="#4f6982" font-family="monospace">${ScientificEngine.formatValue(state.pressureAtm, 2)} atm</text>
    <line x1="${gx}" y1="${gy}" x2="${nx}" y2="${ny}" stroke="#e15b5b" stroke-width="3" stroke-linecap="round"/>
    <circle cx="${gx}" cy="${gy}" r="3" fill="#4f6982"/>
    <line x1="${gx}" y1="${gy + gr}" x2="${x0 + 6}" y2="${barY + barH / 2}" stroke="#aebdcc" stroke-width="6" stroke-linecap="round"/>
    <rect x="${x0}" y="${barY}" width="${maxW + 40}" height="${barH}" rx="8" fill="url(#glassG)" stroke="#9dc0e0" stroke-width="2"/>
    <rect x="${x0 + 2}" y="${barY + 2}" width="${gasW}" height="${barH - 4}" rx="6" fill="url(#gasG)" opacity="0.75"/>
    <rect x="${plungerX}" y="${barY + 14}" width="10" height="${barH - 28}" rx="3" fill="url(#metalG)" stroke="#8194a8" stroke-width="1"/>
    <rect x="${plungerX + 10}" y="${barY + barH / 2 - 5}" width="${x0 + maxW + 40 - plungerX - 8}" height="10" rx="4" fill="url(#metalG)" stroke="#8194a8" stroke-width="1"/>
    <rect x="${x0 + 8}" y="${barY + 6}" width="6" height="${barH - 12}" rx="3" fill="#ffffff" opacity="0.5"/>
    <text x="150" y="230" text-anchor="middle" font-size="12" fill="#4f6982">ปริมาตร ${ScientificEngine.formatValue(state.volumeMl, 0)} mL</text>
  </svg>`;
}

function waterColor(r) {
  // r 0..1 : เย็น(ฟ้า) -> อุ่น(ส้มอ่อน)
  const cold = [214, 236, 255], warm = [255, 228, 207];
  const mix = (i) => Math.round(cold[i] + (warm[i] - cold[i]) * r);
  return `rgb(${mix(0)},${mix(1)},${mix(2)})`;
}

function drawCharles(state, es) {
  const bx = 70, bw = 160, bTop = 60, bBot = 250;
  const waterTop = bTop + 24;
  const wc = waterColor(es.waterTemperatureRatio);
  const cx = bx + bw / 2;
  const cy = 170;
  const rr = 40 * es.balloonScale;
  let bubbles = '';
  if (es.waterTemperatureRatio > 0.55) {
    const n = Math.round((es.waterTemperatureRatio - 0.55) * 12);
    for (let i = 0; i < n; i++) {
      const bxp = bx + 15 + (i * 37) % (bw - 30);
      const byp = bBot - 12 - (i * 23) % (bBot - waterTop - 30);
      bubbles += `<circle cx="${bxp}" cy="${byp}" r="${2 + (i % 3)}" fill="#ffffff" opacity="0.6"/>`;
    }
  }
  return `<svg viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="บีกเกอร์ใส่น้ำ ลูกโป่งแช่ในน้ำ และเครื่องให้ความร้อน">
    ${svgDefs()}
    <rect x="120" y="255" width="110" height="18" rx="4" fill="url(#metalG)" stroke="#8194a8" stroke-width="1"/>
    <rect x="${bx - 6}" y="252" width="${bw + 12}" height="8" rx="3" fill="#c9d6e2"/>
    <rect x="130" y="248" width="90" height="6" rx="3" fill="${es.waterTemperatureRatio > 0.5 ? '#ff8a4c' : '#c9d6e2'}"/>
    <rect x="${bx}" y="${bTop}" width="${bw}" height="${bBot - bTop}" rx="10" fill="url(#glassG)" stroke="#9dc0e0" stroke-width="2"/>
    <rect x="${bx + 3}" y="${waterTop}" width="${bw - 6}" height="${bBot - waterTop - 3}" rx="8" fill="${wc}" opacity="0.7"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${rr}" ry="${rr * 1.05}" fill="#ffd2e0" stroke="#e58aa6" stroke-width="2" opacity="0.92"/>
    <path d="M ${cx} ${cy + rr * 1.05} L ${cx - 6} ${cy + rr * 1.05 + 10} L ${cx + 6} ${cy + rr * 1.05 + 10} Z" fill="#e58aa6"/>
    <line x1="${cx}" y1="${cy + rr * 1.05 + 10}" x2="${cx}" y2="${bBot - 6}" stroke="#8194a8" stroke-width="2"/>
    <circle cx="${cx}" cy="${bBot - 6}" r="6" fill="url(#metalG)" stroke="#8194a8" stroke-width="1"/>
    <ellipse cx="${cx - rr / 3}" cy="${cy - rr / 3}" rx="${rr / 4}" ry="${rr / 6}" fill="#ffffff" opacity="0.6"/>
    ${bubbles}
    <rect x="240" y="70" width="12" height="150" rx="6" fill="#ffffff" stroke="#9dc0e0" stroke-width="1.5"/>
    <rect x="243" y="${75 + (1 - es.waterTemperatureRatio) * 130}" width="6" height="${es.waterTemperatureRatio * 130 + 8}" rx="3" fill="#e15b5b"/>
    <circle cx="246" cy="222" r="9" fill="#e15b5b"/>
    <text x="246" y="60" text-anchor="middle" font-size="10" fill="#4f6982" font-family="monospace">${ScientificEngine.formatValue(state.temperatureK, 0)}K</text>
    <text x="150" y="288" text-anchor="middle" font-size="12" fill="#4f6982">V = ${ScientificEngine.formatValue(state.volumeMl, 0)} mL</text>
  </svg>`;
}

function drawGayLussac(state, es) {
  const bx = 60, bw = 150, bTop = 70, bBot = 250;
  const waterTop = bTop + 22;
  const wc = waterColor(es.waterTemperatureRatio);
  const cx = bx + bw / 2, cy = 175, fr = 42; // ขวดแข็ง ขนาดคงที่เสมอ
  const ang = -120 + es.gaugeRatio * 240;
  const gx = 250, gy = 90, gr = 28;
  const nx = gx + Math.cos((ang - 90) * Math.PI / 180) * (gr - 7);
  const ny = gy + Math.sin((ang - 90) * Math.PI / 180) * (gr - 7);
  return `<svg viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ขวดปริมาตรคงที่แช่ในน้ำ เชื่อมกับเครื่องวัดความดัน">
    ${svgDefs()}
    <rect x="110" y="255" width="110" height="18" rx="4" fill="url(#metalG)" stroke="#8194a8" stroke-width="1"/>
    <rect x="120" y="248" width="90" height="6" rx="3" fill="${es.waterTemperatureRatio > 0.5 ? '#ff8a4c' : '#c9d6e2'}"/>
    <rect x="${bx}" y="${bTop}" width="${bw}" height="${bBot - bTop}" rx="10" fill="url(#glassG)" stroke="#9dc0e0" stroke-width="2"/>
    <rect x="${bx + 3}" y="${waterTop}" width="${bw - 6}" height="${bBot - waterTop - 3}" rx="8" fill="${wc}" opacity="0.7"/>
    <circle cx="${cx}" cy="${cy}" r="${fr}" fill="url(#glassG)" stroke="#7fa8cf" stroke-width="2.5"/>
    <circle cx="${cx}" cy="${cy}" r="${fr - 4}" fill="url(#gasG)" opacity="0.45"/>
    <ellipse cx="${cx - fr / 3}" cy="${cy - fr / 3}" rx="${fr / 4}" ry="${fr / 7}" fill="#ffffff" opacity="0.6"/>
    <rect x="${cx - 8}" y="${cy - fr - 16}" width="16" height="18" rx="3" fill="#c9d6e2" stroke="#8194a8" stroke-width="1"/>
    <path d="M ${cx} ${cy - fr - 16} C ${cx} ${cy - fr - 60}, ${gx} ${gy + gr + 40}, ${gx} ${gy + gr}" fill="none" stroke="#aebdcc" stroke-width="5" stroke-linecap="round"/>
    <circle cx="${gx}" cy="${gy}" r="${gr}" fill="#ffffff" stroke="#aebdcc" stroke-width="3"/>
    <circle cx="${gx}" cy="${gy}" r="${gr - 5}" fill="#f4f9ff" stroke="#d5e6f5" stroke-width="1"/>
    <line x1="${gx}" y1="${gy}" x2="${nx}" y2="${ny}" stroke="#8a7be8" stroke-width="3" stroke-linecap="round"/>
    <circle cx="${gx}" cy="${gy}" r="3" fill="#4f6982"/>
    <text x="${gx}" y="${gy + gr + 14}" text-anchor="middle" font-size="10" fill="#4f6982" font-family="monospace">${ScientificEngine.formatValue(state.pressureAtm, 2)} atm</text>
    <text x="${cx}" y="288" text-anchor="middle" font-size="12" fill="#4f6982">T = ${ScientificEngine.formatValue(state.temperatureK, 0)} K</text>
  </svg>`;
}

function drawAvogadro(state, es) {
  const cx = 150, neckTop = 96, flaskTop = 150, flaskBot = 250;
  const rr = 36 * es.balloonScale;
  const by = neckTop - rr;
  let bubbles = '';
  const nb = Math.round(2 + es.reactionIntensity * 10);
  for (let i = 0; i < nb; i++) {
    const bxp = cx - 24 + (i * 29) % 48;
    const byp = flaskBot - 14 - (i * 19) % 60;
    bubbles += `<circle cx="${bxp}" cy="${byp}" r="${2 + (i % 3)}" fill="#ffffff" opacity="0.7"/>`;
  }
  return `<svg viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ขวดปฏิกิริยากับลูกโป่งบรรจุแก๊สคาร์บอนไดออกไซด์">
    ${svgDefs()}
    <ellipse cx="${cx}" cy="${by}" rx="${rr}" ry="${rr * 1.08}" fill="#cfe6ff" stroke="#8fb8e0" stroke-width="2" opacity="0.92"/>
    <ellipse cx="${cx - rr / 3}" cy="${by - rr / 3}" rx="${rr / 4}" ry="${rr / 6}" fill="#ffffff" opacity="0.6"/>
    <path d="M ${cx - 12} ${neckTop} L ${cx + 12} ${neckTop} L ${cx + 10} ${flaskTop - 4} L ${cx - 10} ${flaskTop - 4} Z" fill="url(#glassG)" stroke="#9dc0e0" stroke-width="2"/>
    <path d="M ${cx - 10} ${flaskTop - 4} L ${cx - 52} ${flaskBot} L ${cx + 52} ${flaskBot} L ${cx + 10} ${flaskTop - 4} Z" fill="url(#glassG)" stroke="#9dc0e0" stroke-width="2"/>
    <path d="M ${cx - 44} ${flaskBot - 26} L ${cx - 52} ${flaskBot} L ${cx + 52} ${flaskBot} L ${cx + 44} ${flaskBot - 26} Z" fill="#e9d6b8" opacity="0.85"/>
    <path d="M ${cx - 40} ${flaskBot - 40} L ${cx - 44} ${flaskBot - 26} L ${cx + 44} ${flaskBot - 26} L ${cx + 40} ${flaskBot - 40} Z" fill="#cfe0ee" opacity="0.7"/>
    ${bubbles}
    <text x="${cx}" y="278" text-anchor="middle" font-size="9.5" fill="#4f6982">CH3COOH + NaHCO3 -&gt; CH3COONa + H2O + CO2</text>
    <text x="${cx}" y="292" text-anchor="middle" font-size="12" fill="#4f6982">V = ${ScientificEngine.formatValue(state.volumeMl, 0)} mL</text>
  </svg>`;
}

function drawEquipment(state) {
  const es = deriveEquipmentState(state);
  switch (state.lawType) {
    case 'BOYLE': return drawBoyle(state, es);
    case 'CHARLES': return drawCharles(state, es);
    case 'GAY_LUSSAC': return drawGayLussac(state, es);
    case 'AVOGADRO': return drawAvogadro(state, es);
    default: return '';
  }
}

/* ============================================================
   MODULE 7 — renderExperimentState (RENDERER กลาง)
   ============================================================ */
function updateMeters(state) {
  $('meter-temperature').textContent = ScientificEngine.formatValue(state.temperatureK, 0);
  $('meter-pressure').textContent = ScientificEngine.formatValue(state.pressureAtm, 3);
  $('meter-volume').textContent = ScientificEngine.formatValue(state.volumeMl, 1);
  $('meter-moles').textContent = ScientificEngine.formatValue(state.molesMol, 4);
}

function particleDescription(state) {
  switch (state.lawType) {
    case 'BOYLE':
      return `ที่ปริมาตร ${ScientificEngine.formatValue(state.volumeMl, 0)} mL อนุภาคเคลื่อนที่ในพื้นที่นี้ ยิ่งปริมาตรน้อยยิ่งชนผนังถี่ขึ้น ความดันจึงสูงขึ้น โดยจำนวนอนุภาคและอุณหภูมิคงที่`;
    case 'CHARLES':
      return `ที่อุณหภูมิ ${ScientificEngine.formatValue(state.temperatureK, 0)} K อนุภาคเคลื่อนที่เร็วขึ้นเมื่ออุณหภูมิสูง ทำให้ลูกโป่งขยายตัว ขณะที่ความดันและจำนวนโมลคงที่`;
    case 'GAY_LUSSAC':
      return `ขวดมีปริมาตรคงที่ ที่อุณหภูมิ ${ScientificEngine.formatValue(state.temperatureK, 0)} K อนุภาคเคลื่อนที่เร็วและชนผนังแรงขึ้นเมื่ออุณหภูมิสูง ความดันจึงเพิ่มขึ้น`;
    case 'AVOGADRO':
      return `ที่จำนวนโมล ${ScientificEngine.formatValue(state.molesMol, 4)} mol จำนวนอนุภาคแก๊สมากขึ้นเมื่อโมลเพิ่ม ทำให้ลูกโป่งมีปริมาตรมากขึ้น ขณะที่อุณหภูมิและความดันคงที่`;
    default: return '';
  }
}

/* target = { equipmentEl, descEl, engine, updateMeters } */
function renderExperimentState(state, target) {
  if (target.equipmentEl) {
    target.equipmentEl.innerHTML = drawEquipment(state);
  }
  if (target.updateMeters) {
    updateMeters(state);
  }
  if (target.descEl) {
    target.descEl.textContent = particleDescription(state);
  }
  if (target.engine) {
    const eng = target.engine;
    const bounds = deriveParticleBounds(state, eng.canvas.width, eng.canvas.height);
    eng.setBounds(bounds);
    if (target.particleState) {
      eng.restoreState(target.particleState);
      eng.setBounds(bounds);
    } else {
      eng.setState(deriveParticleState(state, eng.seed));
    }
  }
}

/* ============================================================
   MODULE 8 — ROUTER
   ============================================================ */
const PAGES = ['page-welcome', 'page-profile', 'page-dashboard', 'page-lab', 'page-about'];
let welcomeEngine = null;

function showPage(pageId) {
  PAGES.forEach((p) => { const el = $(p); if (el) el.hidden = (p !== pageId); });
  const showHeader = (pageId === 'page-dashboard' || pageId === 'page-lab');
  $('app-header').hidden = !showHeader;
  // จัดการ engine ตามหน้า
  if (pageId === 'page-welcome') { startWelcomeParticles(); } else { stopWelcomeParticles(); }
  if (pageId !== 'page-lab') { Lab.leave(); }
  window.scrollTo(0, 0);
}

function startWelcomeParticles() {
  const canvas = $('canvas-welcome');
  if (!canvas) return;
  if (!welcomeEngine) welcomeEngine = new ParticleEngine(canvas);
  welcomeEngine.resize();
  welcomeEngine.setBounds({ x: 10, y: 10, w: canvas.width - 20, h: canvas.height - 20 });
  welcomeEngine.setState({ displayCount: 26, speedFactor: 0.8, collisionFactor: 0.2, seed: 20255 });
  if (appState.settings.animationEnabled) welcomeEngine.start();
  else welcomeEngine.draw();
}

function stopWelcomeParticles() {
  if (welcomeEngine) welcomeEngine.stop();
}

/* ============================================================
   MODULE 9 — STUDENT PROFILE
   ============================================================ */
function renderStudentBadge() {
  const p = appState.studentProfile;
  if (!p) { $('student-badge-name').textContent = ''; $('student-badge-meta').textContent = ''; return; }
  $('student-badge-name').textContent = p.name;
  $('student-badge-meta').textContent = `ชั้น ${p.class} เลขที่ ${p.number}`;
}

function fillProfileForm() {
  const p = appState.studentProfile;
  $('input-student-name').value = p ? p.name : '';
  $('input-student-class').value = p ? p.class : '';
  $('input-student-number').value = p ? p.number : '';
  $('profile-error').textContent = '';
}

function saveProfileFromForm() {
  const name = $('input-student-name').value.trim();
  const cls = $('input-student-class').value.trim();
  const num = $('input-student-number').value.trim();
  if (!name || !cls || !num) {
    $('profile-error').textContent = 'กรุณากรอกชื่อ–สกุล ชั้น และเลขที่ให้ครบถ้วน';
    return false;
  }
  appState.studentProfile = { name: name, class: cls, number: num };
  Storage.save();
  renderStudentBadge();
  return true;
}

/* ============================================================
   MODULE 10 — DASHBOARD
   ============================================================ */
function renderDashboard() {
  LAW_KEYS.forEach((key) => {
    const dom = LAW_DOM[key];
    const exp = appState.experiments[key];
    const count = exp.points.length;
    $('count-' + dom).textContent = count + '/' + MAX_POINTS;
    const badge = $('status-badge-' + dom);
    badge.classList.remove('badge--active', 'badge--done');
    if (exp.completed) { badge.textContent = 'ผ่านแล้ว'; badge.classList.add('badge--done'); }
    else if (count > 0) { badge.textContent = 'กำลังทำ'; badge.classList.add('badge--active'); }
    else { badge.textContent = 'ยังไม่เริ่ม'; }
    // ภาพย่ออุปกรณ์
    const visual = $('card-visual-' + dom);
    if (visual && !visual.dataset.rendered) {
      const controls = defaultControls(key);
      const st = ScientificEngine.calculateState(key, controls);
      visual.innerHTML = drawEquipment(st);
      visual.dataset.rendered = '1';
    }
  });
}

function defaultControls(lawKey) {
  const c = { volumeMl: 0, temperatureK: 0, pressureAtm: 0, molesMol: 0 };
  LAWS[lawKey].controls.forEach((ctl) => { c[ctl.key] = ctl.def; });
  return c;
}

/* ============================================================
   MODULE 11 — EXPERIMENT CONTROLLER (LAB)
   ============================================================ */
const Lab = {
  law: null,
  engine: null,
  currentState: null,
  currentStep: 1,
  chart: null,
  selectedIndex: -1,
  rafPending: false,

  open(lawKey, startStep) {
    this.law = LAWS[lawKey];
    this.selectedIndex = -1;
    $('lab-law-name-th').textContent = this.law.nameTh;
    $('lab-law-name-en').textContent = this.law.nameEn;
    $('lab-objective').textContent = this.law.objective;
    $('lab-var-independent').textContent = this.law.independent;
    $('lab-var-dependent').textContent = this.law.dependent;
    $('lab-var-controlled').textContent = this.law.controlled;
    this.buildControls();
    this.buildAxisOptions();
    if (!this.engine) this.engine = new ParticleEngine($('canvas-particle'));
    showPage('page-lab');
    this.engine.resize();
    this.recompute();
    this.renderTable();
    this.renderChart();
    this.buildQuiz();
    this.updateCounter();
    this.restoreQuizState();
    this.goStep(startStep || 1);
  },

  leave() {
    if (this.engine) this.engine.stop();
    if (this.chart) { this.chart.destroy(); this.chart = null; }
    closeReplay(true);
  },

  buildControls() {
    for (let i = 0; i < 3; i++) {
      const ctl = this.law.controls[i];
      const idx = i + 1;
      $('label-control-' + idx).textContent = ctl.label;
      $('unit-control-' + idx).textContent = ctl.unit;
      const input = $('input-control-' + idx);
      input.min = ctl.min; input.max = ctl.max; input.step = ctl.step; input.value = ctl.def;
      $('control-group-' + idx).classList.remove('control--hidden');
    }
  },

  readControls() {
    const c = { volumeMl: 0, temperatureK: 0, pressureAtm: 0, molesMol: 0 };
    // ตั้งค่าเริ่มจากค่าเริ่มต้นเผื่อกฎใดไม่ครบ
    LAWS[this.law.key].controls.forEach((ctl, i) => {
      c[ctl.key] = parseFloat($('input-control-' + (i + 1)).value);
    });
    return c;
  },

  setControlsFromState(state) {
    this.law.controls.forEach((ctl, i) => {
      const input = $('input-control-' + (i + 1));
      input.value = state[ctl.key];
      $('value-control-' + (i + 1)).textContent = formatControl(state[ctl.key], ctl);
    });
  },

  recompute() {
    const controls = this.readControls();
    this.law.controls.forEach((ctl, i) => {
      $('value-control-' + (i + 1)).textContent = formatControl(controls[ctl.key], ctl);
    });
    const state = ScientificEngine.calculateState(this.law.key, controls);
    const check = ScientificEngine.validateState(state);
    if (!check.valid) {
      showToast(check.message, 'error');
      return;
    }
    this.currentState = state;
    renderExperimentState(state, {
      equipmentEl: $('equipment-stage'),
      descEl: $('particle-description'),
      engine: this.engine,
      updateMeters: true
    });
  },

  requestRecompute() {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => { this.rafPending = false; this.recompute(); });
  },

  goStep(n) {
    this.currentStep = n;
    const panels = {
      1: ['lab-step-1-panel'],
      2: ['lab-main'],
      3: ['lab-main', 'lab-table-section'],
      4: ['lab-table-section', 'lab-graph-section'],
      5: ['lab-quiz-section']
    };
    const all = ['lab-step-1-panel', 'lab-main', 'lab-table-section', 'lab-graph-section', 'lab-quiz-section', 'lab-summary-section'];
    all.forEach((id) => { $(id).hidden = true; });
    (panels[n] || []).forEach((id) => { $(id).hidden = false; });
    if (n === 5 && this.getExp().completed) { $('lab-summary-section').hidden = false; renderSummary(); }
    // step nav สถานะ
    for (let i = 1; i <= 5; i++) {
      const btn = $('btn-step-' + i);
      btn.classList.remove('step-nav__btn--active', 'step-nav__btn--done');
      if (i === n) btn.classList.add('step-nav__btn--active');
      else if (i < n) btn.classList.add('step-nav__btn--done');
    }
    // particle engine ทำงานเฉพาะตอนเห็น lab-main
    if (!$('lab-main').hidden) { this.engine.resize(); this.recompute(); if (appState.settings.animationEnabled) this.engine.start(); else this.engine.draw(); }
    else { this.engine.stop(); }
    if (n === 4) this.renderChart();
    window.scrollTo(0, 0);
  },

  getExp() { return appState.experiments[this.law.key]; },

  updateCounter() {
    const n = this.getExp().points.length;
    $('lab-data-counter').textContent = n + '/' + MAX_POINTS;
    $('collect-count').textContent = n;
    $('btn-collect').disabled = (n >= MAX_POINTS);
  },

  /* ---- เก็บข้อมูล ---- */
  collect() {
    const exp = this.getExp();
    if (exp.points.length >= MAX_POINTS) { showToast('เก็บข้อมูลครบ 5 จุดแล้ว', 'warn'); return; }
    const state = this.currentState;
    const check = ScientificEngine.validateState(state);
    if (!check.valid) { showToast(check.message, 'error'); return; }
    // กันตัวแปรต้นซ้ำ
    const indKey = this.law.independentKey;
    const dupe = exp.points.some((pt) => Math.abs(pt.state[indKey] - state[indKey]) < 1e-9);
    if (dupe) { setCollectMessage('ค่าตัวแปรต้นนี้ถูกเก็บไปแล้ว กรุณาปรับค่าใหม่', 'warn'); showToast('ค่าตัวแปรต้นซ้ำกับข้อมูลเดิม', 'warn'); return; }
    const seed = newSeed();
    const ps = deriveParticleState(state, seed);
    const point = {
      id: 'point-' + Date.now(),
      lawType: this.law.key,
      state: {
        temperatureK: state.temperatureK,
        pressureAtm: state.pressureAtm,
        volumeMl: state.volumeMl,
        molesMol: state.molesMol,
        lawType: this.law.key
      },
      particleState: ps,
      createdAt: new Date().toISOString()
    };
    exp.points.push(point);
    exp.points.sort((a, b) => a.state[indKey] - b.state[indKey]);
    Storage.save();
    this.renderTable();
    this.renderChart();
    this.updateCounter();
    renderDashboard();
    setCollectMessage('เก็บข้อมูลสำเร็จ (' + exp.points.length + '/' + MAX_POINTS + ')', 'success');
    showToast('เก็บข้อมูลจุดที่ ' + exp.points.length + ' แล้ว', 'success');
  },

  deleteLast() {
    const exp = this.getExp();
    if (exp.points.length === 0) { showToast('ยังไม่มีข้อมูลให้ลบ', 'warn'); return; }
    exp.points.pop();
    exp.completed = false; exp.answer = null;
    Storage.save();
    this.renderTable(); this.renderChart(); this.updateCounter(); renderDashboard();
    showToast('ลบข้อมูลล่าสุดแล้ว', 'success');
  },

  clearLaw() {
    showModal('ล้างข้อมูลกฎนี้', 'ต้องการลบข้อมูลการทดลองทั้งหมดของ ' + this.law.nameTh + ' หรือไม่', () => {
      const exp = this.getExp();
      exp.points = []; exp.completed = false; exp.answer = null;
      Storage.save();
      this.renderTable(); this.renderChart(); this.updateCounter(); renderDashboard();
      this.restoreQuizState();
      showToast('ล้างข้อมูลกฎนี้แล้ว', 'success');
    });
  },

  continueFromPoint(point) {
    // นำค่าจาก state ไปใส่ slider แล้วปรับต่อได้ (ไม่แก้ข้อมูลเดิม)
    this.setControlsFromState(point.state);
    closeReplay(false);
    this.goStep(2);
    this.recompute();
    showToast('พร้อมทดลองต่อจากจุดนี้', 'success');
  },

  /* ---- ตาราง ---- */
  renderTable() {
    const cols = this.law.columns.map((k) => COLS[k]);
    const head = $('table-head-row');
    const body = $('table-body');
    const exp = this.getExp();
    let h = '<th scope="col">ครั้ง</th>';
    cols.forEach((c) => { h += `<th scope="col">${c.label}${c.unit ? ' (' + c.unit + ')' : ''}</th>`; });
    h += '<th scope="col">ทบทวน</th>';
    head.innerHTML = h;
    body.innerHTML = '';
    exp.points.forEach((pt, idx) => {
      const tr = document.createElement('tr');
      tr.dataset.index = idx;
      let row = `<td>${idx + 1}</td>`;
      cols.forEach((c) => {
        const val = c.calc(pt.state);
        row += `<td>${ScientificEngine.formatValue(val, c.dec)}</td>`;
      });
      row += `<td><button type="button" class="data-table__review-btn" data-index="${idx}">ทบทวน</button></td>`;
      tr.innerHTML = row;
      if (idx === this.selectedIndex) tr.classList.add('data-table__row--active');
      body.appendChild(tr);
    });
    $('table-empty').hidden = (exp.points.length > 0);
  },

  highlightRow(index) {
    const rows = $('table-body').querySelectorAll('tr');
    rows.forEach((tr) => tr.classList.toggle('data-table__row--active', Number(tr.dataset.index) === index));
  },

  /* ---- กราฟ ---- */
  buildAxisOptions() {
    const cols = this.law.columns.map((k) => COLS[k]);
    const optHtml = cols.map((c) => `<option value="${c.key}">${c.label}${c.unit ? ' (' + c.unit + ')' : ''}</option>`).join('');
    const sx = $('select-axis-x'), sy = $('select-axis-y');
    sx.innerHTML = optHtml; sy.innerHTML = optHtml;
    sx.value = this.law.axisDefault.x;
    sy.value = this.law.axisDefault.y;
    $('graph-suggestion').textContent = 'แนะนำ: แกน X = ' + COLS[this.law.axisDefault.x].label + ', แกน Y = ' + COLS[this.law.axisDefault.y].label;
  },

  renderChart() {
    const canvas = $('chart-main');
    if (typeof Chart === 'undefined') {
      $('graph-fallback').hidden = false;
      return;
    }
    const exp = this.getExp();
    const colX = COLS[$('select-axis-x').value];
    const colY = COLS[$('select-axis-y').value];
    const data = exp.points.map((pt, idx) => ({ x: colX.calc(pt.state), y: colY.calc(pt.state), idx: idx }))
      .filter((d) => isFiniteNumber(d.x) && isFiniteNumber(d.y));
    $('graph-empty').hidden = (exp.points.length >= 2);
    if (this.chart) { this.chart.destroy(); this.chart = null; }
    const self = this;
    const bg = data.map((d) => d.idx === self.selectedIndex ? '#ff8a4c' : '#2483e0');
    const rad = data.map((d) => d.idx === self.selectedIndex ? 9 : 6);
    this.chart = new Chart(canvas.getContext('2d'), {
      type: 'scatter',
      data: {
        datasets: [{
          label: colY.label + ' เทียบกับ ' + colX.label,
          data: data,
          showLine: true,
          borderColor: 'rgba(36,131,224,0.4)',
          backgroundColor: bg,
          pointBackgroundColor: bg,
          pointRadius: rad,
          pointHoverRadius: 10,
          tension: 0
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: { title: { display: true, text: colX.label + (colX.unit ? ' (' + colX.unit + ')' : '') } },
          y: { title: { display: true, text: colY.label + (colY.unit ? ' (' + colY.unit + ')' : '') } }
        },
        plugins: {
          legend: { display: true },
          tooltip: {
            callbacks: {
              label: (ctx) => colX.label + '=' + ctx.parsed.x.toFixed(colX.dec) + ', ' + colY.label + '=' + ctx.parsed.y.toFixed(colY.dec)
            }
          }
        },
        onClick: (evt, elements) => {
          if (elements && elements.length) {
            const di = elements[0].index;
            const point = exp.points[data[di].idx];
            openReplay(point, data[di].idx);
          }
        }
      }
    });
  },

  /* ---- Quiz ---- */
  buildQuiz() {
    const box = $('quiz-options');
    box.innerHTML = '';
    QUIZ_OPTIONS.forEach((text, i) => {
      const label = document.createElement('label');
      label.className = 'quiz-option';
      label.innerHTML = `<input type="radio" name="quiz-answer" value="${i}"><span class="quiz-option__text">${text}</span>`;
      box.appendChild(label);
    });
    $('quiz-feedback').textContent = '';
    $('quiz-feedback').className = 'quiz__feedback';
    $('btn-quiz-retry').hidden = true;
    $('btn-quiz-submit').disabled = false;
  },

  restoreQuizState() {
    const exp = this.getExp();
    if (exp.completed && exp.answer !== null) {
      const radios = $('quiz-options').querySelectorAll('input[name="quiz-answer"]');
      radios.forEach((r) => { if (Number(r.value) === exp.answer) r.checked = true; });
      markQuizResult(true);
    }
  },

  submitQuiz() {
    const exp = this.getExp();
    if (exp.points.length < MAX_POINTS) {
      $('quiz-feedback').textContent = 'กรุณาเก็บข้อมูลให้ครบ 5 จุดก่อนตอบคำถาม';
      $('quiz-feedback').className = 'quiz__feedback quiz__feedback--hint';
      return;
    }
    const sel = $('quiz-options').querySelector('input[name="quiz-answer"]:checked');
    if (!sel) {
      $('quiz-feedback').textContent = 'กรุณาเลือกคำตอบ';
      $('quiz-feedback').className = 'quiz__feedback quiz__feedback--hint';
      return;
    }
    const answer = Number(sel.value);
    if (answer === this.law.quizCorrect) {
      exp.completed = true; exp.answer = answer;
      Storage.save();
      markQuizResult(true);
      renderDashboard();
      $('lab-summary-section').hidden = false;
      renderSummary();
      showToast('ตอบถูกต้อง! ยอดเยี่ยมมาก', 'success');
    } else {
      const hint = quizHint(this.law.key);
      $('quiz-feedback').textContent = 'ยังไม่ถูก ลองพิจารณา: ' + hint;
      $('quiz-feedback').className = 'quiz__feedback quiz__feedback--hint';
    }
  }
};

function formatControl(value, ctl) {
  const dec = (ctl.step < 1) ? (String(ctl.step).split('.')[1] || '').length : 0;
  return ScientificEngine.formatValue(value, dec) + '';
}

function setCollectMessage(msg, type) {
  const el = $('collect-message');
  el.textContent = msg;
  el.className = 'collect-panel__message' + (type === 'warn' ? ' collect-panel__message--warn' : type === 'error' ? ' collect-panel__message--error' : '');
}

function quizHint(lawKey) {
  switch (lawKey) {
    case 'BOYLE': return 'จากกราฟ เมื่อปริมาตรเพิ่ม ความดันลดลง และจากภาพอนุภาค พื้นที่กว้างขึ้นทำให้ชนผนังน้อยลง';
    case 'CHARLES': return 'จากกราฟ เมื่ออุณหภูมิ (K) เพิ่ม ปริมาตรเพิ่มเป็นเส้นตรง และลูกโป่งขยายตามอุณหภูมิ';
    case 'GAY_LUSSAC': return 'ขวดมีปริมาตรคงที่ จากกราฟ เมื่ออุณหภูมิ (K) เพิ่ม ความดันเพิ่มเป็นเส้นตรง';
    case 'AVOGADRO': return 'จากกราฟ เมื่อจำนวนโมลเพิ่ม ปริมาตรเพิ่มเป็นเส้นตรง และจำนวนอนุภาคในลูกโป่งมากขึ้น';
    default: return '';
  }
}

function markQuizResult(correct) {
  const options = $('quiz-options').querySelectorAll('.quiz-option');
  options.forEach((opt, i) => {
    opt.classList.remove('quiz-option--correct', 'quiz-option--wrong');
    if (i === Lab.law.quizCorrect) opt.classList.add('quiz-option--correct');
  });
  if (correct) {
    $('quiz-feedback').textContent = 'ตอบถูกต้อง! ผลการทดลองสอดคล้องกับ' + Lab.law.nameTh;
    $('quiz-feedback').className = 'quiz__feedback quiz__feedback--correct';
    $('btn-quiz-submit').disabled = true;
    $('btn-quiz-retry').hidden = true;
  }
}

/* ============================================================
   MODULE 12 — REPLAY PANEL
   ============================================================ */
let replayEngine = null;

function openReplay(point, index) {
  Lab.selectedIndex = index;
  Lab.highlightRow(index);
  Lab.renderChart();
  const panel = $('lab-replay');
  panel.hidden = false;
  const state = point.state;
  const colX = COLS[$('select-axis-x').value];
  const colY = COLS[$('select-axis-y').value];
  $('replay-coords').textContent = colX.label + ' = ' + ScientificEngine.formatValue(colX.calc(state), colX.dec) +
    ' , ' + colY.label + ' = ' + ScientificEngine.formatValue(colY.calc(state), colY.dec);
  // ค่าตัวแปร
  $('replay-values').innerHTML =
    `<dt>อุณหภูมิ</dt><dd>${ScientificEngine.formatValue(state.temperatureK, 0)} K</dd>` +
    `<dt>ความดัน</dt><dd>${ScientificEngine.formatValue(state.pressureAtm, 3)} atm</dd>` +
    `<dt>ปริมาตร</dt><dd>${ScientificEngine.formatValue(state.volumeMl, 1)} mL</dd>` +
    `<dt>จำนวนโมล</dt><dd>${ScientificEngine.formatValue(state.molesMol, 4)} mol</dd>`;
  if (!replayEngine) replayEngine = new ParticleEngine($('canvas-replay-particle'));
  replayEngine.resize();
  renderExperimentState(state, {
    equipmentEl: $('equipment-replay'),
    descEl: $('replay-description'),
    engine: replayEngine,
    particleState: point.particleState,
    updateMeters: false
  });
  if (appState.settings.animationEnabled) replayEngine.start(); else replayEngine.draw();
  $('btn-replay-continue').onclick = () => Lab.continueFromPoint(point);
}

function closeReplay(keepSelection) {
  const panel = $('lab-replay');
  if (panel) panel.hidden = true;
  if (replayEngine) replayEngine.stop();
  if (!keepSelection) {
    Lab.selectedIndex = -1;
    if (Lab.law) { Lab.highlightRow(-1); Lab.renderChart(); }
  }
}

/* ============================================================
   MODULE 13 — SUMMARY & EXPORT
   ============================================================ */
function renderSummary() {
  const law = Lab.law;
  const exp = Lab.getExp();
  const p = appState.studentProfile;
  const conclusion = QUIZ_OPTIONS[law.quizCorrect];
  let html = '';
  if (p) html += `<div class="summary-row"><span class="summary-row__label">ผู้เรียน</span><span class="summary-row__value">${p.name} · ชั้น ${p.class} เลขที่ ${p.number}</span></div>`;
  html += `<div class="summary-row"><span class="summary-row__label">การทดลอง</span><span class="summary-row__value">${law.nameTh} (${law.nameEn})</span></div>`;
  html += `<div class="summary-row"><span class="summary-row__label">จำนวนข้อมูล</span><span class="summary-row__value">${exp.points.length}/${MAX_POINTS} จุด</span></div>`;
  html += `<div class="summary-row"><span class="summary-row__label">ตัวแปรต้น</span><span class="summary-row__value">${law.independent}</span></div>`;
  html += `<div class="summary-row"><span class="summary-row__label">ตัวแปรตาม</span><span class="summary-row__value">${law.dependent}</span></div>`;
  html += `<div class="summary-row"><span class="summary-row__label">ข้อสรุป</span><span class="summary-row__value">${conclusion}</span></div>`;
  $('summary-content').innerHTML = html;
}

function exportSummaryPng() {
  if (typeof html2canvas === 'undefined') { showToast('ไม่สามารถบันทึกภาพได้ในขณะนี้', 'error'); return; }
  showLoading(true);
  html2canvas($('summary-capture'), { backgroundColor: '#ffffff', scale: 2 }).then((canvas) => {
    const link = document.createElement('a');
    link.download = 'smart-gas-lab-summary.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showLoading(false);
    showToast('บันทึกภาพสรุปผลแล้ว', 'success');
  }).catch(() => { showLoading(false); showToast('บันทึกภาพไม่สำเร็จ', 'error'); });
}

/* ============================================================
   MODULE 14 — MODAL / TOAST / LOADING
   ============================================================ */
let modalConfirmHandler = null;
let toastTimer = null;

function showModal(title, message, onConfirm) {
  $('modal-title').textContent = title;
  $('modal-message').textContent = message;
  modalConfirmHandler = onConfirm;
  $('modal-overlay').hidden = false;
}

function hideModal() {
  $('modal-overlay').hidden = true;
  modalConfirmHandler = null;
}

function showToast(message, type) {
  const el = $('toast');
  el.textContent = message;
  el.className = 'toast' + (type ? ' toast--' + type : '');
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function showLoading(on) {
  $('loading-overlay').hidden = !on;
}

/* ============================================================
   MODULE 15 — INITIALIZATION & EVENT WIRING
   ============================================================ */
function applyAnimationSetting() {
  const on = appState.settings.animationEnabled;
  $('toggle-animation').checked = on;
  document.getElementById('app').classList.toggle('anim-off', !on);
}

function wireEvents() {
  // Welcome
  $('btn-start').addEventListener('click', () => {
    if (appState.studentProfile) { renderDashboard(); showPage('page-dashboard'); }
    else { fillProfileForm(); showPage('page-profile'); }
  });
  $('btn-about').addEventListener('click', () => showPage('page-about'));
  $('btn-about-back').addEventListener('click', () => showPage(appState.studentProfile ? 'page-dashboard' : 'page-welcome'));

  // Profile
  $('btn-profile-back').addEventListener('click', () => showPage('page-welcome'));
  $('btn-enter-lab').addEventListener('click', () => {
    if (saveProfileFromForm()) { renderDashboard(); showPage('page-dashboard'); }
  });

  // Header
  $('btn-edit-profile').addEventListener('click', () => { fillProfileForm(); showPage('page-profile'); });
  $('btn-clear-all').addEventListener('click', () => {
    showModal('ล้างข้อมูลทั้งหมด', 'ต้องการล้างข้อมูลผู้เรียนและผลการทดลองทั้งหมดหรือไม่ การกระทำนี้ย้อนกลับไม่ได้', () => {
      Storage.clearAll();
      renderStudentBadge();
      renderDashboard();
      showPage('page-welcome');
      showToast('ล้างข้อมูลทั้งหมดแล้ว', 'success');
    });
  });
  $('toggle-animation').addEventListener('change', (e) => {
    appState.settings.animationEnabled = e.target.checked;
    Storage.save();
    applyAnimationSetting();
    if (e.target.checked) {
      if (!$('page-welcome').hidden) startWelcomeParticles();
      if (!$('page-lab').hidden && !$('lab-main').hidden) Lab.engine.start();
    } else {
      if (welcomeEngine) { welcomeEngine.stop(); welcomeEngine.draw(); }
      if (Lab.engine) { Lab.engine.stop(); Lab.engine.draw(); }
    }
  });

  // Dashboard cards (event delegation)
  document.querySelectorAll('.law-card__actions .btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const law = btn.dataset.law;
      const action = btn.dataset.action;
      const has = appState.experiments[law].points.length > 0;
      let step = 1;
      if (action === 'continue') step = has ? 2 : 1;
      else if (action === 'result') step = has ? 4 : 1;
      Lab.open(law, step);
    });
  });

  // Lab topbar + steps
  $('btn-lab-back').addEventListener('click', () => { renderDashboard(); showPage('page-dashboard'); });
  for (let i = 1; i <= 5; i++) {
    $('btn-step-' + i).addEventListener('click', () => Lab.goStep(i));
  }

  // Controls (sliders)
  for (let i = 1; i <= 3; i++) {
    $('input-control-' + i).addEventListener('input', () => Lab.requestRecompute());
  }

  // Collect
  $('btn-collect').addEventListener('click', () => Lab.collect());
  $('btn-delete-last').addEventListener('click', () => Lab.deleteLast());
  $('btn-clear-law').addEventListener('click', () => Lab.clearLaw());
  $('btn-review').addEventListener('click', () => Lab.goStep(4));

  // Table review buttons (delegation)
  $('table-body').addEventListener('click', (e) => {
    const btn = e.target.closest('.data-table__review-btn');
    if (!btn) return;
    const idx = Number(btn.dataset.index);
    const point = Lab.getExp().points[idx];
    if (point) { Lab.goStep(4); openReplay(point, idx); }
  });

  // Graph axis
  $('select-axis-x').addEventListener('change', () => Lab.renderChart());
  $('select-axis-y').addEventListener('change', () => Lab.renderChart());

  // Replay
  $('btn-replay-close').addEventListener('click', () => closeReplay(false));

  // Quiz
  $('btn-quiz-submit').addEventListener('click', () => Lab.submitQuiz());
  $('btn-quiz-retry').addEventListener('click', () => {
    $('quiz-feedback').textContent = '';
    $('quiz-feedback').className = 'quiz__feedback';
  });

  // Summary
  $('btn-export-png').addEventListener('click', () => exportSummaryPng());
  $('btn-summary-back').addEventListener('click', () => { renderDashboard(); showPage('page-dashboard'); });

  // Modal
  $('btn-modal-cancel').addEventListener('click', () => hideModal());
  $('btn-modal-confirm').addEventListener('click', () => {
    const h = modalConfirmHandler;
    hideModal();
    if (typeof h === 'function') h();
  });
  $('modal-overlay').addEventListener('click', (e) => { if (e.target === $('modal-overlay')) hideModal(); });

  // หยุด engine เมื่อสลับแท็บเพื่อประหยัดพลังงาน
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (Lab.engine) Lab.engine.stop();
      if (welcomeEngine) welcomeEngine.stop();
      if (replayEngine) replayEngine.stop();
    } else if (appState.settings.animationEnabled) {
      if (!$('page-welcome').hidden) startWelcomeParticles();
      if (!$('page-lab').hidden && !$('lab-main').hidden && Lab.engine) Lab.engine.start();
      if (!$('lab-replay').hidden && replayEngine) replayEngine.start();
    }
  });

  window.addEventListener('resize', () => {
    if (Lab.engine && !$('page-lab').hidden && !$('lab-main').hidden) { Lab.engine.resize(); Lab.recompute(); }
  });
}

function init() {
  appState = Storage.load();
  renderStudentBadge();
  applyAnimationSetting();
  renderDashboard();
  if (typeof Chart === 'undefined') { $('graph-fallback').hidden = false; }
  wireEvents();
  showPage('page-welcome');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
