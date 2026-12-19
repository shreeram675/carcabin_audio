import { MIC_PROFILES, SEAT_POSITIONS } from './presets';
import type { AmbienceType, CarAudioParams } from './types';

function makeSpeakerCurve(driveNormalized: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = 1 + driveNormalized * 8.5;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Slight asymmetry mimics real voice-coil / paper-cone suspension excursion
    const asym = x >= 0 ? x : x * (1 - driveNormalized * 0.14);
    curve[i] = Math.tanh(asym * k) / Math.tanh(k);
  }
  return curve;
}

function makeRattleCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = 2 + amount * 18;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    const clipped = Math.tanh(x * k);
    curve[i] = clipped + 0.18 * amount * Math.sin(x * Math.PI * 3);
  }
  return curve;
}

/**
 * Generates a realistic small-enclosure car cabin impulse response.
 * Real cars feature very dense early reflections (2–26 ms off windshield,
 * side windows, dashboard, and roof) followed by a fast, plush damped tail
 * from seats, carpet, and headliner.
 */
export function createCarImpulseResponse(
  ctx: BaseAudioContext,
  cabinSize: number,
  seatReverbScale: number
): AudioBuffer {
  const sizeNorm = Math.max(0, Math.min(1, cabinSize / 100));
  const duration = Math.min(0.42, (0.095 + sizeNorm * 0.21) * seatReverbScale);
  const sampleRate = ctx.sampleRate;
  const length = Math.max(256, Math.floor(sampleRate * duration));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  // Deterministic pseudo-random generator so IR never shifts unpredictably
  let seed = 133791;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Authentic car interior boundary reflections (in milliseconds)
  const earlyReflections: Array<[number, number, number]> = [
    [2.6, 0.72, 0.56],   // nearest door glass
    [4.1, 0.55, 0.68],   // windshield slap
    [6.4, 0.48, 0.44],   // roof liner
    [8.9, 0.38, 0.52],   // dashboard bounce
    [11.7, 0.36, 0.31],  // opposite window
    [15.3, 0.28, 0.34],  // rear glass / B-pillar
    [19.8, 0.22, 0.25],  // rear deck / trunk cavity
    [25.6, 0.17, 0.19],  // secondary glass flutter
    [33.2, 0.13, 0.14],
    [42.0, 0.09, 0.10],
  ];

  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);
  const spread = 0.75 + sizeNorm * 0.65;

  for (const [ms, ampL, ampR] of earlyReflections) {
    const idxL = Math.min(length - 2, Math.floor((ms * spread * sampleRate) / 1000));
    const idxR = Math.min(length - 2, Math.floor(((ms + 0.55) * spread * sampleRate) / 1000));
    const polarity = rand() > 0.5 ? 1 : -1;
    left[idxL] += ampL * 0.68;
    left[idxL + 1] -= ampL * 0.24; // slight phase coloration like glass reflection
    right[idxR] += ampR * 0.68 * polarity;
    right[idxR + 1] -= ampR * 0.22 * polarity;
  }

  // Diffuse plush interior tail (rapid exponential decay + gentle HF absorption)
  let lpL = 0;
  let lpR = 0;
  const damp = 0.28 + (1 - sizeNorm) * 0.22;
  for (let i = 0; i < length; i++) {
    const t = i / length;
    const env = Math.pow(1 - t, 2.75) * Math.exp(-t * 3.4);
    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;
    lpL = lpL + damp * (nL - lpL);
    lpR = lpR + damp * (nR - lpR);
    left[i] += lpL * env * 0.24;
    right[i] += lpR * env * 0.24;
  }

  // Normalize energy conservatively
  let peak = 0;
  for (let i = 0; i < length; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const norm = peak > 0 ? 0.85 / peak : 1;
  for (let i = 0; i < length; i++) {
    left[i] *= norm;
    right[i] *= norm;
  }

  return impulse;
}

/**
 * Generates a seamless 4-second procedural stereo ambience loop.
 * No external audio files required.
 */
