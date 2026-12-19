import { MIC_PROFILES, SEAT_POSITIONS } from './presets';
import type { AmbienceType, CarAudioParams } from './types';

/**
 * Clean, subtle speaker cone saturation curve.
 * Calibrated so low/mid drive stays virtually transparent with warm 2nd/3rd
 * harmonics instead of fuzz distortion.
 */
function makeSpeakerCurve(driveNormalized: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  // Much gentler gain slope: 1.0 (pure linear) up to ~2.8 (pushed factory woofer)
  const k = 1.0 + driveNormalized * 1.85;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Tiny voice-coil excursion asymmetry only noticeable on strong transients
    const asym = x >= 0 ? x : x * (1 - driveNormalized * 0.045);
    curve[i] = Math.tanh(asym * k) / norm;
  }
  return curve;
}

/**
 * Subtle sympathetic door-trim buzz shaper fed strictly by low-passed kick/sub energy.
 */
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
 * Generates a physically plausible, smooth car-cabin impulse response.
 *
 * Key difference from naive discrete-spike IRs:
 * Real windshield/door/roof reflections are slightly diffused pulses (0.4–1.8 ms
 * Gaussian packets), not single-sample clicks (which cause metallic ringing).
 * Combined with frequency-dependent damping (fabric seats & headliner absorb
 * highs rapidly while glass keeps crisp air early), this creates an unmistakable
 * small-enclosure car interior acoustic space.
 */
export function createCarImpulseResponse(
  ctx: BaseAudioContext,
  cabinSize: number,
  seatReverbScale: number
): AudioBuffer {
  const sizeNorm = Math.max(0, Math.min(1, cabinSize / 100));
  const duration = Math.min(0.38, (0.11 + sizeNorm * 0.17) * seatReverbScale);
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

  // Smooth Gaussian-windowed early reflection packets modeled on cabin geometry
  // [delayMs, ampL, ampR, spreadMs]
  const reflections: Array<[number, number, number, number]> = [
    [2.8, 0.56, 0.34, 0.45],   // Nearest door glass / A-pillar
    [4.4, 0.38, 0.54, 0.55],   // Windshield angled slap
    [6.7, 0.42, 0.36, 0.65],   // Roof liner overhead
    [9.2, 0.32, 0.40, 0.72],   // Dashboard & console bounce
    [12.4, 0.28, 0.24, 0.85],  // Opposite side glass
    [16.1, 0.22, 0.26, 0.95],  // B-pillar / headrest
    [21.4, 0.18, 0.17, 1.15],  // Rear windshield
    [27.8, 0.14, 0.15, 1.35],  // Rear parcel shelf / hatch
    [35.2, 0.11, 0.10, 1.50],  // Secondary diffuse bounce
    [44.0, 0.08, 0.08, 1.75],
  ];

  const scale = 0.78 + sizeNorm * 0.58;

  for (const [ms, ampL, ampR, spreadMs] of reflections) {
    const centerL = (ms * scale * sampleRate) / 1000;
    const centerR = ((ms * scale + 0.42 + rand() * 0.35) * sampleRate) / 1000;
    const sigma = Math.max(4, (spreadMs * sampleRate) / 1000);
    const radius = Math.ceil(sigma * 2.5);
    const signR = rand() > 0.45 ? 1 : -1;

    for (let offset = -radius; offset <= radius; offset++) {
      const g = Math.exp(-(offset * offset) / (2 * sigma * sigma));
      // Modulate very slightly with micro-noise so it reads as diffused glass/trim, not a buzz
      const microL = 0.65 + 0.35 * (rand() * 2 - 1);
      const microR = 0.65 + 0.35 * (rand() * 2 - 1);
      const iL = Math.floor(centerL + offset);
      const iR = Math.floor(centerR + offset);
      if (iL >= 0 && iL < length) left[iL] += ampL * g * microL * 0.18;
      if (iR >= 0 && iR < length) right[iR] += ampR * g * microR * 0.18 * signR;
    }
  }

  // Dense diffuse interior tail with progressive high-frequency upholstery absorption
  const preDelaySamples = Math.floor(sampleRate * 0.004);
  let lpL1 = 0, lpR1 = 0;
  let lpL2 = 0, lpR2 = 0;
  for (let i = preDelaySamples; i < length; i++) {
    const t = (i - preDelaySamples) / (length - preDelaySamples);
    // Fast initial drop followed by soft plush interior decay
    const env = Math.pow(1 - t, 2.2) * Math.exp(-t * 4.2);
    // Progressive damping: highs die faster than low-mids (seats + carpet + headliner)
    const coeff = Math.max(0.055, 0.36 * (1 - t * 0.78));
    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;
    lpL1 += coeff * (nL - lpL1);
    lpL2 += coeff * 0.75 * (lpL1 - lpL2);
    lpR1 += coeff * (nR - lpR1);
    lpR2 += coeff * 0.75 * (lpR1 - lpR2);
    left[i] += lpL2 * env * 0.28;
    right[i] += lpR2 * env * 0.28;
  }

  // Tiny fade-in on very first samples to avoid phase click + remove DC offset
  let meanL = 0, meanR = 0;
  for (let i = 0; i < length; i++) {
    meanL += left[i];
    meanR += right[i];
  }
  meanL /= length;
  meanR /= length;

  // Compute RMS-balanced normalization so changing cabinSize never shifts loudness drastically
  let energy = 0;
  for (let i = 0; i < length; i++) {
    left[i] -= meanL;
    right[i] -= meanR;
    energy += left[i] * left[i] + right[i] * right[i];
  }
  const rms = Math.sqrt(energy / (length * 2));
  const targetRms = 0.088;
  const gain = rms > 0 ? Math.min(2.6, targetRms / rms) : 1;

  for (let i = 0; i < length; i++) {
    left[i] *= gain;
    right[i] *= gain;
  }

  return impulse;
}

