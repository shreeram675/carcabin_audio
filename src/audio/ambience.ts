import type { AmbienceType } from './types';

function makeRng(seedStart: number) {
  let seed = seedStart % 2147483647;
  if (seed <= 0) seed += 2147483646;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function applyLoopCrossfade(buffer: AudioBuffer, fadeSeconds = 0.65) {
  const sr = buffer.sampleRate;
  const fadeLen = Math.min(Math.floor(sr * fadeSeconds), Math.floor(buffer.length * 0.16));
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < fadeLen; i++) {
      const a = i / fadeLen;
      const tailIdx = data.length - fadeLen + i;
      // Equal-power crossfade keeps steady rain/road level perfectly flat across the loop seam
      data[i] = data[i] * Math.sin(a * Math.PI * 0.5) + data[tailIdx] * Math.cos(a * Math.PI * 0.5);
    }
  }
}

/**
 * Physical rain-on-car synthesis:
 * 1. Continuous muffled steel-roof wash (slowly breathing with gentle wind gusts)
 * 2. Realistic micro-noise impact drops: damped low-mid roof thuds + crisp glass ticks
 *    (Zero synthetic sine "bloops"!)
 */
function addRainWashAndDrops(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  rand: () => number,
  washGain: number,
  dampCoeff: number,
  dropCount: number,
  dropAmpScale: number
) {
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
      // Voss-style pink noise bed
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.055;
      b6 = w * 0.115926;

      // Subtle periodic gust swell so loop stays alive and seamless
      const gust = 0.88 + 0.12 * Math.sin(2 * Math.PI * (t / durationSec) * 1 + ch * 0.55);

      // Muffled steel roof body (two-pole low-pass)
      roofLp1 += dampCoeff * (pink - roofLp1);
      roofLp2 += dampCoeff * 0.65 * (roofLp1 - roofLp2);

      // Subtle windshield rain hiss band (band-passed)
      glassLp += 0.24 * (pink - glassLp);
      glassHp += 0.035 * (glassLp - glassHp);
      const glassSizzle = glassLp - glassHp;

      data[i] += (roofLp2 * 1.15 + glassSizzle * 0.42) * washGain * gust;
    }
  }

  // Physical noise-transient droplets hitting both steel roof and glass
  for (let d = 0; d < dropCount; d++) {
    const start = Math.floor(rand() * (length - Math.floor(sr * 0.06)));
    const isRoofThud = rand() < 0.52;
    const amp = (isRoofThud ? 0.03 + rand() * 0.07 : 0.022 + rand() * 0.055) * dropAmpScale;
    const len = Math.floor((isRoofThud ? 0.014 + rand() * 0.026 : 0.004 + rand() * 0.011) * sr);
    const pan = rand();
    const gL = Math.cos(pan * Math.PI * 0.5);
    const gR = Math.sin(pan * Math.PI * 0.5);

    const cut = isRoofThud ? 0.05 + rand() * 0.07 : 0.26 + rand() * 0.34;
    const hpCut = isRoofThud ? 0.012 : 0.09;
    let lp = 0, hp = 0;

    for (let j = 0; j < len; j++) {
      const idx = start + j;
      if (idx >= length) break;
      const n = rand() * 2 - 1;
      lp += cut * (n - lp);
      hp += hpCut * (lp - hp);
      const grain = lp - hp;
      const env = Math.min(1, j / Math.max(4, sr * 0.0005)) * Math.exp(-j / (len * 0.22));
      const s = grain * env * amp;
      left[idx] += s * gL;
      right[idx] += s * gR;
    }
  }
}

/**
 * Physically-modeled distant rolling thunder:
 * Atmospheric mid-band initial crack + multi-echo valley rolling + deep sub pressure bloom.
 */
