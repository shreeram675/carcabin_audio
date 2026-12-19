import type {
  AmbienceType,
  CarAudioParams,
  MicCharacter,
  PresetDefinition,
  VehicleType,
} from './types';

export interface VehicleProfile {
  label: string;
  shortLabel: string;
  cabinNote: string;
  tuning: Pick<
    CarAudioParams,
    | 'bassBoost'
    | 'bassFreq'
    | 'cabinBoxiness'
    | 'speakerDrive'
    | 'speakerCutoff'
    | 'cabinSize'
    | 'cabinBleed'
    | 'micCompression'
  >;
}

/**
 * Distinct interior & speaker acoustic profiles.
 * Selecting a car type updates cabin size, bass curve, door resonance,
 * warmth, and treble roll-off without disturbing your active ambience vibe.
 */
export const VEHICLE_PROFILES: Record<VehicleType, VehicleProfile> = {
  suv: {
    label: 'Full-Size SUV',
    shortLabel: 'SUV',
    cabinNote: 'Wide glass cabin, deep smooth bass',
    tuning: {
      bassBoost: 5.2,
      bassFreq: 54,
      cabinBoxiness: 18,
      speakerDrive: 9,
      speakerCutoff: 14800,
      cabinSize: 74,
      cabinBleed: 36,
      micCompression: 22,
    },
  },
  'luxury-sedan': {
    label: 'Luxury Sedan',
    shortLabel: 'Luxury',
    cabinNote: 'Double-glazed quiet cabin, silky highs',
    tuning: {
      bassBoost: 4.4,
      bassFreq: 58,
      cabinBoxiness: 12,
      speakerDrive: 5,
      speakerCutoff: 15800,
      cabinSize: 52,
      cabinBleed: 28,
      micCompression: 14,
    },
  },
  sedan: {
    label: 'Everyday Sedan',
    shortLabel: 'Sedan',
    cabinNote: 'Balanced factory 4-door stereo',
    tuning: {
      bassBoost: 5.0,
      bassFreq: 64,
      cabinBoxiness: 26,
      speakerDrive: 12,
      speakerCutoff: 13600,
      cabinSize: 42,
      cabinBleed: 42,
      micCompression: 26,
    },
  },
  coupe: {
    label: 'Sports Coupe',
    shortLabel: 'Coupe',
    cabinNote: 'Tight low roofline, punchy close kick',
    tuning: {
      bassBoost: 5.6,
      bassFreq: 60,
      cabinBoxiness: 22,
      speakerDrive: 14,
      speakerCutoff: 13800,
      cabinSize: 28,
      cabinBleed: 46,
      micCompression: 28,
    },
  },
  hatchback: {
    label: 'Bass Hatchback',
    shortLabel: 'Hatchback',
    cabinNote: 'Shared trunk sub boom, lively energy',
    tuning: {
      bassBoost: 8.6,
      bassFreq: 50,
      cabinBoxiness: 26,
      speakerDrive: 22,
      speakerCutoff: 12800,
      cabinSize: 46,
      cabinBleed: 48,
      micCompression: 40,
    },
  },
  vintage: {
    label: 'Classic Cruiser',
    shortLabel: 'Classic',
    cabinNote: 'Warm paper cones, nostalgic rounded top',
    tuning: {
      bassBoost: 4.0,
      bassFreq: 76,
      cabinBoxiness: 36,
      speakerDrive: 20,
      speakerCutoff: 10800,
      cabinSize: 38,
      cabinBleed: 48,
      micCompression: 30,
    },
  },
};

export const VEHICLE_ORDER: VehicleType[] = [
  'suv',
  'luxury-sedan',
  'sedan',
  'coupe',
  'hatchback',
  'vintage',
];

/**
 * Curated presets pairing each car type with the studio's best ambience vibes.
 * SUV Highway Cruise leads as the signature default.
 */