export function createAmbienceBuffer(ctx: BaseAudioContext, type: AmbienceType): AudioBuffer | null {
  if (type === 'none') return null;

  const sampleRate = ctx.sampleRate;
  const duration = 4;
  const length = sampleRate * duration;
  const buffer = ctx.createBuffer(2, length, sampleRate);

  let seed = type === 'rain' ? 9921 : type === 'highway' ? 4417 : 7213;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let lp = 0;
    let bp = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const white = rand() * 2 - 1;
      // Paul Kellet pink noise approximation
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;

      if (type === 'parked') {
        // Low muffled AC vent hush + subtle 48 Hz engine idle vibration
        const idle =
          Math.sin(2 * Math.PI * 48 * t) * 0.08 +
          Math.sin(2 * Math.PI * 96 * t) * 0.025 +
          Math.sin(2 * Math.PI * 1.6 * t) * 0.008;
        lp = lp + 0.04 * (pink - lp);
        data[i] = lp * 0.95 + idle * (0.9 + 0.1 * Math.sin(2 * Math.PI * 0.5 * t));
      } else if (type === 'highway') {
        // Tire-on-asphalt rumble + subtle A-pillar wind
        const mod = 0.82 + 0.18 * Math.sin(2 * Math.PI * 0.25 * t + ch * 0.9);
        lp = lp + 0.08 * (pink - lp);
        bp = bp + 0.012 * (lp - bp);
        const wind = pink * 0.22 * (0.85 + 0.15 * Math.sin(2 * Math.PI * 0.75 * t + ch));
        const rumble = (lp - bp) * 2.1 * mod;
        data[i] = rumble + wind;
      } else if (type === 'rain') {
        // Soft muffled roof rain wash
        lp = lp + 0.16 * (pink - lp);
        data[i] = lp * 0.92;
      }
    }

    if (type === 'rain') {
      // Scatter realistic roof/windshield droplet ticks across the 4s loop
      const dropCount = 95;
      for (let d = 0; d < dropCount; d++) {
        const start = Math.floor(rand() * (length - 800));
        const dropAmp = 0.03 + rand() * 0.085;
        const dropFreq = 900 + rand() * 1900;
        const dropLen = Math.floor(140 + rand() * 380);
        for (let j = 0; j < dropLen; j++) {
          const idx = start + j;
          if (idx >= length) break;
          const env = Math.exp(-j / (dropLen * 0.26));
          data[idx] += Math.sin((2 * Math.PI * dropFreq * j) / sampleRate) * env * dropAmp;
        }
      }
    }

    // Crossfade start & end slightly for seamless looping
    const fadeLen = Math.floor(sampleRate * 0.08);
    for (let i = 0; i < fadeLen; i++) {
      const ratio = i / fadeLen;
      const tailIdx = length - fadeLen + i;
      data[i] = data[i] * ratio + data[tailIdx] * (1 - ratio);
    }
  }

  return buffer;
}

export class CarAudioEngine {
  public readonly ctx: AudioContext;
  public readonly input: GainNode;
  public readonly output: GainNode;
  public readonly dryAnalyser: AnalyserNode;
  public readonly wetAnalyser: AnalyserNode;

  private dryGain: GainNode;
  private wetMixGain: GainNode;

  // Stage 1: Speaker & Cabin EQ
  private subHPF: BiquadFilterNode;
  private bassShelf: BiquadFilterNode;
  private bassPeak: BiquadFilterNode;
  private doorMud: BiquadFilterNode;
  private seatScoop: BiquadFilterNode;
  private dashBox: BiquadFilterNode;
  private speakerShaper: WaveShaperNode;
  private rattleFilter: BiquadFilterNode;
  private rattleShaper: WaveShaperNode;
  private rattleGain: GainNode;
  private speakerSum: GainNode;
  private speakerLPF: BiquadFilterNode;

  // Stage 2: Seat Perspective & Stereo Crossfeed
  private splitter: ChannelSplitterNode;
  private merger: ChannelMergerNode;
  private delayL: DelayNode;
  private delayR: DelayNode;
  private gainLL: GainNode;
  private gainLR: GainNode;
  private gainRL: GainNode;
  private gainRR: GainNode;

  // Stage 3: Cabin Impulse Response
  private convolver: ConvolverNode;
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

  // Stage 5: Ambience Bed
  private ambienceGain: GainNode;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceCache = new Map<AmbienceType, AudioBuffer | null>();
  private currentAmbienceType: AmbienceType = 'none';
  private ambienceActive = false;

  // Master safety limiter
  private limiter: DynamicsCompressorNode;
  private masterGain: GainNode;

  private lastCabinSize = -1;
  private lastSeat = '';
  private lastDrive = -1;
  private bypassed = false;
  private params: CarAudioParams;