function addThunderClap(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  rand: () => number,
  startSec: number,
  durationSec: number,
  amplitude: number,
  pan: number
) {
  const startIdx = Math.floor(startSec * sr);
  const len = Math.floor(durationSec * sr);
  const gainL = Math.cos((pan + 1) * Math.PI * 0.25);
  const gainR = Math.sin((pan + 1) * Math.PI * 0.25);

  let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0;
  let crackL = 0, crackR = 0, crackHpL = 0, crackHpR = 0;
  let rL = 0, rR = 0;

  const echo1 = 0.20 + rand() * 0.13;
  const echo2 = 0.44 + rand() * 0.16;
  const echo3 = 0.68 + rand() * 0.12;

  for (let j = 0; j < len; j++) {
    const idx = startIdx + j;
    if (idx >= left.length) break;
    const t = j / len;

    // Crack bursts early then air absorption darkens the sound smoothly over distance
    const crackEnv = Math.exp(-Math.pow((t - 0.045) / 0.028, 2)) * 0.55;
    const mainPeak = Math.exp(-Math.pow((t - 0.095) / 0.055, 2)) * 0.92;
    const subPeak1 = 0.68 * Math.exp(-Math.pow((t - echo1) / 0.09, 2));
    const subPeak2 = 0.48 * Math.exp(-Math.pow((t - echo2) / 0.14, 2));
    const subPeak3 = 0.28 * Math.exp(-Math.pow((t - echo3) / 0.16, 2));
    const longTail = Math.exp(-t * 2.5) * (1 - Math.exp(-t * 32)) * 0.52;
    const flutter = 0.74 + 0.26 * Math.sin(t * 22 + Math.sin(t * 9) * 1.4);

    const rollEnv = (mainPeak + subPeak1 + subPeak2 + subPeak3 + longTail) * flutter * amplitude;
    const cut = Math.max(0.009, 0.088 * Math.pow(1 - t, 1.5) + 0.009);

    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;

    // Distant mid-low crack texture
    crackL += 0.14 * (nL - crackL); crackHpL += 0.02 * (crackL - crackHpL);
    crackR += 0.14 * (nR - crackR); crackHpR += 0.02 * (crackR - crackHpR);

    // Rolling cloud scatter
    lpL1 += cut * (nL - lpL1); lpL2 += cut * 0.85 * (lpL1 - lpL2);
    lpR1 += cut * (nR - lpR1); lpR2 += cut * 0.85 * (lpR1 - lpR2);

    // Deep sub-bass cabin floor rumble (28–75 Hz)
    rL += 0.0065 * (nL - rL);
    rR += 0.0065 * (nR - rR);

    left[idx] += ((lpL2 * 1.05 + rL * 4.4) * rollEnv + (crackL - crackHpL) * crackEnv * amplitude) * gainL;
    right[idx] += ((lpR2 * 1.05 + rR * 4.4) * rollEnv + (crackR - crackHpR) * crackEnv * amplitude) * gainR;
  }
}

/**
 * Doppler-shifted wet or dry passing car whoosh.
 */
function addPassingCarWhoosh(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  rand: () => number,
  startSec: number,
  durationSec: number,
  amp: number,
  direction: 1 | -1,
  wetRoad = false
) {
  const startIdx = Math.floor(startSec * sr);
  const len = Math.floor(durationSec * sr);
  let lpL = 0, lpR = 0, szL = 0, szR = 0, szHpL = 0, szHpR = 0;

  for (let j = 0; j < len; j++) {
    const idx = startIdx + j;
    if (idx >= left.length) break;
    const t = j / len;
    const env = Math.pow(Math.sin(t * Math.PI), 2.8);
    const pan = direction === 1 ? 0.1 + t * 0.8 : 0.9 - t * 0.8;
    // Cutoff drops smoothly after closest approach (real Doppler + receding wheel spray!)
    const doppler = 1.18 - t * 0.42;
    const cut = (0.025 + env * 0.11) * doppler;

    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;
    lpL += cut * (nL - lpL);
    lpR += cut * (nR - lpR);

    let wL = lpL * 1.25;
    let wR = lpR * 1.25;
    if (wetRoad) {
      szL += 0.22 * doppler * (nL - szL); szHpL += 0.04 * (szL - szHpL);
      szR += 0.22 * doppler * (nR - szR); szHpR += 0.04 * (szR - szHpR);
      wL += (szL - szHpL) * 0.6;
      wR += (szR - szHpR) * 0.6;
    }

    left[idx] += wL * env * amp * Math.cos(pan * Math.PI * 0.5);
    right[idx] += wR * env * amp * Math.sin(pan * Math.PI * 0.5);
  }
}

