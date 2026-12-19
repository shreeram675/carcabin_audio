import JSZip from 'jszip';
import { DEFAULT_PRESETS, MIC_PROFILES, VEHICLE_PROFILES } from '../audio/presets';
import type { CarAudioParams } from '../audio/types';

export interface ExtensionFile {
  path: string;
  language: 'json' | 'javascript' | 'html' | 'css' | 'markdown';
  description: string;
  content: string;
}

function buildManifestJson(): string {
  return JSON.stringify(
    {
      manifest_version: 3,
      name: 'CabinMic — Car Audio & Vibe Studio',
      version: '1.6.0',
      description:
        'Ultra-realistic dual-way car speaker DSP with head-shadowed stereo crosstalk, tight cabin IR, glass-filtered rain/thunder/highway vibes, and silent-when-paused gating across all Chrome tabs.',
      permissions: ['storage', 'tabCapture', 'offscreen', 'activeTab', 'scripting'],
      host_permissions: ['<all_urls>'],
      background: {
        service_worker: 'background.js',
      },
      content_scripts: [
        {
          matches: ['<all_urls>'],
          js: ['dspCore.js', 'content.js'],
          run_at: 'document_start',
          all_frames: true,
        },
      ],
      action: {
        default_popup: 'popup.html',
        default_title: 'CabinMic',
        default_icon: {
          '16': 'icons/icon16.png',
          '48': 'icons/icon48.png',
          '128': 'icons/icon128.png',
        },
      },
      icons: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    null,
    2
  );
}

function buildDspCoreJs(): string {
  return `// CabinMic Shared Web Audio DSP Core (v1.6.0)
// Dual-way door-woofer + delayed windshield-tweeter crossover, head-shadowed symmetrical
// stereo crosstalk, physically-modeled tight cabin RT60 IR (normalize=false),
// exterior-to-cabin glass-filtered ambience, and strict signal-gated silence when paused.

(function () {
  if (globalThis.CabinMicDSP) return;

  const MIC_PROFILES = ${JSON.stringify(MIC_PROFILES, null, 2)};

  function makeRng(seedStart) {
    let seed = seedStart % 2147483647;
    if (seed <= 0) seed += 2147483646;
    return () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  }

  function applyLoopCrossfade(buffer, fadeSec) {
    const fadeLen = Math.min(Math.floor(buffer.sampleRate * fadeSec), Math.floor(buffer.length * 0.16));
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < fadeLen; i++) {
        const a = i / fadeLen;
        const tailIdx = data.length - fadeLen + i;
        data[i] = data[i] * Math.sin(a * Math.PI * 0.5) + data[tailIdx] * Math.cos(a * Math.PI * 0.5);
      }
    }
  }

  function addRainWashAndDrops(left, right, sr, rand, washGain, dampCoeff, dropCount, dropAmpScale) {
    const length = left.length;
    const channels = [left, right];
    const durationSec = length / sr;
    for (let ch = 0; ch < 2; ch++) {
      const data = channels[ch];
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let roofLp1 = 0, roofLp2 = 0, glassLp = 0, glassHp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const w = rand() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.055;
        b6 = w * 0.115926;
        const gust = 0.88 + 0.12 * Math.sin(2 * Math.PI * (t / durationSec) * 1 + ch * 0.55);
        roofLp1 += dampCoeff * (pink - roofLp1);
        roofLp2 += dampCoeff * 0.65 * (roofLp1 - roofLp2);
        glassLp += 0.24 * (pink - glassLp);
        glassHp += 0.035 * (glassLp - glassHp);
        data[i] += (roofLp2 * 1.15 + (glassLp - glassHp) * 0.42) * washGain * gust;
      }
    }
    for (let d = 0; d < dropCount; d++) {
      const start = Math.floor(rand() * (length - Math.floor(sr * 0.06)));
      const isRoof = rand() < 0.52;
      const amp = (isRoof ? 0.03 + rand() * 0.07 : 0.022 + rand() * 0.055) * dropAmpScale;
      const len = Math.floor((isRoof ? 0.014 + rand() * 0.026 : 0.004 + rand() * 0.011) * sr);
      const pan = rand();
      const gL = Math.cos(pan * Math.PI * 0.5), gR = Math.sin(pan * Math.PI * 0.5);
      const cut = isRoof ? 0.05 + rand() * 0.07 : 0.26 + rand() * 0.34;
      const hpCut = isRoof ? 0.012 : 0.09;
      let lp = 0, hp = 0;
      for (let j = 0; j < len; j++) {
        const idx = start + j;
        if (idx >= length) break;
        lp += cut * ((rand() * 2 - 1) - lp);
        hp += hpCut * (lp - hp);
        const env = Math.min(1, j / Math.max(4, sr * 0.0005)) * Math.exp(-j / (len * 0.22));
        const s = (lp - hp) * env * amp;
        left[idx] += s * gL; right[idx] += s * gR;
      }
    }
  }

  function addThunderClap(left, right, sr, rand, startSec, durationSec, amplitude, pan) {
    const startIdx = Math.floor(startSec * sr);
    const len = Math.floor(durationSec * sr);
    const gainL = Math.cos((pan + 1) * Math.PI * 0.25);
    const gainR = Math.sin((pan + 1) * Math.PI * 0.25);
    let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0;
    let cL = 0, cR = 0, chL = 0, chR = 0, rL = 0, rR = 0;
    const e1 = 0.20 + rand() * 0.13, e2 = 0.44 + rand() * 0.16, e3 = 0.68 + rand() * 0.12;
    for (let j = 0; j < len; j++) {
      const idx = startIdx + j;
      if (idx >= left.length) break;
      const t = j / len;
      const crackEnv = Math.exp(-Math.pow((t - 0.045) / 0.028, 2)) * 0.55;
      const rollEnv = (Math.exp(-Math.pow((t - 0.095) / 0.055, 2)) * 0.92
        + 0.68 * Math.exp(-Math.pow((t - e1) / 0.09, 2))
        + 0.48 * Math.exp(-Math.pow((t - e2) / 0.14, 2))
        + 0.28 * Math.exp(-Math.pow((t - e3) / 0.16, 2))
        + Math.exp(-t * 2.5) * (1 - Math.exp(-t * 32)) * 0.52)
        * (0.74 + 0.26 * Math.sin(t * 22 + Math.sin(t * 9) * 1.4)) * amplitude;
      const cut = Math.max(0.009, 0.088 * Math.pow(1 - t, 1.5) + 0.009);
      const nL = rand() * 2 - 1, nR = rand() * 2 - 1;
      cL += 0.14 * (nL - cL); chL += 0.02 * (cL - chL);
      cR += 0.14 * (nR - cR); chR += 0.02 * (cR - chR);
      lpL1 += cut * (nL - lpL1); lpL2 += cut * 0.85 * (lpL1 - lpL2);
      lpR1 += cut * (nR - lpR1); lpR2 += cut * 0.85 * (lpR1 - lpR2);
      rL += 0.0065 * (nL - rL); rR += 0.0065 * (nR - rR);
      left[idx] += ((lpL2 * 1.05 + rL * 4.4) * rollEnv + (cL - chL) * crackEnv * amplitude) * gainL;
      right[idx] += ((lpR2 * 1.05 + rR * 4.4) * rollEnv + (cR - chR) * crackEnv * amplitude) * gainR;
    }
  }

  function addPassingCarWhoosh(left, right, sr, rand, startSec, durationSec, amp, dir, wetRoad) {
    const startIdx = Math.floor(startSec * sr);
    const len = Math.floor(durationSec * sr);
    let lpL = 0, lpR = 0, szL = 0, szR = 0, shL = 0, shR = 0;
    for (let j = 0; j < len; j++) {
      const idx = startIdx + j;
      if (idx >= left.length) break;
      const t = j / len;
      const env = Math.pow(Math.sin(t * Math.PI), 2.8);
      const pan = dir === 1 ? 0.1 + t * 0.8 : 0.9 - t * 0.8;
      const doppler = 1.18 - t * 0.42;
      const cut = (0.025 + env * 0.11) * doppler;
      const nL = rand() * 2 - 1, nR = rand() * 2 - 1;
      lpL += cut * (nL - lpL); lpR += cut * (nR - lpR);
      let wL = lpL * 1.25, wR = lpR * 1.25;
      if (wetRoad) {
        szL += 0.22 * doppler * (nL - szL); shL += 0.04 * (szL - shL);
        szR += 0.22 * doppler * (nR - szR); shR += 0.04 * (szR - shR);
        wL += (szL - shL) * 0.6; wR += (szR - shR) * 0.6;
      }
      left[idx] += wL * env * amp * Math.cos(pan * Math.PI * 0.5);
      right[idx] += wR * env * amp * Math.sin(pan * Math.PI * 0.5);
    }
  }

  function addWiperSweep(left, right, sr, rand, startSec, sweepDurSec, amp, forward) {
    const startIdx = Math.floor(startSec * sr);
    const len = Math.floor(sweepDurSec * sr);
    let lp = 0, hpPrev = 0;
    for (let j = 0; j < len; j++) {
      const idx = startIdx + j;
      if (idx >= left.length) break;
      const t = j / len;
      const bodyEnv = Math.sin(t * Math.PI);
      const glide = Math.pow(bodyEnv, 0.72);
      const thudStart = Math.exp(-Math.pow((t - 0.035) / 0.022, 2)) * 0.62;
      const thudEnd = Math.exp(-Math.pow((t - 0.965) / 0.022, 2)) * 0.42;
      lp += (0.042 + bodyEnv * 0.036) * ((rand() * 2 - 1) - lp);
      const band = lp - hpPrev;
      hpPrev += 0.011 * (lp - hpPrev);
      const swoosh = band * glide * 0.85 + Math.sin(2 * Math.PI * 58 * (j / sr)) * (thudStart + thudEnd) * 0.16;
      const pan = forward ? 0.28 + t * 0.44 : 0.72 - t * 0.44;
      left[idx] += swoosh * amp * Math.cos(pan * Math.PI * 0.5);
      right[idx] += swoosh * amp * Math.sin(pan * Math.PI * 0.5);
    }
  }

  function createThunderBuffer(ctx) {
    const sr = ctx.sampleRate;
    const buffer = ctx.createBuffer(2, sr * 12, sr);
    const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
    const rand = makeRng(77419);
    addThunderClap(l, r, sr, rand, 0.8, 4.4, 0.56, -0.42);
    addThunderClap(l, r, sr, rand, 5.2, 3.8, 0.38, 0.52);
    addThunderClap(l, r, sr, rand, 8.3, 3.4, 0.48, 0.08);
    applyLoopCrossfade(buffer, 0.65);
    return buffer;
  }

  function createAmbienceBuffer(ctx, type) {
    if (type === 'none') return null;
    const sr = ctx.sampleRate;
    const duration = type === 'parked' ? 8 : 12;
    const length = sr * duration;
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    const rand = makeRng(
      type === 'thunderstorm' ? 30921 :
      type === 'wipers' ? 50113 :
      type === 'city-rain' ? 61201 :
      type === 'coastal' ? 88421 :
      type === 'summer-night' ? 92117 :
      type === 'highway' ? 44171 : 72133
    );

    if (type === 'rain') {
      addRainWashAndDrops(left, right, sr, rand, 0.96, 0.085, 290, 1.0);
    } else if (type === 'thunderstorm') {
      addRainWashAndDrops(left, right, sr, rand, 1.18, 0.115, 420, 1.25);
      addThunderClap(left, right, sr, rand, 0.7, 4.0, 0.42, -0.48);
      addThunderClap(left, right, sr, rand, 6.0, 4.4, 0.48, 0.38);
    } else if (type === 'wipers') {
      addRainWashAndDrops(left, right, sr, rand, 0.92, 0.09, 280, 0.95);
      addWiperSweep(left, right, sr, rand, 1.1, 0.62, 0.62, true);
      addWiperSweep(left, right, sr, rand, 1.78, 0.62, 0.56, false);
      addWiperSweep(left, right, sr, rand, 6.9, 0.62, 0.60, true);
      addWiperSweep(left, right, sr, rand, 7.58, 0.62, 0.54, false);
    } else if (type === 'city-rain') {
      addRainWashAndDrops(left, right, sr, rand, 0.82, 0.082, 220, 0.9);
      for (let ch = 0; ch < 2; ch++) {
        const d = ch === 0 ? left : right;
        let lp = 0;
        for (let i = 0; i < length; i++) { lp += 0.014 * ((rand() * 2 - 1) - lp); d[i] += lp * 0.18; }
      }
      addPassingCarWhoosh(left, right, sr, rand, 1.4, 2.5, 0.42, 1, true);
      addPassingCarWhoosh(left, right, sr, rand, 6.8, 2.8, 0.34, -1, true);
    } else if (type === 'highway') {
      for (let ch = 0; ch < 2; ch++) {
        const data = ch === 0 ? left : right;
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        let tireLp = 0, tireHp = 0, windLp = 0, windHp = 0;
        for (let i = 0; i < length; i++) {
          const t = i / sr, w = rand() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.055;
          b6 = w * 0.115926;
          const mod = 0.88 + 0.12 * Math.sin(2 * Math.PI * (t / duration) * 2 + ch * 0.65);
          tireLp += 0.042 * (pink - tireLp); tireHp += 0.006 * (tireLp - tireHp);
          windLp += 0.16 * (pink - windLp); windHp += 0.045 * (windLp - windHp);
          data[i] += (tireLp - tireHp) * 2.15 * mod + (windLp - windHp) * 0.34;
        }
      }
      for (let jSec = 2.4; jSec < duration - 1.0; jSec += 3.1) {
        const start = Math.floor(jSec * sr);
        for (let k = 0; k < Math.floor(sr * 0.055); k++) {
          const idx = start + k;
          if (idx >= length) break;
          const env = Math.sin((k / (sr * 0.055)) * Math.PI);
          const thump = Math.sin(2 * Math.PI * 68 * (k / sr)) * env * env * 0.022;
          left[idx] += thump; right[idx] += thump;
        }
      }
      addPassingCarWhoosh(left, right, sr, rand, 3.4, 2.0, 0.25, -1, false);
      addPassingCarWhoosh(left, right, sr, rand, 8.6, 1.9, 0.22, 1, false);
    } else if (type === 'coastal') {
      for (let ch = 0; ch < 2; ch++) {
        const data = ch === 0 ? left : right;
        let surfLp = 0, foamLp = 0, foamHp = 0;
        for (let i = 0; i < length; i++) {
          const t = i / sr, w = rand() * 2 - 1;
          const wave1 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 2 - 0.8 + ch * 0.3), 2.5);
          const wave2 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 1 + 1.1 - ch * 0.25), 1.9);
          const foam = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 2 - 1.15 + ch * 0.2), 3.4);
          surfLp += (0.018 + wave1 * 0.048) * (w - surfLp);
          foamLp += 0.14 * (w - foamLp); foamHp += 0.03 * (foamLp - foamHp);
          data[i] += surfLp * (0.24 + wave1 * 0.62 + wave2 * 0.32) * 0.44 + (foamLp - foamHp) * (0.05 + foam * 0.14);
        }
      }
    } else if (type === 'summer-night') {
      for (let ch = 0; ch < 2; ch++) {
        const data = ch === 0 ? left : right;
        let lp = 0;
        for (let i = 0; i < length; i++) { lp += 0.025 * ((rand() * 2 - 1) - lp); data[i] += lp * 0.095; }
      }
      const voices = [
        { freq: 3780, rate: 2.15, phase: 0.2, pan: 0.24, amp: 0.0085 },
        { freq: 4120, rate: 1.85, phase: 1.6, pan: 0.78, amp: 0.0072 },
        { freq: 3560, rate: 2.45, phase: 3.1, pan: 0.52, amp: 0.0058 },
      ];
      for (const v of voices) {
        for (let i = 0; i < length; i++) {
          const t = i / sr;
          const cycle = Math.sin(2 * Math.PI * v.rate * t + v.phase);
          const gate = cycle > 0.32 ? Math.pow((cycle - 0.32) / 0.68, 1.8) : 0;
          const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 26 * t);
          const tone = Math.sin(2 * Math.PI * v.freq * t) * 0.78 + Math.sin(2 * Math.PI * (v.freq * 1.012) * t + 0.7) * 0.22;
          const s = tone * gate * pulse * v.amp;
          left[i] += s * Math.cos(v.pan * Math.PI * 0.5);
          right[i] += s * Math.sin(v.pan * Math.PI * 0.5);
        }
      }
    } else if (type === 'parked') {
      for (let ch = 0; ch < 2; ch++) {
        const data = ch === 0 ? left : right;
        let lp1 = 0, lp2 = 0;
        for (let i = 0; i < length; i++) {
          const t = i / sr, w = rand() * 2 - 1;
          lp1 += 0.018 * (w - lp1); lp2 += 0.055 * (w - lp2);
          data[i] += (lp1 * 0.32 + (lp2 - lp1) * 0.09) * (0.9 + 0.1 * Math.sin(2 * Math.PI * (t / duration) * 2 + ch * 1.1));
        }
      }
    }

    applyLoopCrossfade(buffer, type === 'parked' ? 0.45 : 0.7);
    return buffer;
  }

  function ambienceGainFor(type, level) {
    const n = Math.max(0, Math.min(1, level / 100));
    if (type === 'thunderstorm') return n * n * 0.46 + n * 0.18;
    if (type === 'rain' || type === 'wipers') return n * n * 0.42 + n * 0.16;
    if (type === 'city-rain' || type === 'coastal') return n * n * 0.40 + n * 0.15;
    if (type === 'highway') return n * n * 0.36 + n * 0.14;
    if (type === 'summer-night') return n * n * 0.34 + n * 0.13;
    return n * n * 0.24 + n * 0.09;
  }

  function thunderGainFor(level) {
    const n = Math.max(0, Math.min(1, level / 100));
    return n * n * 0.64 + n * 0.22;
  }

  function makeSpeakerCurve(driveNorm) {
    const samples = 2048;
    const curve = new Float32Array(samples);
    const k = 1.0 + driveNorm * 1.65;
    const norm = Math.tanh(k);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh((x >= 0 ? x : x * (1 - driveNorm * 0.055)) * k) / norm;
    }
    return curve;
  }

  function makeRattleCurve(amount) {
    const samples = 1024;
    const curve = new Float32Array(samples);
    const k = 1.15 + amount * 4.2;
    const norm = Math.tanh(k);
    for (let i = 0; i < samples; i++) {
      curve[i] = Math.tanh(((i * 2) / samples - 1) * k) / norm;
    }
    return curve;
  }

  function createCarImpulseResponse(ctx, cabinSize) {
    const sizeNorm = Math.max(0, Math.min(1, cabinSize / 100));
    const duration = 0.08 + sizeNorm * 0.072;
    const sr = ctx.sampleRate;
    const length = Math.max(512, Math.floor(sr * duration));
    const impulse = ctx.createBuffer(2, length, sr);
    const rand = makeRng(419831);
    const left = impulse.getChannelData(0), right = impulse.getChannelData(1);

    const reflections = [
      [1.8, 0.56, 0.34, 0.08], [2.9, 0.62, 0.42, -0.11], [4.2, 0.52, 0.48, 0.14],
      [5.8, 0.46, 0.55, -0.13], [7.9, 0.38, 0.64, 0.16], [10.8, 0.31, 0.78, -0.18],
      [14.6, 0.25, 0.92, 0.19], [19.5, 0.19, 1.15, -0.17], [25.8, 0.14, 1.42, 0.15],
      [33.4, 0.09, 1.65, -0.12],
    ];
    const scale = 0.72 + sizeNorm * 0.62;
    for (const [ms, amp, spreadMs, skewMs] of reflections) {
      const baseCenter = (ms * scale * sr) / 1000;
      const skewSamples = (skewMs * sr) / 1000;
      const centerL = baseCenter + skewSamples, centerR = baseCenter - skewSamples;
      const sigma = Math.max(3.5, (spreadMs * sr) / 1000);
      const radius = Math.ceil(sigma * 2.5);
      const signR = rand() > 0.42 ? 1 : -1;
      for (let offset = -radius; offset <= radius; offset++) {
        const g = Math.exp(-(offset * offset) / (2 * sigma * sigma));
        const idxL = Math.floor(centerL + offset), idxR = Math.floor(centerR + offset);
        if (idxL >= 0 && idxL < length) left[idxL] += amp * g * (0.72 + 0.28 * (rand() * 2 - 1)) * 0.22;
        if (idxR >= 0 && idxR < length) right[idxR] += amp * g * (0.72 + 0.28 * (rand() * 2 - 1)) * 0.22 * signR;
      }
    }
    const preDelay = Math.floor(sr * 0.0028);
    let lowL = 0, lowR = 0, midL = 0, midR = 0, hiL = 0, hiR = 0;
    for (let i = preDelay; i < length; i++) {
      const t = (i - preDelay) / (length - preDelay);
      const envLow = Math.pow(1 - t, 1.9) * Math.exp(-t * 3.1);
      const envMid = Math.pow(1 - t, 2.5) * Math.exp(-t * 5.4);
      const envHi = Math.pow(1 - t, 3.2) * Math.exp(-t * 9.5);
      const nL = rand() * 2 - 1, nR = rand() * 2 - 1;
      lowL += 0.055 * (nL - lowL); lowR += 0.055 * (nR - lowR);
      midL += 0.19 * (nL - midL); midR += 0.19 * (nR - midR);
      hiL += 0.42 * (nL - hiL); hiR += 0.42 * (nR - hiR);
      left[i] += lowL * envLow * 0.44 + (midL - lowL) * envMid * 0.24 + (hiL - midL) * envHi * 0.09;
      right[i] += lowR * envLow * 0.44 + (midR - lowR) * envMid * 0.24 + (hiR - midR) * envHi * 0.09;
    }
    const normCh = (d) => {
      let mean = 0; for (let i = 0; i < d.length; i++) mean += d[i]; mean /= d.length;
      let e = 0; for (let i = 0; i < d.length; i++) { d[i] -= mean; e += d[i] * d[i]; }
      const g = e > 0 ? Math.min(3.2, 0.135 / Math.sqrt(e / d.length)) : 1;
      for (let i = 0; i < d.length; i++) d[i] *= g;
    };
    normCh(left); normCh(right);
    return impulse;
  }

  function createCarEngine(ctx, initialParams) {
    const input = ctx.createGain();
    const output = ctx.createGain();

    const signalAnalyser = ctx.createAnalyser();
    signalAnalyser.fftSize = 256;
    signalAnalyser.smoothingTimeConstant = 0.2;
    const signalScratch = new Float32Array(signalAnalyser.fftSize);

    const dryGain = ctx.createGain(), wetGain = ctx.createGain(), wetTrim = ctx.createGain();
    wetTrim.gain.value = 0.44;

    const subHPF = ctx.createBiquadFilter(); subHPF.type = 'highpass'; subHPF.Q.value = 0.71;
    const bassShelf = ctx.createBiquadFilter(); bassShelf.type = 'lowshelf';
    const bassPeak = ctx.createBiquadFilter(); bassPeak.type = 'peaking'; bassPeak.Q.value = 1.05;

    const wooferLPF = ctx.createBiquadFilter(); wooferLPF.type = 'lowpass'; wooferLPF.frequency.value = 2550; wooferLPF.Q.value = 0.62;
    const doorWarmth = ctx.createBiquadFilter(); doorWarmth.type = 'peaking'; doorWarmth.frequency.value = 185; doorWarmth.Q.value = 1.15;
    const seatAbsorption = ctx.createBiquadFilter(); seatAbsorption.type = 'peaking'; seatAbsorption.frequency.value = 390; seatAbsorption.Q.value = 0.85;
    const speakerShaper = ctx.createWaveShaper(); speakerShaper.oversample = '4x';
    const rattleFilter = ctx.createBiquadFilter(); rattleFilter.type = 'bandpass'; rattleFilter.frequency.value = 108; rattleFilter.Q.value = 1.6;
    const rattleShaper = ctx.createWaveShaper(); rattleShaper.oversample = '2x';
    const rattleGain = ctx.createGain();

    const tweeterHPF = ctx.createBiquadFilter(); tweeterHPF.type = 'highpass'; tweeterHPF.frequency.value = 2650; tweeterHPF.Q.value = 0.62;
    const tweeterDelay = ctx.createDelay(0.02); tweeterDelay.delayTime.value = 0.00125;
    const dashPresence = ctx.createBiquadFilter(); dashPresence.type = 'peaking'; dashPresence.frequency.value = 3400; dashPresence.Q.value = 0.9;
    const tweeterGain = ctx.createGain(); tweeterGain.gain.value = 0.84;

    const speakerSum = ctx.createGain();
    const speakerLPF = ctx.createBiquadFilter(); speakerLPF.type = 'lowpass'; speakerLPF.Q.value = 0.68;

    const splitter = ctx.createChannelSplitter(2), merger = ctx.createChannelMerger(2);
    const gDL = ctx.createGain(), gDR = ctx.createGain(), gCLR = ctx.createGain(), gCRL = ctx.createGain();
    const crossDelayLR = ctx.createDelay(0.01), crossDelayRL = ctx.createDelay(0.01);
    const headShadowLR = ctx.createBiquadFilter(); headShadowLR.type = 'lowpass'; headShadowLR.frequency.value = 3100; headShadowLR.Q.value = 0.65;
    const headShadowRL = ctx.createBiquadFilter(); headShadowRL.type = 'lowpass'; headShadowRL.frequency.value = 3100; headShadowRL.Q.value = 0.65;

    const convolver = ctx.createConvolver();
    convolver.normalize = false;
    const irTone = ctx.createBiquadFilter(); irTone.type = 'lowpass'; irTone.Q.value = 0.65;
    const irDirect = ctx.createGain(), irSend = ctx.createGain(), irReturn = ctx.createGain(), cabinBus = ctx.createGain();

    const micHPF = ctx.createBiquadFilter(); micHPF.type = 'highpass'; micHPF.Q.value = 0.71;
    const micBox = ctx.createBiquadFilter(); micBox.type = 'peaking'; micBox.Q.value = 1.05;
    const micPresence = ctx.createBiquadFilter(); micPresence.type = 'peaking';
    const micLPF = ctx.createBiquadFilter(); micLPF.type = 'lowpass'; micLPF.Q.value = 0.68;

    const wSplit = ctx.createChannelSplitter(2), wMerge = ctx.createChannelMerger(2);
    const msLL = ctx.createGain(), msLR = ctx.createGain(), msRL = ctx.createGain(), msRR = ctx.createGain();
    const micComp = ctx.createDynamicsCompressor(); micComp.knee.value = 18;
    const micMakeup = ctx.createGain();

    const ambienceGain = ctx.createGain(); ambienceGain.gain.value = 0;
    const thunderGain = ctx.createGain(); thunderGain.gain.value = 0;
    const vibeGateGain = ctx.createGain(); vibeGateGain.gain.value = 0;

    const ambGlassFilter = ctx.createBiquadFilter(); ambGlassFilter.type = 'lowpass'; ambGlassFilter.Q.value = 0.65;
    const ambDirectGain = ctx.createGain(); ambDirectGain.gain.value = 0.84;
    const ambSlapDelay = ctx.createDelay(0.05); ambSlapDelay.delayTime.value = 0.0085;
    const ambSlapFilter = ctx.createBiquadFilter(); ambSlapFilter.type = 'lowpass'; ambSlapFilter.frequency.value = 1900;
    const ambSlapGain = ctx.createGain(); ambSlapGain.gain.value = 0.22;
    const thunderGlassFilter = ctx.createBiquadFilter(); thunderGlassFilter.type = 'lowpass'; thunderGlassFilter.frequency.value = 620; thunderGlassFilter.Q.value = 0.62;

    const master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.2; limiter.knee.value = 6; limiter.ratio.value = 12; limiter.attack.value = 0.004; limiter.release.value = 0.14;

    input.connect(signalAnalyser);
    input.connect(dryGain); dryGain.connect(master);
    input.connect(wetTrim); wetTrim.connect(subHPF);
    subHPF.connect(bassShelf); bassShelf.connect(bassPeak);

    bassPeak.connect(wooferLPF); wooferLPF.connect(doorWarmth); doorWarmth.connect(seatAbsorption);
    seatAbsorption.connect(speakerShaper); speakerShaper.connect(speakerSum);
    bassPeak.connect(rattleFilter); rattleFilter.connect(rattleShaper); rattleShaper.connect(rattleGain); rattleGain.connect(speakerSum);

    bassPeak.connect(tweeterHPF); tweeterHPF.connect(tweeterDelay); tweeterDelay.connect(dashPresence);
    dashPresence.connect(tweeterGain); tweeterGain.connect(speakerSum);

    speakerSum.connect(speakerLPF);
    speakerLPF.connect(splitter);
    splitter.connect(gDL, 0); splitter.connect(crossDelayLR, 0); crossDelayLR.connect(headShadowLR); headShadowLR.connect(gCLR);
    splitter.connect(crossDelayRL, 1); crossDelayRL.connect(headShadowRL); headShadowRL.connect(gCRL); splitter.connect(gDR, 1);
    gDL.connect(merger, 0, 0); gCRL.connect(merger, 0, 0);
    gCLR.connect(merger, 0, 1); gDR.connect(merger, 0, 1);

    merger.connect(irDirect); irDirect.connect(cabinBus);
    merger.connect(irSend); irSend.connect(convolver); convolver.connect(irTone); irTone.connect(irReturn); irReturn.connect(cabinBus);

    cabinBus.connect(micHPF); micHPF.connect(micBox); micBox.connect(micPresence); micPresence.connect(micLPF);
    micLPF.connect(wSplit);
    wSplit.connect(msLL, 0); wSplit.connect(msLR, 0); wSplit.connect(msRL, 1); wSplit.connect(msRR, 1);
    msLL.connect(wMerge, 0, 0); msRL.connect(wMerge, 0, 0); msLR.connect(wMerge, 0, 1); msRR.connect(wMerge, 0, 1);
    wMerge.connect(micComp); micComp.connect(micMakeup); micMakeup.connect(wetGain);
    wetGain.connect(master);

    ambienceGain.connect(ambGlassFilter);
    ambGlassFilter.connect(ambDirectGain); ambDirectGain.connect(vibeGateGain);
    ambGlassFilter.connect(ambSlapDelay); ambSlapDelay.connect(ambSlapFilter); ambSlapFilter.connect(ambSlapGain); ambSlapGain.connect(vibeGateGain);

    thunderGain.connect(thunderGlassFilter); thunderGlassFilter.connect(vibeGateGain);
    vibeGateGain.connect(master);
    master.connect(limiter); limiter.connect(output);

    let lastSize = -1, lastDrive = -1;
    let ambSrc = null, ambType = 'none', thunderSrc = null, thunderBuf = null;
    const ambCache = new Map();

    let params = { ...initialParams };
    let bypassed = false;
    let playbackActive = false;
    let gateOpen = false;
    let lastSignalMs = 0;

    const OPEN_RMS = 0.0022;
    const CLOSE_RMS = 0.0012;
    const HOLD_MS = 600;

    function updateMix() {
      const now = ctx.currentTime;
      const wet = bypassed ? 0 : params.mix / 100;
      dryGain.gain.setTargetAtTime(Math.cos(wet * Math.PI * 0.5), now, 0.025);
      wetGain.gain.setTargetAtTime(wet === 0 ? 0 : Math.sin(wet * Math.PI * 0.5), now, 0.025);
    }

    function syncAmbienceSources() {
      const now = ctx.currentTime;
      const allowVibe = !bypassed && playbackActive;

      if (!allowVibe || params.ambienceType === 'none' || params.ambienceLevel <= 0) {
        ambienceGain.gain.setTargetAtTime(0, now, 0.09);
      } else {
        if (ambType !== params.ambienceType || !ambSrc) {
          if (ambSrc) { try { ambSrc.stop(); ambSrc.disconnect(); } catch {} ambSrc = null; }
          let buf = ambCache.get(params.ambienceType);
          if (buf === undefined) { buf = createAmbienceBuffer(ctx, params.ambienceType); ambCache.set(params.ambienceType, buf); }
          if (buf) {
            ambSrc = ctx.createBufferSource(); ambSrc.buffer = buf; ambSrc.loop = true;
            ambSrc.connect(ambienceGain); ambSrc.start(); ambType = params.ambienceType;
          }
        }
        ambienceGain.gain.setTargetAtTime(ambienceGainFor(params.ambienceType, params.ambienceLevel), now, 0.14);
      }

      const tLvl = Number(params.thunderLevel || 0);
      if (!allowVibe || tLvl <= 0) {
        thunderGain.gain.setTargetAtTime(0, now, 0.1);
      } else {
        if (!thunderSrc) {
          if (!thunderBuf) thunderBuf = createThunderBuffer(ctx);
          thunderSrc = ctx.createBufferSource(); thunderSrc.buffer = thunderBuf; thunderSrc.loop = true;
          thunderSrc.connect(thunderGain); thunderSrc.start();
        }
        thunderGain.gain.setTargetAtTime(thunderGainFor(tLvl), now, 0.16);
      }
    }

    const gateTimer = setInterval(() => {
      if (ctx.state !== 'running') return;
      const nowMs = performance.now();
      const ctxNow = ctx.currentTime;

      if (bypassed || !playbackActive) {
        if (gateOpen) {
          gateOpen = false;
          vibeGateGain.gain.setTargetAtTime(0, ctxNow, 0.12);
        }
        return;
      }

      signalAnalyser.getFloatTimeDomainData(signalScratch);
      let sum = 0;
      for (let i = 0; i < signalScratch.length; i++) {
        const s = signalScratch[i];
        sum += s * s;
      }
      const rms = Math.sqrt(sum / signalScratch.length);

      if (rms >= OPEN_RMS || (gateOpen && rms >= CLOSE_RMS)) {
        lastSignalMs = nowMs;
        if (!gateOpen) {
          gateOpen = true;
          vibeGateGain.gain.setTargetAtTime(1, ctxNow, 0.14);
        }
      } else if (gateOpen && nowMs - lastSignalMs > HOLD_MS) {
        gateOpen = false;
        vibeGateGain.gain.setTargetAtTime(0, ctxNow, 0.28);
      }
    }, 65);

    function applyParams(p) {
      params = { ...params, ...(p || {}) };
      const now = ctx.currentTime;
      const mic = MIC_PROFILES[params.micCharacter] || MIC_PROFILES.phone;
      const num = (v, fallback) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : fallback;
      };
      const cabinSize = Math.max(0, Math.min(100, num(params.cabinSize, 74)));
      const bassBoost = Math.max(0, Math.min(14, num(params.bassBoost, 5.2)));
      const bassFreq = Math.max(40, Math.min(120, num(params.bassFreq, 54)));
      const cabinBoxiness = Math.max(0, Math.min(100, num(params.cabinBoxiness, 18)));
      const speakerDrive = Math.max(0, Math.min(100, num(params.speakerDrive, 9)));
      const speakerCutoff = Math.max(5800, Math.min(18000, num(params.speakerCutoff, 14800)));
      const cabinBleed = Math.max(0, Math.min(100, num(params.cabinBleed, 36)));
      const micCompression = Math.max(0, Math.min(100, num(params.micCompression, 22)));
      const ambienceLevel = Math.max(0, Math.min(100, num(params.ambienceLevel, 0)));
      const thunderLevel = Math.max(0, Math.min(100, num(params.thunderLevel, 0)));
      const mix = Math.max(0, Math.min(100, num(params.mix, 100)));
      const outputGain = Math.max(0.1, Math.min(1.8, num(params.outputGain, 1.0)));

      params = {
        ...params,
        cabinSize,
        bassBoost,
        bassFreq,
        cabinBoxiness,
        speakerDrive,
        speakerCutoff,
        cabinBleed,
        micCompression,
        ambienceLevel,
        thunderLevel,
        mix,
        outputGain,
      };
      const sizeNorm = cabinSize / 100;

      subHPF.frequency.setTargetAtTime(28 + (1 - sizeNorm) * 20, now, 0.03);
      const effBass = Math.min(12.0, bassBoost);
      bassShelf.frequency.setTargetAtTime(params.bassFreq * 1.55, now, 0.03);
      bassShelf.gain.setTargetAtTime(effBass * 0.56, now, 0.03);
      bassPeak.frequency.setTargetAtTime(params.bassFreq, now, 0.03);
      bassPeak.gain.setTargetAtTime(effBass * 0.62, now, 0.03);

      const box = params.cabinBoxiness / 100;
      doorWarmth.gain.setTargetAtTime(box * 4.6, now, 0.03);
      seatAbsorption.gain.setTargetAtTime(-2.0 - box * 3.8, now, 0.03);
      dashPresence.gain.setTargetAtTime(box * 1.8 + 0.6, now, 0.03);
      tweeterDelay.delayTime.setTargetAtTime(0.00105 + sizeNorm * 0.0008, now, 0.03);

      const drive = params.speakerDrive / 100;
      if (Math.abs(drive - lastDrive) > 0.005) {
        speakerShaper.curve = makeSpeakerCurve(drive);
        rattleShaper.curve = makeRattleCurve(drive);
        lastDrive = drive;
      }
      rattleGain.gain.setTargetAtTime(drive * drive * 0.065, now, 0.03);
      speakerLPF.frequency.setTargetAtTime(Math.max(5800, params.speakerCutoff), now, 0.03);

      const cross = (params.cabinBleed / 100) * 0.44;
      const direct = 1 - cross * 0.35;
      const crossMs = (0.42 + sizeNorm * 0.28) / 1000;
      gDL.gain.setTargetAtTime(direct, now, 0.03);
      gDR.gain.setTargetAtTime(direct, now, 0.03);
      gCLR.gain.setTargetAtTime(cross, now, 0.03);
      gCRL.gain.setTargetAtTime(cross, now, 0.03);
      crossDelayLR.delayTime.setTargetAtTime(crossMs, now, 0.03);
      crossDelayRL.delayTime.setTargetAtTime(crossMs, now, 0.03);

      if (Math.abs(params.cabinSize - lastSize) > 2) {
        convolver.buffer = createCarImpulseResponse(ctx, params.cabinSize);
        lastSize = params.cabinSize;
      }
      irTone.frequency.setTargetAtTime(4800 + sizeNorm * 2800, now, 0.03);
      irDirect.gain.setTargetAtTime(0.68 - sizeNorm * 0.16, now, 0.03);
      irSend.gain.setTargetAtTime(0.72 + sizeNorm * 0.42, now, 0.03);
      irReturn.gain.setTargetAtTime(1.15, now, 0.03);

      const glassCut =
        params.vehicleType === 'luxury-sedan' ? 2600 :
        params.vehicleType === 'suv' ? 3600 :
        params.vehicleType === 'vintage' ? 4200 :
        params.vehicleType === 'coupe' ? 3100 : 3300;
      ambGlassFilter.frequency.setTargetAtTime(glassCut, now, 0.04);
      ambSlapDelay.delayTime.setTargetAtTime(0.0065 + sizeNorm * 0.006, now, 0.04);

      micHPF.frequency.setTargetAtTime(mic.highpassFreq, now, 0.03);
      micBox.frequency.setTargetAtTime(mic.boxFreq, now, 0.03);
      micBox.gain.setTargetAtTime(mic.boxGain, now, 0.03);
      micPresence.frequency.setTargetAtTime(mic.presenceFreq, now, 0.03);
      micPresence.gain.setTargetAtTime(mic.presenceGain, now, 0.03);
      micPresence.Q.setTargetAtTime(mic.presenceQ, now, 0.03);
      micLPF.frequency.setTargetAtTime(mic.lowpassFreq, now, 0.03);

      const width = Math.max(0.32, Math.min(1, mic.stereoWidth * (1 - (params.cabinBleed / 100) * 0.22)));
      const keep = 0.5 * (1 + width), blend = 0.5 * (1 - width);
      msLL.gain.setTargetAtTime(keep, now, 0.03); msLR.gain.setTargetAtTime(blend, now, 0.03);
      msRL.gain.setTargetAtTime(blend, now, 0.03); msRR.gain.setTargetAtTime(keep, now, 0.03);

      const comp = params.micCompression / 100;
      micComp.threshold.setTargetAtTime(-12 - comp * 16, now, 0.03);
      micComp.ratio.setTargetAtTime(1.5 + comp * 4.5, now, 0.03);
      micComp.attack.setTargetAtTime(0.016 + (1 - comp) * 0.022, now, 0.03);
      micComp.release.setTargetAtTime(0.15 + comp * 0.18, now, 0.03);
      micMakeup.gain.setTargetAtTime(1.68 + comp * 0.36, now, 0.03);

      master.gain.setTargetAtTime(bypassed ? 1 : params.outputGain, now, 0.03);

      updateMix();
      syncAmbienceSources();
    }

    function setBypassed(next) {
      bypassed = Boolean(next);
      master.gain.setTargetAtTime(bypassed ? 1 : params.outputGain, ctx.currentTime, 0.03);
      if (bypassed) {
        gateOpen = false;
        vibeGateGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
      }
      updateMix();
      syncAmbienceSources();
    }

    function setPlaybackActive(active) {
      playbackActive = Boolean(active);
      if (!playbackActive) {
        gateOpen = false;
        vibeGateGain.gain.setTargetAtTime(0, ctx.currentTime, 0.14);
      }
      syncAmbienceSources();
    }

    function dispose() {
      clearInterval(gateTimer);
      if (ambSrc) { try { ambSrc.stop(); ambSrc.disconnect(); } catch {} ambSrc = null; }
      if (thunderSrc) { try { thunderSrc.stop(); thunderSrc.disconnect(); } catch {} thunderSrc = null; }
      try { input.disconnect(); output.disconnect(); } catch {}
    }

    applyParams(initialParams);
    return { input, output, applyParams, setBypassed, setPlaybackActive, dispose };
  }

  globalThis.CabinMicDSP = { createCarEngine };
})();
`;
}

function buildContentJs(defaultParams: CarAudioParams): string {
  return `// CabinMic All-Tabs Content Script (v1.6.0)
// Automatically hooks <audio> and <video> elements across every tab and frame.
// Synced with your Chrome account via chrome.storage.sync.
// Keeps ambience & thunder completely silent whenever media is paused or quiet.

(function () {
  if (globalThis.__cabinMicContentLoaded) return;
  globalThis.__cabinMicContentLoaded = true;

  const DEFAULT_PARAMS = ${JSON.stringify(defaultParams, null, 2)};

  let globalEnabled = true;
  let tabCapturedByOffscreen = false;
  let currentParams = { ...DEFAULT_PARAMS };

  let audioCtx = null;
  let engine = null;
  const hookedElements = new WeakMap();
  const activeElements = new Set();

  function getLocalArea() {
    return chrome.storage && chrome.storage.local ? chrome.storage.local : null;
  }

  function getSyncArea() {
    return chrome.storage && chrome.storage.sync ? chrome.storage.sync : null;
  }

  function isLikelyCorsSafe(el) {
    try {
      if (el.mediaKeys) return false;
      const src = el.currentSrc || el.getAttribute('src') || '';
      if (!src) return true; // MSE or <source> attached later — safe to hook on play
      if (src.startsWith('blob:') || src.startsWith('data:') || src.startsWith('mediastream:')) return true;
      if (el.getAttribute('crossorigin') !== null) return true;
      const parsed = new URL(src, location.href);
      return parsed.origin === location.origin;
    } catch {
      return false;
    }
  }

  function isElementActivelyPlaying(el) {
    return !el.paused && !el.ended && !el.muted && el.volume > 0 && el.readyState >= 2;
  }

  function syncEnginePlaybackState() {
    if (!engine) return;
    let anyPlaying = false;
    for (const el of activeElements) {
      if (!el.isConnected) {
        activeElements.delete(el);
        continue;
      }
      if (isElementActivelyPlaying(el)) {
        anyPlaying = true;
        break;
      }
    }
    engine.setBypassed(!globalEnabled || tabCapturedByOffscreen);
    engine.setPlaybackActive(globalEnabled && !tabCapturedByOffscreen && anyPlaying);
  }

  function ensureEngine() {
    if (engine && audioCtx) return engine;
    if (!globalThis.CabinMicDSP) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();
    engine = globalThis.CabinMicDSP.createCarEngine(audioCtx, currentParams);
    engine.output.connect(audioCtx.destination);
    engine.setBypassed(!globalEnabled || tabCapturedByOffscreen);
    return engine;
  }

  function reportHooked() {
    try {
      let alive = 0;
      for (const el of activeElements) {
        if (el.isConnected) alive += 1;
        else activeElements.delete(el);
      }
      chrome.runtime.sendMessage({ type: 'TAB_MEDIA_HOOKED', count: alive }).catch(() => {});
    } catch {}
  }

  function reportDrmSkip() {
    try {
      chrome.runtime.sendMessage({ type: 'TAB_MEDIA_SKIPPED' }).catch(() => {});
    } catch {}
  }

  function hookMediaElement(el) {
    if (!(el instanceof HTMLMediaElement)) return;
    if (hookedElements.has(el)) return;
    if (!globalEnabled || tabCapturedByOffscreen) return;

    if (!isLikelyCorsSafe(el)) {
      if (!el.paused) reportDrmSkip();
      return;
    }

    const eng = ensureEngine();
    if (!eng || !audioCtx) return;

    try {
      const sourceNode = audioCtx.createMediaElementSource(el);
      sourceNode.connect(eng.input);
      hookedElements.set(el, sourceNode);
      activeElements.add(el);
      reportHooked();

      if (audioCtx.state === 'suspended' && !el.paused) {
        audioCtx.resume().catch(() => {});
      }

      const onStateChange = () => {
        if (el.mediaKeys) {
          reportDrmSkip();
        }
        if (audioCtx && audioCtx.state === 'suspended' && !el.paused) {
          audioCtx.resume().catch(() => {});
        }
        syncEnginePlaybackState();
      };

      el.addEventListener('play', onStateChange);
      el.addEventListener('playing', onStateChange);
      el.addEventListener('canplay', onStateChange);
      el.addEventListener('loadeddata', onStateChange);
      el.addEventListener('seeked', onStateChange);
      el.addEventListener('pause', onStateChange);
      el.addEventListener('ended', onStateChange);
      el.addEventListener('waiting', onStateChange);
      el.addEventListener('emptied', onStateChange);
      el.addEventListener('volumechange', onStateChange);

      syncEnginePlaybackState();
    } catch {
      // Element already routed or restricted — leave native audio untouched
    }
  }

  function scanNode(root) {
    if (!globalEnabled || tabCapturedByOffscreen) return;
    if (!root) return;
    if (root instanceof HTMLMediaElement) hookMediaElement(root);
    if (typeof root.querySelectorAll === 'function') {
      const list = root.querySelectorAll('audio, video');
      for (let i = 0; i < list.length; i++) {
        if (!list[i].paused) hookMediaElement(list[i]);
      }
      const all = root.querySelectorAll('*');
      for (let i = 0; i < all.length; i++) {
        if (all[i].shadowRoot) scanNode(all[i].shadowRoot);
      }
    }
  }

  function resumeAudioOnGesture() {
    if (audioCtx && audioCtx.state === 'suspended' && globalEnabled && !tabCapturedByOffscreen) {
      audioCtx.resume().catch(() => {});
    }
  }
  document.addEventListener('pointerdown', resumeAudioOnGesture, true);
  document.addEventListener('keydown', resumeAudioOnGesture, true);

  // Capture-phase listeners catch any <audio>/<video> starting playback anywhere (incl. SPAs & Shadow DOM)
  const onCaptureMedia = (e) => {
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    if (t instanceof HTMLMediaElement) {
      hookMediaElement(t);
      if (audioCtx && audioCtx.state === 'suspended' && !t.paused) audioCtx.resume().catch(() => {});
      syncEnginePlaybackState();
    }
  };
  document.addEventListener('play', onCaptureMedia, true);
  document.addEventListener('playing', onCaptureMedia, true);
  document.addEventListener('canplay', onCaptureMedia, true);
  document.addEventListener('loadedmetadata', onCaptureMedia, true);

  // Watch dynamic media elements inserted later
  function startObserver() {
    if (!document.documentElement) {
      setTimeout(startObserver, 50);
      return;
    }
    const observer = new MutationObserver((mutations) => {
      if (!globalEnabled || tabCapturedByOffscreen) return;
      for (const m of mutations) {
        for (let i = 0; i < m.addedNodes.length; i++) {
          scanNode(m.addedNodes[i]);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    scanNode(document);
  }

  function applyIncomingState(nextEnabled, nextParams) {
    if (nextEnabled !== undefined) {
      globalEnabled = Boolean(nextEnabled);
    }
    if (nextParams && typeof nextParams === 'object') {
      currentParams = { ...DEFAULT_PARAMS, ...currentParams, ...nextParams };
    }
    if (globalEnabled && !tabCapturedByOffscreen) {
      scanNode(document);
    }
    if (engine) {
      engine.applyParams(currentParams);
      if (audioCtx && audioCtx.state === 'suspended' && globalEnabled && !tabCapturedByOffscreen) {
        for (const el of activeElements) {
          if (el.isConnected && !el.paused) {
            audioCtx.resume().catch(() => {});
            break;
          }
        }
      }
    }
    syncEnginePlaybackState();
  }

  // Load local fast state first, falling back to Chrome account sync storage
  function loadInitialState() {
    const local = getLocalArea();
    const sync = getSyncArea();

    const finishLoad = (data) => {
      if (data && (data.enabled !== undefined || data.params)) {
        applyIncomingState(
          data.enabled !== undefined ? Boolean(data.enabled) : true,
          data.params || null
        );
      } else if (sync && sync !== local) {
        try {
          sync.get(['enabled', 'params'], (syncData) => {
            if (chrome.runtime.lastError) return;
            applyIncomingState(
              syncData && syncData.enabled !== undefined ? Boolean(syncData.enabled) : true,
              syncData && syncData.params ? syncData.params : null
            );
          });
        } catch {}
      } else if (globalEnabled && !tabCapturedByOffscreen) {
        scanNode(document);
      }
    };

    if (local) {
      try {
        local.get(['enabled', 'params'], (data) => {
          if (chrome.runtime.lastError) {
            finishLoad(null);
            return;
          }
          finishLoad(data);
        });
      } catch {
        finishLoad(null);
      }
    } else {
      finishLoad(null);
    }

    try {
      chrome.runtime.sendMessage({ type: 'IS_TAB_CAPTURED' }, (res) => {
        if (chrome.runtime.lastError) return;
        tabCapturedByOffscreen = Boolean(res && res.captured);
        syncEnginePlaybackState();
      });
    } catch {}
  }

  // React immediately to storage changes (prefer local to avoid stale sync overwriting live drags)
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'sync') {
        const local = getLocalArea();
        if (local) {
          local.get(['enabled', 'params'], (localData) => {
            if (localData && (localData.enabled !== undefined || localData.params)) return;
            applyIncomingState(
              changes.enabled ? changes.enabled.newValue : undefined,
              changes.params && changes.params.newValue ? changes.params.newValue : null
            );
          });
          return;
        }
      }
      applyIncomingState(
        changes.enabled ? changes.enabled.newValue : undefined,
        changes.params && changes.params.newValue ? changes.params.newValue : null
      );
    });
  }

  // React immediately to direct broadcasts from background.js (zero latency, immune to sync rate limits)
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'TAB_CAPTURE_CHANGED') {
      tabCapturedByOffscreen = Boolean(msg.captured);
      syncEnginePlaybackState();
      return;
    }
    if (msg.type === 'UPDATE_PARAMS') {
      applyIncomingState(undefined, msg.params || null);
      return;
    }
    if (msg.type === 'SET_ENABLED') {
      applyIncomingState(Boolean(msg.enabled), null);
    }
  });

  loadInitialState();
  startObserver();
})();
`;
}

function buildBackgroundJs(defaultParams: CarAudioParams, defaultPresetId: string): string {
  return `// CabinMic Manifest V3 Service Worker (v1.6.0)
// Global all-tabs mode synced across your Chrome account via chrome.storage.sync,
// plus optional tabCapture + offscreen fallback for DRM/CORS sites (like Spotify Web).

const DEFAULT_PARAMS = ${JSON.stringify(defaultParams, null, 2)};
const DEFAULT_PRESET_ID = ${JSON.stringify(defaultPresetId)};

let capturedTabId = null;
const skippedMediaTabs = new Set();
const hookedTabCounts = new Map();
let syncWriteTimer = null;

function getLocalArea() {
  return chrome.storage && chrome.storage.local ? chrome.storage.local : null;
}

function getSyncArea() {
  return chrome.storage && chrome.storage.sync ? chrome.storage.sync : null;
}

function scheduleSyncBackup(patch) {
  const sync = getSyncArea();
  if (!sync) return;
  if (syncWriteTimer !== null) clearTimeout(syncWriteTimer);
  syncWriteTimer = setTimeout(async () => {
    syncWriteTimer = null;
    try {
      const local = getLocalArea();
      const latest = local ? await local.get(['enabled', 'params', 'presetId']) : patch;
      await sync.set({
        enabled: latest.enabled !== undefined ? Boolean(latest.enabled) : true,
        params: latest.params ? { ...DEFAULT_PARAMS, ...latest.params } : { ...DEFAULT_PARAMS },
        presetId: latest.presetId || DEFAULT_PRESET_ID,
      });
    } catch {
      // Ignore sync quota/network errors — local storage and direct tab broadcasts keep audio working live
    }
  }, 650);
}

async function saveStatePatch(patch) {
  const local = getLocalArea();
  if (local) {
    try {
      await local.set(patch);
    } catch {}
  } else {
    const sync = getSyncArea();
    if (sync) {
      try {
        await sync.set(patch);
      } catch {}
    }
  }
  scheduleSyncBackup(patch);
}

async function getStoredState() {
  const local = getLocalArea();
  const sync = getSyncArea();
  let data = {};
  if (local) {
    try {
      data = (await local.get(['enabled', 'params', 'presetId'])) || {};
    } catch {}
  }
  if (data.enabled === undefined && !data.params && sync) {
    try {
      const syncData = await sync.get(['enabled', 'params', 'presetId']);
      if (syncData) data = syncData;
    } catch {}
  }
  return {
    enabled: data.enabled !== undefined ? Boolean(data.enabled) : true,
    params: data.params ? { ...DEFAULT_PARAMS, ...data.params } : { ...DEFAULT_PARAMS },
    presetId: data.presetId || DEFAULT_PRESET_ID,
  };
}

async function broadcastToAllTabs(payload) {
  try {
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    for (const tab of tabs) {
      if (!tab.id) continue;
      chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
    }
  } catch {}
}

function updateBadge(enabled, hasCapture) {
  if (hasCapture) {
    chrome.action.setBadgeText({ text: 'TAB' });
    chrome.action.setBadgeBackgroundColor({ color: '#E59A38' });
    chrome.action.setBadgeTextColor({ color: '#0E1012' });
  } else if (enabled) {
    chrome.action.setBadgeText({ text: 'ON' });
    chrome.action.setBadgeBackgroundColor({ color: '#E59A38' });
    chrome.action.setBadgeTextColor({ color: '#0E1012' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

async function injectIntoExistingTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    for (const tab of tabs) {
      if (!tab.id) continue;
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['dspCore.js', 'content.js'],
        })
        .catch(() => {});
    }
  } catch {}
}

async function hasOffscreenDocument() {
  if (typeof chrome.runtime.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
    });
    return contexts.length > 0;
  }
  return false;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Process captured tab audio through the CabinMic Web Audio car-cabin DSP and auto-quiet ambience engine.',
    });
  } catch (err) {
    if (!String(err).includes('single offscreen')) throw err;
  }
}

function notifyTabCapture(tabId, captured) {
  if (!tabId) return;
  chrome.tabs.sendMessage(tabId, { type: 'TAB_CAPTURE_CHANGED', captured }).catch(() => {});
}

async function stopActiveCapture() {
  const prevTabId = capturedTabId;
  if (await hasOffscreenDocument()) {
    try {
      await chrome.runtime.sendMessage({ target: 'offscreen', type: 'STOP_CAPTURE' });
    } catch {}
  }
  capturedTabId = null;
  if (prevTabId) notifyTabCapture(prevTabId, false);
  const stored = await getStoredState();
  updateBadge(stored.enabled, false);
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await getStoredState();
  await saveStatePatch({
    enabled: existing.enabled,
    params: existing.params,
    presetId: existing.presetId,
  });
  updateBadge(existing.enabled, false);
  if (existing.enabled) injectIntoExistingTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  const stored = await getStoredState();
  updateBadge(stored.enabled, false);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  skippedMediaTabs.delete(tabId);
  hookedTabCounts.delete(tabId);
  if (tabId === capturedTabId) stopActiveCapture();
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') {
    skippedMediaTabs.delete(tabId);
    hookedTabCounts.delete(tabId);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target === 'offscreen') return false;

  (async () => {
    try {
      if (msg.type === 'IS_TAB_CAPTURED') {
        const tabId = sender?.tab?.id ?? null;
        sendResponse({ ok: true, captured: tabId !== null && tabId === capturedTabId });
        return;
      }

      if (msg.type === 'TAB_MEDIA_HOOKED') {
        if (sender?.tab?.id) {
          const prev = hookedTabCounts.get(sender.tab.id) || 0;
          hookedTabCounts.set(sender.tab.id, Math.max(prev, Number(msg.count) || 1));
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'TAB_MEDIA_SKIPPED') {
        if (sender?.tab?.id) skippedMediaTabs.add(sender.tab.id);
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'GET_STATE') {
        const stored = await getStoredState();
        updateBadge(stored.enabled, capturedTabId !== null);
        const tabId = msg.currentTabId ?? null;
        sendResponse({
          ok: true,
          enabled: stored.enabled,
          capturedTabId,
          tabSkippedDrm: tabId !== null && skippedMediaTabs.has(tabId),
          tabHookedCount: tabId !== null ? (hookedTabCounts.get(tabId) || 0) : 0,
          params: stored.params,
          presetId: stored.presetId,
        });
        return;
      }

      if (msg.type === 'SET_ENABLED') {
        const enabled = Boolean(msg.enabled);
        await saveStatePatch({ enabled });
        if (!enabled && capturedTabId !== null) {
          await stopActiveCapture();
        }
        updateBadge(enabled, capturedTabId !== null);
        broadcastToAllTabs({ type: 'SET_ENABLED', enabled });
        if (enabled) injectIntoExistingTabs();
        sendResponse({ ok: true, enabled });
        return;
      }

      if (msg.type === 'UPDATE_PARAMS') {
        const existing = await getStoredState();
        const params = { ...DEFAULT_PARAMS, ...existing.params, ...(msg.params || {}) };
        await saveStatePatch({
          params,
          ...(msg.presetId !== undefined ? { presetId: msg.presetId } : {}),
        });
        broadcastToAllTabs({ type: 'UPDATE_PARAMS', params });
        if (await hasOffscreenDocument()) {
          chrome.runtime.sendMessage({ target: 'offscreen', type: 'UPDATE_PARAMS', params }).catch(() => {});
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'START_CAPTURE') {
        const tabId = msg.tabId;
        if (!tabId) {
          sendResponse({ ok: false, error: 'No active tab selected.' });
          return;
        }
        await ensureOffscreenDocument();
        if (capturedTabId !== null) {
          await stopActiveCapture();
          await ensureOffscreenDocument();
        }
        const stored = await getStoredState();
        await saveStatePatch({ enabled: true });
        const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
        const result = await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'START_CAPTURE',
          streamId,
          tabId,
          params: stored.params,
        });
        if (result && result.ok) {
          capturedTabId = tabId;
          skippedMediaTabs.delete(tabId);
          notifyTabCapture(tabId, true);
          updateBadge(true, true);
          sendResponse({ ok: true, capturedTabId });
        } else {
          sendResponse({ ok: false, error: result?.error || 'Could not start tab capture.' });
        }
        return;
      }

      if (msg.type === 'STOP_CAPTURE') {
        await stopActiveCapture();
        sendResponse({ ok: true, capturedTabId: null });
        return;
      }

      if (msg.type === 'OFFSCREEN_STOPPED') {
        const prev = capturedTabId;
        capturedTabId = null;
        if (prev) notifyTabCapture(prev, false);
        const stored = await getStoredState();
        updateBadge(stored.enabled, false);
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: 'Unknown message type.' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true;
});
`;
}

function buildOffscreenHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>CabinMic Audio Engine</title>
  </head>
  <body>
    <script src="dspCore.js"></script>
    <script src="offscreen.js"></script>
  </body>
</html>
`;
}

function buildOffscreenJs(): string {
  return `// CabinMic Offscreen Web Audio Engine (v1.6.0)
// Optional fallback for DRM/CORS tabs (e.g., Spotify Web). Uses the same signal-gated dspCore.js.

let activeCtx = null;
let activeStream = null;
let engine = null;

async function stopCapture() {
  if (engine) { engine.dispose(); engine = null; }
  if (activeStream) { activeStream.getTracks().forEach((t) => t.stop()); activeStream = null; }
  if (activeCtx) { try { await activeCtx.close(); } catch {} activeCtx = null; }
}

async function startCapture(streamId, params) {
  await stopCapture();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
    video: false,
  });
  const ctx = new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume();
  const source = ctx.createMediaStreamSource(stream);
  engine = globalThis.CabinMicDSP.createCarEngine(ctx, params);
  source.connect(engine.input);
  engine.output.connect(ctx.destination);
  engine.setBypassed(false);
  // RMS signal detector inside dspCore.js keeps ambience silent whenever the tab pauses
  engine.setPlaybackActive(true);
  activeStream = stream;
  activeCtx = ctx;
  stream.getAudioTracks().forEach((track) => {
    track.addEventListener('ended', () => {
      stopCapture().then(() => chrome.runtime.sendMessage({ type: 'OFFSCREEN_STOPPED' }).catch(() => {}));
    });
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return false;
  (async () => {
    try {
      if (msg.type === 'START_CAPTURE') { await startCapture(msg.streamId, msg.params); sendResponse({ ok: true }); return; }
      if (msg.type === 'STOP_CAPTURE') { await stopCapture(); sendResponse({ ok: true }); return; }
      if (msg.type === 'UPDATE_PARAMS') { if (engine) engine.applyParams(msg.params); sendResponse({ ok: true }); return; }
      sendResponse({ ok: false, error: 'Unknown offscreen command.' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
`;
}

function buildPopupHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>CabinMic</title>
    <link rel="stylesheet" href="popup.css" />
  </head>
  <body>
    <main class="shell">
      <header class="topbar">
        <div class="brand">CabinMic</div>
        <span id="statusText" class="status">All Tabs</span>
      </header>

      <div class="power-group">
        <button id="toggleBtn" class="power-btn" type="button">
          Active on All Tabs
        </button>
        <p id="tabDiag" class="power-hint">
          Checking this tab's audio stream...
        </p>
        <button id="captureBtn" class="fallback-btn" type="button">
          Use Tab Capture on This Tab (Spotify / DRM)
        </button>
      </div>

      <p id="errorBox" class="error hidden"></p>

      <section class="section">
        <span class="section-label">Cabin Preset</span>
        <div id="presetGrid" class="preset-grid"></div>
      </section>

      <section class="section">
        <div class="row-1">
          <label class="field-label" for="vehicleSelect">Car Type</label>
          <select id="vehicleSelect">
            <option value="suv">Full-Size SUV (Recommended)</option>
            <option value="luxury-sedan">Luxury Sedan</option>
            <option value="sedan">Everyday Sedan</option>
            <option value="coupe">Sports Coupe</option>
            <option value="hatchback">Bass Hatchback</option>
            <option value="vintage">Classic Cruiser</option>
          </select>
        </div>
        <div class="row-2">
          <div>
            <label class="field-label" for="micSelect">Microphone</label>
            <select id="micSelect">
              <option value="condenser">Studio Field Mic</option>
              <option value="phone">Smartphone</option>
              <option value="voicememo">Warm Memo</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="ambienceSelect">Background Vibe</label>
            <select id="ambienceSelect">
              <option value="none">Off</option>
              <option value="rain">Soft Rain</option>
              <option value="thunderstorm">Rain &amp; Thunder</option>
              <option value="wipers">Rain &amp; Wipers</option>
              <option value="city-rain">City Rain</option>
              <option value="highway">Night Highway</option>
              <option value="coastal">Coastal Waves</option>
              <option value="summer-night">Summer Crickets</option>
              <option value="parked">Idle Cabin</option>
            </select>
          </div>
        </div>
      </section>

      <section class="section sliders">
        <div class="slider-item">
          <div class="slider-head"><span>Vibe Level (Plays With Audio)</span><span id="valAmb" class="val"></span></div>
          <input id="ambienceLevel" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Distant Thunder</span><span id="valThunder" class="val"></span></div>
          <input id="thunderLevel" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Cabin Bass</span><span id="valBass" class="val"></span></div>
          <input id="bassBoost" type="range" min="0" max="14" step="0.5" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Cabin Size</span><span id="valSize" class="val"></span></div>
          <input id="cabinSize" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Cone Warmth</span><span id="valDrive" class="val"></span></div>
          <input id="speakerDrive" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Effect Mix</span><span id="valMix" class="val"></span></div>
          <input id="mix" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Output Volume</span><span id="valGain" class="val"></span></div>
          <input id="outputGain" type="range" min="0.2" max="1.5" step="0.02" />
        </div>
      </section>
    </main>
    <script src="popup.js"></script>
  </body>
</html>
`;
}

function buildPopupCss(): string {
  return `* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  width: 348px;
  background: #0e1012;
  color: #eceef0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13px;
}

.shell {
  padding: 15px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.brand {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.status {
  font-size: 11px;
  color: #9aa2ac;
}

.status.active {
  color: #e59a38;
  font-weight: 600;
}

.power-group {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.power-btn {
  width: 100%;
  border: 1px solid #353b44;
  border-radius: 8px;
  padding: 10px 14px;
  background: #1a1e23;
  color: #eceef0;
  font-weight: 600;
  font-size: 13px;
  cursor: pointer;
}

.power-btn:hover { background: #232830; }
.power-btn.active { background: #e59a38; color: #0e1012; border-color: #e59a38; }

.power-hint {
  font-size: 10.5px;
  line-height: 1.38;
  color: #8c95a0;
}

.fallback-btn {
  width: 100%;
  border: 1px solid #2b313a;
  border-radius: 6px;
  padding: 6px 10px;
  background: #14171b;
  color: #b7bfc8;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.fallback-btn:hover { border-color: #3f4651; color: #eceef0; }
.fallback-btn.active { border-color: #e59a38; color: #fce7c3; background: rgba(229, 154, 56, 0.14); }
.fallback-btn.highlight { border-color: rgba(229, 154, 56, 0.65); color: #fce7c3; }

.error {
  font-size: 11px;
  color: #f8a5a5;
  background: rgba(220, 38, 38, 0.14);
  border: 1px solid rgba(220, 38, 38, 0.35);
  border-radius: 6px;
  padding: 8px 10px;
}
.hidden { display: none; }

.section {
  border-top: 1px solid #22262c;
  padding-top: 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-label,
.field-label {
  display: block;
  font-size: 11px;
  color: #9aa2ac;
  margin-bottom: 4px;
}

.preset-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.preset-btn {
  border: 1px solid #282d34;
  border-radius: 6px;
  padding: 7px 8px;
  text-align: left;
  background: #16191d;
  color: #cbd2d9;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preset-btn:hover { border-color: #3f4651; }
.preset-btn.selected { border-color: #e59a38; color: #fce7c3; background: rgba(229, 154, 56, 0.12); }

.row-1 { margin-bottom: 2px; }

.row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

select {
  width: 100%;
  background: #16191d;
  color: #eceef0;
  border: 1px solid #282d34;
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  outline: none;
}

select:focus { border-color: #e59a38; }

.sliders { gap: 8px; }

.slider-head {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #cbd2d9;
  margin-bottom: 3px;
}

.val {
  color: #e59a38;
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-variant-numeric: tabular-nums;
}

input[type="range"] {
  width: 100%;
  accent-color: #e59a38;
  cursor: pointer;
}
`;
}

function buildPopupJs(defaultParams: CarAudioParams, defaultPresetId: string): string {
  const compactPresets = DEFAULT_PRESETS.map((p) => ({
    id: p.id,
    name: p.name,
    params: p.params,
  }));

  return `// CabinMic Extension Popup Controller (v1.6.0)
const PRESETS = ${JSON.stringify(compactPresets, null, 2)};
const VEHICLE_TUNINGS = ${JSON.stringify(
    Object.fromEntries(Object.entries(VEHICLE_PROFILES).map(([k, v]) => [k, v.tuning])),
    null,
    2
  )};

let state = {
  enabled: true,
  capturedTabId: null,
  currentTabId: null,
  tabSkippedDrm: false,
  tabHookedCount: 0,
  presetId: ${JSON.stringify(defaultPresetId)},
  params: ${JSON.stringify(defaultParams, null, 2)},
};

const els = {
  toggleBtn: document.getElementById('toggleBtn'),
  tabDiag: document.getElementById('tabDiag'),
  captureBtn: document.getElementById('captureBtn'),
  statusText: document.getElementById('statusText'),
  errorBox: document.getElementById('errorBox'),
  presetGrid: document.getElementById('presetGrid'),
  vehicleSelect: document.getElementById('vehicleSelect'),
  micSelect: document.getElementById('micSelect'),
  ambienceSelect: document.getElementById('ambienceSelect'),
  ambienceLevel: document.getElementById('ambienceLevel'),
  thunderLevel: document.getElementById('thunderLevel'),
  bassBoost: document.getElementById('bassBoost'),
  cabinSize: document.getElementById('cabinSize'),
  speakerDrive: document.getElementById('speakerDrive'),
  mix: document.getElementById('mix'),
  outputGain: document.getElementById('outputGain'),
  valAmb: document.getElementById('valAmb'),
  valThunder: document.getElementById('valThunder'),
  valBass: document.getElementById('valBass'),
  valSize: document.getElementById('valSize'),
  valDrive: document.getElementById('valDrive'),
  valMix: document.getElementById('valMix'),
  valGain: document.getElementById('valGain'),
};

function showError(msg) {
  if (!msg) { els.errorBox.classList.add('hidden'); els.errorBox.textContent = ''; return; }
  els.errorBox.textContent = msg;
  els.errorBox.classList.remove('hidden');
}

function renderPresets() {
  els.presetGrid.innerHTML = '';
  PRESETS.forEach((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn' + (state.presetId === p.id ? ' selected' : '');
    btn.textContent = p.name;
    btn.addEventListener('click', () => {
      state.presetId = p.id;
      state.params = { ...p.params };
      syncInputs();
      renderPresets();
      pushParams();
    });
    els.presetGrid.appendChild(btn);
  });
}

function syncInputs() {
  const p = state.params;
  els.vehicleSelect.value = p.vehicleType || 'suv';
  els.micSelect.value = p.micCharacter;
  els.ambienceSelect.value = p.ambienceType;

  els.ambienceLevel.value = p.ambienceLevel;
  els.thunderLevel.value = p.thunderLevel || 0;
  els.bassBoost.value = p.bassBoost;
  els.cabinSize.value = p.cabinSize;
  els.speakerDrive.value = p.speakerDrive;
  els.mix.value = p.mix;
  els.outputGain.value = p.outputGain;

  els.valAmb.textContent = Math.round(p.ambienceLevel) + '%';
  els.valThunder.textContent = Math.round(p.thunderLevel || 0) + '%';
  els.valBass.textContent = '+' + Number(p.bassBoost).toFixed(1) + ' dB';
  els.valSize.textContent = Math.round(p.cabinSize) + '%';
  els.valDrive.textContent = Math.round(p.speakerDrive) + '%';
  els.valMix.textContent = Math.round(p.mix) + '%';
  els.valGain.textContent = Math.round(p.outputGain * 100) + '%';

  els.toggleBtn.classList.toggle('active', state.enabled);
  els.toggleBtn.textContent = state.enabled ? 'Active on All Tabs — Turn Off' : 'Enable on All Tabs';

  const isThisTabCaptured = state.capturedTabId !== null && state.capturedTabId === state.currentTabId;
  els.captureBtn.classList.toggle('active', isThisTabCaptured);
  els.captureBtn.classList.toggle('highlight', !isThisTabCaptured && state.tabSkippedDrm);
  els.captureBtn.textContent = isThisTabCaptured
    ? 'Stop Tab Capture on This Tab'
    : state.tabSkippedDrm
      ? 'This Site Uses DRM/CORS — Enable Tab Capture'
      : 'Use Tab Capture on This Tab (Spotify / DRM)';

  els.statusText.textContent = isThisTabCaptured
    ? 'Tab Capture'
    : state.enabled
      ? 'All Tabs ON'
      : 'Off';
  els.statusText.classList.toggle('active', state.enabled || isThisTabCaptured);

  if (els.tabDiag) {
    if (isThisTabCaptured) {
      els.tabDiag.textContent = 'Processing all audio on this tab via Tab Capture (silent when paused).';
    } else if (!state.enabled) {
      els.tabDiag.textContent = 'CabinMic is off — playing original browser audio.';
    } else if (state.tabSkippedDrm && state.tabHookedCount === 0) {
      els.tabDiag.textContent = 'This site blocks direct hooking (DRM/CORS) — click Use Tab Capture below.';
    } else if (state.tabHookedCount > 0) {
      els.tabDiag.textContent = 'Active — processing ' + state.tabHookedCount + ' audio stream(s) on this tab.';
    } else {
      els.tabDiag.textContent = 'Ready on all tabs — press play to process (or click Tab Capture if a site ignores it).';
    }
  }
}

let pushTimer = null;

function flushPushParams() {
  if (pushTimer !== null) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  chrome.runtime
    .sendMessage({ type: 'UPDATE_PARAMS', params: state.params, presetId: state.presetId })
    .then((res) => {
      if (res && res.ok === false) showError(res.error || 'Could not apply audio tuning.');
    })
    .catch(() => {});
}

function pushParams(immediate = true) {
  if (immediate) {
    flushPushParams();
    return;
  }
  if (pushTimer !== null) return;
  pushTimer = setTimeout(flushPushParams, 35);
}

function bindSlider(el, key, valEl, formatter) {
  el.addEventListener('input', () => {
    state.presetId = 'custom';
    state.params[key] = parseFloat(el.value);
    valEl.textContent = formatter(state.params[key]);
    renderPresets();
    pushParams(false);
  });
  el.addEventListener('change', () => {
    state.params[key] = parseFloat(el.value);
    valEl.textContent = formatter(state.params[key]);
    pushParams(true);
  });
}

bindSlider(els.ambienceLevel, 'ambienceLevel', els.valAmb, (v) => Math.round(v) + '%');
bindSlider(els.thunderLevel, 'thunderLevel', els.valThunder, (v) => Math.round(v) + '%');
bindSlider(els.bassBoost, 'bassBoost', els.valBass, (v) => '+' + v.toFixed(1) + ' dB');
bindSlider(els.cabinSize, 'cabinSize', els.valSize, (v) => Math.round(v) + '%');
bindSlider(els.speakerDrive, 'speakerDrive', els.valDrive, (v) => Math.round(v) + '%');
bindSlider(els.mix, 'mix', els.valMix, (v) => Math.round(v) + '%');
bindSlider(els.outputGain, 'outputGain', els.valGain, (v) => Math.round(v * 100) + '%');

els.vehicleSelect.addEventListener('change', () => {
  const v = els.vehicleSelect.value;
  const tuning = VEHICLE_TUNINGS[v];
  state.presetId = 'custom';
  state.params.vehicleType = v;
  if (tuning) Object.assign(state.params, tuning);
  syncInputs();
  renderPresets();
  pushParams(true);
});

els.micSelect.addEventListener('change', () => {
  state.presetId = 'custom';
  state.params.micCharacter = els.micSelect.value;
  syncInputs();
  renderPresets();
  pushParams(true);
});

els.ambienceSelect.addEventListener('change', () => {
  const type = els.ambienceSelect.value;
  state.presetId = 'custom';
  state.params.ambienceType = type;
  state.params.ambienceLevel = type === 'none' ? 0 : (state.params.ambienceLevel > 0 ? state.params.ambienceLevel : 46);
  syncInputs();
  renderPresets();
  pushParams(true);
});

els.toggleBtn.addEventListener('click', async () => {
  showError('');
  els.toggleBtn.disabled = true;
  try {
    const next = !state.enabled;
    const res = await chrome.runtime.sendMessage({ type: 'SET_ENABLED', enabled: next });
    if (!res?.ok) throw new Error(res?.error || 'Could not update CabinMic state.');
    state.enabled = res.enabled;
    if (!state.enabled) state.capturedTabId = null;
    syncInputs();
  } catch (err) {
    showError(err?.message || String(err));
  } finally {
    els.toggleBtn.disabled = false;
  }
});

els.captureBtn.addEventListener('click', async () => {
  showError('');
  const isThisTabCaptured = state.capturedTabId !== null && state.capturedTabId === state.currentTabId;
  els.captureBtn.disabled = true;
  try {
    if (isThisTabCaptured) {
      const res = await chrome.runtime.sendMessage({ type: 'STOP_CAPTURE' });
      if (!res?.ok) throw new Error(res?.error || 'Could not stop capture.');
      state.capturedTabId = null;
    } else {
      const res = await chrome.runtime.sendMessage({ type: 'START_CAPTURE', tabId: state.currentTabId });
      if (!res?.ok) throw new Error(res?.error || 'Could not capture this tab.');
      state.enabled = true;
      state.capturedTabId = res.capturedTabId;
    }
    syncInputs();
  } catch (err) {
    showError(err?.message || String(err));
  } finally {
    els.captureBtn.disabled = false;
  }
});

(async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.currentTabId = tab?.id ?? null;
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATE', currentTabId: state.currentTabId });
  if (res?.ok) {
    state.enabled = Boolean(res.enabled);
    state.capturedTabId = res.capturedTabId;
    state.tabSkippedDrm = Boolean(res.tabSkippedDrm);
    state.tabHookedCount = Number(res.tabHookedCount) || 0;
    state.params = { ...state.params, ...res.params };
    state.presetId = res.presetId || state.presetId;
  }
  renderPresets();
  syncInputs();
})();
`;
}

function buildReadmeMd(presetName: string): string {
  return `# CabinMic — All-Tabs Car Audio & Vibe Extension (v1.6.0)

Automatically turns audio across **all Chrome tabs** into balanced stereo car speakers (Full-Size SUV, Luxury Sedan, Everyday Sedan, Sports Coupe, Bass Hatchback, Classic Cruiser) with rain, thunder, wipers, coastal, and night vibes.

- **All-Tabs Automatic Mode:** Works across every open and new tab as soon as CabinMic is installed, and syncs across your signed-in Chrome account via \`chrome.storage.sync\`.
- **Silent When Paused:** Background ambience and distant thunder automatically fade to complete silence whenever your music or video is paused or quiet.
- **DRM / Spotify Fallback:** For encrypted DRM or strict cross-origin sites, click **Use Tab Capture on This Tab** inside the popup.

**Baked-in default preset:** ${presetName}

## Install in Chrome

1. Unzip this file to a permanent folder on your computer.
2. Open Chrome and go to \`chrome://extensions\`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the folder containing \`manifest.json\`.
5. Pin **CabinMic** in your toolbar.
`;
}

export function buildExtensionFiles(params: CarAudioParams, presetId: string, presetName: string): ExtensionFile[] {
  return [
    {
      path: 'manifest.json',
      language: 'json',
      description: 'Manifest V3 configuration (v1.6.0) with all-tabs content scripts, scripting, storage sync, and tabCapture fallback.',
      content: buildManifestJson(),
    },
    {
      path: 'dspCore.js',
      language: 'javascript',
      description: 'Shared Web Audio car-cabin DSP engine with RMS signal-gated ambience and thunder that stays silent when paused.',
      content: buildDspCoreJs(),
    },
    {
      path: 'content.js',
      language: 'javascript',
      description: 'Automatic all-tabs media hook synced with Chrome account storage and pause/mute/CORS safety guards.',
      content: buildContentJs(params),
    },
    {
      path: 'background.js',
      language: 'javascript',
      description: 'Service worker managing global Chrome account sync state, auto-injection into existing tabs, and DRM tabCapture fallback.',
      content: buildBackgroundJs(params, presetId),
    },
    {
      path: 'offscreen.html',
      language: 'html',
      description: 'Minimal offscreen host document loading dspCore.js and offscreen.js for DRM/CORS tab capture.',
      content: buildOffscreenHtml(),
    },
    {
      path: 'offscreen.js',
      language: 'javascript',
      description: 'Fallback tab capture bridge powered by the same signal-gated dspCore.js engine.',
      content: buildOffscreenJs(),
    },
    {
      path: 'popup.html',
      language: 'html',
      description: 'Popup UI with global All-Tabs toggle, optional DRM tab capture fallback, Car Type, and vibe controls.',
      content: buildPopupHtml(),
    },
    {
      path: 'popup.css',
      language: 'css',
      description: 'Dark anodized styling matching the CabinMic studio.',
      content: buildPopupCss(),
    },
    {
      path: 'popup.js',
      language: 'javascript',
      description: 'Popup state synchronization with chrome.storage.sync and live updates across all open tabs.',
      content: buildPopupJs(params, presetId),
    },
    {
      path: 'README.md',
      language: 'markdown',
      description: 'Quick install instructions for Chrome.',
      content: buildReadmeMd(presetName),
    },
  ];
}

async function renderExtensionIconBlob(size: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas context for icon rendering.');

  const r = size * 0.22;
  ctx.fillStyle = '#121518';
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, r);
  ctx.fill();

  ctx.strokeStyle = '#2B3139';
  ctx.lineWidth = Math.max(1, size * 0.04);
  ctx.beginPath();
  ctx.roundRect(ctx.lineWidth / 2, ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth, r);
  ctx.stroke();

  const cx = size / 2;
  const cy = size / 2;

  ctx.strokeStyle = '#E59A38';
  ctx.lineWidth = Math.max(1.5, size * 0.075);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.31, -Math.PI * 0.72, Math.PI * 0.72);
  ctx.stroke();

  ctx.fillStyle = '#1F242B';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E59A38';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.09, 0, Math.PI * 2);
  ctx.fill();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to generate PNG icon.'));
    }, 'image/png');
  });
}

export async function downloadExtensionZip(params: CarAudioParams, presetId: string, presetName: string): Promise<void> {
  const zip = new JSZip();
  const files = buildExtensionFiles(params, presetId, presetName);
  for (const file of files) zip.file(file.path, file.content);

  const [icon16, icon48, icon128] = await Promise.all([
    renderExtensionIconBlob(16),
    renderExtensionIconBlob(48),
    renderExtensionIconBlob(128),
  ]);
  zip.file('icons/icon16.png', icon16);
  zip.file('icons/icon48.png', icon48);
  zip.file('icons/icon128.png', icon128);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cabinmic-chrome-extension.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