/**
 * Generates realistic, non-fatiguing seamless stereo ambience loops.
 * Zero harsh pure sine tones — uses multi-stage filtered brown/pink air noise.
 */
export function createAmbienceBuffer(ctx: BaseAudioContext, type: AmbienceType): AudioBuffer | null {
  if (type === 'none') return null;

  const sampleRate = ctx.sampleRate;
  const duration = 5;
  const length = sampleRate * duration;
  const buffer = ctx.createBuffer(2, length, sampleRate);

  let seed = type === 'rain' ? 19921 : type === 'highway' ? 44171 : 72133;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let lp1 = 0, lp2 = 0, bp = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const white = rand() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
      b6 = white * 0.115926;

      if (type === 'parked') {
        // Ultra-soft HVAC blower cushion + faint damped engine body rumble (no pure sine whine!)
        lp1 += 0.022 * (pink - lp1);
        lp2 += 0.08 * (pink - lp2);
        const breath = 0.92 + 0.08 * Math.sin(2 * Math.PI * 0.2 * t + ch * 1.1);
        data[i] = (lp1 * 1.35 + (lp2 - lp1) * 0.32) * breath;
      } else if (type === 'highway') {
        // Warm low tire rumble + subtle A-pillar wind hush
        const mod = 0.86 + 0.14 * Math.sin(2 * Math.PI * 0.2 * t + ch * 0.9);
        lp1 += 0.05 * (pink - lp1);
        bp += 0.008 * (lp1 - bp);
        const road = (lp1 - bp) * 1.85 * mod;
        lp2 += 0.24 * (pink - lp2);
        const wind = lp2 * 0.14 * (0.85 + 0.15 * Math.sin(2 * Math.PI * 0.6 * t + ch));
        data[i] = road + wind;
      } else if (type === 'rain') {
        // Plush muffled rain wash through roof liner & glass
        lp1 += 0.11 * (pink - lp1);
        data[i] = lp1 * 0.88;
      }
    }

    if (type === 'rain') {
      // Softly filtered droplet patters (no sharp harsh chirps)
      const dropCount = 130;
      for (let d = 0; d < dropCount; d++) {
        const start = Math.floor(rand() * (length - 1200));
        const amp = 0.015 + rand() * 0.045;
        const dropFreq = 580 + rand() * 1450;
        const dropLen = Math.floor(180 + rand() * 440);
        for (let j = 0; j < dropLen; j++) {
          const idx = start + j;
          if (idx >= length) break;
          const env = Math.sin((Math.PI * Math.min(j, 30)) / 60) * Math.exp(-j / (dropLen * 0.28));
          data[idx] += Math.sin((2 * Math.PI * dropFreq * j) / sampleRate) * env * amp;
        }
      }
    }

    // Equal-power seamless loop crossfade
    const fadeLen = Math.floor(sampleRate * 0.15);
    for (let i = 0; i < fadeLen; i++) {
      const a = i / fadeLen;
      const tailIdx = length - fadeLen + i;
      data[i] = data[i] * Math.sin(a * Math.PI * 0.5) + data[tailIdx] * Math.cos(a * Math.PI * 0.5);
    }
  }

  return buffer;
}

