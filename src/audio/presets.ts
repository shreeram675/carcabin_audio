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
      bassBoost: 7.5,
      bassFreq: 66,
      cabinBoxiness: 34,
      speakerDrive: 18,
      speakerCutoff: 10800,
      cabinSize: 78,
      cabinBleed: 44,
      micCompression: 30,
    },
  },
  'luxury-sedan': {
    label: 'Luxury Sedan',
    shortLabel: 'Luxury',
    cabinNote: 'Double-glazed quiet cabin, silky highs',
    tuning: {
      bassBoost: 6.2,
      bassFreq: 64,
      cabinBoxiness: 24,
      speakerDrive: 10,
      speakerCutoff: 12200,
      cabinSize: 56,
      cabinBleed: 34,
      micCompression: 20,
    },
  },
  sedan: {
    label: 'Everyday Sedan',
    shortLabel: 'Sedan',
    cabinNote: 'Balanced factory 4-door stereo',
    tuning: {
      bassBoost: 7.0,
      bassFreq: 76,
      cabinBoxiness: 46,
      speakerDrive: 24,
      speakerCutoff: 9600,
      cabinSize: 46,
      cabinBleed: 50,
      micCompression: 36,
    },
  },
  coupe: {
    label: 'Sports Coupe',
    shortLabel: 'Coupe',
    cabinNote: 'Tight low roofline, punchy close kick',
    tuning: {
      bassBoost: 7.8,
      bassFreq: 70,
      cabinBoxiness: 40,
      speakerDrive: 26,
      speakerCutoff: 10200,
      cabinSize: 30,
      cabinBleed: 54,
      micCompression: 38,
    },
  },
  hatchback: {
    label: 'Bass Hatchback',
    shortLabel: 'Hatchback',
    cabinNote: 'Shared trunk sub boom, lively energy',
    tuning: {
      bassBoost: 10.5,
      bassFreq: 58,
      cabinBoxiness: 44,
      speakerDrive: 36,
      speakerCutoff: 9200,
      cabinSize: 52,
      cabinBleed: 56,
      micCompression: 48,
    },
  },
  vintage: {
    label: 'Classic Cruiser',
    shortLabel: 'Classic',
    cabinNote: 'Warm paper cones, nostalgic rounded top',
    tuning: {
      bassBoost: 5.5,
      bassFreq: 88,
      cabinBoxiness: 62,
      speakerDrive: 34,
      speakerCutoff: 7600,
      cabinSize: 40,
      cabinBleed: 56,
      micCompression: 40,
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
      ambienceLevel: 44,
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
      cabinSize: 70,
      micCharacter: 'condenser',
      ambienceType: 'thunderstorm',
      ambienceLevel: 58,
      thunderLevel: 60,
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
    description: 'Clear 62 Hz–10.2 kHz cabin capture with forward dash presence and even stereo',
    highpassFreq: 62,
    presenceFreq: 3600,
    presenceGain: 2.4,
    presenceQ: 0.9,
    boxFreq: 780,
    boxGain: 2.2,
    lowpassFreq: 10200,
    stereoWidth: 0.72,
  },
  voicememo: {
    label: 'Warm Memo Mic',
    shortLabel: 'Warm Memo',
    description: 'Cozy rounded highs and unmistakable warm car-cabin midrange',
    highpassFreq: 98,
    presenceFreq: 2800,
    presenceGain: 2.2,
    presenceQ: 0.85,
    boxFreq: 680,
    boxGain: 3.0,
    lowpassFreq: 7800,
    stereoWidth: 0.56,
  },
  condenser: {
    label: 'Studio Field Mic',
    shortLabel: 'Field Mic',
    description: 'Full-range wide stereo cabin capture with deep bass and natural car air roll-off',
    highpassFreq: 34,
    presenceFreq: 4200,
    presenceGain: 1.8,
    presenceQ: 0.82,
    boxFreq: 440,
    boxGain: 1.4,
    lowpassFreq: 12200,
    stereoWidth: 0.9,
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
