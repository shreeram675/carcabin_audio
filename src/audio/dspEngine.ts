import { ambienceGainFor, createAmbienceBuffer, createThunderBuffer, thunderGainFor } from './ambience';
import { MIC_PROFILES } from './presets';
import type { AmbienceType, CarAudioParams } from './types';

function makeSpeakerCurve(driveNormalized: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = 1.0 + driveNormalized * 1.85;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    const asym = x >= 0 ? x : x * (1 - driveNormalized * 0.045);
    curve[i] = Math.tanh(asym * k) / norm;
  }
  return curve;
}

function makeRattleCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = 1.2 + amount * 5.2;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

/**
 * Generates a balanced, symmetrical stereo car-cabin impulse response.
 * Left and right reflections share identical RMS energy so neither ear is louder.
 */
export function createCarImpulseResponse(ctx: BaseAudioContext, cabinSize: number): AudioBuffer {
  const sizeNorm = Math.max(0, Math.min(1, cabinSize / 100));
  const duration = Math.min(0.38, 0.115 + sizeNorm * 0.18);
  const sampleRate = ctx.sampleRate;
  const length = Math.max(512, Math.floor(sampleRate * duration));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  let seed = 419831;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);

  // Symmetrical interior reflection timings with subtle stereo decorrelation (equal energy L/R)
  const reflections: Array<[number, number, number]> = [
    [2.8, 0.48, 0.45],
    [4.4, 0.46, 0.55],
    [6.7, 0.39, 0.65],
    [9.2, 0.36, 0.72],
    [12.4, 0.26, 0.85],
    [16.1, 0.24, 0.95],
    [21.4, 0.18, 1.15],
    [27.8, 0.14, 1.35],
    [35.2, 0.11, 1.5],
    [44.0, 0.08, 1.75],
  ];

  const scale = 0.78 + sizeNorm * 0.58;
  for (const [ms, amp, spreadMs] of reflections) {
    const center = (ms * scale * sampleRate) / 1000;
    const sigma = Math.max(4, (spreadMs * sampleRate) / 1000);
    const radius = Math.ceil(sigma * 2.5);
    const signR = rand() > 0.45 ? 1 : -1;

    for (let offset = -radius; offset <= radius; offset++) {
      const g = Math.exp(-(offset * offset) / (2 * sigma * sigma));
      const idx = Math.floor(center + offset);
      if (idx >= 0 && idx < length) {
        const mL = 0.65 + 0.35 * (rand() * 2 - 1);
        const mR = 0.65 + 0.35 * (rand() * 2 - 1);
        left[idx] += amp * g * mL * 0.18;
        right[idx] += amp * g * mR * 0.18 * signR;
      }
    }
  }

  const preDelaySamples = Math.floor(sampleRate * 0.004);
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

  // Normalize L and R independently to identical RMS energy for dead-center balance
  const normalizeChannel = (data: Float32Array) => {
    let mean = 0;
    for (let i = 0; i < data.length; i++) mean += data[i];
    mean /= data.length;
    let energy = 0;
    for (let i = 0; i < data.length; i++) {
      data[i] -= mean;
      energy += data[i] * data[i];
    }
    const rms = Math.sqrt(energy / data.length);
    const gain = rms > 0 ? Math.min(2.6, 0.088 / rms) : 1;
    for (let i = 0; i < data.length; i++) data[i] *= gain;
  };
  normalizeChannel(left);
  normalizeChannel(right);

  return impulse;
}

export class CarAudioEngine {
  public readonly ctx: AudioContext;
  public readonly input: GainNode;
  public readonly output: GainNode;
  public readonly dryAnalyser: AnalyserNode;
  public readonly wetAnalyser: AnalyserNode;

  private dryGain: GainNode;
  private wetMixGain: GainNode;
  private wetTrim: GainNode;

  // Stage 1: Speaker & Cabin EQ
  private subHPF: BiquadFilterNode;
  private bassShelf: BiquadFilterNode;
  private bassPeak: BiquadFilterNode;
  private doorWarmth: BiquadFilterNode;
  private crossoverDip: BiquadFilterNode;
  private dashResonance: BiquadFilterNode;
  private speakerShaper: WaveShaperNode;
  private rattleFilter: BiquadFilterNode;
  private rattleShaper: WaveShaperNode;
  private rattleGain: GainNode;
  private speakerSum: GainNode;
  private speakerLPF: BiquadFilterNode;

  // Stage 2: Perfectly Symmetrical Stereo Cabin Crossfeed
  private splitter: ChannelSplitterNode;
  private merger: ChannelMergerNode;
  private gainDirectL: GainNode;
  private gainDirectR: GainNode;
  private gainCrossLR: GainNode;
  private gainCrossRL: GainNode;

