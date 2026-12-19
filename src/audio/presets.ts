import type { CarAudioParams, MicCharacter, PresetDefinition, SeatPosition, AmbienceType } from './types';

export const DEFAULT_PRESETS: PresetDefinition[] = [
  {
    id: 'sedan-commuter',
    name: 'Sedan Commuter',
    subtitle: 'Stock door speakers · Dashboard phone mic',
    vehicleClass: 'Midsize Sedan',
    micSummary: 'Phone Mount',
    description:
      'Balanced factory door woofers with warm enclosed bass, crisp windshield glass reflections, and mild smartphone AGC pumping.',
    params: {
      bassBoost: 6.5,
      bassFreq: 68,
      cabinBoxiness: 46,
      speakerDrive: 24,
      speakerCutoff: 9800,
      cabinSize: 42,
      cabinBleed: 58,
      seatPosition: 'driver',
      micCharacter: 'phone',
      micCompression: 48,
      ambienceType: 'parked',
      ambienceLevel: 20,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'bass-hatchback',
    name: 'Bass Hatchback',
    subtitle: 'Trunk subwoofer · Heavy AGC pumping',
    vehicleClass: 'Compact Hatch',
    micSummary: 'Handheld Phone',
    description:
      'Deep pressurized trunk sub boom at 58 Hz, vibrating door trim grit, and strong phone-mic compression that ducks the highs on every kick.',
    params: {
      bassBoost: 11.5,
      bassFreq: 56,
      cabinBoxiness: 54,
      speakerDrive: 52,
      speakerCutoff: 8600,
      cabinSize: 38,
      cabinBleed: 70,
      seatPosition: 'backseat',
      micCharacter: 'phone',
      micCompression: 76,
      ambienceType: 'parked',
      ambienceLevel: 16,
      mix: 100,
      outputGain: 0.96,
    },
  },
  {
    id: 'economy-old',
    name: '2006 Economy Car',
    subtitle: 'Paper cones · Boxy door panel mids',
    vehicleClass: 'Compact Sedan',
    micSummary: 'Voice Memo',
    description:
      'Lean sub-bass, hollow plastic door-card resonances, brittle cheap tweeter edge, and an intimate off-axis cupholder voice memo capture.',
    params: {
      bassBoost: 3.5,
      bassFreq: 96,
      cabinBoxiness: 78,
      speakerDrive: 44,
      speakerCutoff: 7400,
      cabinSize: 32,
      cabinBleed: 66,
      seatPosition: 'passenger',
      micCharacter: 'voicememo',
      micCompression: 58,
      ambienceType: 'parked',
      ambienceLevel: 26,
      mix: 100,
      outputGain: 1.04,
    },
  },
  {
    id: 'rainy-night',
    name: 'Rainy Night Parked',
    subtitle: 'Warm muffled cabin · Rain on roof',
    vehicleClass: 'Coupe',
    micSummary: 'Stereo Recorder',
    description:
      'Intimate late-night parking lot recording with lush dashboard reflections, gentle high-end absorption, and soft rain tapping on glass.',
    params: {
      bassBoost: 7.5,
      bassFreq: 64,
      cabinBoxiness: 36,
      speakerDrive: 16,
      speakerCutoff: 8200,
      cabinSize: 52,
      cabinBleed: 50,
      seatPosition: 'driver',
      micCharacter: 'condenser',
      micCompression: 30,
      ambienceType: 'rain',
      ambienceLevel: 44,
      mix: 100,
      outputGain: 1.02,
    },
  },
  {
    id: 'suv-highway',
    name: 'SUV Highway Cruise',
    subtitle: 'Wide glass cabin · Distant tire rumble',
    vehicleClass: 'Full-Size SUV',
    micSummary: 'Stereo Recorder',
    description:
      'Larger interior volume with longer rear-hatch reflections, subtle passenger-perspective width, and low asphalt road rumble underneath.',
    params: {
      bassBoost: 6.0,
      bassFreq: 62,
      cabinBoxiness: 40,
      speakerDrive: 18,
      speakerCutoff: 11200,
      cabinSize: 72,
      cabinBleed: 44,
      seatPosition: 'backseat',
      micCharacter: 'condenser',
      micCompression: 36,
      ambienceType: 'highway',
      ambienceLevel: 38,
      mix: 100,
      outputGain: 1.02,
    },
  },
  {
    id: 'bluetooth-dashcam',
    name: 'Dashcam Clip',
    subtitle: 'Windshield MEMS mic · Narrow bandwidth',
    vehicleClass: 'Any Vehicle',
    micSummary: 'Dashcam Capsule',
    description:
      'Authentic dashcam recording glued near the rearview mirror: tight upper-mid focus, rolled-off lows and highs, heavy limiting, and road hum.',
    params: {
      bassBoost: 4.0,
      bassFreq: 88,
      cabinBoxiness: 68,
      speakerDrive: 38,
      speakerCutoff: 6400,
      cabinSize: 48,
      cabinBleed: 88,
      seatPosition: 'driver',
      micCharacter: 'dashcam',
      micCompression: 84,
      ambienceType: 'highway',
      ambienceLevel: 28,
      mix: 100,
      outputGain: 1.08,
    },
  },
];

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
    description: '130 Hz roll-off, crisp 3.2 kHz capsule peak, gentle mono narrowing',
    highpassFreq: 125,
    presenceFreq: 3150,
    presenceGain: 4.2,
    presenceQ: 1.4,
    boxFreq: 950,
    boxGain: 1.8,
    lowpassFreq: 10800,
    stereoWidth: 0.42,
  },
  dashcam: {
    label: 'Dashcam MEMS',
    shortLabel: 'Dashcam',
    description: 'Tight 230 Hz–6.4 kHz voice band, pronounced windshield resonance',
    highpassFreq: 230,
    presenceFreq: 1900,
    presenceGain: 5.5,
    presenceQ: 1.6,
    boxFreq: 1180,
    boxGain: 3.4,
    lowpassFreq: 6400,
    stereoWidth: 0.16,
  },
  voicememo: {
    label: 'Voice Memo',
    shortLabel: 'Voice Memo',
    description: 'Off-axis warm midrange, soft highs, authentic cupholder capture',
    highpassFreq: 155,
    presenceFreq: 2450,
    presenceGain: 2.2,
    presenceQ: 1.1,
    boxFreq: 680,
    boxGain: 3.2,
    lowpassFreq: 7800,
    stereoWidth: 0.3,
  },
  condenser: {
    label: 'Field Recorder',
    shortLabel: 'Condenser',
    description: 'Wide stereo cabin capture with natural glass air and full bass',
    highpassFreq: 48,
    presenceFreq: 4200,
    presenceGain: 1.8,
    presenceQ: 0.9,
    boxFreq: 420,
    boxGain: 0.8,
    lowpassFreq: 14500,
    stereoWidth: 0.76,
  },
};

