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
      version: '1.3.0',
      description:
        'Transforms any Chrome tab audio into balanced stereo car speakers (SUV, Luxury Sedan, Sedan, Coupe, Hatchback, Classic) with rain, thunder, wipers, coastal, and night vibes.',
      permissions: ['tabCapture', 'offscreen', 'storage', 'activeTab'],
      background: {
        service_worker: 'background.js',
      },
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

function buildBackgroundJs(defaultParams: CarAudioParams, defaultPresetId: string): string {
  return `// CabinMic Manifest V3 Service Worker (v1.2.0)
const DEFAULT_PARAMS = ${JSON.stringify(defaultParams, null, 2)};
const DEFAULT_PRESET_ID = ${JSON.stringify(defaultPresetId)};

let activeTabId = null;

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
      justification: 'Process captured tab audio through the CabinMic Web Audio car-cabin DSP and ambience engine.',
    });
  } catch (err) {
    if (!String(err).includes('single offscreen')) throw err;
  }
}

async function getStoredState() {
  const data = await chrome.storage.local.get(['params', 'presetId']);
  return {
    params: data.params ? { ...DEFAULT_PARAMS, ...data.params } : { ...DEFAULT_PARAMS },
    presetId: data.presetId || DEFAULT_PRESET_ID,
  };
}

function updateBadge(enabled) {
  if (enabled) {
    chrome.action.setBadgeText({ text: 'ON' });
    chrome.action.setBadgeBackgroundColor({ color: '#E59A38' });
    chrome.action.setBadgeTextColor({ color: '#0E1012' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

async function stopActiveCapture() {
  if (await hasOffscreenDocument()) {
    try {
      await chrome.runtime.sendMessage({ target: 'offscreen', type: 'STOP_CAPTURE' });
    } catch {}
  }
  activeTabId = null;
  updateBadge(false);
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeTabId) stopActiveCapture();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target === 'offscreen') return false;

  (async () => {
    try {
      if (msg.type === 'GET_STATE') {
        const stored = await getStoredState();
        sendResponse({ ok: true, activeTabId, params: stored.params, presetId: stored.presetId });
        return;
      }

      if (msg.type === 'START_CAPTURE') {
        const tabId = msg.tabId;
        if (!tabId) {
          sendResponse({ ok: false, error: 'No active tab selected.' });
          return;
        }
        await ensureOffscreenDocument();
        if (activeTabId !== null) {
          await stopActiveCapture();
          await ensureOffscreenDocument();
        }
        const stored = await getStoredState();
        const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
        const result = await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'START_CAPTURE',
          streamId,
          tabId,
          params: stored.params,
        });
        if (result && result.ok) {
          activeTabId = tabId;
          updateBadge(true);
          sendResponse({ ok: true, activeTabId });
        } else {
          sendResponse({ ok: false, error: result?.error || 'Could not start audio capture.' });
        }
        return;
      }

      if (msg.type === 'STOP_CAPTURE') {
        await stopActiveCapture();
        sendResponse({ ok: true, activeTabId: null });
        return;
      }

      if (msg.type === 'UPDATE_PARAMS') {
        const params = { ...DEFAULT_PARAMS, ...(msg.params || {}) };
        await chrome.storage.local.set({
          params,
          ...(msg.presetId !== undefined ? { presetId: msg.presetId } : {}),
        });
        if (await hasOffscreenDocument()) {
          await chrome.runtime.sendMessage({ target: 'offscreen', type: 'UPDATE_PARAMS', params });
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'OFFSCREEN_STOPPED') {
        activeTabId = null;
        updateBadge(false);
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
    <script src="offscreen.js"></script>
  </body>
</html>
`;
}