  // Stage 3: Cabin Impulse Response
  private convolver: ConvolverNode;
  private irToneFilter: BiquadFilterNode;
  private irDirect: GainNode;
  private irSend: GainNode;
  private irReturn: GainNode;
  private cabinBus: GainNode;

  // Stage 4: Microphone Capsule & AGC
  private micHPF: BiquadFilterNode;
  private micBox: BiquadFilterNode;
  private micPresence: BiquadFilterNode;
  private micLPF: BiquadFilterNode;
  private widthSplitter: ChannelSplitterNode;
  private widthMerger: ChannelMergerNode;
  private msLtoL: GainNode;
  private msLtoR: GainNode;
  private msRtoL: GainNode;
  private msRtoR: GainNode;
  private micComp: DynamicsCompressorNode;
  private micMakeup: GainNode;

  // Stage 5: Dual Ambience Scene + Independent Rolling Thunder Layer
  private ambienceGain: GainNode;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceCache = new Map<AmbienceType, AudioBuffer | null>();
  private currentAmbienceType: AmbienceType = 'none';

  private thunderGain: GainNode;
  private thunderSource: AudioBufferSourceNode | null = null;
  private thunderBuffer: AudioBuffer | null = null;

  // Signal-gated bus: ambience & thunder stay completely silent unless audio is playing (or solo previewed)
  private vibeGateGain: GainNode;
  private gateTimer: number | null = null;
  private gateScratch: Float32Array<ArrayBuffer> | null = null;
  private gateIsOpen = false;
  private lastSignalMs = 0;

  private ambienceActive = false;
  private vibeSolo = false;

  // Master transparent safety limiter
  private limiter: DynamicsCompressorNode;
  private masterGain: GainNode;

  private lastCabinSize = -1;
  private lastDrive = -1;
  private bypassed = false;
  private params: CarAudioParams;

  constructor(ctx: AudioContext, initialParams: CarAudioParams) {
    this.ctx = ctx;
    this.params = { ...initialParams };

    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.dryAnalyser = ctx.createAnalyser();
    this.dryAnalyser.fftSize = 512;
    this.dryAnalyser.smoothingTimeConstant = 0.84;

    this.wetAnalyser = ctx.createAnalyser();
    this.wetAnalyser.fftSize = 512;
    this.wetAnalyser.smoothingTimeConstant = 0.84;

    this.dryGain = ctx.createGain();
    this.wetMixGain = ctx.createGain();

    this.wetTrim = ctx.createGain();
    this.wetTrim.gain.value = 0.6;

    // Stage 1: Speaker & Cabin EQ
    this.subHPF = ctx.createBiquadFilter();
    this.subHPF.type = 'highpass';
    this.subHPF.Q.value = 0.71;

    this.bassShelf = ctx.createBiquadFilter();
    this.bassShelf.type = 'lowshelf';

    this.bassPeak = ctx.createBiquadFilter();
    this.bassPeak.type = 'peaking';
    this.bassPeak.Q.value = 1.15;

    this.doorWarmth = ctx.createBiquadFilter();
    this.doorWarmth.type = 'peaking';
    this.doorWarmth.frequency.value = 215;
    this.doorWarmth.Q.value = 1.1;

    this.crossoverDip = ctx.createBiquadFilter();
    this.crossoverDip.type = 'peaking';
    this.crossoverDip.frequency.value = 460;
    this.crossoverDip.Q.value = 0.9;

    this.dashResonance = ctx.createBiquadFilter();
    this.dashResonance.type = 'peaking';
    this.dashResonance.frequency.value = 1480;
    this.dashResonance.Q.value = 1.05;

    this.speakerShaper = ctx.createWaveShaper();
    this.speakerShaper.oversample = '4x';

    this.rattleFilter = ctx.createBiquadFilter();
    this.rattleFilter.type = 'bandpass';
    this.rattleFilter.frequency.value = 115;
    this.rattleFilter.Q.value = 1.4;

    this.rattleShaper = ctx.createWaveShaper();
    this.rattleShaper.oversample = '2x';
    this.rattleGain = ctx.createGain();
    this.speakerSum = ctx.createGain();

    this.speakerLPF = ctx.createBiquadFilter();
    this.speakerLPF.type = 'lowpass';
    this.speakerLPF.Q.value = 0.68;

    // Stage 2: Symmetrical Stereo Crossfeed (identical L and R gain/timing!)
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);
    this.gainDirectL = ctx.createGain();
    this.gainDirectR = ctx.createGain();
    this.gainCrossLR = ctx.createGain();
    this.gainCrossRL = ctx.createGain();