  constructor(ctx: AudioContext, initialParams: CarAudioParams) {
    this.ctx = ctx;
    this.params = { ...initialParams };

    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.dryAnalyser = ctx.createAnalyser();
    this.dryAnalyser.fftSize = 256;
    this.dryAnalyser.smoothingTimeConstant = 0.82;

    this.wetAnalyser = ctx.createAnalyser();
    this.wetAnalyser.fftSize = 256;
    this.wetAnalyser.smoothingTimeConstant = 0.82;

    this.dryGain = ctx.createGain();
    this.wetMixGain = ctx.createGain();

    // Stage 1: Speaker & Cabin EQ
    this.subHPF = ctx.createBiquadFilter();
    this.subHPF.type = 'highpass';
    this.subHPF.Q.value = 0.85;

    this.bassShelf = ctx.createBiquadFilter();
    this.bassShelf.type = 'lowshelf';

    this.bassPeak = ctx.createBiquadFilter();
    this.bassPeak.type = 'peaking';
    this.bassPeak.Q.value = 1.65;

    this.doorMud = ctx.createBiquadFilter();
    this.doorMud.type = 'peaking';
    this.doorMud.frequency.value = 235;
    this.doorMud.Q.value = 1.5;

    this.seatScoop = ctx.createBiquadFilter();
    this.seatScoop.type = 'peaking';
    this.seatScoop.frequency.value = 510;
    this.seatScoop.Q.value = 1.1;

    this.dashBox = ctx.createBiquadFilter();
    this.dashBox.type = 'peaking';
    this.dashBox.frequency.value = 1360;
    this.dashBox.Q.value = 1.35;

    this.speakerShaper = ctx.createWaveShaper();
    this.speakerShaper.oversample = '2x';

    // Door trim sympathetic rattle path (low-band driven harmonics)
    this.rattleFilter = ctx.createBiquadFilter();
    this.rattleFilter.type = 'bandpass';
    this.rattleFilter.frequency.value = 135;
    this.rattleFilter.Q.value = 1.8;

    this.rattleShaper = ctx.createWaveShaper();
    this.rattleShaper.oversample = '2x';

    this.rattleGain = ctx.createGain();
    this.speakerSum = ctx.createGain();

    this.speakerLPF = ctx.createBiquadFilter();
    this.speakerLPF.type = 'lowpass';
    this.speakerLPF.Q.value = 0.72;

    // Stage 2: Seat asymmetry & glass crossfeed
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);
    this.delayL = ctx.createDelay(0.05);
    this.delayR = ctx.createDelay(0.05);
    this.gainLL = ctx.createGain();
    this.gainLR = ctx.createGain();
    this.gainRL = ctx.createGain();
    this.gainRR = ctx.createGain();

    // Stage 3: Cabin IR Convolution
    this.convolver = ctx.createConvolver();
    this.irDirect = ctx.createGain();
    this.irSend = ctx.createGain();
    this.irReturn = ctx.createGain();
    this.cabinBus = ctx.createGain();

    // Stage 4: Mic Capsule & Stereo Narrowing
    this.micHPF = ctx.createBiquadFilter();
    this.micHPF.type = 'highpass';
    this.micHPF.Q.value = 0.75;

    this.micBox = ctx.createBiquadFilter();
    this.micBox.type = 'peaking';
    this.micBox.Q.value = 1.3;

    this.micPresence = ctx.createBiquadFilter();
    this.micPresence.type = 'peaking';

    this.micLPF = ctx.createBiquadFilter();
    this.micLPF.type = 'lowpass';
    this.micLPF.Q.value = 0.7;

    this.widthSplitter = ctx.createChannelSplitter(2);
    this.widthMerger = ctx.createChannelMerger(2);
    this.msLtoL = ctx.createGain();
    this.msLtoR = ctx.createGain();
    this.msRtoL = ctx.createGain();
    this.msRtoR = ctx.createGain();

    this.micComp = ctx.createDynamicsCompressor();
    this.micComp.knee.value = 12;
    this.micMakeup = ctx.createGain();

    // Stage 5: Ambience
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0;

    // Master Safety Limiter
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 4;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.004;
    this.limiter.release.value = 0.12;

    this.masterGain = ctx.createGain();

    // --- Wire Graph ---
    this.input.connect(this.dryAnalyser);
    this.input.connect(this.dryGain);

    // Dry -> output
    this.dryGain.connect(this.masterGain);

