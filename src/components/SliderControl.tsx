interface SliderControlProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue: string;
  hint?: string;
  onChange: (value: number) => void;
}

export function SliderControl({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  displayValue,
  hint,
  onChange,
}: SliderControlProps) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-[#DDE1E6]">
          {label}
        </label>
        <span className="font-mono text-xs font-medium tabular-nums text-[#E59A38]">
          {displayValue}
        </span>
      </div>
      <div className="relative flex items-center">
        <div
          className="pointer-events-none absolute left-0 h-1 rounded-full bg-[#E59A38]"
          style={{ width: `${pct}%` }}
          aria-hidden="true"
        />
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="studio-slider relative z-10"
        />
      </div>
      {hint && <p className="text-[11px] leading-snug text-[#6E7782]">{hint}</p>}
    </div>
  );
}