    // Stage 3: Cabin IR Convolution
    this.convolver = ctx.createConvolver();
    this.irToneFilter = ctx.createBiquadFilter();
    this.irToneFilter.type = 'lowpass';
    this.irToneFilter.Q.value = 0.65;
    this.irDirect = ctx.createGain();
    this.irSend = ctx.createGain();
    this.irReturn = ctx.createGain();
    this.cabinBus = ctx.createGain();

    // Stage 4: Mic Capsule & Stereo Width
    this.micHPF = ctx.createBiquadFilter();
    this.micHPF.type = 'highpass';
    this.micHPF.Q.value = 0.71;

    this.micBox = ctx.createBiquadFilter();
    this.micBox.type = 'peaking';
    this.micBox.Q.value = 1.05;

    this.micPresence = ctx.createBiquadFilter();
    this.micPresence.type = 'peaking';

    this.micLPF = ctx.createBiquadFilter();
    this.micLPF.type = 'lowpass';
    this.micLPF.Q.value = 0.68;

    this.widthSplitter = ctx.createChannelSplitter(2);
    this.widthMerger = ctx.createChannelMerger(2);
    this.msLtoL = ctx.createGain();
    this.msLtoR = ctx.createGain();
    this.msRtoL = ctx.createGain();
    this.msRtoR = ctx.createGain();

    this.micComp = ctx.createDynamicsCompressor();
    this.micComp.knee.value = 16;
    this.micMakeup = ctx.createGain();

    // Stage 5: Ambience + Independent Thunder (routed cleanly post-mic-comp & gated by input audio activity)
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0;

    this.thunderGain = ctx.createGain();
    this.thunderGain.gain.value = 0;

    this.vibeGateGain = ctx.createGain();
    this.vibeGateGain.gain.value = 0;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.0;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 10;
    this.limiter.attack.value = 0.005;
    this.limiter.release.value = 0.14;

    this.masterGain = ctx.createGain();

