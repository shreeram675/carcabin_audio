import type { AmbienceType, CarAudioParams, MicCharacter, PresetDefinition } from './types';

/**
 * Vibe-first car cabin presets. All presets maintain perfectly balanced
 * symmetrical left/right stereo imaging (no one-sided seat offset) and
 * pleasant, high-fidelity microphone captures.
 */
export const DEFAULT_PRESETS: PresetDefinition[] = [
  {
    id: 'sedan-commuter',
    name: 'Sedan Commuter',
    subtitle: 'Clean stereo · Dashboard smartphone',
    vehicleClass: 'Midsize Sedan',
    micSummary: 'Smartphone',
    description:
      'Balanced modern sedan door speakers recorded in even stereo on a phone mount. Punchy enclosed bass, smooth glass reflections, and clear vocals.',
    params: {
      bassBoost: 4.5,
      bassFreq: 64,
      cabinBoxiness: 22,
      speakerDrive: 10,
      speakerCutoff: 13800,
      cabinSize: 40,
      cabinBleed: 30,
      micCharacter: 'phone',
      micCompression: 26,
      ambienceType: 'none',
      ambienceLevel: 0,
      thunderLevel: 0,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'rainy-night',
    name: 'Rainy Night Parked',
    subtitle: 'Warm glass cabin · Soft roof rain',
    vehicleClass: 'Coupe',
    micSummary: 'Field Recorder',
    description:
      'Late-night parked session with lush stereo warmth, cozy windshield rain tapping overhead, and a whisper of distant thunder on the horizon.',
    params: {
      bassBoost: 5.0,
      bassFreq: 60,
      cabinBoxiness: 18,
      speakerDrive: 8,
      speakerCutoff: 12200,
      cabinSize: 48,
      cabinBleed: 26,
      micCharacter: 'condenser',
      micCompression: 18,
      ambienceType: 'rain',
      ambienceLevel: 42,
      thunderLevel: 24,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'midnight-storm',
    name: 'Midnight Thunderstorm',
    subtitle: 'Heavy downpour · Rolling thunder',
    vehicleClass: 'SUV Cabin',
    micSummary: 'Field Recorder',
    description:
      'Parked safely watching lightning roll past. Heavy muffled storm rain over a rich interior stereo field with deep stereo thunder swells.',
    params: {
      bassBoost: 5.5,
      bassFreq: 56,
      cabinBoxiness: 18,
      speakerDrive: 8,
      speakerCutoff: 11800,
      cabinSize: 58,
      cabinBleed: 24,
      micCharacter: 'condenser',
      micCompression: 22,
      ambienceType: 'thunderstorm',
      ambienceLevel: 54,
      thunderLevel: 58,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'wipers-night',
    name: 'Wipers on Wet Glass',
    subtitle: 'Rain & slow wipers · Cozy stereo',
    vehicleClass: 'Midsize Sedan',
    micSummary: 'Smartphone',
    description:
      'Hypnotic night rain paired with soft muffled rubber windshield wipers sweeping rhythmically across the glass around your music.',
    params: {
      bassBoost: 4.5,
      bassFreq: 62,
      cabinBoxiness: 22,
      speakerDrive: 10,
      speakerCutoff: 12600,
      cabinSize: 44,
      cabinBleed: 28,
      micCharacter: 'phone',
      micCompression: 24,
      ambienceType: 'wipers',
      ambienceLevel: 50,
      thunderLevel: 18,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'bass-hatchback',
    name: 'City Bass Cruise',
    subtitle: 'Deep trunk sub · Wet street rain',
    vehicleClass: 'Compact Hatch',
    micSummary: 'Smartphone',
    description:
      'Symmetrical trunk subwoofer weight around 54 Hz, subtle trim warmth, natural AGC breathing, and muffled city tires rolling on wet asphalt.',
    params: {
      bassBoost: 8.0,
      bassFreq: 54,
      cabinBoxiness: 26,
      speakerDrive: 28,
      speakerCutoff: 12600,
      cabinSize: 38,
      cabinBleed: 34,
      micCharacter: 'phone',
      micCompression: 46,
      ambienceType: 'city-rain',
      ambienceLevel: 38,
      thunderLevel: 0,
      mix: 100,
      outputGain: 0.98,
    },
  },
  {
    id: 'suv-highway',
    name: 'Highway After Dark',
    subtitle: 'Wide glass cabin · Smooth road hum',
    vehicleClass: 'Full-Size SUV',
    micSummary: 'Field Recorder',
    description:
      'Open rear-cabin depth with balanced stereo imaging and a soothing bed of asphalt hum and gentle passing cars rushing softly past.',
    params: {
      bassBoost: 4.2,
      bassFreq: 58,
      cabinBoxiness: 20,
      speakerDrive: 10,
      speakerCutoff: 14200,
      cabinSize: 64,
      cabinBleed: 24,
      micCharacter: 'condenser',
      micCompression: 22,
      ambienceType: 'highway',
      ambienceLevel: 36,
      thunderLevel: 0,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'coastal-sunset',
    name: 'Coastal Overlook',
    subtitle: 'Rolling ocean surf · Warm open stereo',
    vehicleClass: 'Touring Wagon',
    micSummary: 'Field Recorder',
    description:
      'Parked overlooking the water with a cracked window. Warm full-range speakers wrapped in slow stereo ocean waves and soft coastal breeze.',
    params: {
      bassBoost: 4.0,
      bassFreq: 62,
      cabinBoxiness: 16,
      speakerDrive: 6,
      speakerCutoff: 14800,
      cabinSize: 54,
      cabinBleed: 22,
      micCharacter: 'condenser',
      micCompression: 16,
      ambienceType: 'coastal',
      ambienceLevel: 48,
      thunderLevel: 0,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'summer-cruiser',
    name: 'Summer Night Crickets',
    subtitle: 'Warm vintage cones · Still evening',
    vehicleClass: 'Classic Coupe',
    micSummary: 'Voice Memo',
    description:
      'Nostalgic warm midrange and softer highs paired with a quiet summer night chorus of distant crickets and gentle parked breeze.',
    params: {
      bassBoost: 3.5,
      bassFreq: 76,
      cabinBoxiness: 36,
      speakerDrive: 18,
      speakerCutoff: 10600,
      cabinSize: 34,
      cabinBleed: 34,
      micCharacter: 'voicememo',
      micCompression: 30,
      ambienceType: 'summer-night',
      ambienceLevel: 44,
      thunderLevel: 12,
      mix: 100,
      outputGain: 1.02,
    },
  },
];

/**
 * Only pleasant, musical microphone capture profiles (unpleasant narrow dashcam removed).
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
    description: 'Clear 70 Hz–14.5 kHz capture with gentle air clarity and even stereo',
    highpassFreq: 70,
    presenceFreq: 4800,
    presenceGain: 1.6,
    presenceQ: 0.9,
    boxFreq: 860,
    boxGain: 0.8,
    lowpassFreq: 14500,
    stereoWidth: 0.78,
  },
  voicememo: {
    label: 'Warm Memo Mic',
    shortLabel: 'Warm Memo',
    description: 'Cozy slightly softer highs and nostalgic midrange warmth',
    highpassFreq: 95,
    presenceFreq: 3200,
    presenceGain: 0.9,
    presenceQ: 0.85,
    boxFreq: 620,
    boxGain: 1.3,
    lowpassFreq: 10800,
    stereoWidth: 0.62,
  },
  condenser: {
    label: 'Studio Field Mic',
    shortLabel: 'Field Mic',
    description: 'Full-range wide stereo capture with crisp glass air and deep bass',
    highpassFreq: 32,
    presenceFreq: 6200,
    presenceGain: 0.7,
    presenceQ: 0.75,
    boxFreq: 420,
    boxGain: 0.3,
    lowpassFreq: 16800,
    stereoWidth: 0.94,
  },
};

export const AMBIENCE_OPTIONS: Record<
  AmbienceType,
  { label: string; shortLabel: string; description: string }
> = {
  none: {
    label: 'Off',
    shortLabel: 'Off',
    description: 'Quiet sealed cabin with zero background sound',
  },
  rain: {
    label: 'Soft Rain',
    shortLabel: 'Rain',
    description: 'Cozy muffled rain wash on the roof and stereo glass droplets',
  },
  thunderstorm: {
    label: 'Rain & Thunder',
    shortLabel: 'Storm',
    description: 'Heavy downpour on the roof with rolling stereo thunder rumbles',
  },
  wipers: {
    label: 'Rain & Wipers',
    shortLabel: 'Wipers',
    description: 'Steady night rain with slow muffled rubber wiper sweeps',
  },
  'city-rain': {
    label: 'City Rain',
    shortLabel: 'City Rain',
    description: 'Wet street ambience with soft rain and passing cars on soaked asphalt',
  },
  highway: {
    label: 'Night Highway',
    shortLabel: 'Highway',
    description: 'Warm tire-on-asphalt hum, light breeze, and distant passing air',
  },
  coastal: {
    label: 'Coastal Waves',
    shortLabel: 'Coastal',
    description: 'Rolling distant ocean surf swells with a soft evening breeze',
  },
  'summer-night': {
    label: 'Summer Crickets',
    shortLabel: 'Crickets',
    description: 'Still warm night parked outdoors with gentle pulsing cricket chorus',
  },
  parked: {
    label: 'Idle Cabin',
    shortLabel: 'Idle',
    description: 'Subtle muffled AC vent air and calm parked interior cushion',
  },
};

export const AMBIENCE_ORDER: AmbienceType[] = [
  'none',
  'rain',
  'thunderstorm',
  'wipers',
  'city-rain',
  'highway',
  'coastal',
  'summer-night',
  'parked',
];

export const DEFAULT_PARAMS: CarAudioParams = { ...DEFAULT_PRESETS[1].params };
