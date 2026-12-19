import { Trash2 } from 'lucide-react';
import { AMBIENCE_OPTIONS, MIC_PROFILES, SEAT_POSITIONS } from '../audio/presets';
import type { CarAudioParams, PresetDefinition } from '../audio/types';

interface PresetGridProps {
  presets: PresetDefinition[];
  activePresetId: string;
  onSelectPreset: (preset: PresetDefinition) => void;
  onDeleteCustomPreset: (id: string) => void;
}

function buildMiniCurvePath(params: CarAudioParams): string {
  const mic = MIC_PROFILES[params.micCharacter];
  const points: string[] = [];
  const w = 180;
  const h = 42;
  const base = 24;
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const freq = 20 * Math.pow(1000, t);
    let db = 0;
    const subCut = 29 + (1 - params.cabinSize / 100) * 18;
    if (freq < subCut * 1.1) {
      db -= (1 - freq / (subCut * 1.1)) * 10;
    }
    const effBass = Math.min(10.5, params.bassBoost * 0.78);
    const bassDist = Math.log2(freq / params.bassFreq);
    db += Math.exp(-bassDist * bassDist * 1.35) * (effBass * 0.8);
    const boxNorm = params.cabinBoxiness / 100;
    db += Math.exp(-Math.pow(Math.log2(freq / 215), 2) * 2.2) * (boxNorm * 3.1);
    db -= Math.exp(-Math.pow(Math.log2(freq / 460), 2) * 1.9) * (0.6 + boxNorm * 2.1);
    db += Math.exp(-Math.pow(Math.log2(freq / 1480), 2) * 2.0) * (boxNorm * 2.2);
    if (freq < mic.highpassFreq) {
      db -= Math.pow(Math.log2(mic.highpassFreq / freq), 1.2) * 4.5;
    }
    db += Math.exp(-Math.pow(Math.log2(freq / mic.boxFreq), 2) * 2.2) * mic.boxGain * 0.7;
    db += Math.exp(-Math.pow(Math.log2(freq / mic.presenceFreq), 2) * 2.4) * mic.presenceGain * 0.85;
    const effCut = Math.min(params.speakerCutoff, mic.lowpassFreq);
    if (freq > effCut * 0.82) {
      db -= Math.pow(Math.log2(freq / (effCut * 0.82)), 1.55) * 8.2;
    }
    const y = base - (Math.max(-12, Math.min(11, db)) / 13) * 15;
    const x = t * w;
    points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

export function PresetGrid({
  presets,
  activePresetId,
  onSelectPreset,
  onDeleteCustomPreset,
}: PresetGridProps) {
  return (
    <section className="mx-auto max-w-[1320px] px-5 py-10 sm:px-8 space-y-8">
      <div className="max-w-2xl space-y-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-[#ECEEF0] text-balance">
          Car Cabin &amp; Microphone Presets
        </h1>
        <p className="text-[15px] leading-relaxed text-[#9AA2AC]">
          Every preset combines a distinct interior speaker resonance, glass reflection size, seat perspective, microphone capsule curve, and optional ambience bed. Select any preset to load it into the Studio and bake it into your Chrome extension download.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {presets.map((preset) => {
          const isSelected = activePresetId === preset.id;
          return (
            <div
              key={preset.id}
              className={`group flex flex-col justify-between rounded-xl border p-6 transition-colors ${
                isSelected
                  ? 'border-[#E59A38] bg-[#181B20]'
                  : 'border-[#242830] bg-[#14171B] hover:border-[#3A414C]'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h2 className="font-display text-lg font-semibold text-[#ECEEF0] truncate">
                      {preset.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#9AA2AC]">
                      <span>{preset.vehicleClass}</span>
                      <span aria-hidden="true">·</span>
                      <span>{preset.micSummary}</span>
                    </div>
                  </div>
                  {preset.isCustom && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomPreset(preset.id)}
                      aria-label={`Delete ${preset.name}`}
                      className="rounded-md p-1.5 text-[#68717C] transition-colors hover:bg-[#23272E] hover:text-[#ECEEF0]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Frequency profile sparkline */}
                <div className="rounded-lg bg-[#0F1215] px-3 py-2.5 border border-[#20242B]">
                  <svg viewBox="0 0 180 42" className="h-10 w-full overflow-visible" aria-hidden="true">
                    <line x1="0" y1="24" x2="180" y2="24" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                    <path
                      d={buildMiniCurvePath(preset.params)}
                      fill="none"
                      stroke={isSelected ? '#E59A38' : '#7E8894'}
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>

                <p className="text-sm leading-relaxed text-[#9AA2AC]">{preset.description}</p>
              </div>

              <div className="mt-6 flex items-center justify-between gap-3 border-t border-[#22262C] pt-4">
                <div className="font-mono text-[11px] tabular-nums text-[#7C8590]">
                  +{preset.params.bassBoost.toFixed(1)} dB · {SEAT_POSITIONS[preset.params.seatPosition].label} · {AMBIENCE_OPTIONS[preset.params.ambienceType].label}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectPreset(preset)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-[#E59A38] text-[#0E1012]'
                      : 'bg-[#22262C] text-[#ECEEF0] hover:bg-[#2E343D]'
                  }`}
                >
                  {isSelected ? 'Loaded' : 'Use Preset'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