    // Wire graph
    this.input.connect(this.dryAnalyser);
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.masterGain);

    this.input.connect(this.wetTrim);
    this.wetTrim.connect(this.subHPF);
    this.subHPF.connect(this.bassShelf);
    this.bassShelf.connect(this.bassPeak);
    this.bassPeak.connect(this.doorWarmth);
    this.doorWarmth.connect(this.crossoverDip);
    this.crossoverDip.connect(this.dashResonance);
    this.dashResonance.connect(this.speakerShaper);
    this.speakerShaper.connect(this.speakerSum);

    this.bassPeak.connect(this.rattleFilter);
    this.rattleFilter.connect(this.rattleShaper);
    this.rattleShaper.connect(this.rattleGain);
    this.rattleGain.connect(this.speakerSum);

    this.speakerSum.connect(this.speakerLPF);

    // Symmetrical L/R crossfeed
    this.speakerLPF.connect(this.splitter);
    this.splitter.connect(this.gainDirectL, 0);
    this.splitter.connect(this.gainCrossLR, 0);
    this.splitter.connect(this.gainCrossRL, 1);
    this.splitter.connect(this.gainDirectR, 1);

    this.gainDirectL.connect(this.merger, 0, 0);
    this.gainCrossRL.connect(this.merger, 0, 0);
    this.gainCrossLR.connect(this.merger, 0, 1);
    this.gainDirectR.connect(this.merger, 0, 1);

    this.merger.connect(this.irDirect);
    this.irDirect.connect(this.cabinBus);
    this.merger.connect(this.irSend);
    this.irSend.connect(this.convolver);
    this.convolver.connect(this.irToneFilter);
    this.irToneFilter.connect(this.irReturn);
    this.irReturn.connect(this.cabinBus);

    this.cabinBus.connect(this.micHPF);
    this.micHPF.connect(this.micBox);
    this.micBox.connect(this.micPresence);
    this.micPresence.connect(this.micLPF);

    this.micLPF.connect(this.widthSplitter);
    this.widthSplitter.connect(this.msLtoL, 0);
    this.widthSplitter.connect(this.msLtoR, 0);
    this.widthSplitter.connect(this.msRtoL, 1);
    this.widthSplitter.connect(this.msRtoR, 1);
    this.msLtoL.connect(this.widthMerger, 0, 0);
    this.msRtoL.connect(this.widthMerger, 0, 0);
    this.msLtoR.connect(this.widthMerger, 0, 1);
    this.msRtoR.connect(this.widthMerger, 0, 1);

    this.widthMerger.connect(this.micComp);
    this.micComp.connect(this.micMakeup);
    this.micMakeup.connect(this.wetMixGain);

    this.wetMixGain.connect(this.masterGain);
    // Route ambience & thunder through the signal-gated vibe bus so paused/quiet audio is completely silent
    this.ambienceGain.connect(this.vibeGateGain);
    this.thunderGain.connect(this.vibeGateGain);
    this.vibeGateGain.connect(this.masterGain);

    this.masterGain.connect(this.limiter);
    this.limiter.connect(this.wetAnalyser);
    this.limiter.connect(this.output);

    this.startSignalMonitor();
    this.applyParams(initialParams);
  }

  private startSignalMonitor() {
    if (typeof window === 'undefined' || this.gateTimer !== null) return;
    this.gateScratch = new Float32Array(new ArrayBuffer(this.dryAnalyser.fftSize * 4));
    const OPEN_RMS = 0.0022;
    const CLOSE_RMS = 0.0012;
    const HOLD_MS = 650;

    this.gateTimer = window.setInterval(() => {
      if (!this.gateScratch) return;
      const nowMs = performance.now();
      const ctxNow = this.ctx.currentTime;

      if (this.bypassed) {
        if (this.gateIsOpen) {
          this.gateIsOpen = false;
          this.vibeGateGain.gain.setTargetAtTime(0, ctxNow, 0.08);
        }
        return;
      }

      if (this.vibeSolo) {
        this.lastSignalMs = nowMs;
        if (!this.gateIsOpen) {
          this.gateIsOpen = true;
          this.vibeGateGain.gain.setTargetAtTime(1, ctxNow, 0.14);
        }
        return;
      }

      if (!this.ambienceActive) {
        if (this.gateIsOpen) {
          this.gateIsOpen = false;
          this.vibeGateGain.gain.setTargetAtTime(0, ctxNow, 0.2);
        }
        return;
      }

      this.dryAnalyser.getFloatTimeDomainData(this.gateScratch);
      let sum = 0;
      for (let i = 0; i < this.gateScratch.length; i++) {
        const s = this.gateScratch[i];
        sum += s * s;
      }
      const rms = Math.sqrt(sum / this.gateScratch.length);

      if (rms >= OPEN_RMS || (this.gateIsOpen && rms >= CLOSE_RMS)) {
        this.lastSignalMs = nowMs;
        if (!this.gateIsOpen) {
          this.gateIsOpen = true;
          this.vibeGateGain.gain.setTargetAtTime(1, ctxNow, 0.14);
        }
      } else if (this.gateIsOpen && nowMs - this.lastSignalMs > HOLD_MS) {
        this.gateIsOpen = false;
        this.vibeGateGain.gain.setTargetAtTime(0, ctxNow, 0.3);
      }
    }, 65);
  }

  public setBypassed(bypass: boolean) {
    this.bypassed = bypass;
    this.updateMixGains();
    this.syncAmbience();
  }

  public setAmbienceActive(active: boolean) {
    this.ambienceActive = active;
    if (!active && !this.vibeSolo) {
      this.gateIsOpen = false;
      this.vibeGateGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    }
    this.syncAmbience();
  }

  public setVibeSolo(solo: boolean) {
    this.vibeSolo = solo;
    if (solo && !this.bypassed) {
      this.gateIsOpen = true;
      this.lastSignalMs = performance.now();
      this.vibeGateGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.14);
    } else if (!solo && !this.ambienceActive) {
      this.gateIsOpen = false;
      this.vibeGateGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    }
    this.syncAmbience();
  }

  public applyParams(next: CarAudioParams) {
    this.params = { ...next };
    const now = this.ctx.currentTime;
    const mic = MIC_PROFILES[next.micCharacter] ?? MIC_PROFILES.phone;

    const subFreq = 29 + (1 - next.cabinSize / 100) * 18;
    this.subHPF.frequency.setTargetAtTime(subFreq, now, 0.03);

    const effectiveBass = Math.min(10.5, next.bassBoost * 0.78);
    this.bassShelf.frequency.setTargetAtTime(next.bassFreq * 1.45, now, 0.03);
    this.bassShelf.gain.setTargetAtTime(effectiveBass * 0.44, now, 0.03);
    this.bassPeak.frequency.setTargetAtTime(next.bassFreq, now, 0.03);
    this.bassPeak.gain.setTargetAtTime(effectiveBass * 0.56, now, 0.03);

    const boxNorm = next.cabinBoxiness / 100;
    this.doorWarmth.gain.setTargetAtTime(boxNorm * 3.1, now, 0.03);
    this.crossoverDip.gain.setTargetAtTime(-0.6 - boxNorm * 2.1, now, 0.03);
    this.dashResonance.gain.setTargetAtTime(boxNorm * 2.2, now, 0.03);

    const driveNorm = next.speakerDrive / 100;
    if (Math.abs(driveNorm - this.lastDrive) > 0.005) {
      this.speakerShaper.curve = makeSpeakerCurve(driveNorm);
      this.rattleShaper.curve = makeRattleCurve(driveNorm);
      this.lastDrive = driveNorm;
    }
    this.rattleGain.gain.setTargetAtTime(driveNorm * driveNorm * 0.065, now, 0.03);
    this.speakerLPF.frequency.setTargetAtTime(Math.max(4200, next.speakerCutoff), now, 0.03);

    // Symmetrical stereo crossfeed (always 100% balanced L/R!)
    const cross = (next.cabinBleed / 100) * 0.25;
    const direct = 1 - cross * 0.45;
    this.gainDirectL.gain.setTargetAtTime(direct, now, 0.03);
    this.gainDirectR.gain.setTargetAtTime(direct, now, 0.03);
    this.gainCrossLR.gain.setTargetAtTime(cross, now, 0.03);
    this.gainCrossRL.gain.setTargetAtTime(cross, now, 0.03);

    if (Math.abs(next.cabinSize - this.lastCabinSize) > 2) {
      this.convolver.buffer = createCarImpulseResponse(this.ctx, next.cabinSize);
      this.lastCabinSize = next.cabinSize;
    }
    const sizeNorm = next.cabinSize / 100;
    this.irToneFilter.frequency.setTargetAtTime(4800 + sizeNorm * 3400, now, 0.03);
    this.irDirect.gain.setTargetAtTime(0.89 - sizeNorm * 0.13, now, 0.03);
    this.irSend.gain.setTargetAtTime(0.30 + sizeNorm * 0.36, now, 0.03);
    this.irReturn.gain.setTargetAtTime(0.86, now, 0.03);

    this.micHPF.frequency.setTargetAtTime(mic.highpassFreq, now, 0.03);
    this.micBox.frequency.setTargetAtTime(mic.boxFreq, now, 0.03);
    this.micBox.gain.setTargetAtTime(mic.boxGain, now, 0.03);
    this.micPresence.frequency.setTargetAtTime(mic.presenceFreq, now, 0.03);
    this.micPresence.gain.setTargetAtTime(mic.presenceGain, now, 0.03);
    this.micPresence.Q.setTargetAtTime(mic.presenceQ, now, 0.03);
    this.micLPF.frequency.setTargetAtTime(mic.lowpassFreq, now, 0.03);

    const bleedNarrow = 1 - (next.cabinBleed / 100) * 0.25;
    const width = Math.max(0.28, Math.min(1, mic.stereoWidth * bleedNarrow));
    const keep = 0.5 * (1 + width);
    const blend = 0.5 * (1 - width);
    this.msLtoL.gain.setTargetAtTime(keep, now, 0.03);
    this.msLtoR.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoL.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoR.gain.setTargetAtTime(keep, now, 0.03);

    const compNorm = next.micCompression / 100;
    this.micComp.threshold.setTargetAtTime(-8 - compNorm * 18, now, 0.03);
    this.micComp.ratio.setTargetAtTime(1.25 + compNorm * 5.2, now, 0.03);
    this.micComp.attack.setTargetAtTime(0.014 + (1 - compNorm) * 0.025, now, 0.03);
    this.micComp.release.setTargetAtTime(0.14 + compNorm * 0.22, now, 0.03);
    this.micMakeup.gain.setTargetAtTime(1.42 + compNorm * 0.38, now, 0.03);

    this.masterGain.gain.setTargetAtTime(next.outputGain, now, 0.03);

    this.updateMixGains();
    this.syncAmbience();
  }

  private updateMixGains() {
    const now = this.ctx.currentTime;
    const wet = this.bypassed ? 0 : this.params.mix / 100;
    this.dryGain.gain.setTargetAtTime(Math.cos(wet * Math.PI * 0.5), now, 0.025);
    this.wetMixGain.gain.setTargetAtTime(wet === 0 ? 0 : Math.sin(wet * Math.PI * 0.5), now, 0.025);
  }

  private syncAmbience() {
    const now = this.ctx.currentTime;

    // Main ambience scene
    const shouldRun = this.ambienceActive || this.vibeSolo;
    const playScene =
      shouldRun &&
      !this.bypassed &&
      this.params.ambienceType !== 'none' &&
      this.params.ambienceLevel > 0;

    if (!playScene) {
      this.ambienceGain.gain.setTargetAtTime(0, now, 0.1);
    } else {
      if (this.currentAmbienceType !== this.params.ambienceType || !this.ambienceSource) {
        this.stopAmbienceSource();
        let buf = this.ambienceCache.get(this.params.ambienceType);
        if (buf === undefined) {
          buf = createAmbienceBuffer(this.ctx, this.params.ambienceType);
          this.ambienceCache.set(this.params.ambienceType, buf);
        }
        if (buf) {
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          src.connect(this.ambienceGain);
          src.start();
          this.ambienceSource = src;
          this.currentAmbienceType = this.params.ambienceType;
        }
      }
      this.ambienceGain.gain.setTargetAtTime(
        ambienceGainFor(this.params.ambienceType, this.params.ambienceLevel),
        now,
        0.16
      );
    }

    // Independent distant thunder layer
    const playThunder = shouldRun && !this.bypassed && this.params.thunderLevel > 0;
    if (!playThunder) {
      this.thunderGain.gain.setTargetAtTime(0, now, 0.14);
    } else {
      if (!this.thunderSource) {
        if (!this.thunderBuffer) {
          this.thunderBuffer = createThunderBuffer(this.ctx);
        }
        const src = this.ctx.createBufferSource();
        src.buffer = this.thunderBuffer;
        src.loop = true;
        src.connect(this.thunderGain);
        src.start();
        this.thunderSource = src;
      }
      this.thunderGain.gain.setTargetAtTime(thunderGainFor(this.params.thunderLevel), now, 0.18);
    }
  }

  private stopAmbienceSource() {
    if (this.ambienceSource) {
      try {
        this.ambienceSource.stop();
        this.ambienceSource.disconnect();
      } catch {
        // Already stopped
      }
      this.ambienceSource = null;
    }
  }

  private stopThunderSource() {
    if (this.thunderSource) {
      try {
        this.thunderSource.stop();
        this.thunderSource.disconnect();
      } catch {
        // Already stopped
      }
      this.thunderSource = null;
    }
  }

  public dispose() {
    if (this.gateTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.gateTimer);
      this.gateTimer = null;
    }
    this.stopAmbienceSource();
    this.stopThunderSource();
    this.input.disconnect();
    this.output.disconnect();
  }
}

