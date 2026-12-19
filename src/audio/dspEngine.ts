import { ambienceGainFor, createAmbienceBuffer, createThunderBuffer, thunderGainFor } from './ambience';
import { MIC_PROFILES } from './presets';
import type { AmbienceType, CarAudioParams } from './types';

function makeSpeakerCurve(driveNormalized: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = 1.0 + driveNormalized * 1.65;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Gentle even-harmonic magnetic asymmetry like a real excursion-loaded door woofer
    const asym = x >= 0 ? x : x * (1 - driveNormalized * 0.055);
    curve[i] = Math.tanh(asym * k) / norm;
  }
  return curve;
}

function makeRattleCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = 1.15 + amount * 4.2;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

/**
 * Generates a physically-modeled, symmetrical stereo car-cabin impulse response.
 * Real car RT60 is tight (75–145 ms) with frequency-dependent upholstery damping:
 *  - High glass sparkle vanishes quickly (22–40 ms)
 *  - Mid door/window/roof early reflections shape the unmistakable car box (42–78 ms)
 *  - Warm upholstered seat/footwell/trunk body lingers softly (85–145 ms)
 * Equal per-channel RMS keeps L/R dead-center with natural micro-ITD stereo depth.
 */
export function createCarImpulseResponse(ctx: BaseAudioContext, cabinSize: number): AudioBuffer {
  const sizeNorm = Math.max(0, Math.min(1, cabinSize / 100));
  const duration = 0.08 + sizeNorm * 0.072; // 80 ms (compact coupe) -> 152 ms (full-size SUV)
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

  // Geometric cabin reflection clusters: [delayMs, amp, spreadMs, stereoSkewMs]
  // Representing dash top, windshield, side windows, roof headliner, rear seats, and hatch/rear glass
  const reflections: Array<[number, number, number, number]> = [
    [1.8, 0.56, 0.34, 0.08],  // dash top bounce
    [2.9, 0.62, 0.42, -0.11], // windshield primary reflection
    [4.2, 0.52, 0.48, 0.14],  // side window pair
    [5.8, 0.46, 0.55, -0.13], // headliner overhead
    [7.9, 0.38, 0.64, 0.16],  // footwell + seat cushion
    [10.8, 0.31, 0.78, -0.18],// B-pillar / front-seat back
    [14.6, 0.25, 0.92, 0.19], // rear door panels
    [19.5, 0.19, 1.15, -0.17],// rear window / cargo space
    [25.8, 0.14, 1.42, 0.15], // secondary cabin return
    [33.4, 0.09, 1.65, -0.12],// deep upholstered tail
  ];

  const scale = 0.72 + sizeNorm * 0.62;
  for (const [ms, amp, spreadMs, skewMs] of reflections) {
    const baseCenter = (ms * scale * sampleRate) / 1000;
    const skewSamples = (skewMs * sampleRate) / 1000;
    const centerL = baseCenter + skewSamples;
    const centerR = baseCenter - skewSamples;
    const sigma = Math.max(3.5, (spreadMs * sampleRate) / 1000);
    const radius = Math.ceil(sigma * 2.5);
    const signR = rand() > 0.42 ? 1 : -1;

    for (let offset = -radius; offset <= radius; offset++) {
      const g = Math.exp(-(offset * offset) / (2 * sigma * sigma));
      const idxL = Math.floor(centerL + offset);
      const idxR = Math.floor(centerR + offset);
      const texL = 0.72 + 0.28 * (rand() * 2 - 1);
      const texR = 0.72 + 0.28 * (rand() * 2 - 1);
      if (idxL >= 0 && idxL < length) left[idxL] += amp * g * texL * 0.22;
      if (idxR >= 0 && idxR < length) right[idxR] += amp * g * texR * 0.22 * signR;
    }
  }

  // Band-split upholstery-damped diffuse body (low-mids linger softly, highs fade super fast)
  const preDelaySamples = Math.floor(sampleRate * 0.0028);
  let lowL = 0, lowR = 0, midL = 0, midR = 0, hiL = 0, hiR = 0;
  for (let i = preDelaySamples; i < length; i++) {
    const t = (i - preDelaySamples) / (length - preDelaySamples);
    const envLow = Math.pow(1 - t, 1.9) * Math.exp(-t * 3.1);
    const envMid = Math.pow(1 - t, 2.5) * Math.exp(-t * 5.4);
    const envHi = Math.pow(1 - t, 3.2) * Math.exp(-t * 9.5);

    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;

    lowL += 0.055 * (nL - lowL); lowR += 0.055 * (nR - lowR);
    midL += 0.19 * (nL - midL);  midR += 0.19 * (nR - midR);
    hiL += 0.42 * (nL - hiL);    hiR += 0.42 * (nR - hiR);

    left[i] += (lowL * envLow * 0.44 + (midL - lowL) * envMid * 0.24 + (hiL - midL) * envHi * 0.09);
    right[i] += (lowR * envLow * 0.44 + (midR - lowR) * envMid * 0.24 + (hiR - midR) * envHi * 0.09);
  }

  // Zero-mean + deterministic equal per-channel RMS (since convolver.normalize = false)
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
    const gain = rms > 0 ? Math.min(2.4, 0.078 / rms) : 1;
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

  // Stage 1: Dual-Way Car Speaker System (Door Woofer + A-Pillar Windshield Tweeter)
  private subHPF: BiquadFilterNode;
  private bassShelf: BiquadFilterNode;
  private bassPeak: BiquadFilterNode;

  private wooferLPF: BiquadFilterNode;
  private doorWarmth: BiquadFilterNode;
  private seatAbsorption: BiquadFilterNode;
  private speakerShaper: WaveShaperNode;
  private rattleFilter: BiquadFilterNode;
  private rattleShaper: WaveShaperNode;
  private rattleGain: GainNode;

  private tweeterHPF: BiquadFilterNode;
  private tweeterDelay: DelayNode;
  private dashPresence: BiquadFilterNode;
  private tweeterGain: GainNode;
  private speakerLPF: BiquadFilterNode;
  private speakerSum: GainNode;

  // Stage 2: TRUE Delayed + Head-Shadowed Symmetrical Stereo Acoustic Crosstalk
  private splitter: ChannelSplitterNode;
  private merger: ChannelMergerNode;
  private gainDirectL: GainNode;
  private gainDirectR: GainNode;
  private crossDelayLR: DelayNode;
  private crossDelayRL: DelayNode;
  private headShadowLR: BiquadFilterNode;
  private headShadowRL: BiquadFilterNode;
  private gainCrossLR: GainNode;
  private gainCrossRL: GainNode;

  // Stage 3: Physically-Modeled Car Cabin IR (normalize = false!)
  private convolver: ConvolverNode;
  private irToneFilter: BiquadFilterNode;
  private irDirect: GainNode;
  private irSend: GainNode;
  private irReturn: GainNode;
  private cabinBus: GainNode;

  // Stage 4: Microphone Capsule, Symmetrical Stereo Width & Organic Cabin AGC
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

  // Stage 5: Exterior-to-Cabin Glass-Filtered Ambience & Deep Thunder Layer
  private ambienceGain: GainNode;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceCache = new Map<AmbienceType, AudioBuffer | null>();
  private currentAmbienceType: AmbienceType = 'none';

  private thunderGain: GainNode;
  private thunderSource: AudioBufferSourceNode | null = null;
  private thunderBuffer: AudioBuffer | null = null;

  private vibeGateGain: GainNode;
  private ambGlassFilter: BiquadFilterNode;
  private ambDirectGain: GainNode;
  private ambSlapDelay: DelayNode;
  private ambSlapFilter: BiquadFilterNode;
  private ambSlapGain: GainNode;
  private thunderGlassFilter: BiquadFilterNode;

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
    this.wetTrim.gain.value = 0.58;

    // Stage 1: Pressure-zone cabin bass + Dual-way crossover
    this.subHPF = ctx.createBiquadFilter();
    this.subHPF.type = 'highpass';
    this.subHPF.Q.value = 0.71;

    this.bassShelf = ctx.createBiquadFilter();
    this.bassShelf.type = 'lowshelf';

    this.bassPeak = ctx.createBiquadFilter();
    this.bassPeak.type = 'peaking';
    this.bassPeak.Q.value = 1.05;

    // Lower Door Mid-Woofer path
    this.wooferLPF = ctx.createBiquadFilter();
    this.wooferLPF.type = 'lowpass';
    this.wooferLPF.frequency.value = 2550;
    this.wooferLPF.Q.value = 0.62;

    this.doorWarmth = ctx.createBiquadFilter();
    this.doorWarmth.type = 'peaking';
    this.doorWarmth.frequency.value = 185;
    this.doorWarmth.Q.value = 1.15;

    this.seatAbsorption = ctx.createBiquadFilter();
    this.seatAbsorption.type = 'peaking';
    this.seatAbsorption.frequency.value = 390;
    this.seatAbsorption.Q.value = 0.85;

    this.speakerShaper = ctx.createWaveShaper();
    this.speakerShaper.oversample = '4x';

    this.rattleFilter = ctx.createBiquadFilter();
    this.rattleFilter.type = 'bandpass';
    this.rattleFilter.frequency.value = 108;
    this.rattleFilter.Q.value = 1.6;

    this.rattleShaper = ctx.createWaveShaper();
    this.rattleShaper.oversample = '2x';
    this.rattleGain = ctx.createGain();

    // A-Pillar / Windshield Tweeter path
    this.tweeterHPF = ctx.createBiquadFilter();
    this.tweeterHPF.type = 'highpass';
    this.tweeterHPF.frequency.value = 2650;
    this.tweeterHPF.Q.value = 0.62;

    this.tweeterDelay = ctx.createDelay(0.02);
    this.tweeterDelay.delayTime.value = 0.00125;

    this.dashPresence = ctx.createBiquadFilter();
    this.dashPresence.type = 'peaking';
    this.dashPresence.frequency.value = 3400;
    this.dashPresence.Q.value = 0.9;

    this.tweeterGain = ctx.createGain();
    this.tweeterGain.gain.value = 0.84;

    this.speakerSum = ctx.createGain();

    this.speakerLPF = ctx.createBiquadFilter();
    this.speakerLPF.type = 'lowpass';
    this.speakerLPF.Q.value = 0.68;

    // Stage 2: TRUE Delayed + Head-Shadowed Symmetrical Stereo Crosstalk
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);
    this.gainDirectL = ctx.createGain();
    this.gainDirectR = ctx.createGain();
    this.crossDelayLR = ctx.createDelay(0.01);
    this.crossDelayRL = ctx.createDelay(0.01);
    this.headShadowLR = ctx.createBiquadFilter();
    this.headShadowLR.type = 'lowpass';
    this.headShadowLR.frequency.value = 3100;
    this.headShadowLR.Q.value = 0.65;
    this.headShadowRL = ctx.createBiquadFilter();
    this.headShadowRL.type = 'lowpass';
    this.headShadowRL.frequency.value = 3100;
    this.headShadowRL.Q.value = 0.65;
    this.gainCrossLR = ctx.createGain();
    this.gainCrossRL = ctx.createGain();

    // Stage 3: Physically-modeled Cabin IR (disable Web Audio auto-normalize!)
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = false;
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
    this.micComp.knee.value = 18;
    this.micMakeup = ctx.createGain();

    // Stage 5: Exterior-to-Cabin Glass-Filtered Ambience + Floor-Coupled Thunder
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0;

    this.thunderGain = ctx.createGain();
    this.thunderGain.gain.value = 0;

    this.vibeGateGain = ctx.createGain();
    this.vibeGateGain.gain.value = 0;

    this.ambGlassFilter = ctx.createBiquadFilter();
    this.ambGlassFilter.type = 'lowpass';
    this.ambGlassFilter.Q.value = 0.65;

    this.ambDirectGain = ctx.createGain();
    this.ambDirectGain.gain.value = 0.84;

    this.ambSlapDelay = ctx.createDelay(0.05);
    this.ambSlapDelay.delayTime.value = 0.0085;
    this.ambSlapFilter = ctx.createBiquadFilter();
    this.ambSlapFilter.type = 'lowpass';
    this.ambSlapFilter.frequency.value = 1900;
    this.ambSlapGain = ctx.createGain();
    this.ambSlapGain.gain.value = 0.22;

    this.thunderGlassFilter = ctx.createBiquadFilter();
    this.thunderGlassFilter.type = 'lowpass';
    this.thunderGlassFilter.frequency.value = 620;
    this.thunderGlassFilter.Q.value = 0.62;

    // Master transparent safety limiter
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.2;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.004;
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

    // Split into Door Woofer & A-Pillar Tweeter
    this.bassPeak.connect(this.wooferLPF);
    this.wooferLPF.connect(this.doorWarmth);
    this.doorWarmth.connect(this.seatAbsorption);
    this.seatAbsorption.connect(this.speakerShaper);
    this.speakerShaper.connect(this.speakerSum);

    this.bassPeak.connect(this.rattleFilter);
    this.rattleFilter.connect(this.rattleShaper);
    this.rattleShaper.connect(this.rattleGain);
    this.rattleGain.connect(this.speakerSum);

    this.bassPeak.connect(this.tweeterHPF);
    this.tweeterHPF.connect(this.tweeterDelay);
    this.tweeterDelay.connect(this.dashPresence);
    this.dashPresence.connect(this.tweeterGain);
    this.tweeterGain.connect(this.speakerSum);

    this.speakerSum.connect(this.speakerLPF);

    // Delayed + Head-Shadowed Symmetrical Stereo Crosstalk
    this.speakerLPF.connect(this.splitter);
    this.splitter.connect(this.gainDirectL, 0);
    this.splitter.connect(this.crossDelayLR, 0);
    this.crossDelayLR.connect(this.headShadowLR);
    this.headShadowLR.connect(this.gainCrossLR);

    this.splitter.connect(this.gainDirectR, 1);
    this.splitter.connect(this.crossDelayRL, 1);
    this.crossDelayRL.connect(this.headShadowRL);
    this.headShadowRL.connect(this.gainCrossRL);

    this.gainDirectL.connect(this.merger, 0, 0);
    this.gainCrossRL.connect(this.merger, 0, 0);
    this.gainCrossLR.connect(this.merger, 0, 1);
    this.gainDirectR.connect(this.merger, 0, 1);

    // Cabin IR Convolution
    this.merger.connect(this.irDirect);
    this.irDirect.connect(this.cabinBus);
    this.merger.connect(this.irSend);
    this.irSend.connect(this.convolver);
    this.convolver.connect(this.irToneFilter);
    this.irToneFilter.connect(this.irReturn);
    this.irReturn.connect(this.cabinBus);

    // Mic Capsule + Stereo Matrix + Organic AGC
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

    // Exterior-to-Cabin Glass-Filtered Ambience & Floor-Coupled Thunder (strictly signal-gated!)
    this.ambienceGain.connect(this.ambGlassFilter);
    this.ambGlassFilter.connect(this.ambDirectGain);
    this.ambDirectGain.connect(this.vibeGateGain);
    this.ambGlassFilter.connect(this.ambSlapDelay);
    this.ambSlapDelay.connect(this.ambSlapFilter);
    this.ambSlapFilter.connect(this.ambSlapGain);
    this.ambSlapGain.connect(this.vibeGateGain);

    this.thunderGain.connect(this.thunderGlassFilter);
    this.thunderGlassFilter.connect(this.vibeGateGain);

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
    this.masterGain.gain.setTargetAtTime(this.bypassed ? 1 : this.params.outputGain, this.ctx.currentTime, 0.03);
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
    const sizeNorm = Math.max(0, Math.min(1, next.cabinSize / 100));

    // Pressure-zone cabin bass curve
    const subFreq = 26 + (1 - sizeNorm) * 16;
    this.subHPF.frequency.setTargetAtTime(subFreq, now, 0.03);

    const effectiveBass = Math.min(10.0, next.bassBoost * 0.76);
    this.bassShelf.frequency.setTargetAtTime(next.bassFreq * 1.65, now, 0.03);
    this.bassShelf.gain.setTargetAtTime(effectiveBass * 0.48, now, 0.03);
    this.bassPeak.frequency.setTargetAtTime(next.bassFreq, now, 0.03);
    this.bassPeak.gain.setTargetAtTime(effectiveBass * 0.52, now, 0.03);

    // Dual-way speaker voicing
    const boxNorm = next.cabinBoxiness / 100;
    this.doorWarmth.gain.setTargetAtTime(boxNorm * 2.8, now, 0.03);
    this.seatAbsorption.gain.setTargetAtTime(-1.1 - boxNorm * 2.2, now, 0.03);
    this.dashPresence.gain.setTargetAtTime(boxNorm * 1.4 - 0.6, now, 0.03);
    this.tweeterDelay.delayTime.setTargetAtTime(0.00095 + sizeNorm * 0.0007, now, 0.03);

    const driveNorm = next.speakerDrive / 100;
    if (Math.abs(driveNorm - this.lastDrive) > 0.005) {
      this.speakerShaper.curve = makeSpeakerCurve(driveNorm);
      this.rattleShaper.curve = makeRattleCurve(driveNorm);
      this.lastDrive = driveNorm;
    }
    this.rattleGain.gain.setTargetAtTime(driveNorm * driveNorm * 0.045, now, 0.03);
    this.speakerLPF.frequency.setTargetAtTime(Math.max(5800, next.speakerCutoff), now, 0.03);

    // Delayed + Head-Shadowed Symmetrical Stereo Crosstalk (100% balanced L/R!)
    const cross = (next.cabinBleed / 100) * 0.36;
    const direct = 1 - cross * 0.35;
    const crossMs = (0.38 + sizeNorm * 0.24) / 1000;
    this.gainDirectL.gain.setTargetAtTime(direct, now, 0.03);
    this.gainDirectR.gain.setTargetAtTime(direct, now, 0.03);
    this.gainCrossLR.gain.setTargetAtTime(cross, now, 0.03);
    this.gainCrossRL.gain.setTargetAtTime(cross, now, 0.03);
    this.crossDelayLR.delayTime.setTargetAtTime(crossMs, now, 0.03);
    this.crossDelayRL.delayTime.setTargetAtTime(crossMs, now, 0.03);

    // Tight physically-modeled Cabin IR
    if (Math.abs(next.cabinSize - this.lastCabinSize) > 2) {
      this.convolver.buffer = createCarImpulseResponse(this.ctx, next.cabinSize);
      this.lastCabinSize = next.cabinSize;
    }
    this.irToneFilter.frequency.setTargetAtTime(5200 + sizeNorm * 2800, now, 0.03);
    this.irDirect.gain.setTargetAtTime(0.80 - sizeNorm * 0.14, now, 0.03);
    this.irSend.gain.setTargetAtTime(0.42 + sizeNorm * 0.34, now, 0.03);
    this.irReturn.gain.setTargetAtTime(0.95, now, 0.03);

    // Exterior-to-cabin glass transmission damping (luxury sedan insulated, classic/SUV airy)
    const glassCut =
      next.vehicleType === 'luxury-sedan' ? 2100 :
      next.vehicleType === 'suv' ? 2950 :
      next.vehicleType === 'vintage' ? 3500 :
      next.vehicleType === 'coupe' ? 2550 : 2700;
    this.ambGlassFilter.frequency.setTargetAtTime(glassCut, now, 0.04);
    this.ambSlapDelay.delayTime.setTargetAtTime(0.006 + sizeNorm * 0.0055, now, 0.04);

    // Mic capsule
    this.micHPF.frequency.setTargetAtTime(mic.highpassFreq, now, 0.03);
    this.micBox.frequency.setTargetAtTime(mic.boxFreq, now, 0.03);
    this.micBox.gain.setTargetAtTime(mic.boxGain, now, 0.03);
    this.micPresence.frequency.setTargetAtTime(mic.presenceFreq, now, 0.03);
    this.micPresence.gain.setTargetAtTime(mic.presenceGain, now, 0.03);
    this.micPresence.Q.setTargetAtTime(mic.presenceQ, now, 0.03);
    this.micLPF.frequency.setTargetAtTime(mic.lowpassFreq, now, 0.03);

    const bleedNarrow = 1 - (next.cabinBleed / 100) * 0.18;
    const width = Math.max(0.32, Math.min(1, mic.stereoWidth * bleedNarrow));
    const keep = 0.5 * (1 + width);
    const blend = 0.5 * (1 - width);
    this.msLtoL.gain.setTargetAtTime(keep, now, 0.03);
    this.msLtoR.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoL.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoR.gain.setTargetAtTime(keep, now, 0.03);

    // Organic cabin air AGC + unity-matched perceived loudness
    const compNorm = next.micCompression / 100;
    this.micComp.threshold.setTargetAtTime(-10 - compNorm * 16, now, 0.03);
    this.micComp.ratio.setTargetAtTime(1.3 + compNorm * 4.4, now, 0.03);
    this.micComp.attack.setTargetAtTime(0.018 + (1 - compNorm) * 0.024, now, 0.03);
    this.micComp.release.setTargetAtTime(0.16 + compNorm * 0.18, now, 0.03);
    this.micMakeup.gain.setTargetAtTime(1.62 + compNorm * 0.34, now, 0.03);

    this.masterGain.gain.setTargetAtTime(this.bypassed ? 1 : next.outputGain, now, 0.03);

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
  const tailSeconds = 0.25;
  const totalFrames = sourceBuffer.length + Math.floor(sampleRate * tailSeconds);
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;

  const mic = MIC_PROFILES[params.micCharacter] ?? MIC_PROFILES.phone;
  const sizeNorm = Math.max(0, Math.min(1, params.cabinSize / 100));

  const wetTrim = offline.createGain();
  wetTrim.gain.value = 0.58;

  const subHPF = offline.createBiquadFilter();
  subHPF.type = 'highpass';
  subHPF.frequency.value = 26 + (1 - sizeNorm) * 16;
  subHPF.Q.value = 0.71;

  const effectiveBass = Math.min(10.0, params.bassBoost * 0.76);
  const bassShelf = offline.createBiquadFilter();
  bassShelf.type = 'lowshelf';
  bassShelf.frequency.value = params.bassFreq * 1.65;
  bassShelf.gain.value = effectiveBass * 0.48;

  const bassPeak = offline.createBiquadFilter();
  bassPeak.type = 'peaking';
  bassPeak.frequency.value = params.bassFreq;
  bassPeak.Q.value = 1.05;
  bassPeak.gain.value = effectiveBass * 0.52;

  const wooferLPF = offline.createBiquadFilter();
  wooferLPF.type = 'lowpass';
  wooferLPF.frequency.value = 2550;
  wooferLPF.Q.value = 0.62;

  const boxNorm = params.cabinBoxiness / 100;
  const doorWarmth = offline.createBiquadFilter();
  doorWarmth.type = 'peaking';
  doorWarmth.frequency.value = 185;
  doorWarmth.Q.value = 1.15;
  doorWarmth.gain.value = boxNorm * 2.8;

  const seatAbsorption = offline.createBiquadFilter();
  seatAbsorption.type = 'peaking';
  seatAbsorption.frequency.value = 390;
  seatAbsorption.Q.value = 0.85;
  seatAbsorption.gain.value = -1.1 - boxNorm * 2.2;

  const driveNorm = params.speakerDrive / 100;
  const speakerShaper = offline.createWaveShaper();
  speakerShaper.oversample = '4x';
  speakerShaper.curve = makeSpeakerCurve(driveNorm);

  const rattleFilter = offline.createBiquadFilter();
  rattleFilter.type = 'bandpass';
  rattleFilter.frequency.value = 108;
  rattleFilter.Q.value = 1.6;
  const rattleShaper = offline.createWaveShaper();
  rattleShaper.curve = makeRattleCurve(driveNorm);
  const rattleGain = offline.createGain();
  rattleGain.gain.value = driveNorm * driveNorm * 0.045;

  const tweeterHPF = offline.createBiquadFilter();
  tweeterHPF.type = 'highpass';
  tweeterHPF.frequency.value = 2650;
  tweeterHPF.Q.value = 0.62;
  const tweeterDelay = offline.createDelay(0.02);
  tweeterDelay.delayTime.value = 0.00095 + sizeNorm * 0.0007;
  const dashPresence = offline.createBiquadFilter();
  dashPresence.type = 'peaking';
  dashPresence.frequency.value = 3400;
  dashPresence.Q.value = 0.9;
  dashPresence.gain.value = boxNorm * 1.4 - 0.6;
  const tweeterGain = offline.createGain();
  tweeterGain.gain.value = 0.84;

  const speakerSum = offline.createGain();
  const speakerLPF = offline.createBiquadFilter();
  speakerLPF.type = 'lowpass';
  speakerLPF.frequency.value = Math.max(5800, params.speakerCutoff);
  speakerLPF.Q.value = 0.68;

  const splitter = offline.createChannelSplitter(2);
  const merger = offline.createChannelMerger(2);
  const cross = (params.cabinBleed / 100) * 0.36;
  const direct = 1 - cross * 0.35;
  const crossMs = (0.38 + sizeNorm * 0.24) / 1000;
  const gDL = offline.createGain(); gDL.gain.value = direct;
  const gDR = offline.createGain(); gDR.gain.value = direct;
  const gCLR = offline.createGain(); gCLR.gain.value = cross;
  const gCRL = offline.createGain(); gCRL.gain.value = cross;
  const dLR = offline.createDelay(0.01); dLR.delayTime.value = crossMs;
  const dRL = offline.createDelay(0.01); dRL.delayTime.value = crossMs;
  const sLR = offline.createBiquadFilter(); sLR.type = 'lowpass'; sLR.frequency.value = 3100; sLR.Q.value = 0.65;
  const sRL = offline.createBiquadFilter(); sRL.type = 'lowpass'; sRL.frequency.value = 3100; sRL.Q.value = 0.65;

  const convolver = offline.createConvolver();
  convolver.normalize = false;
  convolver.buffer = createCarImpulseResponse(offline, params.cabinSize);
  const irToneFilter = offline.createBiquadFilter();
  irToneFilter.type = 'lowpass';
  irToneFilter.frequency.value = 5200 + sizeNorm * 2800;
  irToneFilter.Q.value = 0.65;
  const irDirect = offline.createGain(); irDirect.gain.value = 0.80 - sizeNorm * 0.14;
  const irSend = offline.createGain(); irSend.gain.value = 0.42 + sizeNorm * 0.34;
  const irReturn = offline.createGain(); irReturn.gain.value = 0.95;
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
  const bleedNarrow = 1 - (params.cabinBleed / 100) * 0.18;
  const width = Math.max(0.32, Math.min(1, mic.stereoWidth * bleedNarrow));
  const keep = 0.5 * (1 + width);
  const blend = 0.5 * (1 - width);
  const msLL = offline.createGain(); msLL.gain.value = keep;
  const msLR = offline.createGain(); msLR.gain.value = blend;
  const msRL = offline.createGain(); msRL.gain.value = blend;
  const msRR = offline.createGain(); msRR.gain.value = keep;

  const compNorm = params.micCompression / 100;
  const micComp = offline.createDynamicsCompressor();
  micComp.threshold.value = -10 - compNorm * 16;
  micComp.knee.value = 18;
  micComp.ratio.value = 1.3 + compNorm * 4.4;
  micComp.attack.value = 0.018 + (1 - compNorm) * 0.024;
  micComp.release.value = 0.16 + compNorm * 0.18;

  const micMakeup = offline.createGain();
  micMakeup.gain.value = 1.62 + compNorm * 0.34;

  const dryGain = offline.createGain();
  const wetGain = offline.createGain();
  const wet = params.mix / 100;
  dryGain.gain.value = Math.cos(wet * Math.PI * 0.5);
  wetGain.gain.value = Math.sin(wet * Math.PI * 0.5);

  const master = offline.createGain();
  master.gain.value = params.outputGain;

  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = -1.2;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.14;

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

    const glassCut =
      params.vehicleType === 'luxury-sedan' ? 2100 :
      params.vehicleType === 'suv' ? 2950 :
      params.vehicleType === 'vintage' ? 3500 :
      params.vehicleType === 'coupe' ? 2550 : 2700;

    if (params.ambienceType !== 'none' && params.ambienceLevel > 0) {
      const ambBuf = createAmbienceBuffer(offline, params.ambienceType);
      if (ambBuf) {
        const ambSrc = offline.createBufferSource();
        ambSrc.buffer = ambBuf;
        ambSrc.loop = true;
        const ambGain = offline.createGain();
        ambGain.gain.value = ambienceGainFor(params.ambienceType, params.ambienceLevel);
        const glass = offline.createBiquadFilter();
        glass.type = 'lowpass';
        glass.frequency.value = glassCut;
        glass.Q.value = 0.65;
        const ambD = offline.createGain(); ambD.gain.value = 0.84;
        const slap = offline.createDelay(0.05); slap.delayTime.value = 0.006 + sizeNorm * 0.0055;
        const slapF = offline.createBiquadFilter(); slapF.type = 'lowpass'; slapF.frequency.value = 1900;
        const slapG = offline.createGain(); slapG.gain.value = 0.22;

        ambSrc.connect(ambGain);
        ambGain.connect(glass);
        glass.connect(ambD); ambD.connect(vibeGate);
        glass.connect(slap); slap.connect(slapF); slapF.connect(slapG); slapG.connect(vibeGate);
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
      const tFilter = offline.createBiquadFilter();
      tFilter.type = 'lowpass';
      tFilter.frequency.value = 620;
      tFilter.Q.value = 0.62;
      tSrc.connect(tGain);
      tGain.connect(tFilter);
      tFilter.connect(vibeGate);
      tSrc.start(0);
    }
  }

  src.connect(dryGain); dryGain.connect(master);
  src.connect(wetTrim);
  wetTrim.connect(subHPF);
  subHPF.connect(bassShelf);
  bassShelf.connect(bassPeak);

  bassPeak.connect(wooferLPF);
  wooferLPF.connect(doorWarmth);
  doorWarmth.connect(seatAbsorption);
  seatAbsorption.connect(speakerShaper);
  speakerShaper.connect(speakerSum);
  bassPeak.connect(rattleFilter);
  rattleFilter.connect(rattleShaper);
  rattleShaper.connect(rattleGain);
  rattleGain.connect(speakerSum);

  bassPeak.connect(tweeterHPF);
  tweeterHPF.connect(tweeterDelay);
  tweeterDelay.connect(dashPresence);
  dashPresence.connect(tweeterGain);
  tweeterGain.connect(speakerSum);

  speakerSum.connect(speakerLPF);
  speakerLPF.connect(splitter);
  splitter.connect(gDL, 0); splitter.connect(dLR, 0); dLR.connect(sLR); sLR.connect(gCLR);
  splitter.connect(dRL, 1); dRL.connect(sRL); sRL.connect(gCRL); splitter.connect(gDR, 1);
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