function buildOffscreenJs(): string {
  return `// CabinMic Offscreen Web Audio Engine (v1.2.0)
// Balanced symmetrical stereo car cabin DSP + lush rain, thunder, wipers,
// city rain, highway, coastal waves, and summer night crickets soundscapes.

const MIC_PROFILES = ${JSON.stringify(MIC_PROFILES, null, 2)};

let activeCtx = null;
let activeStream = null;
let engine = null;

function makeRng(seedStart) {
  let seed = seedStart % 2147483647;
  if (seed <= 0) seed += 2147483646;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function applyLoopCrossfade(buffer, fadeSec) {
  const fadeLen = Math.min(Math.floor(buffer.sampleRate * fadeSec), Math.floor(buffer.length * 0.15));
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
  for (let ch = 0; ch < 2; ch++) {
    const data = channels[ch];
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lp1 = 0, lp2 = 0;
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
      data[i] += (lp1 * 0.82 + lp2 * 0.52) * washGain;
    }
    for (let d = 0; d < dropCount; d++) {
      const start = Math.floor(rand() * (length - 1800));
      const amp = (0.018 + rand() * 0.052) * dropAmpScale;
      const freq = 520 + rand() * 1450;
      const len = Math.floor(170 + rand() * 480);
      const pan = ch === 0 ? 0.55 + rand() * 0.45 : 0.35 + rand() * 0.45;
      for (let j = 0; j < len; j++) {
        if (start + j >= length) break;
        const env = Math.min(1, j / 26) * Math.exp(-j / (len * 0.25));
        data[start + j] += Math.sin((2 * Math.PI * freq * j) / sr) * env * amp * pan;
      }
    }
  }
}

function addThunderClap(left, right, sr, rand, startSec, durationSec, amplitude, pan) {
  const startIdx = Math.floor(startSec * sr);
  const len = Math.floor(durationSec * sr);
  const gainL = Math.cos((pan + 1) * Math.PI * 0.25);
  const gainR = Math.sin((pan + 1) * Math.PI * 0.25);
  let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0, rL = 0, rR = 0;
  const e1 = 0.22 + rand() * 0.14;
  const e2 = 0.48 + rand() * 0.18;
  for (let j = 0; j < len; j++) {
    const idx = startIdx + j;
    if (idx >= left.length) break;
    const t = j / len;
    const env = (Math.exp(-Math.pow((t - 0.085) / 0.055, 2)) * 0.95
      + 0.65 * Math.exp(-Math.pow((t - e1) / 0.095, 2))
      + 0.42 * Math.exp(-Math.pow((t - e2) / 0.16, 2))
      + Math.exp(-t * 2.6) * (1 - Math.exp(-t * 36)) * 0.6)
      * (0.72 + 0.28 * Math.sin(t * 26 + rand() * 0.15)) * amplitude;
    const cut = Math.max(0.012, 0.095 * (1 - t * 0.85));
    const nL = rand() * 2 - 1, nR = rand() * 2 - 1;
    lpL1 += cut * (nL - lpL1); lpL2 += cut * 0.85 * (lpL1 - lpL2);
    lpR1 += cut * (nR - lpR1); lpR2 += cut * 0.85 * (lpR1 - lpR2);
    rL += 0.008 * (nL - rL); rR += 0.008 * (nR - rR);
    left[idx] += (lpL2 * 0.95 + rL * 3.8) * env * gainL;
    right[idx] += (lpR2 * 0.95 + rR * 3.8) * env * gainR;
  }
}

function addPassingCarWhoosh(left, right, sr, rand, startSec, durationSec, amp, dir) {
  const startIdx = Math.floor(startSec * sr);
  const len = Math.floor(durationSec * sr);
  let lpL = 0, lpR = 0;
  for (let j = 0; j < len; j++) {
    const idx = startIdx + j;
    if (idx >= left.length) break;
    const t = j / len;
    const s = Math.pow(Math.sin(t * Math.PI), 3);
    const pan = dir === 1 ? t : 1 - t;
    const cut = 0.03 + s * 0.14;
    lpL += cut * ((rand() * 2 - 1) - lpL);
    lpR += cut * ((rand() * 2 - 1) - lpR);
    left[idx] += lpL * s * amp * Math.cos(pan * Math.PI * 0.5);
    right[idx] += lpR * s * amp * Math.sin(pan * Math.PI * 0.5);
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
    const glide = Math.pow(Math.sin(t * Math.PI), 0.8);
    const thud = Math.exp(-Math.pow((t - 0.04) / 0.025, 2)) * 0.55;
    lp += 0.055 * ((rand() * 2 - 1) - lp);
    const band = lp - hpPrev;
    hpPrev += 0.008 * (lp - hpPrev);
    const swoosh = band * glide * 0.72 + Math.sin(2 * Math.PI * 64 * (j / sr)) * thud * 0.18;
    const pan = forward ? 0.25 + t * 0.5 : 0.75 - t * 0.5;
    left[idx] += swoosh * amp * (1 - pan * 0.45);
    right[idx] += swoosh * amp * (0.55 + pan * 0.45);
  }
}

function createThunderBuffer(ctx) {
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, sr * 12, sr);
  const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
  const rand = makeRng(77419);
  addThunderClap(l, r, sr, rand, 0.9, 4.2, 0.52, -0.45);
  addThunderClap(l, r, sr, rand, 5.1, 3.6, 0.36, 0.55);
  addThunderClap(l, r, sr, rand, 8.2, 3.5, 0.46, 0.12);
  applyLoopCrossfade(buffer, 0.5);
  return buffer;
}

function createAmbienceBuffer(ctx, type) {
  if (type === 'none') return null;
  const sr = ctx.sampleRate;
  const duration = type === 'rain' || type === 'parked' ? 6 : 10;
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
    addRainWashAndDrops(left, right, sr, rand, 0.95, 0.12, 180, 1.0);
  } else if (type === 'thunderstorm') {
    addRainWashAndDrops(left, right, sr, rand, 1.15, 0.16, 300, 1.2);
    addThunderClap(left, right, sr, rand, 0.6, 3.8, 0.38, -0.5);
    addThunderClap(left, right, sr, rand, 5.2, 4.1, 0.44, 0.42);
  } else if (type === 'wipers') {
    addRainWashAndDrops(left, right, sr, rand, 0.92, 0.13, 190, 0.95);
    addWiperSweep(left, right, sr, rand, 1.1, 0.62, 0.58, true);
    addWiperSweep(left, right, sr, rand, 1.78, 0.62, 0.52, false);
    addWiperSweep(left, right, sr, rand, 6.1, 0.62, 0.56, true);
    addWiperSweep(left, right, sr, rand, 6.78, 0.62, 0.5, false);
  } else if (type === 'city-rain') {
    addRainWashAndDrops(left, right, sr, rand, 0.8, 0.11, 140, 0.88);
    for (let ch = 0; ch < 2; ch++) {
      const d = ch === 0 ? left : right;
      let lp = 0;
      for (let i = 0; i < length; i++) { lp += 0.018 * ((rand() * 2 - 1) - lp); d[i] += lp * 0.14; }
    }
    addPassingCarWhoosh(left, right, sr, rand, 1.4, 2.3, 0.36, 1);
    addPassingCarWhoosh(left, right, sr, rand, 6.0, 2.6, 0.3, -1);
  } else if (type === 'highway') {
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lp1 = 0, lp2 = 0, bp = 0;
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
        lp1 += 0.05 * (pink - lp1); bp += 0.008 * (lp1 - bp); lp2 += 0.22 * (pink - lp2);
        data[i] += (lp1 - bp) * 1.9 * (0.88 + 0.12 * Math.sin(2 * Math.PI * 0.2 * t + ch * 0.8)) + lp2 * 0.16;
      }
    }
    addPassingCarWhoosh(left, right, sr, rand, 3.2, 1.9, 0.24, -1);
    addPassingCarWhoosh(left, right, sr, rand, 7.6, 1.7, 0.2, 1);
  } else if (type === 'coastal') {
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let lp1 = 0, lp2 = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sr, w = rand() * 2 - 1;
        const wave1 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 2 - 0.8 + ch * 0.35), 2.4);
        const wave2 = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (t / duration) * 1 + 1.2 - ch * 0.25), 1.8);
        lp1 += (0.025 + wave1 * 0.07) * (w - lp1); lp2 += 0.09 * (w - lp2);
        data[i] += lp1 * (0.26 + wave1 * 0.62 + wave2 * 0.34) * 0.42 + lp2 * 0.032;
      }
    }
  } else if (type === 'summer-night') {
    for (let ch = 0; ch < 2; ch++) {
      const data = ch === 0 ? left : right;
      let lp = 0;
      for (let i = 0; i < length; i++) { lp += 0.03 * ((rand() * 2 - 1) - lp); data[i] += lp * 0.085; }
    }
    const voices = [
      { freq: 3820, rate: 2.2, phase: 0.1, pan: 0.25, amp: 0.011 },
      { freq: 4180, rate: 1.9, phase: 1.7, pan: 0.78, amp: 0.009 },
      { freq: 3640, rate: 2.6, phase: 3.3, pan: 0.55, amp: 0.007 },
    ];
    for (const v of voices) {
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const c = Math.sin(2 * Math.PI * v.rate * t + v.phase);
        const gate = c > 0.25 ? Math.pow((c - 0.25) / 0.75, 1.5) : 0;
        const s = Math.sin(2 * Math.PI * v.freq * t) * gate * (0.5 + 0.5 * Math.sin(2 * Math.PI * 28 * t)) * v.amp;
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
        lp1 += 0.02 * (w - lp1); lp2 += 0.065 * (w - lp2);
        data[i] += (lp1 * 0.34 + (lp2 - lp1) * 0.1) * (0.9 + 0.1 * Math.sin(2 * Math.PI * 0.17 * t + ch * 1.1));
      }
    }
  }

  applyLoopCrossfade(buffer, type === 'parked' || type === 'rain' ? 0.35 : 0.55);
  return buffer;
}

function ambienceGainFor(type, level) {
  const n = Math.max(0, Math.min(1, level / 100));
  if (type === 'thunderstorm') return n * n * 0.24 + n * 0.07;
  if (type === 'rain' || type === 'wipers') return n * n * 0.21 + n * 0.06;
  if (type === 'city-rain' || type === 'coastal') return n * n * 0.22 + n * 0.065;
  if (type === 'highway') return n * n * 0.16 + n * 0.05;
  if (type === 'summer-night') return n * n * 0.2 + n * 0.06;
  return n * n * 0.1 + n * 0.03;
}

function thunderGainFor(level) {
  const n = Math.max(0, Math.min(1, level / 100));
  return n * n * 0.42 + n * 0.1;
}

function makeSpeakerCurve(driveNorm) {
  const samples = 2048;
  const curve = new Float32Array(samples);
  const k = 1.0 + driveNorm * 1.85;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh((x >= 0 ? x : x * (1 - driveNorm * 0.045)) * k) / norm;
  }
  return curve;
}

function makeRattleCurve(amount) {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const k = 1.2 + amount * 5.2;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    curve[i] = Math.tanh(((i * 2) / samples - 1) * k) / norm;
  }
  return curve;
}

function createCarImpulseResponse(ctx, cabinSize) {
  const sizeNorm = Math.max(0, Math.min(1, cabinSize / 100));
  const duration = Math.min(0.38, 0.115 + sizeNorm * 0.18);
  const sr = ctx.sampleRate;
  const length = Math.max(512, Math.floor(sr * duration));
  const impulse = ctx.createBuffer(2, length, sr);
  const rand = makeRng(419831);
  const left = impulse.getChannelData(0), right = impulse.getChannelData(1);

  const reflections = [
    [2.8, 0.48, 0.45], [4.4, 0.46, 0.55], [6.7, 0.39, 0.65], [9.2, 0.36, 0.72],
    [12.4, 0.26, 0.85], [16.1, 0.24, 0.95], [21.4, 0.18, 1.15], [27.8, 0.14, 1.35],
    [35.2, 0.11, 1.5], [44.0, 0.08, 1.75],
  ];
  const scale = 0.78 + sizeNorm * 0.58;
  for (const [ms, amp, spreadMs] of reflections) {
    const center = (ms * scale * sr) / 1000;
    const sigma = Math.max(4, (spreadMs * sr) / 1000);
    const radius = Math.ceil(sigma * 2.5);
    const signR = rand() > 0.45 ? 1 : -1;
    for (let offset = -radius; offset <= radius; offset++) {
      const idx = Math.floor(center + offset);
      if (idx >= 0 && idx < length) {
        const g = Math.exp(-(offset * offset) / (2 * sigma * sigma));
        left[idx] += amp * g * (0.65 + 0.35 * (rand() * 2 - 1)) * 0.18;
        right[idx] += amp * g * (0.65 + 0.35 * (rand() * 2 - 1)) * 0.18 * signR;
      }
    }
  }
  const preDelay = Math.floor(sr * 0.004);
  let lpL1 = 0, lpR1 = 0, lpL2 = 0, lpR2 = 0;
  for (let i = preDelay; i < length; i++) {
    const t = (i - preDelay) / (length - preDelay);
    const env = Math.pow(1 - t, 2.2) * Math.exp(-t * 4.2);
    const c = Math.max(0.055, 0.36 * (1 - t * 0.78));
    lpL1 += c * ((rand() * 2 - 1) - lpL1); lpL2 += c * 0.75 * (lpL1 - lpL2);
    lpR1 += c * ((rand() * 2 - 1) - lpR1); lpR2 += c * 0.75 * (lpR1 - lpR2);
    left[i] += lpL2 * env * 0.28; right[i] += lpR2 * env * 0.28;
  }
  const normCh = (d) => {
    let mean = 0; for (let i = 0; i < d.length; i++) mean += d[i]; mean /= d.length;
    let e = 0; for (let i = 0; i < d.length; i++) { d[i] -= mean; e += d[i] * d[i]; }
    const g = e > 0 ? Math.min(2.6, 0.088 / Math.sqrt(e / d.length)) : 1;
    for (let i = 0; i < d.length; i++) d[i] *= g;
  };
  normCh(left); normCh(right);
  return impulse;
}

function createCarEngine(ctx, sourceNode, initialParams) {
  const dryGain = ctx.createGain(), wetGain = ctx.createGain(), wetTrim = ctx.createGain();
  wetTrim.gain.value = 0.6;

  const subHPF = ctx.createBiquadFilter(); subHPF.type = 'highpass'; subHPF.Q.value = 0.71;
  const bassShelf = ctx.createBiquadFilter(); bassShelf.type = 'lowshelf';
  const bassPeak = ctx.createBiquadFilter(); bassPeak.type = 'peaking'; bassPeak.Q.value = 1.15;
  const doorWarmth = ctx.createBiquadFilter(); doorWarmth.type = 'peaking'; doorWarmth.frequency.value = 215; doorWarmth.Q.value = 1.1;
  const crossoverDip = ctx.createBiquadFilter(); crossoverDip.type = 'peaking'; crossoverDip.frequency.value = 460; crossoverDip.Q.value = 0.9;
  const dashRes = ctx.createBiquadFilter(); dashRes.type = 'peaking'; dashRes.frequency.value = 1480; dashRes.Q.value = 1.05;

  const speakerShaper = ctx.createWaveShaper(); speakerShaper.oversample = '4x';
  const rattleFilter = ctx.createBiquadFilter(); rattleFilter.type = 'bandpass'; rattleFilter.frequency.value = 115; rattleFilter.Q.value = 1.4;
  const rattleShaper = ctx.createWaveShaper(); rattleShaper.oversample = '2x';
  const rattleGain = ctx.createGain(), speakerSum = ctx.createGain();
  const speakerLPF = ctx.createBiquadFilter(); speakerLPF.type = 'lowpass'; speakerLPF.Q.value = 0.68;

  const splitter = ctx.createChannelSplitter(2), merger = ctx.createChannelMerger(2);
  const gDL = ctx.createGain(), gDR = ctx.createGain(), gCLR = ctx.createGain(), gCRL = ctx.createGain();

  const convolver = ctx.createConvolver();
  const irTone = ctx.createBiquadFilter(); irTone.type = 'lowpass'; irTone.Q.value = 0.65;
  const irDirect = ctx.createGain(), irSend = ctx.createGain(), irReturn = ctx.createGain(), cabinBus = ctx.createGain();

  const micHPF = ctx.createBiquadFilter(); micHPF.type = 'highpass'; micHPF.Q.value = 0.71;
  const micBox = ctx.createBiquadFilter(); micBox.type = 'peaking'; micBox.Q.value = 1.05;
  const micPresence = ctx.createBiquadFilter(); micPresence.type = 'peaking';
  const micLPF = ctx.createBiquadFilter(); micLPF.type = 'lowpass'; micLPF.Q.value = 0.68;

  const wSplit = ctx.createChannelSplitter(2), wMerge = ctx.createChannelMerger(2);
  const msLL = ctx.createGain(), msLR = ctx.createGain(), msRL = ctx.createGain(), msRR = ctx.createGain();
  const micComp = ctx.createDynamicsCompressor(); micComp.knee.value = 16;
  const micMakeup = ctx.createGain();

  const ambienceGain = ctx.createGain(); ambienceGain.gain.value = 0;
  const thunderGain = ctx.createGain(); thunderGain.gain.value = 0;
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.0; limiter.knee.value = 6; limiter.ratio.value = 10; limiter.attack.value = 0.005; limiter.release.value = 0.14;

  sourceNode.connect(dryGain); dryGain.connect(master);
  sourceNode.connect(wetTrim); wetTrim.connect(subHPF);
  subHPF.connect(bassShelf); bassShelf.connect(bassPeak); bassPeak.connect(doorWarmth);
  doorWarmth.connect(crossoverDip); crossoverDip.connect(dashRes);
  dashRes.connect(speakerShaper); speakerShaper.connect(speakerSum);
  bassPeak.connect(rattleFilter); rattleFilter.connect(rattleShaper); rattleShaper.connect(rattleGain); rattleGain.connect(speakerSum);
  speakerSum.connect(speakerLPF);

  speakerLPF.connect(splitter);
  splitter.connect(gDL, 0); splitter.connect(gCLR, 0);
  splitter.connect(gCRL, 1); splitter.connect(gDR, 1);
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
  ambienceGain.connect(master);
  thunderGain.connect(master);
  master.connect(limiter); limiter.connect(ctx.destination);

  let lastSize = -1, lastDrive = -1;
  let ambSrc = null, ambType = 'none', thunderSrc = null, thunderBuf = null;
  const ambCache = new Map();

  function applyParams(p) {
    const now = ctx.currentTime;
    const mic = MIC_PROFILES[p.micCharacter] || MIC_PROFILES.phone;

    subHPF.frequency.setTargetAtTime(29 + (1 - p.cabinSize / 100) * 18, now, 0.03);
    const effBass = Math.min(10.5, p.bassBoost * 0.78);
    bassShelf.frequency.setTargetAtTime(p.bassFreq * 1.45, now, 0.03);
    bassShelf.gain.setTargetAtTime(effBass * 0.44, now, 0.03);
    bassPeak.frequency.setTargetAtTime(p.bassFreq, now, 0.03);
    bassPeak.gain.setTargetAtTime(effBass * 0.56, now, 0.03);

    const box = p.cabinBoxiness / 100;
    doorWarmth.gain.setTargetAtTime(box * 3.1, now, 0.03);
    crossoverDip.gain.setTargetAtTime(-0.6 - box * 2.1, now, 0.03);
    dashRes.gain.setTargetAtTime(box * 2.2, now, 0.03);

    const drive = p.speakerDrive / 100;
    if (Math.abs(drive - lastDrive) > 0.005) {
      speakerShaper.curve = makeSpeakerCurve(drive);
      rattleShaper.curve = makeRattleCurve(drive);
      lastDrive = drive;
    }
    rattleGain.gain.setTargetAtTime(drive * drive * 0.065, now, 0.03);
    speakerLPF.frequency.setTargetAtTime(Math.max(4200, p.speakerCutoff), now, 0.03);

    const cross = (p.cabinBleed / 100) * 0.25;
    const direct = 1 - cross * 0.45;
    gDL.gain.setTargetAtTime(direct, now, 0.03);
    gDR.gain.setTargetAtTime(direct, now, 0.03);
    gCLR.gain.setTargetAtTime(cross, now, 0.03);
    gCRL.gain.setTargetAtTime(cross, now, 0.03);

    if (Math.abs(p.cabinSize - lastSize) > 2) {
      convolver.buffer = createCarImpulseResponse(ctx, p.cabinSize);
      lastSize = p.cabinSize;
    }
    const sizeNorm = p.cabinSize / 100;
    irTone.frequency.setTargetAtTime(4800 + sizeNorm * 3400, now, 0.03);
    irDirect.gain.setTargetAtTime(0.89 - sizeNorm * 0.13, now, 0.03);
    irSend.gain.setTargetAtTime(0.30 + sizeNorm * 0.36, now, 0.03);
    irReturn.gain.setTargetAtTime(0.86, now, 0.03);

    micHPF.frequency.setTargetAtTime(mic.highpassFreq, now, 0.03);
    micBox.frequency.setTargetAtTime(mic.boxFreq, now, 0.03);
    micBox.gain.setTargetAtTime(mic.boxGain, now, 0.03);
    micPresence.frequency.setTargetAtTime(mic.presenceFreq, now, 0.03);
    micPresence.gain.setTargetAtTime(mic.presenceGain, now, 0.03);
    micPresence.Q.setTargetAtTime(mic.presenceQ, now, 0.03);
    micLPF.frequency.setTargetAtTime(mic.lowpassFreq, now, 0.03);

    const width = Math.max(0.28, Math.min(1, mic.stereoWidth * (1 - (p.cabinBleed / 100) * 0.25)));
    const keep = 0.5 * (1 + width), blend = 0.5 * (1 - width);
    msLL.gain.setTargetAtTime(keep, now, 0.03); msLR.gain.setTargetAtTime(blend, now, 0.03);
    msRL.gain.setTargetAtTime(blend, now, 0.03); msRR.gain.setTargetAtTime(keep, now, 0.03);

    const comp = p.micCompression / 100;
    micComp.threshold.setTargetAtTime(-8 - comp * 18, now, 0.03);
    micComp.ratio.setTargetAtTime(1.25 + comp * 5.2, now, 0.03);
    micComp.attack.setTargetAtTime(0.014 + (1 - comp) * 0.025, now, 0.03);
    micComp.release.setTargetAtTime(0.14 + comp * 0.22, now, 0.03);
    micMakeup.gain.setTargetAtTime(1.42 + comp * 0.38, now, 0.03);

    const wet = p.mix / 100;
    dryGain.gain.setTargetAtTime(Math.cos(wet * Math.PI * 0.5), now, 0.025);
    wetGain.gain.setTargetAtTime(wet === 0 ? 0 : Math.sin(wet * Math.PI * 0.5), now, 0.025);
    master.gain.setTargetAtTime(p.outputGain, now, 0.03);

    if (p.ambienceType === 'none' || p.ambienceLevel <= 0) {
      ambienceGain.gain.setTargetAtTime(0, now, 0.1);
    } else {
      if (ambType !== p.ambienceType || !ambSrc) {
        if (ambSrc) { try { ambSrc.stop(); ambSrc.disconnect(); } catch {} ambSrc = null; }
        let buf = ambCache.get(p.ambienceType);
        if (buf === undefined) { buf = createAmbienceBuffer(ctx, p.ambienceType); ambCache.set(p.ambienceType, buf); }
        if (buf) {
          ambSrc = ctx.createBufferSource(); ambSrc.buffer = buf; ambSrc.loop = true;
          ambSrc.connect(ambienceGain); ambSrc.start(); ambType = p.ambienceType;
        }
      }
      ambienceGain.gain.setTargetAtTime(ambienceGainFor(p.ambienceType, p.ambienceLevel), now, 0.16);
    }

    const tLvl = Number(p.thunderLevel || 0);
    if (tLvl <= 0) {
      thunderGain.gain.setTargetAtTime(0, now, 0.14);
    } else {
      if (!thunderSrc) {
        if (!thunderBuf) thunderBuf = createThunderBuffer(ctx);
        thunderSrc = ctx.createBufferSource(); thunderSrc.buffer = thunderBuf; thunderSrc.loop = true;
        thunderSrc.connect(thunderGain); thunderSrc.start();
      }
      thunderGain.gain.setTargetAtTime(thunderGainFor(tLvl), now, 0.18);
    }
  }

  function dispose() {
    if (ambSrc) { try { ambSrc.stop(); ambSrc.disconnect(); } catch {} ambSrc = null; }
    if (thunderSrc) { try { thunderSrc.stop(); thunderSrc.disconnect(); } catch {} thunderSrc = null; }
  }

  applyParams(initialParams);
  return { applyParams, dispose };
}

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
  engine = createCarEngine(ctx, source, params);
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
        <span id="statusText" class="status">Idle</span>
      </header>

      <button id="toggleBtn" class="power-btn" type="button">
        Enable on This Tab
      </button>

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
          <div class="slider-head"><span>Vibe Level</span><span id="valAmb" class="val"></span></div>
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
  width: 344px;
  background: #0e1012;
  color: #eceef0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13px;
}

.shell {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 13px;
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
  padding-top: 12px;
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

.row-1 {
  margin-bottom: 2px;
}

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

.sliders { gap: 9px; }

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

  return `// CabinMic Extension Popup Controller (v1.3.0)
const PRESETS = ${JSON.stringify(compactPresets, null, 2)};
const VEHICLE_TUNINGS = ${JSON.stringify(
    Object.fromEntries(Object.entries(VEHICLE_PROFILES).map(([k, v]) => [k, v.tuning])),
    null,
    2
  )};

let state = {
  activeTabId: null,
  currentTabId: null,
  presetId: ${JSON.stringify(defaultPresetId)},
  params: ${JSON.stringify(defaultParams, null, 2)},
};

const els = {
  toggleBtn: document.getElementById('toggleBtn'),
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

  const isCurrentActive = state.activeTabId !== null && state.activeTabId === state.currentTabId;
  els.toggleBtn.classList.toggle('active', isCurrentActive);
  els.toggleBtn.textContent = isCurrentActive
    ? 'Disable on This Tab'
    : state.activeTabId !== null
      ? 'Move Audio Effect to This Tab'
      : 'Enable on This Tab';

  els.statusText.textContent = isCurrentActive ? 'Active' : state.activeTabId !== null ? 'Other Tab' : 'Idle';
  els.statusText.classList.toggle('active', isCurrentActive);
}

function pushParams() {
  chrome.runtime.sendMessage({ type: 'UPDATE_PARAMS', params: state.params, presetId: state.presetId });
}

function bindSlider(el, key, valEl, formatter) {
  el.addEventListener('input', () => {
    state.presetId = 'custom';
    state.params[key] = parseFloat(el.value);
    valEl.textContent = formatter(state.params[key]);
    renderPresets();
    pushParams();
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
  if (tuning) {
    Object.assign(state.params, tuning);
  }
  syncInputs();
  renderPresets();
  pushParams();
});

els.micSelect.addEventListener('change', () => {
  state.presetId = 'custom';
  state.params.micCharacter = els.micSelect.value;
  renderPresets();
  pushParams();
});

els.ambienceSelect.addEventListener('change', () => {
  state.presetId = 'custom';
  state.params.ambienceType = els.ambienceSelect.value;
  renderPresets();
  pushParams();
});

els.toggleBtn.addEventListener('click', async () => {
  showError('');
  const isCurrentActive = state.activeTabId !== null && state.activeTabId === state.currentTabId;
  els.toggleBtn.disabled = true;
  try {
    if (isCurrentActive) {
      const res = await chrome.runtime.sendMessage({ type: 'STOP_CAPTURE' });
      if (!res?.ok) throw new Error(res?.error || 'Could not stop capture.');
      state.activeTabId = null;
    } else {
      const res = await chrome.runtime.sendMessage({ type: 'START_CAPTURE', tabId: state.currentTabId });
      if (!res?.ok) throw new Error(res?.error || 'Could not capture this tab.');
      state.activeTabId = res.activeTabId;
    }
    syncInputs();
  } catch (err) {
    showError(err?.message || String(err));
  } finally {
    els.toggleBtn.disabled = false;
  }
});

(async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.currentTabId = tab?.id ?? null;
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  if (res?.ok) {
    state.activeTabId = res.activeTabId;
    state.params = { ...state.params, ...res.params };
    state.presetId = res.presetId || state.presetId;
  }
  renderPresets();
  syncInputs();
})();
`;
}

function buildReadmeMd(presetName: string): string {
  return `# CabinMic — Car Audio & Vibe Chrome Extension (v1.3.0)

Transforms any browser tab audio into balanced stereo car speakers (Full-Size SUV, Luxury Sedan, Everyday Sedan, Sports Coupe, Bass Hatchback, Classic Cruiser) with realistic cabin reflections and layered background vibes (soft rain, heavy thunderstorm, windshield wipers, city rain, night highway, coastal waves, summer night crickets, and an independent distant thunder slider).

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
      description: 'Manifest V3 configuration (v1.2.0) with tabCapture, offscreen, storage, and activeTab permissions.',
      content: buildManifestJson(),
    },
    {
      path: 'background.js',
      language: 'javascript',
      description: 'Service worker managing offscreen document lifecycle, tab capture stream IDs, and toolbar badge.',
      content: buildBackgroundJs(params, presetId),
    },
    {
      path: 'offscreen.html',
      language: 'html',
      description: 'Minimal offscreen host document for uninterrupted Web Audio processing.',
      content: buildOffscreenHtml(),
    },
    {
      path: 'offscreen.js',
      language: 'javascript',
      description: 'Balanced stereo car speaker DSP engine plus 8 synthesized ambience scenes and rolling thunder layer.',
      content: buildOffscreenJs(),
    },
    {
      path: 'popup.html',
      language: 'html',
      description: 'Popup UI with one-click activation, vibe selector, distant thunder slider, and car speaker controls.',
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
      description: 'Popup state synchronization with chrome.storage.local and real-time DSP updates.',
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