/**
 * Cozy muffled rubber windshield wiper sweep across wet glass.
 */
function addWiperSweep(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  rand: () => number,
  startSec: number,
  sweepDurSec: number,
  amp: number,
  forward: boolean
) {
  const startIdx = Math.floor(startSec * sr);
  const len = Math.floor(sweepDurSec * sr);
  let lp = 0, hpPrev = 0;
  for (let j = 0; j < len; j++) {
    const idx = startIdx + j;
    if (idx >= left.length) break;
    const t = j / len;
    const bodyEnv = Math.sin(t * Math.PI);
    const glide = Math.pow(bodyEnv, 0.72);
    // Damped arm-linkage thump at blade reversal
    const thudStart = Math.exp(-Math.pow((t - 0.035) / 0.022, 2)) * 0.62;
    const thudEnd = Math.exp(-Math.pow((t - 0.965) / 0.022, 2)) * 0.42;
    const speedCut = 0.042 + bodyEnv * 0.036;

    const n = rand() * 2 - 1;
    lp += speedCut * (n - lp);
    const band = lp - hpPrev;
    hpPrev += 0.011 * (lp - hpPrev);

    const swoosh = band * glide * 0.85 + Math.sin(2 * Math.PI * 58 * (j / sr)) * (thudStart + thudEnd) * 0.16;
    const pan = forward ? 0.28 + t * 0.44 : 0.72 - t * 0.44;
    left[idx] += swoosh * amp * Math.cos(pan * Math.PI * 0.5);
    right[idx] += swoosh * amp * Math.sin(pan * Math.PI * 0.5);
  }
}

export function createThunderBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const duration = 12;
  const buffer = ctx.createBuffer(2, sr * duration, sr);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const rand = makeRng(77419);

  addThunderClap(left, right, sr, rand, 0.8, 4.4, 0.56, -0.42);
  addThunderClap(left, right, sr, rand, 5.2, 3.8, 0.38, 0.52);
  addThunderClap(left, right, sr, rand, 8.3, 3.4, 0.48, 0.08);

  applyLoopCrossfade(buffer, 0.65);
  return buffer;
}

