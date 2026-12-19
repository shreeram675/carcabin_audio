import JSZip from 'jszip';
import { DEFAULT_PRESETS, MIC_PROFILES, SEAT_POSITIONS } from '../audio/presets';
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
      name: 'CabinMic — Car Speaker & Cabin Mic',
      version: '1.1.0',
      description:
        'Transforms any Chrome tab audio into sound as if played through car speakers and recorded with a microphone inside the cabin.',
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
  return `// CabinMic Manifest V3 Service Worker
// Coordinates tabCapture stream IDs, offscreen Web Audio DSP lifecycle, and popup state.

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
      justification: 'Process captured tab audio through the CabinMic Web Audio car-cabin DSP graph.',
    });
  } catch (err) {
    if (!String(err).includes('single offscreen')) {
      throw err;
    }
  }
}

async function getStoredState() {
  const data = await chrome.storage.local.get(['params', 'presetId']);
  return {
    params: data.params ? { ...DEFAULT_PARAMS, ...data.params } : { ...DEFAULT_PARAMS },
    presetId: data.presetId || DEFAULT_PRESET_ID,
  };
}

function updateBadge(tabId, enabled) {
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
    } catch {
      // Offscreen document may already be closing
    }
  }
  if (activeTabId !== null) {
    updateBadge(activeTabId, false);
    activeTabId = null;
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeTabId) {
    stopActiveCapture();
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target === 'offscreen') return false;

  (async () => {
    try {
      if (msg.type === 'GET_STATE') {
        const stored = await getStoredState();
        sendResponse({
          ok: true,
          activeTabId,
          params: stored.params,
          presetId: stored.presetId,
        });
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
          updateBadge(tabId, true);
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
          await chrome.runtime.sendMessage({
            target: 'offscreen',
            type: 'UPDATE_PARAMS',
            params,
          });
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'OFFSCREEN_STOPPED') {
        if (activeTabId !== null) {
          updateBadge(activeTabId, false);
          activeTabId = null;
        }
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
  return `// CabinMic Offscreen Web Audio DSP Engine (Studio Calibrated)
// Captures tab audio via chromeMediaSource='tab' and routes it through the
// calibrated car speaker + smooth cabin reflection + microphone pipeline.

const MIC_PROFILES = ${JSON.stringify(MIC_PROFILES, null, 2)};
const SEAT_POSITIONS = ${JSON.stringify(SEAT_POSITIONS, null, 2)};

let activeCtx = null;
let activeStream = null;
let engine = null;

function makeSpeakerCurve(driveNorm) {
  const samples = 2048;
  const curve = new Float32Array(samples);
  const k = 1.0 + driveNorm * 1.85;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    const asym = x >= 0 ? x : x * (1 - driveNorm * 0.045);
    curve[i] = Math.tanh(asym * k) / norm;
  }
  return curve;
}

