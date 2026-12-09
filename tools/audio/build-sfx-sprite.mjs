/**
 * R6 V4 111클립 SFX & Foley 오디오 스프라이트 생성기.
 * - 자체 DSP 합성(고정 시드 mulberry32) + 자작 WAV + ../bgm CC0 1.0 포리만 사용한다(출처 표기 부담 0).
 * - 출력: public/assets/audio/sfx-sprite.{webm,m4a,json} (단일 파일 <= 400KB).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const BGM_SOURCE_DIR = process.env.BGM_SOURCE_DIR
  ? resolve(process.env.BGM_SOURCE_DIR)
  : resolve(REPO_ROOT, '../bgm');
const OUT_DIR = join(REPO_ROOT, 'public/assets/audio');
const TMP_DIR = join(REPO_ROOT, '.local-audio/tmp-sfx');

const SR = 44100;
const PADDING_SEC = 0.04;

// 결정적 PRNG (mulberry32)
let seed = 0x5eed1234;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const mkBuf = sec => new Float32Array(Math.max(1, Math.ceil(sec * SR)));
const noteHz = name => {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  if (!m) throw new Error(`Invalid note: ${name}`);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0);
  const midi = 12 * (Number(m[3]) + 1) + base;
  return 440 * 2 ** ((midi - 69) / 12);
};

function fmSweep(out, t0, dur, c0, c1, mRatio, idx0, idx1, { amp = 0.5, atkMs = 3, decPow = 2.0 } = {}) {
  const start = Math.floor(t0 * SR);
  const len = Math.min(out.length - start, Math.floor(dur * SR));
  const atkSamples = Math.max(1, Math.floor((atkMs / 1000) * SR));
  let phC = 0;
  let phM = 0;
  for (let i = 0; i < len; i++) {
    const p = i / Math.max(1, len);
    const fc = c0 * (c1 / c0) ** p;
    const idx = idx0 + (idx1 - idx0) * p;
    phC += (2 * Math.PI * fc) / SR;
    phM += (2 * Math.PI * fc * mRatio) / SR;
    const atk = Math.min(1, i / atkSamples);
    const env = atk * Math.max(0, 1 - p) ** decPow;
    out[start + i] += amp * env * Math.sin(phC + idx * Math.sin(phM));
  }
}

function svfNoise(out, t0, dur, mode, f0, f1, Q, { amp = 0.25, atkMs = 3, decPow = 1.8 } = {}) {
  const start = Math.floor(t0 * SR);
  const len = Math.min(out.length - start, Math.floor(dur * SR));
  const atkSamples = Math.max(1, Math.floor((atkMs / 1000) * SR));
  let low = 0;
  let band = 0;
  for (let i = 0; i < len; i++) {
    const p = i / Math.max(1, len);
    const f = Math.min(SR * 0.42, Math.max(25, f0 * (f1 / f0) ** p));
    const fc = 2 * Math.sin((Math.PI * f) / SR);
    const n = rnd() * 2 - 1;
    const high = n - low - band / Math.max(0.5, Q);
    band += fc * high;
    low += fc * band;
    const sig = mode === 'lp' ? low : mode === 'hp' ? high : band;
    const atk = Math.min(1, i / atkSamples);
    const env = atk * Math.max(0, 1 - p) ** decPow;
    out[start + i] += amp * sig * env;
  }
}

function modal(out, t0, f0, partials, { amp = 0.4, atkMs = 3 } = {}) {
  const start = Math.floor(t0 * SR);
  const atkSec = atkMs / 1000;
  for (const [ratio, a, decSec] of partials) {
    const f = f0 * ratio;
    if (f > SR / 2.2) continue;
    const len = Math.min(out.length - start, Math.floor(decSec * 5 * SR));
    const ph = rnd() * Math.PI * 2;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const atk = Math.min(1, t / Math.max(0.0005, atkSec));
      out[start + i] += amp * a * atk * Math.exp(-t / decSec) * Math.sin(2 * Math.PI * f * t + ph);
    }
  }
}

function softClip(buf, drive = 1.4) {
  const norm = Math.tanh(drive);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = Math.tanh(drive * buf[i]) / norm;
  }
}

function biquad(buf, type, freq, Q = 0.707, gainDb = 0) {
  const w0 = (2 * Math.PI * Math.min(freq, SR * 0.45)) / SR;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * Math.max(0.2, Q));
  const A = 10 ** (gainDb / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === 'peaking') {
    b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
  } else if (type === 'highshelf') {
    const s = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cos + s);
    b1 = -2 * A * ((A - 1) + (A + 1) * cos);
    b2 = A * ((A + 1) + (A - 1) * cos - s);
    a0 = (A + 1) - (A - 1) * cos + s;
    a1 = 2 * ((A - 1) - (A + 1) * cos);
    a2 = (A + 1) - (A - 1) * cos - s;
  }
  const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0, na1 = a1 / a0, na2 = a2 / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x0 = buf[i];
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    buf[i] = y0;
  }
}

function sharedRoom(x, wet = 0.12) {
  if (wet <= 0) return x;
  const preDelay = Math.floor(0.008 * SR);
  const combs = [614, 653, 702, 746].map(d => ({ buf: new Float32Array(d), i: 0, fb: 0.68, lp: 0 }));
  const aps = [556, 441].map(d => ({ buf: new Float32Array(d), i: 0 }));
  const y = new Float32Array(x.length);
  for (let n = 0; n < x.length; n++) {
    const inS = n >= preDelay ? x[n - preDelay] : 0;
    let s = 0;
    for (const c of combs) {
      const o = c.buf[c.i];
      c.lp = o * 0.57 + c.lp * 0.43;
      c.buf[c.i] = inS + c.lp * c.fb;
      c.i = (c.i + 1) % c.buf.length;
      s += o;
    }
    s *= 0.25;
    for (const a of aps) {
      const o = a.buf[a.i];
      const v = s + o * 0.5;
      a.buf[a.i] = v;
      a.i = (a.i + 1) % a.buf.length;
      s = o - v * 0.5;
    }
    y[n] = x[n] * (1 - wet) + s * wet;
  }
  return y;
}

function finishClip(raw, { wet = 0.1, peakDb = -12 } = {}) {
  const y = sharedRoom(raw, wet);
  let peak = 0;
  for (const v of y) peak = Math.max(peak, Math.abs(v));
  const targetLin = 10 ** (peakDb / 20);
  const g = peak > 1e-6 ? targetLin / peak : 1;
  const fadeIn = Math.floor(0.002 * SR);
  const fadeOut = Math.floor(0.01 * SR);
  const out = new Float32Array(y.length);
  for (let i = 0; i < y.length; i++) {
    let env = 1;
    if (i < fadeIn) env *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeIn));
    if (i > y.length - fadeOut) env *= 0.5 * (1 - Math.cos((Math.PI * (y.length - i)) / fadeOut));
    out[i] = Math.max(-0.98, Math.min(0.98, y[i] * g * env));
  }
  return out;
}

function loadSourceClip(relPath, startSec, durSec) {
  const full = join(BGM_SOURCE_DIR, relPath);
  if (!existsSync(full)) return null;
  try {
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-ss', String(startSec), '-t', String(durSec), '-i', full, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'],
      { maxBuffer: 16 * 1024 * 1024 },
    );
    const floats = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
    let peak = 0;
    for (const v of floats) peak = Math.max(peak, Math.abs(v));
    if (peak > 1e-5) {
      for (let i = 0; i < floats.length; i++) floats[i] /= peak;
    }
    return floats;
  } catch {
    return null;
  }
}

function mixInto(dst, src, atSec, amp = 0.5) {
  if (!src) return;
  const start = Math.floor(atSec * SR);
  const fade = Math.min(Math.floor(0.015 * SR), Math.floor(src.length / 4));
  for (let i = 0; i < src.length && start + i < dst.length; i++) {
    let env = 1;
    if (i < fade) env *= i / fade;
    if (i > src.length - fade) env *= (src.length - i) / fade;
    dst[start + i] += src[i] * amp * env;
  }
}

// 외부 CC0/자작 원천 클립 로드 (../bgm 존재 시 품질 블렌드, 부재 시 DSP 단독 생성)
const srcUiTap = loadSourceClip('5_합성효과음_자체제작/ui-tap.wav', 0, 0.1);
const srcToggleOn = loadSourceClip('5_합성효과음_자체제작/ui-toggle-on.wav', 0, 0.22);
const srcToggleOff = loadSourceClip('5_합성효과음_자체제작/ui-toggle-off.wav', 0, 0.22);
const srcSheetOpen = loadSourceClip('5_합성효과음_자체제작/sheet-open.wav', 0, 0.22);
const srcSheetClose = loadSourceClip('5_합성효과음_자체제작/sheet-close.wav', 0, 0.22);
const srcSitWood = loadSourceClip('5_합성효과음_자체제작/sit-wood.wav', 0, 0.18);
const srcPlaceCard = loadSourceClip('5_합성효과음_자체제작/place-card.wav', 0, 0.5);
const srcReaction = loadSourceClip('5_합성효과음_자체제작/reaction-sent.wav', 0, 0.55);
const srcEnterChime = loadSourceClip('5_합성효과음_자체제작/enter-chime.wav', 0, 0.85);
const srcExitChime = loadSourceClip('5_합성효과음_자체제작/exit-chime.wav', 0, 1.4);
const srcDocent = loadSourceClip('5_합성효과음_자체제작/docent-greet.wav', 0, 0.52);
const srcCheer = loadSourceClip('5_합성효과음_자체제작/emote-cheer.wav', 0, 1.2);
const srcPop2 = loadSourceClip('5_합성효과음_자체제작/bubble-pop-2.wav', 0, 0.07);
const srcPop4 = loadSourceClip('5_합성효과음_자체제작/bubble-pop-4.wav', 0, 0.07);
const srcPop5 = loadSourceClip('5_합성효과음_자체제작/bubble-pop-5.wav', 0, 0.07);
const cc0Page1 = loadSourceClip('4_효과음/종이/[쪽 넘김] 151220__owlstorm__page-turn-1.wav', 0.05, 0.26);
const cc0Page2 = loadSourceClip('4_효과음/종이/[쪽 넘김] 151221__owlstorm__page-turn-2.wav', 0.08, 0.26);
const cc0Door = loadSourceClip('3_생활소리/[문] 406593__stubb__door-close-4_soft_near_mono.wav', 0.02, 0.14);
const cc0Cloth = loadSourceClip('4_효과음/옷/[천 스침] 435829__sonicquinn__fabric-sofa-rubbing-wooshes_stereosp_96000.wav', 0.25, 0.24);
const cc0Clap = loadSourceClip('4_효과음/박수/[한 사람 박수] 404539__inspectorj__clap-single-12.wav', 0, 0); // intentionally NOT used (CC BY)
void cc0Clap;
const cc0Applause = loadSourceClip('4_효과음/박수/[작은 박수] 196097__peridactyloptrix__applause-polite-short-echoey-space.wav', 0.3, 1.5);
const cc0Step = loadSourceClip('4_효과음/발소리/[나무·걷기] 273374__sturmankin__wood_10a_startassneakers_walk.wav', 0.35, 0.28);
const cc0Clock = loadSourceClip('3_생활소리/[시계] 790019__nox_sound__foley_object_clock_old_tick_sequence_stereo.wav', 0.12, 0.03);

const clips = [];
function addClip(id, buf) {
  clips.push({ id, buf });
}

// 1. 전투 타워 6종 × 4단계 (56클립)
// 1-1. rail (w1..4 × r1..3 = 12)
const RAIL_MUL = [0.97, 1.0, 1.025];
const RAIL_ATK = [1.8, 2.5, 3.2];
const RAIL_DUR = [0.062, 0.068, 0.072, 0.105];
const RAIL_PEAK = [-13.5, -13.0, -12.5, -11.0];
for (let w = 1; w <= 4; w++) {
  for (let r = 1; r <= 3; r++) {
    const m = RAIL_MUL[r - 1];
    const atkMs = RAIL_ATK[r - 1];
    const x = mkBuf(RAIL_DUR[w - 1]);
    if (w === 1) {
      fmSweep(x, 0, 0.052, 1950 * m, 920 * m, 2.0, 1.4, 0.2, { amp: 0.55, atkMs, decPow: 2.4 });
      svfNoise(x, 0, 0.022, 'bp', 2400 * m, 1700 * m, 2.2, { amp: 0.22, atkMs: 2, decPow: 2.0 });
    } else if (w === 2) {
      fmSweep(x, 0, 0.05, 1840 * m, 860 * m, 2.0, 1.4, 0.2, { amp: 0.48, atkMs, decPow: 2.3 });
      fmSweep(x, 0.008, 0.048, 2120 * m, 980 * m, 2.0, 1.2, 0.2, { amp: 0.32, atkMs, decPow: 2.3 });
      fmSweep(x, 0, 0.035, 520, 320, 1.0, 0.4, 0, { amp: 0.2, atkMs: 2, decPow: 2.0 });
      svfNoise(x, 0, 0.028, 'bp', 2500 * m, 1650 * m, 2.0, { amp: 0.22, atkMs: 2 });
    } else if (w === 3) {
      fmSweep(x, 0, 0.01, 980 * m, 1550 * m, 1.5, 0.6, 0.1, { amp: 0.18, atkMs: 1.5 });
      fmSweep(x, 0.006, 0.058, 1720 * m, 820 * m, 2.41, 2.0, 0.3, { amp: 0.52, atkMs, decPow: 2.2 });
      svfNoise(x, 0.005, 0.032, 'bp', 2600 * m, 1550 * m, 1.8, { amp: 0.24, atkMs: 2 });
      biquad(x, 'lowpass', 3800);
    } else {
      fmSweep(x, 0, 0.014, 680 * m, 2350 * m, 1.5, 1.0, 0.2, { amp: 0.24, atkMs: 2 });
      const low = mkBuf(RAIL_DUR[w - 1]);
      fmSweep(low, 0.01, 0.048, 235, 112, 1.0, 0.5, 0, { amp: 0.45, atkMs: 2 });
      softClip(low, 1.35);
      for (let i = 0; i < x.length; i++) x[i] += low[i];
      fmSweep(x, 0.01, 0.078, 1880 * m, 690 * m, 1.5, 2.7, 0.25, { amp: 0.58, atkMs: 2, decPow: 2.0 });
      svfNoise(x, 0.01, 0.055, 'bp', 2200 * m, 1150 * m, 1.6, { amp: 0.28, atkMs: 2 });
    }
    biquad(x, 'highpass', w === 4 ? 95 : 280);
    biquad(x, 'lowpass', 4400);
    addClip(`fire.rail.w${w}.r${r}`, finishClip(x, { wet: 0.05, peakDb: RAIL_PEAK[w - 1] }));
  }
}

// 1-2. mortar (w1..4 × r1..2 = 8)
const MOR_MUL = [0.97, 1.03];
const MOR_DUR = [0.125, 0.14, 0.155, 0.175];
const MOR_PEAK = [-11.5, -11.0, -10.5, -10.0];
for (let w = 1; w <= 4; w++) {
  for (let r = 1; r <= 2; r++) {
    const m = MOR_MUL[r - 1];
    const x = mkBuf(MOR_DUR[w - 1]);
    if (w === 1) {
      fmSweep(x, 0, 0.115, 155 * m, 62 * m, 1.0, 0.25, 0, { amp: 0.72, atkMs: 4, decPow: 1.9 });
      svfNoise(x, 0, 0.072, 'lp', 460, 200, 1.1, { amp: 0.28, atkMs: 3 });
    } else if (w === 2) {
      fmSweep(x, 0, 0.13, 142 * m, 54 * m, 1.0, 0.3, 0, { amp: 0.72, atkMs: 4, decPow: 1.8 });
      softClip(x, 1.4);
      modal(x, 0, 310, [[1, 0.22, 0.03], [1.92, 0.1, 0.02]], { amp: 0.35, atkMs: 2 });
      svfNoise(x, 0, 0.088, 'lp', 500, 180, 1.2, { amp: 0.3, atkMs: 3 });
    } else if (w === 3) {
      fmSweep(x, 0, 0.13, 135 * m, 52 * m, 1.0, 0.3, 0, { amp: 0.65, atkMs: 4, decPow: 1.8 });
      fmSweep(x, 0.016, 0.12, 150 * m, 58 * m, 1.0, 0.25, 0, { amp: 0.45, atkMs: 4, decPow: 1.9 });
      softClip(x, 1.5);
      fmSweep(x, 0, 0.065, 220, 140, 1.0, 0.2, 0, { amp: 0.22, atkMs: 3 });
      svfNoise(x, 0, 0.105, 'lp', 540, 180, 1.1, { amp: 0.32, atkMs: 3 });
    } else {
      fmSweep(x, 0, 0.13, 128 * m, 48 * m, 1.0, 0.3, 0, { amp: 0.62, atkMs: 4, decPow: 1.8 });
      fmSweep(x, 0.014, 0.12, 140 * m, 52 * m, 1.0, 0.3, 0, { amp: 0.4, atkMs: 4, decPow: 1.8 });
      fmSweep(x, 0.028, 0.12, 152 * m, 56 * m, 1.0, 0.3, 0, { amp: 0.32, atkMs: 4, decPow: 1.8 });
      softClip(x, 1.65);
      modal(x, 0, 280, [[1, 0.18, 0.035]], { amp: 0.3, atkMs: 2 });
      svfNoise(x, 0, 0.13, 'lp', 620, 160, 1.1, { amp: 0.34, atkMs: 3 });
    }
    biquad(x, 'highpass', 38);
    biquad(x, 'lowpass', 1650);
    addClip(`fire.mortar.w${w}.r${r}`, finishClip(x, { wet: 0.11, peakDb: MOR_PEAK[w - 1] }));
  }
}

// 1-3. cryo (w1..4 × r1..2 = 8)
const CRYO_DUR = [0.165, 0.185, 0.205, 0.22];
const CRYO_PEAK = [-14.0, -13.5, -13.0, -12.5];
for (let w = 1; w <= 4; w++) {
  for (let r = 1; r <= 2; r++) {
    const m = r === 1 ? 0.985 : 1.015;
    const x = mkBuf(CRYO_DUR[w - 1]);
    if (w === 1) {
      modal(x, 0, 1175 * m, [[1, 0.42, 0.085], [2.76, 0.16, 0.05]], { amp: 0.5, atkMs: 8 });
      svfNoise(x, 0, 0.14, 'bp', 5200 * m, 3800 * m, 2.5, { amp: 0.26, atkMs: 10, decPow: 1.7 });
    } else if (w === 2) {
      modal(x, 0, 1175 * m, [[1, 0.4, 0.095], [2.76, 0.14, 0.05]], { amp: 0.45, atkMs: 8 });
      modal(x, 0.012, 1760 * m, [[1, 0.35, 0.095]], { amp: 0.4, atkMs: 8 });
      svfNoise(x, 0, 0.16, 'bp', 5800 * m, 3600 * m, 2.0, { amp: 0.29, atkMs: 10, decPow: 1.7 });
    } else if (w === 3) {
      modal(x, 0, 1047 * m, [[1, 0.32, 0.105]], { amp: 0.5, atkMs: 7 });
      modal(x, 0.014, 1568 * m, [[1, 0.24, 0.105]], { amp: 0.5, atkMs: 7 });
      modal(x, 0.028, 2349 * m, [[1, 0.16, 0.105]], { amp: 0.5, atkMs: 7 });
      for (const ct of [0.022, 0.054, 0.092]) {
        svfNoise(x, ct, 0.005, 'hp', 5600, 6200, 1.5, { amp: 0.1, atkMs: 1 });
      }
      svfNoise(x, 0, 0.18, 'bp', 6000 * m, 4000 * m, 2.0, { amp: 0.28, atkMs: 10 });
    } else {
      modal(x, 0, 880 * m, [[1, 0.24, 0.11]], { amp: 0.45, atkMs: 8 });
      modal(x, 0, 1320 * m, [[1, 0.28, 0.11]], { amp: 0.45, atkMs: 8 });
      modal(x, 0.012, 1760 * m, [[1, 0.24, 0.11]], { amp: 0.45, atkMs: 8 });
      modal(x, 0.024, 2640 * m, [[1, 0.18, 0.11]], { amp: 0.45, atkMs: 8 });
      svfNoise(x, 0, 0.195, 'bp', 6400 * m, 4200 * m, 1.8, { amp: 0.32, atkMs: 10 });
    }
    biquad(x, 'highpass', 650);
    biquad(x, 'peaking', 3000, 1.2, -6);
    biquad(x, 'lowpass', 9500);
    addClip(`fire.cryo.w${w}.r${r}`, finishClip(x, { wet: 0.13, peakDb: CRYO_PEAK[w - 1] }));
  }
}

// 1-4. prism (w1..4 × r1..2 = 8)
const PRI_DUR = [0.145, 0.165, 0.185, 0.215];
const PRI_PEAK = [-13.5, -13.0, -12.5, -12.0];
for (let w = 1; w <= 4; w++) {
  for (let r = 1; r <= 2; r++) {
    const m = r === 1 ? 0.985 : 1.015;
    const x = mkBuf(PRI_DUR[w - 1]);
    if (w === 1) {
      fmSweep(x, 0, 0.115, 880 * m, 1320 * m, 2.0, 0.9, 0.1, { amp: 0.42, atkMs: 6 });
      modal(x, 0.052, 2640 * m, [[1, 0.22, 0.045]], { amp: 0.45, atkMs: 3 });
    } else if (w === 2) {
      fmSweep(x, 0, 0.125, 880 * m, 1320 * m, 2.0, 0.9, 0.1, { amp: 0.4, atkMs: 6 });
      fmSweep(x, 0, 0.125, 886 * m, 1329 * m, 2.0, 0.8, 0.1, { amp: 0.25, atkMs: 6 });
      modal(x, 0.044, 2350 * m, [[1, 0.18, 0.045]], { amp: 0.42, atkMs: 3 });
      modal(x, 0.088, 2960 * m, [[1, 0.14, 0.045]], { amp: 0.42, atkMs: 3 });
    } else if (w === 3) {
      for (const f of [784, 1175, 1568]) {
        fmSweep(x, 0, 0.13, f * m, f * 1.45 * m, 1.5, 1.1, 0.15, { amp: 0.24, atkMs: 7 });
      }
      [2350, 2960, 3520].forEach((f, idx) => {
        modal(x, 0.038 * (idx + 1), f * m, [[1, 0.16 - idx * 0.03, 0.045]], { amp: 0.4, atkMs: 3 });
      });
    } else {
      fmSweep(x, 0, 0.09, 440, 440, 1.0, 0.2, 0, { amp: 0.22, atkMs: 8 });
      fmSweep(x, 0, 0.09, 660, 660, 1.0, 0.2, 0, { amp: 0.18, atkMs: 8 });
      for (const f of [880, 1320, 1760, 2640]) {
        fmSweep(x, 0, 0.15, f * m, f * 1.35 * m, 1.5, 1.0, 0.15, { amp: 0.18, atkMs: 7 });
      }
      [2400, 2960, 3520, 4186].forEach((f, idx) => {
        modal(x, 0.032 * (idx + 1), f * m, [[1, 0.14, 0.04]], { amp: 0.36, atkMs: 3 });
      });
      svfNoise(x, 0.01, 0.15, 'bp', 3800, 4400, 4.0, { amp: 0.15, atkMs: 10 });
    }
    biquad(x, 'highpass', 380);
    biquad(x, 'lowpass', 5600);
    addClip(`fire.prism.w${w}.r${r}`, finishClip(x, { wet: 0.14, peakDb: PRI_PEAK[w - 1] }));
  }
}

// 1-5. hangar (w1..4 × r1..3 = 12)
const HAN_MUL = [0.96, 1.0, 1.04];
const HAN_DUR = [0.078, 0.084, 0.09, 0.098];
const HAN_PEAK = [-14.5, -14.0, -13.5, -13.0];
for (let w = 1; w <= 4; w++) {
  for (let r = 1; r <= 3; r++) {
    const m = HAN_MUL[r - 1];
    const x = mkBuf(HAN_DUR[w - 1]);
    if (w === 1) {
      svfNoise(x, 0, 0.048, 'bp', 780 * m, 1060 * m, 2.5, { amp: 0.28, atkMs: 5 });
      fmSweep(x, 0.008, 0.058, 680 * m, 920 * m, 1.0, 0.2, 0, { amp: 0.45, atkMs: 4, decPow: 2.2 });
    } else if (w === 2) {
      svfNoise(x, 0, 0.058, 'bp', 720 * m, 1120 * m, 2.3, { amp: 0.28, atkMs: 5 });
      fmSweep(x, 0.004, 0.048, 640 * m, 860 * m, 1.0, 0.2, 0, { amp: 0.4, atkMs: 4 });
      fmSweep(x, 0.022, 0.048, 780 * m, 1040 * m, 1.0, 0.2, 0, { amp: 0.3, atkMs: 4 });
    } else if (w === 3) {
      if (cc0Clock) mixInto(x, cc0Clock, 0, 0.3);
      else svfNoise(x, 0, 0.012, 'bp', 1250, 1250, 3.0, { amp: 0.22, atkMs: 2 });
      fmSweep(x, 0.004, 0.068, 600 * m, 660 * m, 1.0, 0.15, 0, { amp: 0.24, atkMs: 5 });
      fmSweep(x, 0.004, 0.068, 900 * m, 990 * m, 1.0, 0.15, 0, { amp: 0.2, atkMs: 5 });
      fmSweep(x, 0.012, 0.052, 700 * m, 980 * m, 1.0, 0.2, 0, { amp: 0.35, atkMs: 4 });
    } else {
      modal(x, 0, 1320 * m, [[1, 0.22, 0.022]], { amp: 0.35, atkMs: 2 });
      for (const f of [560, 740, 980]) {
        fmSweep(x, 0.004, 0.072, f * m, f * 1.15 * m, 1.0, 0.2, 0, { amp: 0.2, atkMs: 5 });
      }
      fmSweep(x, 0.014, 0.052, 760 * m, 1080 * m, 1.0, 0.2, 0, { amp: 0.34, atkMs: 4 });
    }
    biquad(x, 'highpass', 320);
    biquad(x, 'lowpass', 2400);
    addClip(`fire.hangar.w${w}.r${r}`, finishClip(x, { wet: 0.05, peakDb: HAN_PEAK[w - 1] }));
  }
}

// 1-6. bastion (w1..4 × r1..2 = 8)
const BAS_DUR = [0.155, 0.175, 0.195, 0.22];
const BAS_PEAK = [-12.0, -11.5, -11.0, -10.5];
for (let w = 1; w <= 4; w++) {
  for (let r = 1; r <= 2; r++) {
    const m = r === 1 ? 0.98 : 1.02;
    const x = mkBuf(BAS_DUR[w - 1]);
    if (w === 1) {
      fmSweep(x, 0, 0.13, 260 * m, 145 * m, 1.5, 1.2, 0.1, { amp: 0.62, atkMs: 4 });
      softClip(x, 1.3);
      svfNoise(x, 0.004, 0.11, 'bp', 440, 200, 1.4, { amp: 0.26, atkMs: 4 });
      mixInto(x, cc0Cloth, 0.005, 0.16);
    } else if (w === 2) {
      fmSweep(x, 0, 0.14, 240 * m, 135 * m, 1.5, 1.2, 0.1, { amp: 0.56, atkMs: 4 });
      fmSweep(x, 0.008, 0.13, 360 * m, 200 * m, 1.0, 0.5, 0, { amp: 0.32, atkMs: 4 });
      softClip(x, 1.4);
      modal(x, 0.012, 520, [[1, 0.24, 0.1]], { amp: 0.36, atkMs: 6 });
      svfNoise(x, 0.004, 0.13, 'bp', 460, 200, 1.4, { amp: 0.26, atkMs: 4 });
    } else if (w === 3) {
      fmSweep(x, 0, 0.16, 215 * m, 125 * m, 1.5, 1.2, 0.1, { amp: 0.58, atkMs: 4 });
      softClip(x, 1.5);
      svfNoise(x, 0, 0.15, 'bp', 500, 220, 2.2, { amp: 0.28, atkMs: 5 });
      fmSweep(x, 0.01, 0.13, 520, 520, 1.0, 0.1, 0, { amp: 0.16, atkMs: 8 });
      fmSweep(x, 0.01, 0.13, 780, 780, 1.0, 0.1, 0, { amp: 0.14, atkMs: 8 });
    } else {
      fmSweep(x, 0, 0.185, 195 * m, 118 * m, 1.5, 1.2, 0.1, { amp: 0.56, atkMs: 4 });
      fmSweep(x, 0.01, 0.165, 292 * m, 177 * m, 1.0, 0.6, 0, { amp: 0.34, atkMs: 5 });
      softClip(x, 1.6);
      svfNoise(x, 0, 0.175, 'bp', 580, 185, 2.0, { amp: 0.3, atkMs: 6 });
      for (const f of [392, 587, 784]) {
        modal(x, 0.014, f, [[1, 0.15, 0.11]], { amp: 0.28, atkMs: 14 });
      }
    }
    biquad(x, 'highpass', 115);
    biquad(x, 'lowpass', 2200);
    addClip(`fire.bastion.w${w}.r${r}`, finishClip(x, { wet: 0.13, peakDb: BAS_PEAK[w - 1] }));
  }
}

// 2. areaImpact 3종 (7클립)
for (let r = 1; r <= 3; r++) {
  const m = [0.96, 1.0, 1.04][r - 1];
  const x = mkBuf(0.26);
  fmSweep(x, 0, 0.195, 112 * m, 42 * m, 1.0, 0.4, 0, { amp: 0.78, atkMs: 3, decPow: 1.8 });
  softClip(x, 1.8);
  svfNoise(x, 0, 0.22, 'lp', 980, 260, 1.1, { amp: 0.42, atkMs: 3 });
  svfNoise(x, 0.004, 0.07, 'bp', 1150, 750, 2.0, { amp: 0.14, atkMs: 2 });
  biquad(x, 'lowpass', 2200);
  addClip(`impact.shell.r${r}`, finishClip(x, { wet: 0.12, peakDb: -10.0 }));
}
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 0.97 : 1.03;
  const x = mkBuf(0.195);
  fmSweep(x, 0, 0.175, 86 * m, 46 * m, 1.0, 0.2, 0, { amp: 0.65, atkMs: 14, decPow: 1.7 });
  svfNoise(x, 0, 0.15, 'lp', 340, 140, 1.0, { amp: 0.26, atkMs: 10 });
  addClip(`impact.aftershock.r${r}`, finishClip(x, { wet: 0.12, peakDb: -14.0 }));
}
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 0.97 : 1.03;
  const x = mkBuf(0.13);
  fmSweep(x, 0, 0.11, 122 * m, 78 * m, 1.5, 0.3, 0.1, { amp: 0.45, atkMs: 18 });
  svfNoise(x, 0, 0.105, 'bp', 440, 280, 1.6, { amp: 0.25, atkMs: 12 });
  addClip(`impact.zone.r${r}`, finishClip(x, { wet: 0.1, peakDb: -17.0 }));
}

// 3. 전략 / 건설 7종 (10클립)
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 1.0 : 1.03;
  const x = mkBuf(0.21);
  mixInto(x, srcSitWood, 0, 0.42);
  mixInto(x, cc0Door, 0.01, 0.35);
  fmSweep(x, 0, 0.09, 210 * m, 130 * m, 1.0, 0.2, 0, { amp: 0.45, atkMs: 3 });
  modal(x, 0.035, 620 * m, [[1, 0.35, 0.06], [2.4, 0.12, 0.03]], { amp: 0.38, atkMs: 2 });
  addClip(`tower.build.r${r}`, finishClip(x, { wet: 0.14, peakDb: -10.5 }));
}
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 1.0 : 1.02;
  const x = mkBuf(0.26);
  mixInto(x, srcPop4, 0, 0.28);
  modal(x, 0, noteHz('A5') * m, [[1, 0.45, 0.08], [2.76, 0.15, 0.04]], { amp: 0.4, atkMs: 2 });
  modal(x, 0.055, noteHz('D6') * m, [[1, 0.55, 0.11], [2.76, 0.18, 0.05]], { amp: 0.45, atkMs: 2 });
  addClip(`tower.upgrade.r${r}`, finishClip(x, { wet: 0.18, peakDb: -10.0 }));
}
{
  const x = mkBuf(0.42);
  ['D5', 'F#5', 'A5'].forEach((n, i) => {
    modal(x, i * 0.065, noteHz(n), [[1, 0.5, 0.14], [2.76, 0.18, 0.06]], { amp: 0.42, atkMs: 2 });
  });
  addClip('tower.stage.form', finishClip(x, { wet: 0.2, peakDb: -9.0 }));
}
{
  const x = mkBuf(0.68);
  mixInto(x, cc0Clock, 0, 0.25);
  ['D5', 'F#5', 'A5', 'D6'].forEach((n, i) => {
    modal(x, i * 0.075, noteHz(n), [[1, 0.55, 0.19], [2.76, 0.22, 0.08], [5.4, 0.08, 0.04]], { amp: 0.4, atkMs: 2 });
  });
  svfNoise(x, 0.15, 0.35, 'bp', 2800, 4200, 2.5, { amp: 0.12, atkMs: 20 });
  addClip('tower.stage.weapon', finishClip(x, { wet: 0.22, peakDb: -7.5 }));
}
{
  const x = mkBuf(0.26);
  mixInto(x, srcSheetClose, 0, 0.22);
  modal(x, 0.01, noteHz('D6'), [[1, 0.45, 0.08], [3.1, 0.15, 0.04]], { amp: 0.38, atkMs: 2 });
  modal(x, 0.075, noteHz('A5'), [[1, 0.5, 0.1], [3.1, 0.15, 0.05]], { amp: 0.38, atkMs: 2 });
  addClip('tower.sell', finishClip(x, { wet: 0.18, peakDb: -11.0 }));
}
{
  const x = mkBuf(0.22);
  mixInto(x, srcSheetClose, 0, 0.25);
  modal(x, 0.01, noteHz('F#5'), [[1, 0.45, 0.08]], { amp: 0.36, atkMs: 3 });
  modal(x, 0.07, noteHz('D5'), [[1, 0.5, 0.1]], { amp: 0.36, atkMs: 3 });
  addClip('tower.undo', finishClip(x, { wet: 0.18, peakDb: -11.5 }));
}
{
  const x = mkBuf(0.85);
  mixInto(x, srcEnterChime, 0, 0.45);
  ['D5', 'F#5', 'A5', 'D6', 'F#6'].forEach((n, i) => {
    modal(x, i * 0.085, noteHz(n), [[1, 0.48, 0.22], [3.0, 0.12, 0.07]], { amp: 0.36, atkMs: 2 });
  });
  addClip('tower.unlocked', finishClip(x, { wet: 0.24, peakDb: -7.5 }));
}
{
  const x = mkBuf(0.56);
  mixInto(x, srcPlaceCard, 0, 0.38);
  mixInto(x, srcReaction, 0.04, 0.32);
  modal(x, 0.04, noteHz('A5'), [[1, 0.4, 0.16]], { amp: 0.36, atkMs: 3 });
  modal(x, 0.12, noteHz('E6'), [[1, 0.45, 0.22], [2.76, 0.14, 0.08]], { amp: 0.36, atkMs: 3 });
  addClip('relic.pick', finishClip(x, { wet: 0.24, peakDb: -8.0 }));
}

// 4. 보스 / 처치 / 위기 7종 (15클립)
for (let r = 1; r <= 3; r++) {
  const src = [srcPop2, srcPop4, srcPop5][r - 1];
  const m = [0.96, 1.0, 1.05][r - 1];
  const x = mkBuf(0.07);
  mixInto(x, src, 0, 0.45);
  fmSweep(x, 0, 0.055, 860 * m, 1280 * m, 1.0, 0.1, 0, { amp: 0.42, atkMs: 2, decPow: 2.4 });
  biquad(x, 'lowpass', 3400);
  addClip(`kill.r${r}`, finishClip(x, { wet: 0.05, peakDb: -16.0 }));
}
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 1.0 : 1.03;
  const x = mkBuf(0.15);
  fmSweep(x, 0, 0.075, 740 * m, 1110 * m, 1.5, 0.3, 0, { amp: 0.45, atkMs: 2 });
  modal(x, 0.045, 1480 * m, [[1, 0.45, 0.07], [2.5, 0.14, 0.03]], { amp: 0.4, atkMs: 2 });
  addClip(`kill.elite.r${r}`, finishClip(x, { wet: 0.16, peakDb: -12.0 }));
}
{
  const x = mkBuf(0.68);
  fmSweep(x, 0, 0.24, 140, 48, 1.0, 0.4, 0, { amp: 0.68, atkMs: 3, decPow: 1.8 });
  softClip(x, 1.5);
  ['C5', 'G5', 'C6'].forEach((n, i) => {
    modal(x, 0.06 + i * 0.06, noteHz(n), [[1, 0.45, 0.22], [2.0, 0.14, 0.09]], { amp: 0.38, atkMs: 3 });
  });
  mixInto(x, cc0Applause, 0.12, 0.22);
  addClip('kill.boss', finishClip(x, { wet: 0.2, peakDb: -7.0 }));
}
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 1.0 : 0.96;
  const x = mkBuf(0.31);
  mixInto(x, cc0Door, 0, 0.48);
  fmSweep(x, 0, 0.14, 196 * m, 147 * m, 1.0, 0.15, 0, { amp: 0.55, atkMs: 6 });
  fmSweep(x, 0.11, 0.16, 165 * m, 131 * m, 1.0, 0.1, 0, { amp: 0.48, atkMs: 8 });
  biquad(x, 'lowpass', 480);
  addClip(`leak.r${r}`, finishClip(x, { wet: 0.14, peakDb: -9.0 }));
}
{
  const x = mkBuf(0.52);
  mixInto(x, srcDocent, 0, 0.38);
  ['C5', 'E5', 'G5'].forEach((n, i) => {
    modal(x, i * 0.085, noteHz(n), [[1, 0.48, 0.16], [2.76, 0.12, 0.05]], { amp: 0.38, atkMs: 3 });
  });
  addClip('wave.complete', finishClip(x, { wet: 0.2, peakDb: -8.5 }));
}
{
  const x = mkBuf(0.76);
  fmSweep(x, 0, 0.22, 165, 110, 1.0, 0.3, 0, { amp: 0.58, atkMs: 8, decPow: 1.8 });
  fmSweep(x, 0.28, 0.36, 196, 130, 1.0, 0.3, 0, { amp: 0.62, atkMs: 8, decPow: 1.6 });
  modal(x, 0.28, 392, [[1, 0.28, 0.24], [1.5, 0.16, 0.18]], { amp: 0.32, atkMs: 12 });
  biquad(x, 'lowpass', 950);
  addClip('milestone', finishClip(x, { wet: 0.22, peakDb: -8.0 }));
}
{
  const x = mkBuf(0.34);
  modal(x, 0, 260, [[1, 0.5, 0.16], [1.88, 0.24, 0.1], [2.95, 0.1, 0.06]], { amp: 0.5, atkMs: 5 });
  biquad(x, 'lowpass', 1200);
  addClip('boss.skill.stance', finishClip(x, { wet: 0.18, peakDb: -11.5 }));
}
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 1.0 : 1.04;
  const x = mkBuf(0.18);
  modal(x, 0, 1760 * m, [[1, 0.42, 0.07], [2.1, 0.2, 0.04]], { amp: 0.45, atkMs: 2 });
  svfNoise(x, 0, 0.045, 'bp', 3400, 1800, 2.2, { amp: 0.25, atkMs: 2 });
  addClip(`boss.skill.ward.r${r}`, finishClip(x, { wet: 0.16, peakDb: -11.5 }));
}
{
  const x = mkBuf(0.32);
  modal(x, 0, noteHz('C5'), [[1, 0.42, 0.14]], { amp: 0.4, atkMs: 10 });
  modal(x, 0.08, noteHz('E5'), [[1, 0.45, 0.16]], { amp: 0.4, atkMs: 10 });
  addClip('boss.skill.mend', finishClip(x, { wet: 0.2, peakDb: -11.5 }));
}
{
  const x = mkBuf(0.38);
  mixInto(x, cc0Step, 0, 0.32);
  fmSweep(x, 0.04, 0.26, 392, 523, 1.5, 0.25, 0.1, { amp: 0.4, atkMs: 12 });
  biquad(x, 'lowpass', 1800);
  addClip('boss.skill.escort', finishClip(x, { wet: 0.18, peakDb: -11.5 }));
}

// 5. 퀴즈 / 버닝 4종 (10클립)
for (let s = 1; s <= 6; s++) {
  const ratio = [1, 1.0595, 1.1225, 1.1892, 1.2599, 1.3348][s - 1];
  const dur = 0.24 + (s - 1) * 0.016;
  const x = mkBuf(dur);
  modal(x, 0, noteHz('D5') * ratio, [[1, 0.55, 0.11], [2.76, 0.18, 0.045]], { amp: 0.48, atkMs: 2 });
  modal(x, 0.065, noteHz('F#5') * ratio, [[1, 0.62, 0.14], [2.76, 0.22, 0.06]], { amp: 0.52, atkMs: 2 });
  if (s >= 5) {
    modal(x, 0.11, noteHz('D6') * (s === 6 ? 1.122 : 1.0), [[1, 0.42, 0.14], [3.0, 0.14, 0.05]], { amp: 0.4, atkMs: 2 });
  }
  addClip(`quiz.correct.s${s}`, finishClip(x, { wet: 0.18, peakDb: -6.0 }));
}
{
  const x = mkBuf(0.29);
  fmSweep(x, 0, 0.13, 330, 325, 1.0, 0.05, 0, { amp: 0.5, atkMs: 8, decPow: 1.6 });
  fmSweep(x, 0.11, 0.16, 262, 258, 1.0, 0.05, 0, { amp: 0.52, atkMs: 8, decPow: 1.5 });
  biquad(x, 'lowpass', 950);
  addClip('quiz.wrong', finishClip(x, { wet: 0.16, peakDb: -10.0 }));
}
{
  const x = mkBuf(0.22);
  mixInto(x, cc0Page1, 0, 0.42);
  modal(x, 0.02, noteHz('D5'), [[1, 0.35, 0.09]], { amp: 0.32, atkMs: 4 });
  addClip('quiz.skipped', finishClip(x, { wet: 0.14, peakDb: -12.0 }));
}
for (let t = 1; t <= 2; t++) {
  const x = mkBuf(t === 1 ? 0.48 : 0.6);
  mixInto(x, cc0Cloth, 0, 0.28);
  svfNoise(x, 0, 0.24, 'bp', 700, 2600, 1.5, { amp: 0.2, atkMs: 12 });
  ['E5', 'B5', ...(t === 2 ? ['E6'] : [])].forEach((n, i) => {
    modal(x, 0.04 + i * 0.065, noteHz(n), [[1, 0.5, 0.2], [2.76, 0.18, 0.08]], { amp: 0.42, atkMs: 3 });
  });
  addClip(`quiz.burning.t${t}`, finishClip(x, { wet: 0.22, peakDb: -6.5 }));
}

// 6. 전역 UI 8종 (10클립)
for (let r = 1; r <= 2; r++) {
  const m = r === 1 ? 1.0 : 1.03;
  const x = mkBuf(0.1);
  mixInto(x, srcUiTap, 0, 0.52);
  modal(x, 0, noteHz('D6') * m, [[1, 0.38, 0.032], [2.76, 0.12, 0.015]], { amp: 0.35, atkMs: 1.5 });
  addClip(`ui.tap.r${r}`, finishClip(x, { wet: 0.08, peakDb: -14.0 }));
}
{
  const x = mkBuf(0.22);
  mixInto(x, srcToggleOn, 0, 0.5);
  modal(x, 0, noteHz('A5'), [[1, 0.4, 0.07]], { amp: 0.35, atkMs: 2 });
  modal(x, 0.06, noteHz('D6'), [[1, 0.45, 0.09]], { amp: 0.38, atkMs: 2 });
  addClip('ui.toggle.on', finishClip(x, { wet: 0.14, peakDb: -13.0 }));
}
{
  const x = mkBuf(0.22);
  mixInto(x, srcToggleOff, 0, 0.5);
  modal(x, 0, noteHz('D6'), [[1, 0.4, 0.07]], { amp: 0.35, atkMs: 2 });
  modal(x, 0.06, noteHz('A5'), [[1, 0.45, 0.09]], { amp: 0.38, atkMs: 2 });
  addClip('ui.toggle.off', finishClip(x, { wet: 0.14, peakDb: -13.0 }));
}
{
  const x = mkBuf(0.24);
  mixInto(x, srcSheetOpen, 0, 0.45);
  mixInto(x, cc0Cloth, 0, 0.22);
  svfNoise(x, 0, 0.2, 'bp', 700, 2400, 1.4, { amp: 0.24, atkMs: 8 });
  addClip('ui.sheet.open', finishClip(x, { wet: 0.1, peakDb: -15.0 }));
}
{
  const x = mkBuf(0.22);
  mixInto(x, srcSheetClose, 0, 0.45);
  svfNoise(x, 0, 0.18, 'bp', 2200, 650, 1.4, { amp: 0.24, atkMs: 8 });
  addClip('ui.sheet.close', finishClip(x, { wet: 0.1, peakDb: -15.0 }));
}
for (let r = 1; r <= 2; r++) {
  const src = r === 1 ? cc0Page1 : cc0Page2;
  const x = mkBuf(0.26);
  mixInto(x, src, 0, 0.65);
  svfNoise(x, 0.01, 0.14, 'bp', 1400, 3400, 1.6, { amp: 0.18, atkMs: 6 });
  biquad(x, 'highpass', 350);
  biquad(x, 'lowpass', 5500);
  addClip(`ui.page.r${r}`, finishClip(x, { wet: 0.1, peakDb: -13.5 }));
}
{
  const x = mkBuf(0.28);
  mixInto(x, srcPop4, 0, 0.36);
  mixInto(x, srcReaction, 0.02, 0.38);
  modal(x, 0.02, noteHz('F#5'), [[1, 0.42, 0.1]], { amp: 0.36, atkMs: 2 });
  modal(x, 0.075, noteHz('D6'), [[1, 0.48, 0.14]], { amp: 0.38, atkMs: 2 });
  addClip('ui.card.known', finishClip(x, { wet: 0.18, peakDb: -11.5 }));
}
{
  const x = mkBuf(0.14);
  mixInto(x, cc0Door, 0, 0.38);
  fmSweep(x, 0, 0.04, 240, 210, 1.0, 0.1, 0, { amp: 0.42, atkMs: 3 });
  fmSweep(x, 0.06, 0.05, 200, 175, 1.0, 0.1, 0, { amp: 0.36, atkMs: 3 });
  biquad(x, 'lowpass', 650);
  addClip('ui.blocked', finishClip(x, { wet: 0.1, peakDb: -14.0 }));
}

// 7. 결과 팡파르 3종 (3클립)
{
  const x = mkBuf(1.55);
  mixInto(x, srcEnterChime, 0, 0.36);
  ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => {
    modal(x, i * 0.11, noteHz(n), [[1, 0.55, 0.35 + i * 0.12], [2.0, 0.16, 0.14]], { amp: 0.42, atkMs: 3 });
  });
  addClip('result.clear', finishClip(x, { wet: 0.24, peakDb: -7.5 }));
}
{
  const x = mkBuf(2.1);
  mixInto(x, srcCheer, 0.15, 0.32);
  mixInto(x, cc0Applause, 0.28, 0.35);
  ['C5', 'E5', 'G5', 'C6', 'E6'].forEach((n, i) => {
    modal(x, i * 0.095, noteHz(n), [[1, 0.55, 0.38 + i * 0.12], [2.0, 0.18, 0.16], [3.0, 0.08, 0.08]], { amp: 0.44, atkMs: 3 });
  });
  addClip('result.newBest', finishClip(x, { wet: 0.24, peakDb: -6.5 }));
}
{
  const x = mkBuf(1.4);
  mixInto(x, srcExitChime, 0, 0.34);
  ['A4', 'G4', 'E4', 'D4'].forEach((n, i) => {
    modal(x, i * 0.18, noteHz(n), [[1, 0.48, 0.35]], { amp: 0.38, atkMs: 8 });
  });
  modal(x, 0.56, noteHz('A4'), [[1, 0.32, 0.48]], { amp: 0.32, atkMs: 12 });
  addClip('result.defeat', finishClip(x, { wet: 0.24, peakDb: -9.0 }));
}

// 패딩 결합 및 WAV/WebM/M4A/JSON 출력
const padSamples = Math.floor(PADDING_SEC * SR);
let totalSamples = 0;
for (const c of clips) totalSamples += c.buf.length + padSamples;

const master = new Float32Array(totalSamples);
const manifestClips = {};
let cursor = 0;
for (const c of clips) {
  master.set(c.buf, cursor);
  manifestClips[c.id] = {
    startSec: Number((cursor / SR).toFixed(4)),
    durationSec: Number((c.buf.length / SR).toFixed(4)),
  };
  cursor += c.buf.length + padSamples;
}

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(TMP_DIR, { recursive: true });
const wavPath = join(TMP_DIR, 'sfx-sprite-master.wav');

const pcm = Buffer.alloc(44 + master.length * 2);
pcm.write('RIFF', 0);
pcm.writeUInt32LE(36 + master.length * 2, 4);
pcm.write('WAVEfmt ', 8);
pcm.writeUInt32LE(16, 16);
pcm.writeUInt16LE(1, 20);
pcm.writeUInt16LE(1, 22);
pcm.writeUInt32LE(SR, 24);
pcm.writeUInt32LE(SR * 2, 28);
pcm.writeUInt16LE(2, 32);
pcm.writeUInt16LE(16, 34);
pcm.write('data', 36);
pcm.writeUInt32LE(master.length * 2, 40);
for (let i = 0; i < master.length; i++) {
  const v = Math.max(-1, Math.min(1, master[i]));
  pcm.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
}
writeFileSync(wavPath, pcm);

const webmPath = join(OUT_DIR, 'sfx-sprite.webm');
const m4aPath = join(OUT_DIR, 'sfx-sprite.m4a');
const jsonPath = join(OUT_DIR, 'sfx-sprite.json');

execFileSync('ffmpeg', [
  '-y', '-v', 'error', '-i', wavPath,
  '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '38k', '-vbr', 'on', '-compression_level', '10',
  webmPath,
]);
execFileSync('ffmpeg', [
  '-y', '-v', 'error', '-i', wavPath,
  '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '52k', '-movflags', '+faststart',
  m4aPath,
]);

writeFileSync(
  jsonPath,
  JSON.stringify(
    {
      version: 1,
      sampleRate: SR,
      paddingMs: Math.round(PADDING_SEC * 1000),
      clipCount: clips.length,
      clips: manifestClips,
    },
    null,
    2,
  ),
);

rmSync(TMP_DIR, { recursive: true, force: true });

const webmKb = (statSync(webmPath).size / 1024).toFixed(1);
const m4aKb = (statSync(m4aPath).size / 1024).toFixed(1);
const jsonKb = (statSync(jsonPath).size / 1024).toFixed(1);
console.log(
  `[audio:build-sfx] 클립 ${clips.length}개 생성 완료 | webm: ${webmKb}KB | m4a: ${m4aKb}KB | json: ${jsonKb}KB | 원천: ${existsSync(BGM_SOURCE_DIR) ? '외부CC0+자체DSP' : '자체DSP'}`,
);