    // Wet speaker chain
    this.input.connect(this.subHPF);
    this.subHPF.connect(this.bassShelf);
    this.bassShelf.connect(this.bassPeak);
    this.bassPeak.connect(this.doorMud);
    this.doorMud.connect(this.seatScoop);
    this.seatScoop.connect(this.dashBox);

    this.dashBox.connect(this.speakerShaper);
    this.speakerShaper.connect(this.speakerSum);

    // Parallel door trim rattle
    this.bassPeak.connect(this.rattleFilter);
    this.rattleFilter.connect(this.rattleShaper);
    this.rattleShaper.connect(this.rattleGain);
    this.rattleGain.connect(this.speakerSum);

    this.speakerSum.connect(this.speakerLPF);

    // Seat delay + crossfeed matrix
    this.speakerLPF.connect(this.splitter);
    this.splitter.connect(this.delayL, 0);
    this.splitter.connect(this.delayR, 1);

    this.delayL.connect(this.gainLL);
    this.delayL.connect(this.gainLR);
    this.delayR.connect(this.gainRL);
    this.delayR.connect(this.gainRR);

    this.gainLL.connect(this.merger, 0, 0);
    this.gainRL.connect(this.merger, 0, 0);
    this.gainLR.connect(this.merger, 0, 1);
    this.gainRR.connect(this.merger, 0, 1);

    // Cabin convolution
    this.merger.connect(this.irDirect);
    this.irDirect.connect(this.cabinBus);

    this.merger.connect(this.irSend);
    this.irSend.connect(this.convolver);
    this.convolver.connect(this.irReturn);
    this.irReturn.connect(this.cabinBus);

    // Ambience joins the cabin before the microphone captures everything!
    this.ambienceGain.connect(this.cabinBus);

    // Microphone capsule & stereo width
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

    // Mic AGC pumping
    this.widthMerger.connect(this.micComp);
    this.micComp.connect(this.micMakeup);
    this.micMakeup.connect(this.wetMixGain);

    this.wetMixGain.connect(this.masterGain);
    this.masterGain.connect(this.limiter);
    this.limiter.connect(this.wetAnalyser);
    this.limiter.connect(this.output);

