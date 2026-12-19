export type VehicleType =
  | 'suv'
  | 'luxury-sedan'
  | 'sedan'
  | 'coupe'
  | 'hatchback'
  | 'vintage';

export type MicCharacter = 'phone' | 'voicememo' | 'condenser';

export type AmbienceType =
  | 'none'
  | 'rain'
  | 'thunderstorm'
  | 'wipers'
  | 'city-rain'
  | 'highway'
  | 'coastal'
  | 'summer-night'
  | 'parked';

export type AudioSourceMode = 'demo' | 'file' | 'tab' | 'mic';

export type AppView = 'studio' | 'presets' | 'code' | 'guide';

export interface CarAudioParams {
  /** Vehicle interior & speaker architecture */
  vehicleType: VehicleType;
  /** Pressure-vessel cabin bass boost in dB (0 to 14) */
  bassBoost: number;
  /** Center frequency for cabin bass resonance in Hz (48 to 110) */
  bassFreq: number;
  /** Boxy door-panel cavity resonance (0 to 100) */
  cabinBoxiness: number;
  /** Paper-cone saturation & door-trim rattle (0 to 100) */
  speakerDrive: number;
  /** Off-axis speaker high-frequency roll-off in Hz (6000 to 16000) */
  speakerCutoff: number;
  /** Early reflection density & IR decay length (0 to 100) */
  cabinSize: number;
  /** Symmetrical stereo cabin bleed / crossfeed (0 to 100) */
  cabinBleed: number;
  /** Microphone capsule EQ & bandwidth profile */
  micCharacter: MicCharacter;
  /** Microphone AGC / limiter pumping (0 to 100) */
  micCompression: number;
  /** Ambient background vibe scene */
  ambienceType: AmbienceType;
  /** Ambient scene volume level (0 to 100) */
  ambienceLevel: number;
  /** Independent distant rolling thunder layer (0 to 100) */
  thunderLevel: number;
  /** Wet/dry blend of car cabin effect (0 to 100) */
  mix: number;
  /** Output master gain (0 to 1.5) */
  outputGain: number;
}

export interface PresetDefinition {
  id: string;
  name: string;
  subtitle: string;
  vehicleClass: string;
  micSummary: string;
  description: string;
  params: CarAudioParams;
  isCustom?: boolean;
}

export interface DemoTrackInfo {
  id: string;
  title: string;
  genre: string;
  bpm: number;
  durationSec: number;
  description: string;
}