function makeRattleCurve(amount) {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const k = 1.2 + amount * 5.2;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

function createCarImpulseResponse(ctx, cabinSize, seatReverbScale) {
  const sizeNorm = Math.max(0, Math.min(1, cabinSize / 100));
  const duration = Math.min(0.38, (0.11 + sizeNorm * 0.17) * seatReverbScale);
  const sr = ctx.sampleRate;
  const length = Math.max(512, Math.floor(sr * duration));
  const impulse = ctx.createBuffer(2, length, sr);

  let seed = 419831;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);

  const reflections = [
    [2.8, 0.56, 0.34, 0.45],
    [4.4, 0.38, 0.54, 0.55],
    [6.7, 0.42, 0.36, 0.65],
    [9.2, 0.32, 0.40, 0.72],
    [12.4, 0.28, 0.24, 0.85],
    [16.1, 0.22, 0.26, 0.95],
    [21.4, 0.18, 0.17, 1.15],
    [27.8, 0.14, 0.15, 1.35],
    [35.2, 0.11, 0.10, 1.50],
    [44.0, 0.08, 0.08, 1.75],
  ];

  const scale = 0.78 + sizeNorm * 0.58;
  for (const [ms, ampL, ampR, spreadMs] of reflections) {
    const centerL = (ms * scale * sr) / 1000;
    const centerR = ((ms * scale + 0.42 + rand() * 0.35) * sr) / 1000;
    const sigma = Math.max(4, (spreadMs * sr) / 1000);
    const radius = Math.ceil(sigma * 2.5);
    const signR = rand() > 0.45 ? 1 : -1;
    for (let offset = -radius; offset <= radius; offset++) {
      const g = Math.exp(-(offset * offset) / (2 * sigma * sigma));
      const microL = 0.65 + 0.35 * (rand() * 2 - 1);
      const microR = 0.65 + 0.35 * (rand() * 2 - 1);
      const iL = Math.floor(centerL + offset);
      const iR = Math.floor(centerR + offset);
      if (iL >= 0 && iL < length) left[iL] += ampL * g * microL * 0.18;
      if (iR >= 0 && iR < length) right[iR] += ampR * g * microR * 0.18 * signR;
    }
  }

  const preDelaySamples = Math.floor(sr * 0.004);
  let lpL1 = 0, lpR1 = 0, lpL2 = 0, lpR2 = 0;
  for (let i = preDelaySamples; i < length; i++) {
    const t = (i - preDelaySamples) / (length - preDelaySamples);
    const env = Math.pow(1 - t, 2.2) * Math.exp(-t * 4.2);
    const coeff = Math.max(0.055, 0.36 * (1 - t * 0.78));
    lpL1 += coeff * ((rand() * 2 - 1) - lpL1);
    lpL2 += coeff * 0.75 * (lpL1 - lpL2);
    lpR1 += coeff * ((rand() * 2 - 1) - lpR1);
    lpR2 += coeff * 0.75 * (lpR1 - lpR2);
    left[i] += lpL2 * env * 0.28;
    right[i] += lpR2 * env * 0.28;
  }

  let meanL = 0, meanR = 0;
  for (let i = 0; i < length; i++) { meanL += left[i]; meanR += right[i]; }
  meanL /= length; meanR /= length;

  let energy = 0;
  for (let i = 0; i < length; i++) {
    left[i] -= meanL; right[i] -= meanR;
    energy += left[i] * left[i] + right[i] * right[i];
  }
  const rms = Math.sqrt(energy / (length * 2));
  const gain = rms > 0 ? Math.min(2.6, 0.088 / rms) : 1;
  for (let i = 0; i < length; i++) { left[i] *= gain; right[i] *= gain; }
  return impulse;
}

function createAmbienceBuffer(ctx, type) {
  if (type === 'none') return null;
  const sr = ctx.sampleRate;
  const length = sr * 5;
  const buffer = ctx.createBuffer(2, length, sr);
  let seed = type === 'rain' ? 19921 : type === 'highway' ? 44171 : 72133;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lp1 = 0, lp2 = 0, bp = 0;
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

      if (type === 'parked') {
        lp1 += 0.022 * (pink - lp1);
        lp2 += 0.08 * (pink - lp2);
        const breath = 0.92 + 0.08 * Math.sin(2 * Math.PI * 0.2 * t + ch * 1.1);
        data[i] = (lp1 * 1.35 + (lp2 - lp1) * 0.32) * breath;
      } else if (type === 'highway') {
        const mod = 0.86 + 0.14 * Math.sin(2 * Math.PI * 0.2 * t + ch * 0.9);
        lp1 += 0.05 * (pink - lp1);
        bp += 0.008 * (lp1 - bp);
        lp2 += 0.24 * (pink - lp2);
        data[i] = (lp1 - bp) * 1.85 * mod + lp2 * 0.14;
      } else if (type === 'rain') {
        lp1 += 0.11 * (pink - lp1);
        data[i] = lp1 * 0.88;
      }
    }

    if (type === 'rain') {
      for (let d = 0; d < 130; d++) {
        const start = Math.floor(rand() * (length - 1200));
        const amp = 0.015 + rand() * 0.045;
        const freq = 580 + rand() * 1450;
        const len = Math.floor(180 + rand() * 440);
        for (let j = 0; j < len; j++) {
          if (start + j >= length) break;
          const env = Math.sin((Math.PI * Math.min(j, 30)) / 60) * Math.exp(-j / (len * 0.28));
          data[start + j] += Math.sin((2 * Math.PI * freq * j) / sr) * env * amp;
        }
      }
    }
    const fade = Math.floor(sr * 0.15);
    for (let i = 0; i < fade; i++) {
      const a = i / fade;
      data[i] = data[i] * Math.sin(a * Math.PI * 0.5) + data[length - fade + i] * Math.cos(a * Math.PI * 0.5);
    }
  }
  return buffer;
}