/**
 * Shared loudness-calibrated ambience scaling (much quieter & more authentic than v1).
 */
function ambienceGainFor(type: AmbienceType, level: number): number {
  const norm = Math.max(0, Math.min(1, level / 100));
  if (type === 'rain') return norm * norm * 0.18 + norm * 0.05;
  if (type === 'highway') return norm * norm * 0.14 + norm * 0.04;
  return norm * norm * 0.09 + norm * 0.025; // parked idle hum stays subtle
}

export class CarAudioEngine {
  public readonly ctx: AudioContext;
  public readonly input: GainNode;
  public readonly output: GainNode;
  public readonly dryAnalyser: AnalyserNode;
  public readonly wetAnalyser: AnalyserNode;

  private dryGain: GainNode;
  private wetMixGain: GainNode;

  // Stage 0: Headroom pad so speaker EQ & IR never cause harsh digital clipping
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

  // Stage 5: Ambience Bed
  private ambienceGain: GainNode;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceCache = new Map<AmbienceType, AudioBuffer | null>();
  private currentAmbienceType: AmbienceType = 'none';
  private ambienceActive = false;

  // Master transparent safety limiter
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
    this.dryAnalyser.fftSize = 512;
    this.dryAnalyser.smoothingTimeConstant = 0.84;

    this.wetAnalyser = ctx.createAnalyser();
    this.wetAnalyser.fftSize = 512;
    this.wetAnalyser.smoothingTimeConstant = 0.84;

    this.dryGain = ctx.createGain();
    this.wetMixGain = ctx.createGain();

    // Give wet DSP chain ~4.5 dB internal headroom so filters/saturation never grit up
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
    this.bassPeak.Q.value = 1.15; // broader, smoother sealed-cabin gain bump

    // Realistic door-panel mid-bass bump (gentler, lower Q)
    this.doorWarmth = ctx.createBiquadFilter();
    this.doorWarmth.type = 'peaking';
    this.doorWarmth.frequency.value = 215;
    this.doorWarmth.Q.value = 1.1;

    // Subtle off-axis woofer-to-tweeter crossover scoop around 2.1–2.8 kHz (keeps mids natural)
    this.crossoverDip = ctx.createBiquadFilter();
    this.crossoverDip.type = 'peaking';
    this.crossoverDip.frequency.value = 460;
    this.crossoverDip.Q.value = 0.9;

    // Slight glass/dash forward presence
    this.dashResonance = ctx.createBiquadFilter();
    this.dashResonance.type = 'peaking';
    this.dashResonance.frequency.value = 1480;
    this.dashResonance.Q.value = 1.05;

    this.speakerShaper = ctx.createWaveShaper();
    this.speakerShaper.oversample = '4x';

    // Sympathetic low-frequency door trim buzz (band-limited strictly below 165 Hz)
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

