import { useEffect, useRef } from 'react';
import type { CarAudioEngine } from '../audio/dspEngine';
import { MIC_PROFILES } from '../audio/presets';
import type { CarAudioParams } from '../audio/types';

interface VisualizerProps {
  engine: CarAudioEngine | null;
  isPlaying: boolean;
  bypassed: boolean;
  params: CarAudioParams;
}

export function Visualizer({ engine, isPlaying, bypassed, params }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const meterDryRef = useRef<HTMLDivElement | null>(null);
  const meterWetRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const freqTicks = [
      { label: '60 Hz', pos: 0.1 },
      { label: '250 Hz', pos: 0.3 },
      { label: '1 kHz', pos: 0.54 },
      { label: '4 kHz', pos: 0.76 },
      { label: '12 kHz', pos: 0.93 },
    ];

    const dryData = new Uint8Array(128);
    const wetData = new Uint8Array(128);

    const drawFrame = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(300, Math.floor(rect.width));
      const height = Math.max(140, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Subtle background grid
      const padBottom = 24;
      const plotH = height - padBottom;
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const y = Math.round((plotH / 4) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      for (const tick of freqTicks) {
        const x = Math.round(tick.pos * width) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, plotH);
        ctx.stroke();
      }

      // Labels along bottom
      ctx.fillStyle = '#68717C';
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      for (const tick of freqTicks) {
        ctx.fillText(tick.label, tick.pos * width, height - 6);
      }

      const activeLive = Boolean(engine && isPlaying);
      let dryRms = 0;
      let wetRms = 0;

      if (activeLive && engine) {
        engine.dryAnalyser.getByteFrequencyData(dryData);
        engine.wetAnalyser.getByteFrequencyData(wetData);

        let dSum = 0;
        let wSum = 0;
        for (let i = 0; i < dryData.length; i++) {
          dSum += dryData[i] * dryData[i];
          wSum += wetData[i] * wetData[i];
        }
        dryRms = Math.min(1, Math.sqrt(dSum / dryData.length) / 170);
        wetRms = Math.min(1, Math.sqrt(wSum / wetData.length) / 170);

        const drawSpectrum = (bins: Uint8Array, color: string, fill: string | null) => {
          const count = 64;
          const pts: Array<[number, number]> = [];
          for (let i = 0; i < count; i++) {
            // Log-like bin mapping for natural musical spacing
            const t = i / (count - 1);
            const binIdx = Math.min(bins.length - 1, Math.floor(Math.pow(t, 1.85) * (bins.length - 2)));
            const v = bins[binIdx] / 255;
            const x = t * width;
            const y = plotH - v * (plotH - 12) - 2;
            pts.push([x, y]);
          }

          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = (pts[i][0] + pts[i + 1][0]) * 0.5;
            const yc = (pts[i][1] + pts[i + 1][1]) * 0.5;
            ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
          }
          ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
          ctx.strokeStyle = color;
          ctx.lineWidth = fill ? 2 : 1.5;
          ctx.stroke();

          if (fill) {
            ctx.lineTo(width, plotH);
            ctx.lineTo(0, plotH);
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
          }
        };

        drawSpectrum(dryData, 'rgba(154, 162, 172, 0.45)', null);

        const grad = ctx.createLinearGradient(0, 0, 0, plotH);
        if (bypassed) {
          grad.addColorStop(0, 'rgba(154, 162, 172, 0.22)');
          grad.addColorStop(1, 'rgba(154, 162, 172, 0.01)');
          drawSpectrum(wetData, '#9AA2AC', grad as unknown as string);
        } else {
          grad.addColorStop(0, 'rgba(229, 154, 56, 0.34)');
          grad.addColorStop(1, 'rgba(229, 154, 56, 0.02)');
          drawSpectrum(wetData, '#E59A38', grad as unknown as string);
        }
      } else {
        // Draw crisp theoretical car-cabin + mic transfer curve when idle
        const mic = MIC_PROFILES[params.micCharacter];
        const baselineY = plotH * 0.54;
        ctx.strokeStyle = 'rgba(154, 162, 172, 0.26)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, baselineY);
        ctx.lineTo(width, baselineY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        const steps = 96;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const freq = 20 * Math.pow(1000, t); // 20 Hz to 20 kHz log scale
          // Approximate dB curve matching our DSP filters
          let db = 0;
          // Sub roll-off & cabin bass bump
          if (freq < params.bassFreq * 0.65) {
            db -= (1 - freq / (params.bassFreq * 0.65)) * 12;
          }
          const bassDist = Math.log2(freq / params.bassFreq);
          db += Math.exp(-bassDist * bassDist * 1.9) * (params.bassBoost * 0.85);
          // Door mud + seat scoop + dash boxiness
          const boxNorm = params.cabinBoxiness / 100;
          db += Math.exp(-Math.pow(Math.log2(freq / 235), 2) * 3.0) * (boxNorm * 4.5);
          db -= Math.exp(-Math.pow(Math.log2(freq / 510), 2) * 2.5) * (1.2 + boxNorm * 2.2);
          db += Math.exp(-Math.pow(Math.log2(freq / 1360), 2) * 2.6) * (boxNorm * 3.6);
          // Mic HPF / Presence / LPF
          if (freq < mic.highpassFreq) {
            db -= Math.pow(Math.log2(mic.highpassFreq / freq), 1.3) * 5.2;
          }
          db += Math.exp(-Math.pow(Math.log2(freq / mic.presenceFreq), 2) * 3.2) * mic.presenceGain * 0.7;
          const effCut = Math.min(params.speakerCutoff, mic.lowpassFreq);
          if (freq > effCut * 0.78) {
            db -= Math.pow(Math.log2(freq / (effCut * 0.78)), 1.65) * 9.5;
          }

          const clamped = Math.max(-16, Math.min(14, db));
          const x = t * width;
          const y = baselineY - (clamped / 16) * (plotH * 0.42);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = bypassed ? '#68717C' : '#E59A38';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.lineTo(width, plotH);
        ctx.lineTo(0, plotH);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, plotH);
        grad.addColorStop(0, bypassed ? 'rgba(104, 113, 124, 0.14)' : 'rgba(229, 154, 56, 0.22)');
        grad.addColorStop(1, 'rgba(229, 154, 56, 0.0)');
        ctx.fillStyle = grad;
        ctx.fill();
      }

      if (meterDryRef.current) {
        meterDryRef.current.style.transform = `scaleX(${dryRms.toFixed(3)})`;
      }
      if (meterWetRef.current) {
        meterWetRef.current.style.transform = `scaleX(${wetRms.toFixed(3)})`;
      }

      if (activeLive) {
        rafRef.current = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();

    const handleResize = () => {
      if (!isPlaying) drawFrame();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [engine, isPlaying, bypassed, params]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9AA2AC]">
        <div className="flex items-center gap-3">
          <span className="font-medium text-[#ECEEF0]">
            {isPlaying ? 'Live Spectrum' : 'Cabin Frequency Curve'}
          </span>
          <span aria-hidden="true" className="text-[#4B535E]">·</span>
          <span className="text-[#9AA2AC]">
            {bypassed ? 'Bypassed (Studio Source)' : 'Inside Car + Mic'}
          </span>
        </div>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-3 bg-[#9AA2AC]/60" aria-hidden="true" />
            Original
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-3 bg-[#E59A38]" aria-hidden="true" />
            Cabin Mic
          </span>
        </div>
      </div>

      <div className="h-[176px] w-full overflow-hidden rounded-lg border border-[#242830] bg-[#111417] px-2 pt-2">
        <canvas ref={canvasRef} className="h-full w-full block" />
      </div>

      <div className="grid grid-cols-2 gap-4 pt-1">
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-[#9AA2AC]">
            <span>Input level</span>
            <span className="font-mono tabular-nums text-[#68717C]">{isPlaying ? 'Dry' : 'Idle'}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1F2329]">
            <div
              ref={meterDryRef}
              className="h-full w-full origin-left rounded-full bg-[#9AA2AC] transition-transform duration-75"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-[#9AA2AC]">
            <span>Output level</span>
            <span className="font-mono tabular-nums text-[#E59A38]">
              {isPlaying ? (bypassed ? 'Bypass' : 'Car Mic') : 'Idle'}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1F2329]">
            <div
              ref={meterWetRef}
              className={`h-full w-full origin-left rounded-full transition-transform duration-75 ${
                bypassed ? 'bg-[#9AA2AC]' : 'bg-[#E59A38]'
              }`}
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
