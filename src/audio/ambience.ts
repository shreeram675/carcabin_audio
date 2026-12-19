import type { AmbienceType } from './types';

function makeRng(seedStart: number) {
  let seed = seedStart % 2147483647;
  if (seed <= 0) seed += 2147483646;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function applyLoopCrossfade(buffer: AudioBuffer, fadeSeconds = 0.45) {
  const sr = buffer.sampleRate;
  const fadeLen = Math.min(Math.floor(sr * fadeSeconds), Math.floor(buffer.length * 0.15));
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < fadeLen; i++) {
      const a = i / fadeLen;
      const tailIdx = data.length - fadeLen + i;
      data[i] = data[i] * Math.sin(a * Math.PI * 0.5) + data[tailIdx] * Math.cos(a * Math.PI * 0.5);
    }
  }
}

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
  for (let ch = 0; ch < 2; ch++) {
    const data = channels[ch];
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < length; i++) {
      const w = rand() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.058;
      b6 = w * 0.115926;

      lp1 += dampCoeff * (pink - lp1);
      lp2 += 0.032 * (pink - lp2);
      // Combine muffled cabin roof body + soft windshield sheen
      data[i] += (lp1 * 0.82 + lp2 * 0.52) * washGain;
    }

    // Soft glass/roof raindrop patters
    for (let d = 0; d < dropCount; d++) {
      const start = Math.floor(rand() * (length - 1800));
      const amp = (0.018 + rand() * 0.052) * dropAmpScale;
      const freq = 520 + rand() * 1450;
      const len = Math.floor(170 + rand() * 480);
      const panL = ch === 0 ? 0.55 + rand() * 0.45 : 0.35 + rand() * 0.45;
      for (let j = 0; j < len; j++) {
        const idx = start + j;
        if (idx >= length) break;
        const attack = Math.min(1, j / 26);
        const env = attack * Math.exp(-j / (len * 0.25));
        data[idx] += Math.sin((2 * Math.PI * freq * j) / sr) * env * amp * panL;
      }
    }
  }
}

function addThunderClap(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  rand: () => number,
  startSec: number,
  durationSec: number,
  amplitude: number,
  pan: number // -1 left to +1 right
) {
  const startIdx = Math.floor(startSec * sr);
  const len = Math.floor(durationSec * sr);
  const gainL = Math.cos((pan + 1) * Math.PI * 0.25);
  const gainR = Math.sin((pan + 1) * Math.PI * 0.25);

  let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0;
  let rumbleL = 0, rumbleR = 0;

  // Create natural secondary boom echoes like distant clouds rolling across valleys
  const echo1 = 0.22 + rand() * 0.14;
  const echo2 = 0.48 + rand() * 0.18;

  for (let j = 0; j < len; j++) {
    const idx = startIdx + j;
    if (idx >= left.length) break;
    const t = j / len;

    // Multi-peak rolling thunder envelope
    const mainPeak = Math.exp(-Math.pow((t - 0.085) / 0.055, 2));
    const subPeak1 = 0.65 * Math.exp(-Math.pow((t - echo1) / 0.095, 2));
    const subPeak2 = 0.42 * Math.exp(-Math.pow((t - echo2) / 0.16, 2));
    const longTail = Math.exp(-t * 2.6) * (1 - Math.exp(-t * 36));
    const flutter = 0.72 + 0.28 * Math.sin(t * 26 + rand() * 0.15);
    const env = (mainPeak * 0.95 + subPeak1 + subPeak2 + longTail * 0.6) * flutter * amplitude;

    // Deeper filter as thunder travels farther away
    const crackCut = Math.max(0.012, 0.095 * (1 - t * 0.85));
    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;
    lpL1 += crackCut * (nL - lpL1);
    lpL2 += crackCut * 0.85 * (lpL1 - lpL2);
    lpR1 += crackCut * (nR - lpR1);
    lpR2 += crackCut * 0.85 * (lpR1 - lpR2);

    // Extra deep sub-bass pressure boom (32–85 Hz character)
    rumbleL += 0.008 * (nL - rumbleL);
    rumbleR += 0.008 * (nR - rumbleR);

    left[idx] += (lpL2 * 0.95 + rumbleL * 3.8) * env * gainL;
    right[idx] += (lpR2 * 0.95 + rumbleR * 3.8) * env * gainR;
  }
}