export const DEFAULT_PRESETS: PresetDefinition[] = [
  {
    id: 'suv-highway',
    name: 'SUV Highway Cruise',
    subtitle: 'Full-Size SUV · Night highway',
    vehicleClass: 'Full-Size SUV',
    micSummary: 'Field Mic',
    description:
      'Signature open rear-cabin depth, smooth effortless sub extension, crystal-clear balanced stereo, and a soothing highway hum underneath.',
    params: {
      vehicleType: 'suv',
      ...VEHICLE_PROFILES.suv.tuning,
      micCharacter: 'condenser',
      ambienceType: 'highway',
      ambienceLevel: 32,
      thunderLevel: 0,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'suv-storm',
    name: 'SUV Midnight Storm',
    subtitle: 'Full-Size SUV · Rain & thunder',
    vehicleClass: 'Full-Size SUV',
    micSummary: 'Field Mic',
    description:
      'Spacious SUV acoustics parked safely in a late-night downpour with heavy roof rain and deep rolling stereo thunder swells.',
    params: {
      vehicleType: 'suv',
      ...VEHICLE_PROFILES.suv.tuning,
      cabinSize: 64,
      micCharacter: 'condenser',
      ambienceType: 'thunderstorm',
      ambienceLevel: 50,
      thunderLevel: 52,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'luxury-rain',
    name: 'Luxury Rainy Night',
    subtitle: 'Luxury Sedan · Soft roof rain',
    vehicleClass: 'Luxury Sedan',
    micSummary: 'Field Mic',
    description:
      'Double-glazed quiet interior with silky highs, refined poised bass, soft rain pattering on glass, and a whisper of distant thunder.',
    params: {
      vehicleType: 'luxury-sedan',
      ...VEHICLE_PROFILES['luxury-sedan'].tuning,
      micCharacter: 'condenser',
      ambienceType: 'rain',
      ambienceLevel: 42,
      thunderLevel: 20,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'sedan-wipers',
    name: 'Wipers on Wet Glass',
    subtitle: 'Everyday Sedan · Rain & wipers',
    vehicleClass: 'Everyday Sedan',
    micSummary: 'Smartphone',
    description:
      'Warm balanced sedan speakers paired with steady night rain and slow muffled rubber windshield wipers sweeping around your music.',
    params: {
      vehicleType: 'sedan',
      ...VEHICLE_PROFILES.sedan.tuning,
      micCharacter: 'phone',
      ambienceType: 'wipers',
      ambienceLevel: 48,
      thunderLevel: 16,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'hatch-city',
    name: 'City Bass Cruise',
    subtitle: 'Bass Hatchback · Wet city rain',
    vehicleClass: 'Bass Hatchback',
    micSummary: 'Smartphone',
    description:
      'Deep symmetrical trunk subwoofer weight around 52 Hz with subtle cone warmth, light AGC breathing, and wet city street ambience.',
    params: {
      vehicleType: 'hatchback',
      ...VEHICLE_PROFILES.hatchback.tuning,
      micCharacter: 'phone',
      ambienceType: 'city-rain',
      ambienceLevel: 36,
      thunderLevel: 0,
      mix: 100,
      outputGain: 0.98,
    },
  },
  {
    id: 'coupe-coastal',
    name: 'Coastal Overlook',
    subtitle: 'Sports Coupe · Ocean surf waves',
    vehicleClass: 'Sports Coupe',
    micSummary: 'Field Mic',
    description:
      'Intimate coupe acoustics parked overlooking the water with a cracked window, wrapped in slow stereo ocean waves and soft breeze.',
    params: {
      vehicleType: 'coupe',
      ...VEHICLE_PROFILES.coupe.tuning,
      micCharacter: 'condenser',
      ambienceType: 'coastal',
      ambienceLevel: 46,
      thunderLevel: 0,
      mix: 100,
      outputGain: 1.0,
    },
  },
  {
    id: 'classic-crickets',
    name: 'Summer Night Crickets',
    subtitle: 'Classic Cruiser · Still evening',
    vehicleClass: 'Classic Cruiser',
    micSummary: 'Warm Memo',
    description:
      'Nostalgic warm vintage midrange and softened highs paired with a quiet summer evening chorus of distant pulsing crickets.',
    params: {
      vehicleType: 'vintage',
      ...VEHICLE_PROFILES.vintage.tuning,
      micCharacter: 'voicememo',
      ambienceType: 'summer-night',
      ambienceLevel: 42,
      thunderLevel: 10,
      mix: 100,
      outputGain: 1.02,
    },
  },
  {
    id: 'sedan-clean',
    name: 'Clean Sedan Stereo',
    subtitle: 'Everyday Sedan · Pure cabin',
    vehicleClass: 'Everyday Sedan',
    micSummary: 'Smartphone',
    description:
      'Pure balanced car speaker acoustics with zero background ambience — ideal for podcasts, videos, or checking a mix on car speakers.',
    params: {
      vehicleType: 'sedan',
      ...VEHICLE_PROFILES.sedan.tuning,
      micCharacter: 'phone',
      ambienceType: 'none',
      ambienceLevel: 0,
      thunderLevel: 0,
      mix: 100,
      outputGain: 1.0,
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

export const DEFAULT_PARAMS: CarAudioParams = { ...DEFAULT_PRESETS[0].params };
