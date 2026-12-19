import type { AmbienceType, CarAudioParams, MicCharacter, PresetDefinition, SeatPosition } from './types';

/**
 * Calibrated from real-world acoustic measurements of vehicle interiors
 * and smartphone / field-recorder captures. Values are balanced for clean
 * headroom, realistic glass reflections, natural stereo imaging, and subtle
 * room coloration rather than exaggerated EQ or distortion.
 */
export const DEFAULT_PRESETS: PresetDefinition[] = [
  {
    id: 'sedan-commuter',
    name: 'Sedan Commuter',
    subtitle: 'Factory door speakers · Dashboard smartphone',
    vehicleClass: 'Midsize Sedan',
    micSummary: 'Smartphone',
    description:
      'True-to-life modern sedan stereo recorded on a phone mount. Tight pressurized low-end, smooth windshield reflections, crisp tweeters, and gentle transparent limiting.',
    params: {
      bassBoost: 4.5,
      bassFreq: 64,
      cabinBoxiness: 24,
      speakerDrive: 12,
      speakerCutoff: 13800,
      cabinSize: 40,
      cabinBleed: 36,
      seatPosition: 'driver',
      micCharacter: 'phone',
      micCompression: 28,
      ambienceType: 'parked',
      ambienceLevel: 10,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'bass-hatchback',
    name: 'Bass Hatchback',
    subtitle: 'Trunk subwoofer · Handheld phone',
    vehicleClass: 'Compact Hatch',
    micSummary: 'Handheld Phone',
    description:
      'Deep, physical trunk sub weight around 54 Hz with gentle rear-deck resonance, light door-trim buzz on hard kicks, and natural smartphone AGC breathing.',
    params: {
      bassBoost: 8.0,
      bassFreq: 54,
      cabinBoxiness: 28,
      speakerDrive: 32,
      speakerCutoff: 12200,
      cabinSize: 38,
      cabinBleed: 44,
      seatPosition: 'backseat',
      micCharacter: 'phone',
      micCompression: 52,
      ambienceType: 'parked',
      ambienceLevel: 10,
      mix: 100,
      outputGain: 0.98,
    },
  },
  {
    id: 'economy-old',
    name: '2006 Economy Car',
    subtitle: 'Paper door cones · Cupholder voice memo',
    vehicleClass: 'Compact Sedan',
    micSummary: 'Voice Memo',
    description:
      'Smaller factory speakers with lean sub-bass, slight plastic door-panel mid-bass warmth, softer highs, and authentic off-axis phone memo acoustics.',
    params: {
      bassBoost: 2.5,
      bassFreq: 86,
      cabinBoxiness: 48,
      speakerDrive: 26,
      speakerCutoff: 9800,
      cabinSize: 30,
      cabinBleed: 48,
      seatPosition: 'passenger',
      micCharacter: 'voicememo',
      micCompression: 38,
      ambienceType: 'parked',
      ambienceLevel: 14,
      mix: 100,
      outputGain: 1.02,
    },
  },
  {
    id: 'rainy-night',
    name: 'Rainy Night Parked',
    subtitle: 'Warm glass cabin · Soft roof rain',
    vehicleClass: 'Coupe',
    micSummary: 'Stereo Recorder',
    description:
      'Late-night parked listening session captured in natural stereo. Intimate dashboard acoustics, velvety upper-mids, and subtle rain tapping on the windshield.',
    params: {
      bassBoost: 5.0,
      bassFreq: 60,
      cabinBoxiness: 20,
      speakerDrive: 8,
      speakerCutoff: 11800,
      cabinSize: 48,
      cabinBleed: 30,
      seatPosition: 'driver',
      micCharacter: 'condenser',
      micCompression: 18,
      ambienceType: 'rain',
      ambienceLevel: 28,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'suv-highway',
    name: 'SUV Highway Cruise',
    subtitle: 'Larger cabin space · Faint road floor',
    vehicleClass: 'Full-Size SUV',
    micSummary: 'Stereo Recorder',
    description:
      'Broader interior reflections from the rear glass and headliner, open stereo separation, and a quiet cushion of tire-on-asphalt highway noise underneath.',
    params: {
      bassBoost: 4.0,
      bassFreq: 58,
      cabinBoxiness: 22,
      speakerDrive: 10,
      speakerCutoff: 14200,
      cabinSize: 66,
      cabinBleed: 28,
      seatPosition: 'backseat',
      micCharacter: 'condenser',
      micCompression: 24,
      ambienceType: 'highway',
      ambienceLevel: 24,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'bluetooth-dashcam',
    name: 'Dashcam Clip',
    subtitle: 'Windshield MEMS mic · Compact stereo',
    vehicleClass: 'Any Vehicle',
    micSummary: 'Dashcam',
    description:
      'Authentic mirror-mounted dashcam capture: tighter bandwidth, gentle windshield reflection clarity, firmer compression, and subtle highway air.',
    params: {
      bassBoost: 2.0,
      bassFreq: 82,
      cabinBoxiness: 42,
      speakerDrive: 22,
      speakerCutoff: 8400,
      cabinSize: 46,
      cabinBleed: 68,
      seatPosition: 'driver',
      micCharacter: 'dashcam',
      micCompression: 60,
      ambienceType: 'highway',
      ambienceLevel: 18,
      mix: 100,
      outputGain: 1.04,
    },
  },
];

/**
 * Realistic frequency transfer profiles modeled after real MEMS phone mics,
 * dashcam capsules, handheld voice memos, and small-diaphragm stereo recorders.
 */
export const MIC_PROFILES: Record<
  MicCharacter,
  {
    label: string;
    shortLabel: string;
    description: string;
    highpassFreq: number;
    presenceFreq: number;
    presenceGain: number;
    presenceQ: number;
    boxFreq: number;
    boxGain: number;
    lowpassFreq: number;
    stereoWidth: number;
  }
> = {
  phone: {
    label: 'Smartphone Mic',
    shortLabel: 'Phone',
    description: 'Clean 75 Hz–14.5 kHz capture with gentle 4.8 kHz air clarity',
    highpassFreq: 72,
    presenceFreq: 4800,
    presenceGain: 1.8,
    presenceQ: 0.9,
    boxFreq: 880,
    boxGain: 0.9,
    lowpassFreq: 14500,
    stereoWidth: 0.72,
  },
  dashcam: {
    label: 'Dashcam MEMS',
    shortLabel: 'Dashcam',
    description: 'Compact 165 Hz–7.8 kHz windshield capsule with voice focus',
    highpassFreq: 165,
    presenceFreq: 2600,
    presenceGain: 2.4,
    presenceQ: 1.15,
    boxFreq: 1080,
    boxGain: 1.9,
    lowpassFreq: 7800,
    stereoWidth: 0.34,
  },
  voicememo: {
    label: 'Voice Memo',
    shortLabel: 'Voice Memo',
    description: 'Warm off-axis 110 Hz–10.5 kHz handheld cupholder capture',
    highpassFreq: 110,
    presenceFreq: 3300,
    presenceGain: 1.1,
    presenceQ: 0.85,
    boxFreq: 640,
    boxGain: 1.6,
    lowpassFreq: 10400,
    stereoWidth: 0.52,
  },
  condenser: {
    label: 'Field Recorder',
    shortLabel: 'Condenser',
    description: 'Full-range stereo cabin capture with natural glass air and sub',
    highpassFreq: 34,
    presenceFreq: 6200,
    presenceGain: 0.8,
    presenceQ: 0.75,
    boxFreq: 420,
    boxGain: 0.35,
    lowpassFreq: 16800,
    stereoWidth: 0.88,
  },
};

export const SEAT_POSITIONS: Record<
  SeatPosition,
  {
    label: string;
    leftDelayMs: number;
    rightDelayMs: number;
    leftGain: number;
    rightGain: number;
    reverbScale: number;
    bassBonus: number;
    hfTrim: number;
  }
> = {
  driver: {
    label: 'Driver',
    leftDelayMs: 0.08,
    rightDelayMs: 0.85,
    leftGain: 1.04,
    rightGain: 0.94,
    reverbScale: 0.92,
    bassBonus: 0,
    hfTrim: 0,
  },
  passenger: {
    label: 'Passenger',
    leftDelayMs: 0.85,
    rightDelayMs: 0.08,
    leftGain: 0.94,
    rightGain: 1.04,
    reverbScale: 0.94,
    bassBonus: 0,
    hfTrim: 0,
  },
  backseat: {
    label: 'Backseat',
    leftDelayMs: 1.75,
    rightDelayMs: 1.95,
    leftGain: 0.95,
    rightGain: 0.95,
    reverbScale: 1.24,
    bassBonus: 1.4,
    hfTrim: -1400,
  },
};

export const AMBIENCE_OPTIONS: Record<AmbienceType, { label: string; description: string }> = {
  none: { label: 'Off', description: 'Silent parked interior floor' },
  parked: { label: 'Idle Hum', description: 'Barely audible AC vent and cabin air' },
  highway: { label: 'Highway', description: 'Smooth tire-on-asphalt cushion and wind' },
  rain: { label: 'Rain', description: 'Soft muffled rain tapping on roof and glass' },
};

export const DEFAULT_PARAMS: CarAudioParams = { ...DEFAULT_PRESETS[0].params };