    this.applyParams(initialParams);
  }

  public setBypassed(bypass: boolean) {
    this.bypassed = bypass;
    this.updateMixGains();
  }

  public setAmbienceActive(active: boolean) {
    this.ambienceActive = active;
    this.syncAmbience();
  }

  public applyParams(next: CarAudioParams) {
    this.params = { ...next };
    const now = this.ctx.currentTime;
    const seat = SEAT_POSITIONS[next.seatPosition];
    const mic = MIC_PROFILES[next.micCharacter];

    // Stage 1: Speaker & Cabin Physics
    const subFreq = 36 + (1 - next.cabinSize / 100) * 24;
    this.subHPF.frequency.setTargetAtTime(subFreq, now, 0.03);

    const effectiveBass = Math.min(15, next.bassBoost + seat.bassBonus);
    this.bassShelf.frequency.setTargetAtTime(next.bassFreq * 1.25, now, 0.03);
    this.bassShelf.gain.setTargetAtTime(effectiveBass * 0.58, now, 0.03);

    this.bassPeak.frequency.setTargetAtTime(next.bassFreq, now, 0.03);
    this.bassPeak.gain.setTargetAtTime(effectiveBass * 0.65, now, 0.03);

    const boxNorm = next.cabinBoxiness / 100;
    this.doorMud.gain.setTargetAtTime(boxNorm * 5.2, now, 0.03);
    this.seatScoop.gain.setTargetAtTime(-1.5 - boxNorm * 2.8, now, 0.03);
    this.dashBox.gain.setTargetAtTime(boxNorm * 4.2, now, 0.03);

    const driveNorm = next.speakerDrive / 100;
    if (Math.abs(driveNorm - this.lastDrive) > 0.005) {
      this.speakerShaper.curve = makeSpeakerCurve(driveNorm);
      this.rattleShaper.curve = makeRattleCurve(driveNorm);
      this.lastDrive = driveNorm;
    }
    this.rattleGain.gain.setTargetAtTime(driveNorm * driveNorm * 0.14, now, 0.03);

    const lpfFreq = Math.max(3600, next.speakerCutoff + seat.hfTrim);
    this.speakerLPF.frequency.setTargetAtTime(lpfFreq, now, 0.03);

    // Stage 2: Seat Asymmetry & Glass Crossfeed
    this.delayL.delayTime.setTargetAtTime(seat.leftDelayMs / 1000, now, 0.03);
    this.delayR.delayTime.setTargetAtTime(seat.rightDelayMs / 1000, now, 0.03);

    const cross = (next.cabinBleed / 100) * 0.42;
    const directStereo = 1 - cross * 0.52;
    this.gainLL.gain.setTargetAtTime(directStereo * seat.leftGain, now, 0.03);
    this.gainRR.gain.setTargetAtTime(directStereo * seat.rightGain, now, 0.03);
    this.gainLR.gain.setTargetAtTime(cross * seat.leftGain, now, 0.03);
    this.gainRL.gain.setTargetAtTime(cross * seat.rightGain, now, 0.03);

    // Stage 3: Cabin IR Convolution
    if (Math.abs(next.cabinSize - this.lastCabinSize) > 2 || next.seatPosition !== this.lastSeat) {
      this.convolver.buffer = createCarImpulseResponse(this.ctx, next.cabinSize, seat.reverbScale);
      this.lastCabinSize = next.cabinSize;
      this.lastSeat = next.seatPosition;
    }
    const wetReverb = 0.24 + (next.cabinSize / 100) * 0.34;
    this.irDirect.gain.setTargetAtTime(0.84 - (next.cabinSize / 100) * 0.16, now, 0.03);
    this.irSend.gain.setTargetAtTime(wetReverb, now, 0.03);
    this.irReturn.gain.setTargetAtTime(0.88, now, 0.03);

    // Stage 4: Mic Capsule & Stereo Narrowing
    this.micHPF.frequency.setTargetAtTime(mic.highpassFreq, now, 0.03);
    this.micBox.frequency.setTargetAtTime(mic.boxFreq, now, 0.03);
    this.micBox.gain.setTargetAtTime(mic.boxGain, now, 0.03);
    this.micPresence.frequency.setTargetAtTime(mic.presenceFreq, now, 0.03);
    this.micPresence.gain.setTargetAtTime(mic.presenceGain, now, 0.03);
    this.micPresence.Q.setTargetAtTime(mic.presenceQ, now, 0.03);
    this.micLPF.frequency.setTargetAtTime(mic.lowpassFreq, now, 0.03);

    const bleedNarrow = 1 - (next.cabinBleed / 100) * 0.45;
    const width = Math.max(0.08, Math.min(1, mic.stereoWidth * bleedNarrow));
    const keep = 0.5 * (1 + width);
    const blend = 0.5 * (1 - width);
    this.msLtoL.gain.setTargetAtTime(keep, now, 0.03);
    this.msLtoR.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoL.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoR.gain.setTargetAtTime(keep, now, 0.03);

    // AGC pumping compressor
    const compNorm = next.micCompression / 100;
    this.micComp.threshold.setTargetAtTime(-4 - compNorm * 24, now, 0.03);
    this.micComp.ratio.setTargetAtTime(1.4 + compNorm * 9.5, now, 0.03);
    this.micComp.attack.setTargetAtTime(0.008 + (1 - compNorm) * 0.025, now, 0.03);
    this.micComp.release.setTargetAtTime(0.11 + compNorm * 0.24, now, 0.03);
    this.micMakeup.gain.setTargetAtTime(1.0 + compNorm * 0.72, now, 0.03);

    this.masterGain.gain.setTargetAtTime(next.outputGain, now, 0.03);

    this.updateMixGains();
    this.syncAmbience();
  }

  private updateMixGains() {
    const now = this.ctx.currentTime;
    const wet = this.bypassed ? 0 : this.params.mix / 100;
    const dry = 1 - wet;
    // Equal-power crossfade keeps perceived loudness consistent when toggling A/B
    this.dryGain.gain.setTargetAtTime(Math.cos(wet * Math.PI * 0.5), now, 0.025);
    this.wetMixGain.gain.setTargetAtTime(dry === 1 ? 0 : Math.sin(wet * Math.PI * 0.5), now, 0.025);
  }

  private syncAmbience() {
    const now = this.ctx.currentTime;
    const shouldPlay = this.ambienceActive && !this.bypassed && this.params.ambienceType !== 'none' && this.params.ambienceLevel > 0;

    if (!shouldPlay) {
      this.ambienceGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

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

    const targetGain = (this.params.ambienceLevel / 100) * (this.params.ambienceType === 'rain' ? 0.34 : 0.28);
    this.ambienceGain.gain.setTargetAtTime(targetGain, now, 0.12);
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

  public dispose() {
    this.stopAmbienceSource();
    this.input.disconnect();
    this.output.disconnect();
  }
}

/**
 * Offline render an AudioBuffer through the exact same car speaker + cabin mic
 * DSP chain and encode to 16-bit PCM WAV Blob for instant download.
 */
export async function renderCarWav(sourceBuffer: AudioBuffer, params: CarAudioParams): Promise<Blob> {
  const sampleRate = sourceBuffer.sampleRate;
  const tailSeconds = 0.35;
  const totalFrames = sourceBuffer.length + Math.floor(sampleRate * tailSeconds);
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;

  const seat = SEAT_POSITIONS[params.seatPosition];
  const mic = MIC_PROFILES[params.micCharacter];

  const subHPF = offline.createBiquadFilter();
  subHPF.type = 'highpass';
  subHPF.frequency.value = 36 + (1 - params.cabinSize / 100) * 24;
  subHPF.Q.value = 0.85;

  const bassShelf = offline.createBiquadFilter();
  bassShelf.type = 'lowshelf';
  const effectiveBass = Math.min(15, params.bassBoost + seat.bassBonus);
  bassShelf.frequency.value = params.bassFreq * 1.25;
  bassShelf.gain.value = effectiveBass * 0.58;

  const bassPeak = offline.createBiquadFilter();
  bassPeak.type = 'peaking';
  bassPeak.frequency.value = params.bassFreq;
  bassPeak.Q.value = 1.65;
  bassPeak.gain.value = effectiveBass * 0.65;

  const boxNorm = params.cabinBoxiness / 100;
  const doorMud = offline.createBiquadFilter();
  doorMud.type = 'peaking';
  doorMud.frequency.value = 235;
  doorMud.Q.value = 1.5;
  doorMud.gain.value = boxNorm * 5.2;

  const seatScoop = offline.createBiquadFilter();
  seatScoop.type = 'peaking';
  seatScoop.frequency.value = 510;
  seatScoop.Q.value = 1.1;
  seatScoop.gain.value = -1.5 - boxNorm * 2.8;

  const dashBox = offline.createBiquadFilter();
  dashBox.type = 'peaking';
  dashBox.frequency.value = 1360;
  dashBox.Q.value = 1.35;
  dashBox.gain.value = boxNorm * 4.2;

  const driveNorm = params.speakerDrive / 100;
  const speakerShaper = offline.createWaveShaper();
  speakerShaper.oversample = '2x';
  speakerShaper.curve = makeSpeakerCurve(driveNorm);

  const rattleFilter = offline.createBiquadFilter();
  rattleFilter.type = 'bandpass';
  rattleFilter.frequency.value = 135;
  rattleFilter.Q.value = 1.8;

  const rattleShaper = offline.createWaveShaper();
  rattleShaper.curve = makeRattleCurve(driveNorm);
  const rattleGain = offline.createGain();
  rattleGain.gain.value = driveNorm * driveNorm * 0.14;

  const speakerSum = offline.createGain();
  const speakerLPF = offline.createBiquadFilter();
  speakerLPF.type = 'lowpass';
  speakerLPF.frequency.value = Math.max(3600, params.speakerCutoff + seat.hfTrim);

  const splitter = offline.createChannelSplitter(2);
  const merger = offline.createChannelMerger(2);
  const delayL = offline.createDelay(0.05);
  const delayR = offline.createDelay(0.05);
  delayL.delayTime.value = seat.leftDelayMs / 1000;
  delayR.delayTime.value = seat.rightDelayMs / 1000;

  const cross = (params.cabinBleed / 100) * 0.42;
  const directStereo = 1 - cross * 0.52;
  const gLL = offline.createGain(); gLL.gain.value = directStereo * seat.leftGain;
  const gRR = offline.createGain(); gRR.gain.value = directStereo * seat.rightGain;
  const gLR = offline.createGain(); gLR.gain.value = cross * seat.leftGain;
  const gRL = offline.createGain(); gRL.gain.value = cross * seat.rightGain;

  const convolver = offline.createConvolver();
  convolver.buffer = createCarImpulseResponse(offline, params.cabinSize, seat.reverbScale);
  const irDirect = offline.createGain();
  irDirect.gain.value = 0.84 - (params.cabinSize / 100) * 0.16;
  const irSend = offline.createGain();
  irSend.gain.value = 0.24 + (params.cabinSize / 100) * 0.34;
  const irReturn = offline.createGain();
  irReturn.gain.value = 0.88;
  const cabinBus = offline.createGain();

  // Ambience
  if (params.ambienceType !== 'none' && params.ambienceLevel > 0) {
    const ambBuf = createAmbienceBuffer(offline, params.ambienceType);
    if (ambBuf) {
      const ambSrc = offline.createBufferSource();
      ambSrc.buffer = ambBuf;
      ambSrc.loop = true;
      const ambGain = offline.createGain();
      ambGain.gain.value = (params.ambienceLevel / 100) * (params.ambienceType === 'rain' ? 0.34 : 0.28);
      ambSrc.connect(ambGain);
      ambGain.connect(cabinBus);
      ambSrc.start(0);
    }
  }

  const micHPF = offline.createBiquadFilter();
  micHPF.type = 'highpass';
  micHPF.frequency.value = mic.highpassFreq;

  const micBox = offline.createBiquadFilter();
  micBox.type = 'peaking';
  micBox.frequency.value = mic.boxFreq;
  micBox.Q.value = 1.3;
  micBox.gain.value = mic.boxGain;

  const micPresence = offline.createBiquadFilter();
  micPresence.type = 'peaking';
  micPresence.frequency.value = mic.presenceFreq;
  micPresence.Q.value = mic.presenceQ;
  micPresence.gain.value = mic.presenceGain;

  const micLPF = offline.createBiquadFilter();
  micLPF.type = 'lowpass';
  micLPF.frequency.value = mic.lowpassFreq;

  const widthSplitter = offline.createChannelSplitter(2);
  const widthMerger = offline.createChannelMerger(2);
  const bleedNarrow = 1 - (params.cabinBleed / 100) * 0.45;
  const width = Math.max(0.08, Math.min(1, mic.stereoWidth * bleedNarrow));
  const keep = 0.5 * (1 + width);
  const blend = 0.5 * (1 - width);
  const msLL = offline.createGain(); msLL.gain.value = keep;
  const msLR = offline.createGain(); msLR.gain.value = blend;
  const msRL = offline.createGain(); msRL.gain.value = blend;
  const msRR = offline.createGain(); msRR.gain.value = keep;

  const compNorm = params.micCompression / 100;
  const micComp = offline.createDynamicsCompressor();
  micComp.threshold.value = -4 - compNorm * 24;
  micComp.ratio.value = 1.4 + compNorm * 9.5;
  micComp.attack.value = 0.008 + (1 - compNorm) * 0.025;
  micComp.release.value = 0.11 + compNorm * 0.24;

  const micMakeup = offline.createGain();
  micMakeup.gain.value = 1.0 + compNorm * 0.72;

  const dryGain = offline.createGain();
  const wetGain = offline.createGain();
  const wet = params.mix / 100;
  dryGain.gain.value = Math.cos(wet * Math.PI * 0.5);
  wetGain.gain.value = Math.sin(wet * Math.PI * 0.5);

  const master = offline.createGain();
  master.gain.value = params.outputGain;

  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.ratio.value = 12;

  // Wire
  src.connect(dryGain);
  dryGain.connect(master);

  src.connect(subHPF);
  subHPF.connect(bassShelf);
  bassShelf.connect(bassPeak);
  bassPeak.connect(doorMud);
  doorMud.connect(seatScoop);
  seatScoop.connect(dashBox);
  dashBox.connect(speakerShaper);
  speakerShaper.connect(speakerSum);
  bassPeak.connect(rattleFilter);
  rattleFilter.connect(rattleShaper);
  rattleShaper.connect(rattleGain);
  rattleGain.connect(speakerSum);
  speakerSum.connect(speakerLPF);

  speakerLPF.connect(splitter);
  splitter.connect(delayL, 0);
  splitter.connect(delayR, 1);
  delayL.connect(gLL); delayL.connect(gLR);
  delayR.connect(gRL); delayR.connect(gRR);
  gLL.connect(merger, 0, 0); gRL.connect(merger, 0, 0);
  gLR.connect(merger, 0, 1); gRR.connect(merger, 0, 1);

  merger.connect(irDirect); irDirect.connect(cabinBus);
  merger.connect(irSend); irSend.connect(convolver); convolver.connect(irReturn); irReturn.connect(cabinBus);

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