function addPassingCarWhoosh(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  rand: () => number,
  startSec: number,
  durationSec: number,
  amp: number,
  direction: 1 | -1
) {
  const startIdx = Math.floor(startSec * sr);
  const len = Math.floor(durationSec * sr);
  let lpL = 0, lpR = 0;
  for (let j = 0; j < len; j++) {
    const idx = startIdx + j;
    if (idx >= left.length) break;
    const t = j / len;
    const env = Math.sin(t * Math.PI);
    const shaped = env * env * env;
    const pan = direction === 1 ? t : 1 - t;
    const cut = 0.03 + shaped * 0.14;
    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;
    lpL += cut * (nL - lpL);
    lpR += cut * (nR - lpR);
    left[idx] += lpL * shaped * amp * Math.cos(pan * Math.PI * 0.5);
    right[idx] += lpR * shaped * amp * Math.sin(pan * Math.PI * 0.5);
  }
}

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
    // Soft rubber glide envelope + faint reversal thud at edges
    const bodyEnv = Math.sin(t * Math.PI);
    const glide = Math.pow(bodyEnv, 0.8);
    const thud = Math.exp(-Math.pow((t - 0.04) / 0.025, 2)) * 0.55;
    const n = rand() * 2 - 1;
    lp += 0.055 * (n - lp);
    const band = lp - hpPrev;
    hpPrev += 0.008 * (lp - hpPrev);
    // Faint muted rubber swoosh filtered inside the cabin
    const swoosh = band * glide * 0.72 + Math.sin(2 * Math.PI * 64 * (j / sr)) * thud * 0.18;
    const pan = forward ? 0.25 + t * 0.5 : 0.75 - t * 0.5;
    left[idx] += swoosh * amp * (1 - pan * 0.45);
    right[idx] += swoosh * amp * (0.55 + pan * 0.45);
  }
}

/**
 * Generates an independent 12-second seamlessly looping distant thunder bed
 * that can be layered cleanly on top of any rain, night, or coastal vibe!
 */
export function createThunderBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const duration = 12;
  const buffer = ctx.createBuffer(2, sr * duration, sr);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const rand = makeRng(77419);

  // Three nicely spaced rolling thunder events with natural stereo spread
  addThunderClap(left, right, sr, rand, 0.9, 4.2, 0.52, -0.45);
  addThunderClap(left, right, sr, rand, 5.1, 3.6, 0.36, 0.55);
  addThunderClap(left, right, sr, rand, 8.2, 3.5, 0.46, 0.12);

  applyLoopCrossfade(buffer, 0.5);
  return buffer;
}

/**
 * Synthesizes rich, seamless, vibe-focused stereo car ambience loops
 * completely in Web Audio API (no external audio assets needed).
 */
