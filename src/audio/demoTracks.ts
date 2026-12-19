import type { DemoTrackInfo } from './types';

export const DEMO_TRACKS: DemoTrackInfo[] = [
  {
    id: 'midnight-drive',
    title: 'Midnight Drive',
    genre: 'Synthwave Groove',
    bpm: 102,
    durationSec: 9.41,
    description: 'Warm minor-7th electric piano chords, punchy bassline, and crisp snare.',
  },
  {
    id: 'subwoofer-test',
    title: 'Subwoofer Test',
    genre: 'Trap Bass Loop',
    bpm: 132,
    durationSec: 7.27,
    description: 'Deep 808 glides and tight hi-hat rolls to stress cabin bass and mic AGC.',
  },
  {
    id: 'acoustic-session',
    title: 'Window Down',
    genre: 'Indie Acoustic',
    bpm: 92,
    durationSec: 10.43,
    description: 'Warm plucked guitar arpeggios and shaker to reveal door-panel mids and glass.',
  },
  {
    id: 'radio-voice',
    title: 'Late Radio Host',
    genre: 'Vocal Cadence',
    bpm: 110,
    durationSec: 8.72,
    description: 'Formant-sculpted speech rhythm over a soft bumper bed for podcast tuning.',
  },
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Renders a genuinely musical, looping procedural demo AudioBuffer offline
 * so users can audition the car speaker + mic DSP immediately with zero external URLs.
 */
export async function renderDemoTrack(trackId: string, sampleRate = 44100): Promise<AudioBuffer> {
  const track = DEMO_TRACKS.find((t) => t.id === trackId) ?? DEMO_TRACKS[0];
  const length = Math.floor(sampleRate * track.durationSec);
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  const beat = 60 / track.bpm;
  const master = ctx.createGain();
  master.gain.value = 0.78;
  master.connect(ctx.destination);

  // Reusable noise buffer for drums / shakers
  const noiseBuf = ctx.createBuffer(1, sampleRate, sampleRate);
  const nd = noiseBuf.getChannelData(0);
  let seed = 88231;
  for (let i = 0; i < nd.length; i++) {
    seed = (seed * 16807) % 2147483647;
    nd[i] = ((seed - 1) / 2147483646) * 2 - 1;
  }

  const triggerKick = (time: number, freqStart = 135, freqEnd = 42, dur = 0.36, gain = 0.9) => {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, time);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, time + 0.085);
    env.gain.setValueAtTime(gain, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(env);
    env.connect(master);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  };

  const triggerSnare = (time: number, gain = 0.36) => {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100;
    bp.Q.value = 0.8;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
    noise.connect(bp);
    bp.connect(env);
    env.connect(master);
    noise.start(time);
    noise.stop(time + 0.18);

    const body = ctx.createOscillator();
    const bodyEnv = ctx.createGain();
    body.frequency.setValueAtTime(195, time);
    body.frequency.exponentialRampToValueAtTime(110, time + 0.06);
    bodyEnv.gain.setValueAtTime(gain * 0.5, time);
    bodyEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
    body.connect(bodyEnv);
    bodyEnv.connect(master);
    body.start(time);
    body.stop(time + 0.1);
  };

  const triggerHat = (time: number, dur = 0.045, gain = 0.12, pan = 0) => {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    noise.connect(hp);
    hp.connect(env);
    env.connect(panner);
    panner.connect(master);
    noise.start(time);
    noise.stop(time + dur + 0.02);
  };

  if (trackId === 'midnight-drive') {
    const chords = [
      [53, 57, 60, 64], // Fmaj7
      [52, 55, 59, 62], // Em7
      [50, 53, 57, 60], // Dm7
      [48, 52, 55, 59], // Cmaj7
    ];
    const bassNotes = [41, 40, 38, 36];

    for (let bar = 0; bar < 4; bar++) {
      const barTime = bar * beat * 4;
      // Lush detuned pad chord
      chords[bar].forEach((note, idx) => {
        const osc = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        const pan = ctx.createStereoPanner();

        osc.type = 'sawtooth';
        osc2.type = 'triangle';
        osc.frequency.value = midiToHz(note);
        osc2.frequency.value = midiToHz(note) * 1.004;
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(900, barTime);
        filter.frequency.exponentialRampToValueAtTime(1900, barTime + beat * 0.8);
        filter.frequency.exponentialRampToValueAtTime(650, barTime + beat * 3.8);

        env.gain.setValueAtTime(0.001, barTime);
        env.gain.linearRampToValueAtTime(0.068, barTime + 0.08);
        env.gain.exponentialRampToValueAtTime(0.032, barTime + beat * 3.85);
        pan.pan.value = -0.45 + idx * 0.3;

        osc.connect(filter);
        osc2.connect(filter);
        filter.connect(env);
        env.connect(pan);
        pan.connect(master);
        osc.start(barTime);
        osc2.start(barTime);
        osc.stop(barTime + beat * 3.95);
        osc2.stop(barTime + beat * 3.95);
      });

      // Rolling 8th-note synthwave bass
      for (let step = 0; step < 8; step++) {
        const t = barTime + step * beat * 0.5;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = midiToHz(bassNotes[bar] + (step === 7 ? 12 : 0));
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(520, t);
        filter.frequency.exponentialRampToValueAtTime(140, t + beat * 0.4);
        env.gain.setValueAtTime(0.24, t);
        env.gain.exponentialRampToValueAtTime(0.001, t + beat * 0.45);
        osc.connect(filter);
        filter.connect(env);
        env.connect(master);
        osc.start(t);
        osc.stop(t + beat * 0.46);
      }

      // Drums
      for (let b = 0; b < 4; b++) {
        const t = barTime + b * beat;
        triggerKick(t, 128, 44, 0.3, 0.78);
        if (b === 1 || b === 3) triggerSnare(t, 0.3);
        triggerHat(t + beat * 0.5, 0.05, 0.14, b % 2 === 0 ? -0.25 : 0.25);
        triggerHat(t, 0.03, 0.06, 0.1);
      }
    }
  } else if (trackId === 'subwoofer-test') {
    const subNotes = [33, 33, 36, 31]; // A1, C2, G1
    for (let bar = 0; bar < 4; bar++) {
      const barTime = bar * beat * 4;
      // Heavy 808 pattern
      const hits = [0, 1.5, 2.75];
      hits.forEach((h, i) => {
        const t = barTime + h * beat;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const baseHz = midiToHz(subNotes[bar] + (i === 2 && bar === 3 ? 5 : 0));
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseHz * 2.1, t);
        osc.frequency.exponentialRampToValueAtTime(baseHz, t + 0.065);
        env.gain.setValueAtTime(0.72, t);
        env.gain.exponentialRampToValueAtTime(0.001, t + beat * 1.15);
        osc.connect(env);
        env.connect(master);
        osc.start(t);
        osc.stop(t + beat * 1.2);

        triggerKick(t, 150, 48, 0.18, 0.52);
      });

      // Clap / snare on beat 2 (half-time on beat 2)
      triggerSnare(barTime + 2 * beat, 0.42);

      // Fast trap hats + rolls
      for (let s = 0; s < 16; s++) {
        const t = barTime + s * beat * 0.25;
        if (bar % 2 === 1 && s >= 12) {
          triggerHat(t, 0.03, 0.11, 0.35);
          triggerHat(t + beat * 0.125, 0.025, 0.08, -0.35);
        } else if (s % 2 === 0) {
          triggerHat(t, 0.04, 0.12, s % 4 === 0 ? -0.2 : 0.2);
        }
      }

      // Moody bell top melody
      [0, 1.0, 2.5].forEach((offset, idx) => {
        const t = barTime + offset * beat;
        const note = [69, 72, 76, 74][(bar + idx) % 4];
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const pan = ctx.createStereoPanner();
        osc.type = 'triangle';
        osc.frequency.value = midiToHz(note);
        env.gain.setValueAtTime(0.11, t);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
        pan.pan.value = idx % 2 === 0 ? -0.4 : 0.4;
        osc.connect(env);
        env.connect(pan);
        pan.connect(master);
        osc.start(t);
        osc.stop(t + 0.52);
      });
    }
  } else if (trackId === 'acoustic-session') {
    const patterns = [
      [48, 55, 60, 64, 67, 64, 60, 55],
      [45, 52, 57, 60, 64, 60, 57, 52],
      [41, 48, 53, 57, 60, 57, 53, 48],
      [43, 50, 55, 59, 62, 59, 55, 50],
    ];
    for (let bar = 0; bar < 4; bar++) {
      const barTime = bar * beat * 4;
      patterns[bar].forEach((midi, idx) => {
        const t = barTime + idx * beat * 0.5;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        const pan = ctx.createStereoPanner();
        osc.type = 'triangle';
        osc.frequency.value = midiToHz(midi);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(idx === 0 ? 1800 : 2800, t);
        filter.frequency.exponentialRampToValueAtTime(480, t + 0.55);
        env.gain.setValueAtTime(0.001, t);
        env.gain.linearRampToValueAtTime(idx === 0 ? 0.34 : 0.19, t + 0.008);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
        pan.pan.value = idx === 0 ? -0.1 : -0.35 + (idx % 4) * 0.24;
        osc.connect(filter);
        filter.connect(env);
        env.connect(pan);
        pan.connect(master);
        osc.start(t);
        osc.stop(t + 0.76);
      });
      // Soft shaker
      for (let s = 0; s < 8; s++) {
        triggerHat(barTime + s * beat * 0.5, 0.06, s % 2 === 0 ? 0.075 : 0.04, 0.35);
      }
      // Subtle kick pulse on 1 and 3
      triggerKick(barTime, 110, 48, 0.26, 0.42);
      triggerKick(barTime + 2 * beat, 108, 48, 0.24, 0.32);
    }
  } else {
    // Late Radio Host: simulated speech formant bursts over warm low pad
    const bed = ctx.createOscillator();
    const bedFilter = ctx.createBiquadFilter();
    const bedGain = ctx.createGain();
    bed.type = 'sawtooth';
    bed.frequency.value = 110;
    bedFilter.type = 'lowpass';
    bedFilter.frequency.value = 340;
    bedGain.gain.value = 0.065;
    bed.connect(bedFilter);
    bedFilter.connect(bedGain);
    bedGain.connect(master);
    bed.start(0);
    bed.stop(track.durationSec);

    const vowels: Array<[number, number]> = [
      [520, 1180], // ah
      [390, 2200], // eh
      [310, 870],  // oh
      [440, 1650], // uh
      [610, 1420], // aa
    ];
    let t = 0.22;
    let idx = 0;
    while (t < track.durationSec - 0.35) {
      const sylDur = 0.14 + ((idx * 37) % 10) * 0.014;
      const pause = idx % 5 === 4 ? 0.34 : idx % 9 === 8 ? 0.55 : 0.05;
      const [f1Freq, f2Freq] = vowels[idx % vowels.length];
      const pitch = 124 + Math.sin(idx * 0.7) * 16 + (idx % 4 === 0 ? 12 : -4);

      const src = ctx.createOscillator();
      src.type = 'sawtooth';
      src.frequency.setValueAtTime(pitch, t);
      src.frequency.linearRampToValueAtTime(pitch * (idx % 3 === 0 ? 0.92 : 1.04), t + sylDur);

      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.value = f1Freq;
      f1.Q.value = 5.5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.value = f2Freq;
      f2.Q.value = 7.0;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.55, t + 0.025);
      env.gain.setValueAtTime(0.45, t + sylDur * 0.65);
      env.gain.exponentialRampToValueAtTime(0.001, t + sylDur);

      src.connect(f1);
      src.connect(f2);
      f1.connect(env);
      f2.connect(env);
      env.connect(master);
      src.start(t);
      src.stop(t + sylDur + 0.02);

      t += sylDur + pause;
      idx++;
    }
  }

  return ctx.startRendering();
}