function ambienceGainFor(type, level) {
  const norm = Math.max(0, Math.min(1, level / 100));
  if (type === 'rain') return norm * norm * 0.18 + norm * 0.05;
  if (type === 'highway') return norm * norm * 0.14 + norm * 0.04;
  return norm * norm * 0.09 + norm * 0.025;
}

function createCarEngine(ctx, sourceNode, initialParams) {
  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();
  const wetTrim = ctx.createGain();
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
  const rattleGain = ctx.createGain();
  const speakerSum = ctx.createGain();
  const speakerLPF = ctx.createBiquadFilter(); speakerLPF.type = 'lowpass'; speakerLPF.Q.value = 0.68;

  const splitter = ctx.createChannelSplitter(2);
  const merger = ctx.createChannelMerger(2);
  const delayL = ctx.createDelay(0.05);
  const delayR = ctx.createDelay(0.05);
  const gLL = ctx.createGain(), gLR = ctx.createGain(), gRL = ctx.createGain(), gRR = ctx.createGain();

  const convolver = ctx.createConvolver();
  const irTone = ctx.createBiquadFilter(); irTone.type = 'lowpass'; irTone.Q.value = 0.65;
  const irDirect = ctx.createGain(), irSend = ctx.createGain(), irReturn = ctx.createGain();
  const cabinBus = ctx.createGain();

  const micHPF = ctx.createBiquadFilter(); micHPF.type = 'highpass'; micHPF.Q.value = 0.71;
  const micBox = ctx.createBiquadFilter(); micBox.type = 'peaking'; micBox.Q.value = 1.05;
  const micPresence = ctx.createBiquadFilter(); micPresence.type = 'peaking';
  const micLPF = ctx.createBiquadFilter(); micLPF.type = 'lowpass'; micLPF.Q.value = 0.68;

  const wSplit = ctx.createChannelSplitter(2);
  const wMerge = ctx.createChannelMerger(2);
  const msLL = ctx.createGain(), msLR = ctx.createGain(), msRL = ctx.createGain(), msRR = ctx.createGain();

  const micComp = ctx.createDynamicsCompressor(); micComp.knee.value = 16;
  const micMakeup = ctx.createGain();
  const ambienceGain = ctx.createGain(); ambienceGain.gain.value = 0;

  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.0;
  limiter.knee.value = 6;
  limiter.ratio.value = 10;
  limiter.attack.value = 0.005;
  limiter.release.value = 0.14;

  // Wire graph
  sourceNode.connect(dryGain); dryGain.connect(master);
  sourceNode.connect(wetTrim);
  wetTrim.connect(subHPF);
  subHPF.connect(bassShelf);
  bassShelf.connect(bassPeak);
  bassPeak.connect(doorWarmth);
  doorWarmth.connect(crossoverDip);
  crossoverDip.connect(dashRes);
  dashRes.connect(speakerShaper); speakerShaper.connect(speakerSum);
  bassPeak.connect(rattleFilter); rattleFilter.connect(rattleShaper); rattleShaper.connect(rattleGain); rattleGain.connect(speakerSum);
  speakerSum.connect(speakerLPF);

  speakerLPF.connect(splitter);
  splitter.connect(delayL, 0); splitter.connect(delayR, 1);
  delayL.connect(gLL); delayL.connect(gLR);
  delayR.connect(gRL); delayR.connect(gRR);
  gLL.connect(merger, 0, 0); gRL.connect(merger, 0, 0);
  gLR.connect(merger, 0, 1); gRR.connect(merger, 0, 1);

  merger.connect(irDirect); irDirect.connect(cabinBus);
  merger.connect(irSend); irSend.connect(convolver); convolver.connect(irTone); irTone.connect(irReturn); irReturn.connect(cabinBus);
  ambienceGain.connect(cabinBus);

  cabinBus.connect(micHPF);
  micHPF.connect(micBox);
  micBox.connect(micPresence);
  micPresence.connect(micLPF);
  micLPF.connect(wSplit);
  wSplit.connect(msLL, 0); wSplit.connect(msLR, 0);
  wSplit.connect(msRL, 1); wSplit.connect(msRR, 1);
  msLL.connect(wMerge, 0, 0); msRL.connect(wMerge, 0, 0);
  msLR.connect(wMerge, 0, 1); msRR.connect(wMerge, 0, 1);
  wMerge.connect(micComp);
  micComp.connect(micMakeup);
  micMakeup.connect(wetGain);
  wetGain.connect(master);

  master.connect(limiter);
  limiter.connect(ctx.destination);

  let lastSize = -1, lastSeat = '', lastDrive = -1;
  let ambSrc = null, ambType = 'none';
  const ambCache = new Map();

  function applyParams(p) {
    const now = ctx.currentTime;
    const seat = SEAT_POSITIONS[p.seatPosition] || SEAT_POSITIONS.driver;
    const mic = MIC_PROFILES[p.micCharacter] || MIC_PROFILES.phone;

    subHPF.frequency.setTargetAtTime(29 + (1 - p.cabinSize / 100) * 18, now, 0.03);
    const effBass = Math.min(10.5, p.bassBoost * 0.78 + seat.bassBonus);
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
    speakerLPF.frequency.setTargetAtTime(Math.max(4200, p.speakerCutoff + seat.hfTrim), now, 0.03);

    delayL.delayTime.setTargetAtTime(seat.leftDelayMs / 1000, now, 0.03);
    delayR.delayTime.setTargetAtTime(seat.rightDelayMs / 1000, now, 0.03);
    const cross = (p.cabinBleed / 100) * 0.28;
    const direct = 1 - cross * 0.45;
    gLL.gain.setTargetAtTime(direct * seat.leftGain, now, 0.03);
    gRR.gain.setTargetAtTime(direct * seat.rightGain, now, 0.03);
    gLR.gain.setTargetAtTime(cross * seat.leftGain, now, 0.03);
    gRL.gain.setTargetAtTime(cross * seat.rightGain, now, 0.03);

    if (Math.abs(p.cabinSize - lastSize) > 2 || p.seatPosition !== lastSeat) {
      convolver.buffer = createCarImpulseResponse(ctx, p.cabinSize, seat.reverbScale);
      lastSize = p.cabinSize;
      lastSeat = p.seatPosition;
    }
    const sizeNorm = p.cabinSize / 100;
    irTone.frequency.setTargetAtTime(4200 + sizeNorm * 2800, now, 0.03);
    irDirect.gain.setTargetAtTime(0.88 - sizeNorm * 0.14, now, 0.03);
    irSend.gain.setTargetAtTime(0.32 + sizeNorm * 0.34, now, 0.03);
    irReturn.gain.setTargetAtTime(0.85, now, 0.03);

    micHPF.frequency.setTargetAtTime(mic.highpassFreq, now, 0.03);
    micBox.frequency.setTargetAtTime(mic.boxFreq, now, 0.03);
    micBox.gain.setTargetAtTime(mic.boxGain, now, 0.03);
    micPresence.frequency.setTargetAtTime(mic.presenceFreq, now, 0.03);
    micPresence.gain.setTargetAtTime(mic.presenceGain, now, 0.03);
    micPresence.Q.setTargetAtTime(mic.presenceQ, now, 0.03);
    micLPF.frequency.setTargetAtTime(mic.lowpassFreq, now, 0.03);

    const width = Math.max(0.18, Math.min(1, mic.stereoWidth * (1 - (p.cabinBleed / 100) * 0.32)));
    const keep = 0.5 * (1 + width);
    const blend = 0.5 * (1 - width);
    msLL.gain.setTargetAtTime(keep, now, 0.03);
    msLR.gain.setTargetAtTime(blend, now, 0.03);
    msRL.gain.setTargetAtTime(blend, now, 0.03);
    msRR.gain.setTargetAtTime(keep, now, 0.03);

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
      ambienceGain.gain.setTargetAtTime(0, now, 0.08);
    } else {
      if (ambType !== p.ambienceType || !ambSrc) {
        if (ambSrc) {
          try { ambSrc.stop(); ambSrc.disconnect(); } catch {}
          ambSrc = null;
        }
        let buf = ambCache.get(p.ambienceType);
        if (buf === undefined) {
          buf = createAmbienceBuffer(ctx, p.ambienceType);
          ambCache.set(p.ambienceType, buf);
        }
        if (buf) {
          ambSrc = ctx.createBufferSource();
          ambSrc.buffer = buf;
          ambSrc.loop = true;
          ambSrc.connect(ambienceGain);
          ambSrc.start();
          ambType = p.ambienceType;
        }
      }
      ambienceGain.gain.setTargetAtTime(ambienceGainFor(p.ambienceType, p.ambienceLevel), now, 0.14);
    }
  }

  function dispose() {
    if (ambSrc) {
      try { ambSrc.stop(); ambSrc.disconnect(); } catch {}
      ambSrc = null;
    }
  }

  applyParams(initialParams);
  return { applyParams, dispose };
}