export function createAmbienceBuffer(ctx: BaseAudioContext, type: AmbienceType): AudioBuffer | null {
  if (type === 'none') return null;

  const sr = ctx.sampleRate;
  const duration = type === 'parked' ? 8 : 12;
  const length = sr * duration;
  const buffer = ctx.createBuffer(2, length, sr);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const rand = makeRng(
    type === 'thunderstorm' ? 30921 :
    type === 'wipers' ? 50113 :
    type === 'city-rain' ? 61201 :
    type === 'coastal' ? 88421 :
    type === 'summer-night' ? 92117 :
    type === 'highway' ? 44171 :
    type === 'parked' ? 72133 : 19921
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
      for (let i = 0; i < length; i++) {
        lp += 0.014 * ((rand() * 2 - 1) - lp);
        d[i] += lp * 0.18;
      }
    }
    addPassingCarWhoosh(left, right, sr, rand, 1.4, 2.5, 0.42, 1, true);
    addPassingCarWhoosh(left, right, sr, rand, 6.8, 2.8, 0.34, -1, true);
  } else if (type === 'highway') {
    // 3-layer realistic cabin cruise: tire rumble + A-pillar wind + subtle asphalt joint pulses
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let tireLp = 0, tireHp = 0, windLp = 0, windHp = 0;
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

        // Smooth speed-wave breathing
        const mod = 0.88 + 0.12 * Math.sin(2 * Math.PI * (t / duration) * 2 + ch * 0.65);
        // Tire-on-asphalt body (65–280 Hz)
        tireLp += 0.042 * (pink - tireLp);
        tireHp += 0.006 * (tireLp - tireHp);
        // Soft A-pillar wind shear (350–1200 Hz)
        windLp += 0.16 * (pink - windLp);
        windHp += 0.045 * (windLp - windHp);

        data[i] += (tireLp - tireHp) * 2.15 * mod + (windLp - windHp) * 0.34;
      }
    }
    // Faint muted bridge expansion joint ticks (subtle hypnotic road rhythm!)
    for (let jSec = 2.4; jSec < duration - 1.0; jSec += 3.1) {
      const start = Math.floor(jSec * sr);
      for (let k = 0; k < Math.floor(sr * 0.055); k++) {
        const idx = start + k;
        if (idx >= length) break;
        const env = Math.sin((k / (sr * 0.055)) * Math.PI);
        const thump = Math.sin(2 * Math.PI * 68 * (k / sr)) * env * env * 0.022;
        left[idx] += thump;
        right[idx] += thump;
      }
    }
    addPassingCarWhoosh(left, right, sr, rand, 3.4, 2.0, 0.25, -1, false);
    addPassingCarWhoosh(left, right, sr, rand, 8.6, 1.9, 0.22, 1, false);
  } else if (type === 'coastal') {
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let surfLp = 0, foamLp = 0, foamHp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const w = rand() * 2 - 1;
        const wave1 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 2 - 0.8 + ch * 0.3), 2.5);
        const wave2 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 1 + 1.1 - ch * 0.25), 1.9);
        const foam = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 2 - 1.15 + ch * 0.2), 3.4);
        surfLp += (0.018 + wave1 * 0.048) * (w - surfLp);
        foamLp += 0.14 * (w - foamLp);
        foamHp += 0.03 * (foamLp - foamHp);
        data[i] += surfLp * (0.24 + wave1 * 0.62 + wave2 * 0.32) * 0.44 + (foamLp - foamHp) * (0.05 + foam * 0.14);
      }
    }
  } else if (type === 'summer-night') {
    // Warm distant breeze + softer, organic multi-harmonic distant crickets
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let lp = 0;
      for (let i = 0; i < length; i++) {
        lp += 0.025 * ((rand() * 2 - 1) - lp);
        data[i] += lp * 0.095;
      }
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
        const tone =
          Math.sin(2 * Math.PI * v.freq * t) * 0.78 +
          Math.sin(2 * Math.PI * (v.freq * 1.012) * t + 0.7) * 0.22;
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
        const t = i / sr;
        const w = rand() * 2 - 1;
        lp1 += 0.018 * (w - lp1);
        lp2 += 0.055 * (w - lp2);
        const breath = 0.9 + 0.1 * Math.sin(2 * Math.PI * (t / duration) * 2 + ch * 1.1);
        data[i] += (lp1 * 0.32 + (lp2 - lp1) * 0.09) * breath;
      }
    }
  }

  applyLoopCrossfade(buffer, type === 'parked' ? 0.45 : 0.7);
  return buffer;
}

export function ambienceGainFor(type: AmbienceType, level: number): number {
  const norm = Math.max(0, Math.min(1, level / 100));
  if (type === 'thunderstorm') return norm * norm * 0.28 + norm * 0.08;
  if (type === 'rain' || type === 'wipers') return norm * norm * 0.25 + norm * 0.07;
  if (type === 'city-rain' || type === 'coastal') return norm * norm * 0.25 + norm * 0.072;
  if (type === 'highway') return norm * norm * 0.19 + norm * 0.055;
  if (type === 'summer-night') return norm * norm * 0.22 + norm * 0.06;
  return norm * norm * 0.11 + norm * 0.032;
}

export function thunderGainFor(level: number): number {
  const norm = Math.max(0, Math.min(1, level / 100));
  return norm * norm * 0.46 + norm * 0.11;
}