export async function renderCarWav(sourceBuffer: AudioBuffer, params: CarAudioParams): Promise<Blob> {
  const sampleRate = sourceBuffer.sampleRate;
  const tailSeconds = 0.35;
  const totalFrames = sourceBuffer.length + Math.floor(sampleRate * tailSeconds);
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;

  const mic = MIC_PROFILES[params.micCharacter] ?? MIC_PROFILES.phone;

  const wetTrim = offline.createGain();
  wetTrim.gain.value = 0.6;

  const subHPF = offline.createBiquadFilter();
  subHPF.type = 'highpass';
  subHPF.frequency.value = 29 + (1 - params.cabinSize / 100) * 18;
  subHPF.Q.value = 0.71;

  const effectiveBass = Math.min(10.5, params.bassBoost * 0.78);
  const bassShelf = offline.createBiquadFilter();
  bassShelf.type = 'lowshelf';
  bassShelf.frequency.value = params.bassFreq * 1.45;
  bassShelf.gain.value = effectiveBass * 0.44;

  const bassPeak = offline.createBiquadFilter();
  bassPeak.type = 'peaking';
  bassPeak.frequency.value = params.bassFreq;
  bassPeak.Q.value = 1.15;
  bassPeak.gain.value = effectiveBass * 0.56;

  const boxNorm = params.cabinBoxiness / 100;
  const doorWarmth = offline.createBiquadFilter();
  doorWarmth.type = 'peaking';
  doorWarmth.frequency.value = 215;
  doorWarmth.Q.value = 1.1;
  doorWarmth.gain.value = boxNorm * 3.1;

  const crossoverDip = offline.createBiquadFilter();
  crossoverDip.type = 'peaking';
  crossoverDip.frequency.value = 460;
  crossoverDip.Q.value = 0.9;
  crossoverDip.gain.value = -0.6 - boxNorm * 2.1;

  const dashResonance = offline.createBiquadFilter();
  dashResonance.type = 'peaking';
  dashResonance.frequency.value = 1480;
  dashResonance.Q.value = 1.05;
  dashResonance.gain.value = boxNorm * 2.2;

  const driveNorm = params.speakerDrive / 100;
  const speakerShaper = offline.createWaveShaper();
  speakerShaper.oversample = '4x';
  speakerShaper.curve = makeSpeakerCurve(driveNorm);

  const rattleFilter = offline.createBiquadFilter();
  rattleFilter.type = 'bandpass';
  rattleFilter.frequency.value = 115;
  rattleFilter.Q.value = 1.4;

  const rattleShaper = offline.createWaveShaper();
  rattleShaper.curve = makeRattleCurve(driveNorm);
  const rattleGain = offline.createGain();
  rattleGain.gain.value = driveNorm * driveNorm * 0.065;

  const speakerSum = offline.createGain();
  const speakerLPF = offline.createBiquadFilter();
  speakerLPF.type = 'lowpass';
  speakerLPF.frequency.value = Math.max(4200, params.speakerCutoff);
  speakerLPF.Q.value = 0.68;

  const splitter = offline.createChannelSplitter(2);
  const merger = offline.createChannelMerger(2);
  const cross = (params.cabinBleed / 100) * 0.25;
  const direct = 1 - cross * 0.45;
  const gDL = offline.createGain(); gDL.gain.value = direct;
  const gDR = offline.createGain(); gDR.gain.value = direct;
  const gCLR = offline.createGain(); gCLR.gain.value = cross;
  const gCRL = offline.createGain(); gCRL.gain.value = cross;

  const sizeNorm = params.cabinSize / 100;
  const convolver = offline.createConvolver();
  convolver.buffer = createCarImpulseResponse(offline, params.cabinSize);
  const irToneFilter = offline.createBiquadFilter();
  irToneFilter.type = 'lowpass';
  irToneFilter.frequency.value = 4800 + sizeNorm * 3400;
  irToneFilter.Q.value = 0.65;
  const irDirect = offline.createGain(); irDirect.gain.value = 0.89 - sizeNorm * 0.13;
  const irSend = offline.createGain(); irSend.gain.value = 0.30 + sizeNorm * 0.36;
  const irReturn = offline.createGain(); irReturn.gain.value = 0.86;
  const cabinBus = offline.createGain();

  const micHPF = offline.createBiquadFilter();
  micHPF.type = 'highpass';
  micHPF.frequency.value = mic.highpassFreq;
  micHPF.Q.value = 0.71;

  const micBox = offline.createBiquadFilter();
  micBox.type = 'peaking';
  micBox.frequency.value = mic.boxFreq;
  micBox.Q.value = 1.05;
  micBox.gain.value = mic.boxGain;

  const micPresence = offline.createBiquadFilter();
  micPresence.type = 'peaking';
  micPresence.frequency.value = mic.presenceFreq;
  micPresence.Q.value = mic.presenceQ;
  micPresence.gain.value = mic.presenceGain;

  const micLPF = offline.createBiquadFilter();
  micLPF.type = 'lowpass';
  micLPF.frequency.value = mic.lowpassFreq;
  micLPF.Q.value = 0.68;

  const widthSplitter = offline.createChannelSplitter(2);
  const widthMerger = offline.createChannelMerger(2);
  const bleedNarrow = 1 - (params.cabinBleed / 100) * 0.25;
  const width = Math.max(0.28, Math.min(1, mic.stereoWidth * bleedNarrow));
  const keep = 0.5 * (1 + width);
  const blend = 0.5 * (1 - width);
  const msLL = offline.createGain(); msLL.gain.value = keep;
  const msLR = offline.createGain(); msLR.gain.value = blend;
  const msRL = offline.createGain(); msRL.gain.value = blend;
  const msRR = offline.createGain(); msRR.gain.value = keep;

  const compNorm = params.micCompression / 100;
  const micComp = offline.createDynamicsCompressor();
  micComp.threshold.value = -8 - compNorm * 18;
  micComp.knee.value = 16;
  micComp.ratio.value = 1.25 + compNorm * 5.2;
  micComp.attack.value = 0.014 + (1 - compNorm) * 0.025;
  micComp.release.value = 0.14 + compNorm * 0.22;

  const micMakeup = offline.createGain();
  micMakeup.gain.value = 1.42 + compNorm * 0.38;

  const dryGain = offline.createGain();
  const wetGain = offline.createGain();
  const wet = params.mix / 100;
  dryGain.gain.value = Math.cos(wet * Math.PI * 0.5);
  wetGain.gain.value = Math.sin(wet * Math.PI * 0.5);

  const master = offline.createGain();
  master.gain.value = params.outputGain;

  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = -1.0;
  limiter.knee.value = 6;
  limiter.ratio.value = 10;

  // Gate ambience & thunder against actual input audio energy so silent sections stay quiet
  const hasVibe = (params.ambienceType !== 'none' && params.ambienceLevel > 0) || params.thunderLevel > 0;
  if (hasVibe) {
    const vibeGate = offline.createGain();
    vibeGate.gain.setValueAtTime(0, 0);

    const blockSec = 0.05;
    const blockSize = Math.max(1, Math.floor(sampleRate * blockSec));
    const numBlocks = Math.ceil(totalFrames / blockSize);
    const ch0 = sourceBuffer.getChannelData(0);
    const ch1 = sourceBuffer.numberOfChannels > 1 ? sourceBuffer.getChannelData(1) : ch0;

    let env = 0;
    let holdRemaining = 0;
    const attackStep = blockSec / 0.18;
    const releaseStep = blockSec / 0.55;

    for (let b = 0; b < numBlocks; b++) {
      const start = b * blockSize;
      const end = Math.min(sourceBuffer.length, start + blockSize);
      let rms = 0;
      if (end > start) {
        let sum = 0;
        for (let i = start; i < end; i++) {
          const m = 0.5 * (ch0[i] + ch1[i]);
          sum += m * m;
        }
        rms = Math.sqrt(sum / (end - start));
      }
      if (rms >= 0.0022) {
        holdRemaining = 0.65;
        env = Math.min(1, env + attackStep);
      } else if (holdRemaining > 0) {
        holdRemaining = Math.max(0, holdRemaining - blockSec);
      } else {
        env = Math.max(0, env - releaseStep);
      }
      const t = Math.min(totalFrames / sampleRate, (b + 1) * blockSec);
      vibeGate.gain.linearRampToValueAtTime(env, t);
    }

    vibeGate.connect(master);

    if (params.ambienceType !== 'none' && params.ambienceLevel > 0) {
      const ambBuf = createAmbienceBuffer(offline, params.ambienceType);
      if (ambBuf) {
        const ambSrc = offline.createBufferSource();
        ambSrc.buffer = ambBuf;
        ambSrc.loop = true;
        const ambGain = offline.createGain();
        ambGain.gain.value = ambienceGainFor(params.ambienceType, params.ambienceLevel);
        ambSrc.connect(ambGain);
        ambGain.connect(vibeGate);
        ambSrc.start(0);
      }
    }

    if (params.thunderLevel > 0) {
      const thunderBuf = createThunderBuffer(offline);
      const tSrc = offline.createBufferSource();
      tSrc.buffer = thunderBuf;
      tSrc.loop = true;
      const tGain = offline.createGain();
      tGain.gain.value = thunderGainFor(params.thunderLevel);
      tSrc.connect(tGain);
      tGain.connect(vibeGate);
      tSrc.start(0);
    }
  }

  src.connect(dryGain); dryGain.connect(master);
  src.connect(wetTrim);
  wetTrim.connect(subHPF);
  subHPF.connect(bassShelf);
  bassShelf.connect(bassPeak);
  bassPeak.connect(doorWarmth);
  doorWarmth.connect(crossoverDip);
  crossoverDip.connect(dashResonance);
  dashResonance.connect(speakerShaper);
  speakerShaper.connect(speakerSum);
  bassPeak.connect(rattleFilter);
  rattleFilter.connect(rattleShaper);
  rattleShaper.connect(rattleGain);
  rattleGain.connect(speakerSum);
  speakerSum.connect(speakerLPF);

  speakerLPF.connect(splitter);
  splitter.connect(gDL, 0); splitter.connect(gCLR, 0);
  splitter.connect(gCRL, 1); splitter.connect(gDR, 1);
  gDL.connect(merger, 0, 0); gCRL.connect(merger, 0, 0);
  gCLR.connect(merger, 0, 1); gDR.connect(merger, 0, 1);

  merger.connect(irDirect); irDirect.connect(cabinBus);
  merger.connect(irSend); irSend.connect(convolver); convolver.connect(irToneFilter); irToneFilter.connect(irReturn); irReturn.connect(cabinBus);

  cabinBus.connect(micHPF);
  micHPF.connect(micBox);
  micBox.connect(micPresence);
  micPresence.connect(micLPF);
  micLPF.connect(widthSplitter);
  widthSplitter.connect(msLL, 0); widthSplitter.connect(msLR, 0);
  widthSplitter.connect(msRL, 1); widthSplitter.connect(msRR, 1);
  msLL.connect(widthMerger, 0, 0); msRL.connect(widthMerger, 0, 0);
  msLR.connect(widthMerger, 0, 1); msRR.connect(widthMerger, 0, 1);
  widthMerger.connect(micComp);
  micComp.connect(micMakeup);
  micMakeup.connect(wetGain);
  wetGain.connect(master);

  master.connect(limiter);
  limiter.connect(offline.destination);

  src.start(0);
  const rendered = await offline.startRendering();
  return audioBufferToWavBlob(rendered);
}

function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