async function stopCapture() {
  if (engine) {
    engine.dispose();
    engine = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  if (activeCtx) {
    try { await activeCtx.close(); } catch {}
    activeCtx = null;
  }
}

async function startCapture(streamId, params) {
  await stopCapture();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId,
      },
    },
    video: false,
  });
  const ctx = new AudioContext();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  const source = ctx.createMediaStreamSource(stream);
  engine = createCarEngine(ctx, source, params);
  activeStream = stream;
  activeCtx = ctx;

  stream.getAudioTracks().forEach((track) => {
    track.addEventListener('ended', () => {
      stopCapture().then(() => {
        chrome.runtime.sendMessage({ type: 'OFFSCREEN_STOPPED' }).catch(() => {});
      });
    });
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return false;

  (async () => {
    try {
      if (msg.type === 'START_CAPTURE') {
        await startCapture(msg.streamId, msg.params);
        sendResponse({ ok: true });
        return;
      }
      if (msg.type === 'STOP_CAPTURE') {
        await stopCapture();
        sendResponse({ ok: true });
        return;
      }
      if (msg.type === 'UPDATE_PARAMS') {
        if (engine) engine.applyParams(msg.params);
        sendResponse({ ok: true });
        return;
      }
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
        <div class="label-row">
          <span class="section-label">Car Preset</span>
        </div>
        <div id="presetGrid" class="preset-grid"></div>
      </section>

      <section class="section">
        <div class="row-2">
          <div>
            <label class="field-label" for="micSelect">Microphone</label>
            <select id="micSelect">
              <option value="phone">Smartphone</option>
              <option value="dashcam">Dashcam MEMS</option>
              <option value="voicememo">Voice Memo</option>
              <option value="condenser">Field Recorder</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="seatSelect">Seat</label>
            <select id="seatSelect">
              <option value="driver">Driver</option>
              <option value="passenger">Passenger</option>
              <option value="backseat">Backseat</option>
            </select>
          </div>
        </div>
        <div class="row-1">
          <label class="field-label" for="ambienceSelect">Cabin Ambience</label>
          <select id="ambienceSelect">
            <option value="none">Off</option>
            <option value="parked">Idle Hum</option>
            <option value="highway">Highway Road</option>
            <option value="rain">Rain on Roof</option>
          </select>
        </div>
      </section>

      <section class="section sliders">
        <div class="slider-item">
          <div class="slider-head"><span>Cabin Bass</span><span id="valBass" class="val"></span></div>
          <input id="bassBoost" type="range" min="0" max="14" step="0.5" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Cabin Size</span><span id="valSize" class="val"></span></div>
          <input id="cabinSize" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Cone Drive &amp; Rattle</span><span id="valDrive" class="val"></span></div>
          <input id="speakerDrive" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Mic AGC Pumping</span><span id="valComp" class="val"></span></div>
          <input id="micCompression" type="range" min="0" max="100" step="1" />
        </div>
        <div class="slider-item">
          <div class="slider-head"><span>Ambience Level</span><span id="valAmb" class="val"></span></div>
          <input id="ambienceLevel" type="range" min="0" max="100" step="1" />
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
  width: 340px;
  background: #0e1012;
  color: #eceef0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13px;
}

.shell {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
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
  font-variant-numeric: tabular-nums;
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
  transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
}

.power-btn:hover {
  background: #232830;
}

.power-btn.active {
  background: #e59a38;
  color: #0e1012;
  border-color: #e59a38;
}

.error {
  font-size: 11px;
  color: #f8a5a5;
  background: rgba(220, 38, 38, 0.14);
  border: 1px solid rgba(220, 38, 38, 0.35);
  border-radius: 6px;
  padding: 8px 10px;
}

.hidden {
  display: none;
}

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

.preset-btn:hover {
  border-color: #3f4651;
}

.preset-btn.selected {
  border-color: #e59a38;
  color: #fce7c3;
  background: rgba(229, 154, 56, 0.12);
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

select:focus {
  border-color: #e59a38;
}

.sliders {
  gap: 10px;
}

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

  return `// CabinMic Extension Popup Controller
const PRESETS = ${JSON.stringify(compactPresets, null, 2)};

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
  micSelect: document.getElementById('micSelect'),
  seatSelect: document.getElementById('seatSelect'),
  ambienceSelect: document.getElementById('ambienceSelect'),
  bassBoost: document.getElementById('bassBoost'),
  cabinSize: document.getElementById('cabinSize'),
  speakerDrive: document.getElementById('speakerDrive'),
  micCompression: document.getElementById('micCompression'),
  ambienceLevel: document.getElementById('ambienceLevel'),
  mix: document.getElementById('mix'),
  outputGain: document.getElementById('outputGain'),
  valBass: document.getElementById('valBass'),
  valSize: document.getElementById('valSize'),
  valDrive: document.getElementById('valDrive'),
  valComp: document.getElementById('valComp'),
  valAmb: document.getElementById('valAmb'),
  valMix: document.getElementById('valMix'),
  valGain: document.getElementById('valGain'),
};

function showError(msg) {
  if (!msg) {
    els.errorBox.classList.add('hidden');
    els.errorBox.textContent = '';
    return;
  }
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
  els.micSelect.value = p.micCharacter;
  els.seatSelect.value = p.seatPosition;
  els.ambienceSelect.value = p.ambienceType;

  els.bassBoost.value = p.bassBoost;
  els.cabinSize.value = p.cabinSize;
  els.speakerDrive.value = p.speakerDrive;
  els.micCompression.value = p.micCompression;
  els.ambienceLevel.value = p.ambienceLevel;
  els.mix.value = p.mix;
  els.outputGain.value = p.outputGain;

  els.valBass.textContent = '+' + Number(p.bassBoost).toFixed(1) + ' dB';
  els.valSize.textContent = Math.round(p.cabinSize) + '%';
  els.valDrive.textContent = Math.round(p.speakerDrive) + '%';
  els.valComp.textContent = Math.round(p.micCompression) + '%';
  els.valAmb.textContent = Math.round(p.ambienceLevel) + '%';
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
  chrome.runtime.sendMessage({
    type: 'UPDATE_PARAMS',
    params: state.params,
    presetId: state.presetId,
  });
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

bindSlider(els.bassBoost, 'bassBoost', els.valBass, (v) => '+' + v.toFixed(1) + ' dB');
bindSlider(els.cabinSize, 'cabinSize', els.valSize, (v) => Math.round(v) + '%');
bindSlider(els.speakerDrive, 'speakerDrive', els.valDrive, (v) => Math.round(v) + '%');
bindSlider(els.micCompression, 'micCompression', els.valComp, (v) => Math.round(v) + '%');
bindSlider(els.ambienceLevel, 'ambienceLevel', els.valAmb, (v) => Math.round(v) + '%');
bindSlider(els.mix, 'mix', els.valMix, (v) => Math.round(v) + '%');
bindSlider(els.outputGain, 'outputGain', els.valGain, (v) => Math.round(v * 100) + '%');

els.micSelect.addEventListener('change', () => {
  state.presetId = 'custom';
  state.params.micCharacter = els.micSelect.value;
  renderPresets();
  pushParams();
});

els.seatSelect.addEventListener('change', () => {
  state.presetId = 'custom';
  state.params.seatPosition = els.seatSelect.value;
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
      const res = await chrome.runtime.sendMessage({
        type: 'START_CAPTURE',
        tabId: state.currentTabId,
      });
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
  return `# CabinMic — Car Speaker & Cabin Mic Chrome Extension

This Chrome extension (Manifest V3) captures audio from any browser tab and runs it in real time through a Web Audio DSP chain that simulates **car door speakers inside a small glass cabin recorded with a microphone**.

**Baked-in default preset:** ${presetName}

## How to Install in Google Chrome

1. Unzip this archive to a permanent folder on your computer (for example, \`Documents/CabinMic\`).
2. Open Chrome and go to \`chrome://extensions\`.
3. Enable **Developer mode** using the toggle in the top-right corner.
4. Click **Load unpacked** and select the unzipped folder containing \`manifest.json\`.
5. Pin **CabinMic** from the puzzle-piece extensions menu for quick access.

## How to Use

1. Open any tab playing audio (YouTube, Spotify Web, SoundCloud, Bandcamp, podcasts, etc.).
2. Click the **CabinMic** icon in your toolbar.
3. Click **Enable on This Tab**.
4. Switch car presets, microphone capsules, seat positions, or cabin ambience (idle hum, highway road rumble, or rain on the roof).

## Signal Chain

1. **Car Door Speaker Physics**: Sub-sonic roll-off, pressurized cabin bass resonance, boxy door-panel EQ, off-axis high-frequency roll-off, and subtle paper-cone / door-trim saturation.
2. **Seat Perspective**: Authentic micro-delays and stereo glass crossfeed for Driver, Passenger, or Backseat mic placement.
3. **Cabin Impulse Response**: Synthetic early reflections (2.6–42 ms) off windshield, side glass, dashboard, and roof liner with a plush damped decay tail.
4. **Microphone Recording Stage**: Selectable capsule curves (Smartphone, Dashcam MEMS, Voice Memo, Field Recorder), stereo narrowing, and real AGC/limiter pumping.
5. **Procedural Ambience**: Synthesized idle hum, highway tire rumble, or rain on roof mixed inside the cabin before hitting the mic.

## Notes

- Chrome restricts \`tabCapture\` on internal browser pages (\`chrome://\`, Chrome Web Store).
- If you reload the extension while a tab is active, refresh the tab and click **Enable on This Tab** again.
`;
}

export function buildExtensionFiles(params: CarAudioParams, presetId: string, presetName: string): ExtensionFile[] {
  return [
    {
      path: 'manifest.json',
      language: 'json',
      description: 'Manifest V3 configuration with tabCapture, offscreen, storage, and activeTab permissions.',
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
      description: 'Minimal offscreen host document allowing uninterrupted Web Audio processing in Manifest V3.',
      content: buildOffscreenHtml(),
    },
    {
      path: 'offscreen.js',
      language: 'javascript',
      description: 'Complete car speaker, cabin impulse response, mic capsule, AGC, and ambience DSP engine.',
      content: buildOffscreenJs(),
    },
    {
      path: 'popup.html',
      language: 'html',
      description: 'Toolbar popup interface with one-click tab activation, presets, and acoustic controls.',
      content: buildPopupHtml(),
    },
    {
      path: 'popup.css',
      language: 'css',
      description: 'Dark anodized automotive styling matching the CabinMic audition studio.',
      content: buildPopupCss(),
    },
    {
      path: 'popup.js',
      language: 'javascript',
      description: 'Popup state synchronization with chrome.storage.local and real-time DSP parameter updates.',
      content: buildPopupJs(params, presetId),
    },
    {
      path: 'README.md',
      language: 'markdown',
      description: 'Step-by-step installation guide and signal chain documentation.',
      content: buildReadmeMd(presetName),
    },
  ];
}

async function renderExtensionIconBlob(size: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context for icon rendering.');
  }

  const r = size * 0.22;
  ctx.fillStyle = '#121518';
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, r);
  ctx.fill();

  // Subtle rim border
  ctx.strokeStyle = '#2B3139';
  ctx.lineWidth = Math.max(1, size * 0.04);
  ctx.beginPath();
  ctx.roundRect(ctx.lineWidth / 2, ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth, r);
  ctx.stroke();

  const cx = size / 2;
  const cy = size / 2;

  // Outer amber acoustic ring
  ctx.strokeStyle = '#E59A38';
  ctx.lineWidth = Math.max(1.5, size * 0.075);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.31, -Math.PI * 0.72, Math.PI * 0.72);
  ctx.stroke();

  // Speaker cone ring
  ctx.fillStyle = '#1F242B';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
  ctx.fill();

  // Center dust cap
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

  for (const file of files) {
    zip.file(file.path, file.content);
  }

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