    // Stage 2: Seat delay & acoustic glass crossfeed
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);
    this.delayL = ctx.createDelay(0.05);
    this.delayR = ctx.createDelay(0.05);
    this.gainLL = ctx.createGain();
    this.gainLR = ctx.createGain();
    this.gainRL = ctx.createGain();
    this.gainRR = ctx.createGain();

    // Stage 3: Cabin IR Convolution (with plush headliner LPF on return)
    this.convolver = ctx.createConvolver();
    this.irToneFilter = ctx.createBiquadFilter();
    this.irToneFilter.type = 'lowpass';
    this.irToneFilter.frequency.value = 5400;
    this.irToneFilter.Q.value = 0.65;
    this.irDirect = ctx.createGain();
    this.irSend = ctx.createGain();
    this.irReturn = ctx.createGain();
    this.cabinBus = ctx.createGain();

    // Stage 4: Mic Capsule & Stereo Narrowing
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

    // Stage 5: Ambience
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0;

    // Master Safety Limiter
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.0;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 10;
    this.limiter.attack.value = 0.005;
    this.limiter.release.value = 0.14;

    this.masterGain = ctx.createGain();

    // --- Wire Graph ---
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

    this.merger.connect(this.irDirect);
    this.irDirect.connect(this.cabinBus);
    this.merger.connect(this.irSend);
    this.irSend.connect(this.convolver);
    this.convolver.connect(this.irToneFilter);
    this.irToneFilter.connect(this.irReturn);
    this.irReturn.connect(this.cabinBus);

    // Subtle interior ambience enters before the mic capsule so it glues naturally
    this.ambienceGain.connect(this.cabinBus);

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

    // Stage 1: Balanced car speaker & sealed cabin physics
    const subFreq = 29 + (1 - next.cabinSize / 100) * 18;
    this.subHPF.frequency.setTargetAtTime(subFreq, now, 0.03);

    const effectiveBass = Math.min(10.5, next.bassBoost * 0.78 + seat.bassBonus);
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

    const lpfFreq = Math.max(4200, next.speakerCutoff + seat.hfTrim);
    this.speakerLPF.frequency.setTargetAtTime(lpfFreq, now, 0.03);

    // Stage 2: Subtle seat arrival timing & natural crossfeed
    this.delayL.delayTime.setTargetAtTime(seat.leftDelayMs / 1000, now, 0.03);
    this.delayR.delayTime.setTargetAtTime(seat.rightDelayMs / 1000, now, 0.03);

    const cross = (next.cabinBleed / 100) * 0.28;
    const directStereo = 1 - cross * 0.45;
    this.gainLL.gain.setTargetAtTime(directStereo * seat.leftGain, now, 0.03);
    this.gainRR.gain.setTargetAtTime(directStereo * seat.rightGain, now, 0.03);
    this.gainLR.gain.setTargetAtTime(cross * seat.leftGain, now, 0.03);
    this.gainRL.gain.setTargetAtTime(cross * seat.rightGain, now, 0.03);

    // Stage 3: Smooth glass-and-upholstery cabin reflections
    if (Math.abs(next.cabinSize - this.lastCabinSize) > 2 || next.seatPosition !== this.lastSeat) {
      this.convolver.buffer = createCarImpulseResponse(this.ctx, next.cabinSize, seat.reverbScale);
      this.lastCabinSize = next.cabinSize;
      this.lastSeat = next.seatPosition;
    }
    const sizeNorm = next.cabinSize / 100;
    this.irToneFilter.frequency.setTargetAtTime(4200 + sizeNorm * 2800, now, 0.03);
    this.irDirect.gain.setTargetAtTime(0.88 - sizeNorm * 0.14, now, 0.03);
    this.irSend.gain.setTargetAtTime(0.32 + sizeNorm * 0.34, now, 0.03);
    this.irReturn.gain.setTargetAtTime(0.85, now, 0.03);

    // Stage 4: Realistic microphone capsule EQ & natural stereo capture
    this.micHPF.frequency.setTargetAtTime(mic.highpassFreq, now, 0.03);
    this.micBox.frequency.setTargetAtTime(mic.boxFreq, now, 0.03);
    this.micBox.gain.setTargetAtTime(mic.boxGain, now, 0.03);
    this.micPresence.frequency.setTargetAtTime(mic.presenceFreq, now, 0.03);
    this.micPresence.gain.setTargetAtTime(mic.presenceGain, now, 0.03);
    this.micPresence.Q.setTargetAtTime(mic.presenceQ, now, 0.03);
    this.micLPF.frequency.setTargetAtTime(mic.lowpassFreq, now, 0.03);

    const bleedNarrow = 1 - (next.cabinBleed / 100) * 0.32;
    const width = Math.max(0.18, Math.min(1, mic.stereoWidth * bleedNarrow));
    const keep = 0.5 * (1 + width);
    const blend = 0.5 * (1 - width);
    this.msLtoL.gain.setTargetAtTime(keep, now, 0.03);
    this.msLtoR.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoL.gain.setTargetAtTime(blend, now, 0.03);
    this.msRtoR.gain.setTargetAtTime(keep, now, 0.03);

    // Smooth, musical AGC pumping (never crushes vocals/transients)
    const compNorm = next.micCompression / 100;
    this.micComp.threshold.setTargetAtTime(-8 - compNorm * 18, now, 0.03);
    this.micComp.ratio.setTargetAtTime(1.25 + compNorm * 5.2, now, 0.03);
    this.micComp.attack.setTargetAtTime(0.014 + (1 - compNorm) * 0.025, now, 0.03);
    this.micComp.release.setTargetAtTime(0.14 + compNorm * 0.22, now, 0.03);
    // Loudness-matched makeup compensating for the 0.6 internal wet headroom trim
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
    const shouldPlay =
      this.ambienceActive &&
      !this.bypassed &&
      this.params.ambienceType !== 'none' &&
      this.params.ambienceLevel > 0;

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

    const targetGain = ambienceGainFor(this.params.ambienceType, this.params.ambienceLevel);
    this.ambienceGain.gain.setTargetAtTime(targetGain, now, 0.14);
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
 * Offline render an AudioBuffer through the exact same calibrated DSP chain
 * and encode to 16-bit PCM WAV Blob for download.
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

  const wetTrim = offline.createGain();
  wetTrim.gain.value = 0.6;

  const subHPF = offline.createBiquadFilter();
  subHPF.type = 'highpass';
  subHPF.frequency.value = 29 + (1 - params.cabinSize / 100) * 18;
  subHPF.Q.value = 0.71;

  const effectiveBass = Math.min(10.5, params.bassBoost * 0.78 + seat.bassBonus);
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
  speakerLPF.frequency.value = Math.max(4200, params.speakerCutoff + seat.hfTrim);
  speakerLPF.Q.value = 0.68;

  const splitter = offline.createChannelSplitter(2);
  const merger = offline.createChannelMerger(2);
  const delayL = offline.createDelay(0.05);
  const delayR = offline.createDelay(0.05);
  delayL.delayTime.value = seat.leftDelayMs / 1000;
  delayR.delayTime.value = seat.rightDelayMs / 1000;

  const cross = (params.cabinBleed / 100) * 0.28;
  const directStereo = 1 - cross * 0.45;
  const gLL = offline.createGain(); gLL.gain.value = directStereo * seat.leftGain;
  const gRR = offline.createGain(); gRR.gain.value = directStereo * seat.rightGain;
  const gLR = offline.createGain(); gLR.gain.value = cross * seat.leftGain;
  const gRL = offline.createGain(); gRL.gain.value = cross * seat.rightGain;

  const sizeNorm = params.cabinSize / 100;
  const convolver = offline.createConvolver();
  convolver.buffer = createCarImpulseResponse(offline, params.cabinSize, seat.reverbScale);
  const irToneFilter = offline.createBiquadFilter();
  irToneFilter.type = 'lowpass';
  irToneFilter.frequency.value = 4200 + sizeNorm * 2800;
  irToneFilter.Q.value = 0.65;
  const irDirect = offline.createGain(); irDirect.gain.value = 0.88 - sizeNorm * 0.14;
  const irSend = offline.createGain(); irSend.gain.value = 0.32 + sizeNorm * 0.34;
  const irReturn = offline.createGain(); irReturn.gain.value = 0.85;
  const cabinBus = offline.createGain();

  if (params.ambienceType !== 'none' && params.ambienceLevel > 0) {
    const ambBuf = createAmbienceBuffer(offline, params.ambienceType);
    if (ambBuf) {
      const ambSrc = offline.createBufferSource();
      ambSrc.buffer = ambBuf;
      ambSrc.loop = true;
      const ambGain = offline.createGain();
      ambGain.gain.value = ambienceGainFor(params.ambienceType, params.ambienceLevel);
      ambSrc.connect(ambGain);
      ambGain.connect(cabinBus);
      ambSrc.start(0);
    }
  }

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
  const bleedNarrow = 1 - (params.cabinBleed / 100) * 0.32;
  const width = Math.max(0.18, Math.min(1, mic.stereoWidth * bleedNarrow));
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

  // Wire
  src.connect(dryGain);
  dryGain.connect(master);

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
  splitter.connect(delayL, 0);
  splitter.connect(delayR, 1);
  delayL.connect(gLL); delayL.connect(gLR);
  delayR.connect(gRL); delayR.connect(gRR);
  gLL.connect(merger, 0, 0); gRL.connect(merger, 0, 0);
  gLR.connect(merger, 0, 1); gRR.connect(merger, 0, 1);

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