export function createAmbienceBuffer(ctx: BaseAudioContext, type: AmbienceType): AudioBuffer | null {
  if (type === 'none') return null;

  const sr = ctx.sampleRate;
  const duration = type === 'rain' || type === 'parked' ? 6 : 10;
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
    addRainWashAndDrops(left, right, sr, rand, 0.95, 0.12, 180, 1.0);
  } else if (type === 'thunderstorm') {
    // Richer heavy downpour + built-in distant thunder rolls
    addRainWashAndDrops(left, right, sr, rand, 1.15, 0.16, 300, 1.2);
    addThunderClap(left, right, sr, rand, 0.6, 3.8, 0.38, -0.5);
    addThunderClap(left, right, sr, rand, 5.2, 4.1, 0.44, 0.42);
  } else if (type === 'wipers') {
    // Cozy rain + gentle slow wiper cadence (~every 2.5s sweep out & back)
    addRainWashAndDrops(left, right, sr, rand, 0.92, 0.13, 190, 0.95);
    addWiperSweep(left, right, sr, rand, 1.1, 0.62, 0.58, true);
    addWiperSweep(left, right, sr, rand, 1.78, 0.62, 0.52, false);
    addWiperSweep(left, right, sr, rand, 6.1, 0.62, 0.56, true);
    addWiperSweep(left, right, sr, rand, 6.78, 0.62, 0.5, false);
  } else if (type === 'city-rain') {
    // Rain + warm muffled city hum + passing wet-asphalt cars
    addRainWashAndDrops(left, right, sr, rand, 0.8, 0.11, 140, 0.88);
    for (let ch = 0; ch < 2; ch++) {
      const d = ch === 0 ? left : right;
      let lp = 0;
      for (let i = 0; i < length; i++) {
        lp += 0.018 * ((rand() * 2 - 1) - lp);
        d[i] += lp * 0.14;
      }
    }
    addPassingCarWhoosh(left, right, sr, rand, 1.4, 2.3, 0.36, 1);
    addPassingCarWhoosh(left, right, sr, rand, 6.0, 2.6, 0.3, -1);
  } else if (type === 'highway') {
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let lp1 = 0, lp2 = 0, bp = 0;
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

        const mod = 0.88 + 0.12 * Math.sin(2 * Math.PI * 0.2 * t + ch * 0.8);
        lp1 += 0.05 * (pink - lp1);
        bp += 0.008 * (lp1 - bp);
        lp2 += 0.22 * (pink - lp2);
        data[i] += (lp1 - bp) * 1.9 * mod + lp2 * 0.16;
      }
    }
    addPassingCarWhoosh(left, right, sr, rand, 3.2, 1.9, 0.24, -1);
    addPassingCarWhoosh(left, right, sr, rand, 7.6, 1.7, 0.2, 1);
  } else if (type === 'coastal') {
    // Rolling ocean surf waves + soft breeze through slightly cracked window
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let lp1 = 0, lp2 = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const w = rand() * 2 - 1;
        // Two slow overlapping wave cycles across 10s loop
        const wave1 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 2 - 0.8 + ch * 0.35), 2.4);
        const wave2 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 1 + 1.2 - ch * 0.25), 1.8);
        const swell = 0.26 + wave1 * 0.62 + wave2 * 0.34;
        lp1 += (0.025 + wave1 * 0.07) * (w - lp1);
        lp2 += 0.09 * (w - lp2);
        data[i] += lp1 * swell * 0.42 + lp2 * 0.032;
      }
    }
  } else if (type === 'summer-night') {
    // Warm breeze + soft distant pulsing cricket chorus (sweet, soothing frequencies)
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const w = rand() * 2 - 1;
        lp += 0.03 * (w - lp);
        data[i] += lp * 0.085;
      }
    }
    const voices = [
      { freq: 3820, rate: 2.2, phase: 0.1, pan: 0.25, amp: 0.011 },
      { freq: 4180, rate: 1.9, phase: 1.7, pan: 0.78, amp: 0.009 },
      { freq: 3640, rate: 2.6, phase: 3.3, pan: 0.55, amp: 0.007 },
    ];
    for (const v of voices) {
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const chirpCycle = Math.sin(2 * Math.PI * v.rate * t + v.phase);
        const gate = chirpCycle > 0.25 ? Math.pow((chirpCycle - 0.25) / 0.75, 1.5) : 0;
        const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 28 * t);
        const s = Math.sin(2 * Math.PI * v.freq * t) * gate * pulse * v.amp;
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
        lp1 += 0.02 * (w - lp1);
        lp2 += 0.065 * (w - lp2);
        const breath = 0.9 + 0.1 * Math.sin(2 * Math.PI * 0.17 * t + ch * 1.1);
        data[i] += (lp1 * 0.34 + (lp2 - lp1) * 0.1) * breath;
      }
    }
  }

  applyLoopCrossfade(buffer, type === 'parked' || type === 'rain' ? 0.35 : 0.55);
  return buffer;
}

export function ambienceGainFor(type: AmbienceType, level: number): number {
  const norm = Math.max(0, Math.min(1, level / 100));
  if (type === 'thunderstorm') return norm * norm * 0.24 + norm * 0.07;
  if (type === 'rain' || type === 'wipers') return norm * norm * 0.21 + norm * 0.06;
  if (type === 'city-rain' || type === 'coastal') return norm * norm * 0.22 + norm * 0.065;
  if (type === 'highway') return norm * norm * 0.16 + norm * 0.05;
  if (type === 'summer-night') return norm * norm * 0.2 + norm * 0.06;
  return norm * norm * 0.1 + norm * 0.03;
}

export function thunderGainFor(level: number): number {
  const norm = Math.max(0, Math.min(1, level / 100));
  return norm * norm * 0.42 + norm * 0.1;
}