export const SEAT_POSITIONS: Record<
  SeatPosition,
  { label: string; leftDelayMs: number; rightDelayMs: number; leftGain: number; rightGain: number; reverbScale: number; bassBonus: number; hfTrim: number }
> = {
  driver: {
    label: 'Driver',
    leftDelayMs: 0.1,
    rightDelayMs: 1.15,
    leftGain: 1.08,
    rightGain: 0.88,
    reverbScale: 0.88,
    bassBonus: 0,
    hfTrim: 0,
  },
  passenger: {
    label: 'Passenger',
    leftDelayMs: 1.15,
    rightDelayMs: 0.1,
    leftGain: 0.88,
    rightGain: 1.08,
    reverbScale: 0.92,
    bassBonus: 0,
    hfTrim: 0,
  },
  backseat: {
    label: 'Backseat',
    leftDelayMs: 2.35,
    rightDelayMs: 2.6,
    leftGain: 0.92,
    rightGain: 0.92,
    reverbScale: 1.32,
    bassBonus: 2.2,
    hfTrim: -1800,
  },
};

export const AMBIENCE_OPTIONS: Record<AmbienceType, { label: string; description: string }> = {
  none: { label: 'Off', description: 'Silent parked studio floor' },
  parked: { label: 'Idle Hum', description: 'Soft engine idle and AC vent air' },
  highway: { label: 'Highway', description: 'Tire-on-asphalt rumble and window wind' },
  rain: { label: 'Rain', description: 'Muffled rain pattering on roof and glass' },
};

export const DEFAULT_PARAMS: CarAudioParams = { ...DEFAULT_PRESETS[0].params };
