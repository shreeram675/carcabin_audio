import {
  CloudLightning,
  CloudRain,
  Download,
  FileAudio,
  Mic,
  MonitorSpeaker,
  Pause,
  Play,
  RotateCcw,
  Save,
  Square,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_TRACKS, renderDemoTrack } from './audio/demoTracks';
import { CarAudioEngine, renderCarWav } from './audio/dspEngine';
import {
  AMBIENCE_OPTIONS,
  AMBIENCE_ORDER,
  DEFAULT_PARAMS,
  DEFAULT_PRESETS,
  MIC_PROFILES,
  VEHICLE_ORDER,
  VEHICLE_PROFILES,
} from './audio/presets';
import type {
  AmbienceType,
  AppView,
  AudioSourceMode,
  CarAudioParams,
  MicCharacter,
  PresetDefinition,
  VehicleType,
} from './audio/types';
import { ExtensionInspector } from './components/ExtensionInspector';
import { InstallGuide } from './components/InstallGuide';
import { PresetGrid } from './components/PresetGrid';
import { SliderControl } from './components/SliderControl';
import { TopBar } from './components/TopBar';
import { Visualizer } from './components/Visualizer';
import { downloadExtensionZip } from './extension/generateExtension';

const CUSTOM_PRESETS_KEY = 'cabinmic_custom_presets_v3';

function loadCustomPresets(): PresetDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('studio');
  const [customPresets, setCustomPresets] = useState<PresetDefinition[]>(loadCustomPresets);
  const [activePresetId, setActivePresetId] = useState<string>(DEFAULT_PRESETS[0].id);
  const [params, setParams] = useState<CarAudioParams>(DEFAULT_PARAMS);

  // Audio playback state
  const [sourceMode, setSourceMode] = useState<AudioSourceMode>('demo');
  const [selectedDemoId, setSelectedDemoId] = useState<string>(DEMO_TRACKS[0].id);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedDuration, setUploadedDuration] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isVibeSolo, setIsVibeSolo] = useState<boolean>(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState<boolean>(false);
  const [bypassed, setBypassed] = useState<boolean>(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Export & preset saving state
  const [isDownloadingExt, setIsDownloadingExt] = useState<boolean>(false);
  const [isExportingWav, setIsExportingWav] = useState<boolean>(false);
  const [savingPresetName, setSavingPresetName] = useState<string>('');
  const [showSaveInput, setShowSaveInput] = useState<boolean>(false);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Audio graph refs
  const ctxRef = useRef<AudioContext | null>(null);
  const engineRef = useRef<CarAudioEngine | null>(null);
  const bufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const streamNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const demoBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const uploadedBufferRef = useRef<AudioBuffer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allPresets = useMemo(() => [...DEFAULT_PRESETS, ...customPresets], [customPresets]);
  const activePresetName = useMemo(() => {
    const found = allPresets.find((p) => p.id === activePresetId);
    return found ? found.name : 'Custom Tuning';
  }, [allPresets, activePresetId]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      // Storage unavailable
    }
  }, [customPresets]);

  const ensureEngine = useCallback(() => {
    if (!ctxRef.current) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctxRef.current = new AudioCtx();
    }
    if (!engineRef.current) {
      const engine = new CarAudioEngine(ctxRef.current, params);
      engine.output.connect(ctxRef.current.destination);
      engine.setBypassed(bypassed);
      engineRef.current = engine;
    }
    if (ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return { ctx: ctxRef.current, engine: engineRef.current };
  }, [params, bypassed]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.applyParams(params);
    }
  }, [params]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setBypassed(bypassed);
    }
  }, [bypassed]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setAmbienceActive(isPlaying);
      engineRef.current.setVibeSolo(isVibeSolo);
    }
  }, [isPlaying, isVibeSolo]);

  const stopAllSources = useCallback(() => {
    if (bufferSourceRef.current) {
      try {
        bufferSourceRef.current.stop();
        bufferSourceRef.current.disconnect();
      } catch {
        // Already stopped
      }
      bufferSourceRef.current = null;
    }
    if (streamNodeRef.current) {
      try {
        streamNodeRef.current.disconnect();
      } catch {
        // Already disconnected
      }
      streamNodeRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsPlaying(false);
    setIsVibeSolo(false);
    if (engineRef.current) {
      engineRef.current.setAmbienceActive(false);
      engineRef.current.setVibeSolo(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAllSources();
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, [stopAllSources]);

  const handleToggleVibeSolo = useCallback(() => {
    setAudioError(null);
    if (isVibeSolo && !isPlaying) {
      setIsVibeSolo(false);
      if (engineRef.current) engineRef.current.setVibeSolo(false);
      return;
    }
    if (params.ambienceType === 'none' && params.thunderLevel === 0) {
      setActivePresetId('custom');
      setParams((prev) => ({
        ...prev,
        ambienceType: 'thunderstorm',
        ambienceLevel: 54,
        thunderLevel: 52,
      }));
    }
    const { engine } = ensureEngine();
    setBypassed(false);
    setIsVibeSolo(true);
    engine.setVibeSolo(true);
  }, [ensureEngine, isVibeSolo, isPlaying, params.ambienceType, params.thunderLevel]);

  const startDemoTrack = useCallback(
    async (trackId: string) => {
      setAudioError(null);
      stopAllSources();
      setIsLoadingAudio(true);
      try {
        const { ctx, engine } = ensureEngine();
        let buffer = demoBuffersRef.current.get(trackId);
        if (!buffer) {
          buffer = await renderDemoTrack(trackId, ctx.sampleRate);
          demoBuffersRef.current.set(trackId, buffer);
        }
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.connect(engine.input);
        src.start(0);
        bufferSourceRef.current = src;
        engine.setAmbienceActive(true);
        setIsPlaying(true);
      } catch (err) {
        setAudioError(err instanceof Error ? err.message : 'Unable to start demo playback.');
      } finally {
        setIsLoadingAudio(false);
      }
    },
    [ensureEngine, stopAllSources]
  );

  const startUploadedPlayback = useCallback(async () => {
    if (!uploadedBufferRef.current) {
      setAudioError('Upload an audio file first.');
      return;
    }
    setAudioError(null);
    stopAllSources();
    const { ctx, engine } = ensureEngine();
    const src = ctx.createBufferSource();
    src.buffer = uploadedBufferRef.current;
    src.loop = true;
    src.connect(engine.input);
    src.start(0);
    bufferSourceRef.current = src;
    engine.setAmbienceActive(true);
    setIsPlaying(true);
  }, [ensureEngine, stopAllSources]);

  const startTabCapture = useCallback(async () => {
    setAudioError(null);
    stopAllSources();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setAudioError('Your browser does not support tab audio capture. Download the Chrome extension to process any tab.');
      return;
    }
    setIsLoadingAudio(true);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        setAudioError('No audio track was shared. Be sure to select "Also share tab audio" in the Chrome picker.');
        return;
      }
      const { ctx, engine } = ensureEngine();
      const node = ctx.createMediaStreamSource(stream);
      node.connect(engine.input);
      streamRef.current = stream;
      streamNodeRef.current = node;
      engine.setAmbienceActive(true);
      setIsPlaying(true);

      audioTracks[0].addEventListener('ended', () => {
        stopAllSources();
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tab capture cancelled.';
      if (!msg.toLowerCase().includes('cancel') && !msg.toLowerCase().includes('denied')) {
        setAudioError(msg);
      }
    } finally {
      setIsLoadingAudio(false);
    }
  }, [ensureEngine, stopAllSources]);

  const startMicCapture = useCallback(async () => {
    setAudioError(null);
    stopAllSources();
    if (!navigator.mediaDevices?.getUserMedia) {
      setAudioError('Microphone access is not available in this browser.');
      return;
    }
    setIsLoadingAudio(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const { ctx, engine } = ensureEngine();
      const node = ctx.createMediaStreamSource(stream);
      node.connect(engine.input);
      streamRef.current = stream;
      streamNodeRef.current = node;
      engine.setAmbienceActive(true);
      setIsPlaying(true);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Could not access microphone.');
    } finally {
      setIsLoadingAudio(false);
    }
  }, [ensureEngine, stopAllSources]);

  const handleTogglePlay = async () => {
    if (isPlaying) {
      stopAllSources();
      return;
    }
    if (sourceMode === 'demo') await startDemoTrack(selectedDemoId);
    else if (sourceMode === 'file') await startUploadedPlayback();
    else if (sourceMode === 'tab') await startTabCapture();
    else if (sourceMode === 'mic') await startMicCapture();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioError(null);
    stopAllSources();
    setIsLoadingAudio(true);
    try {
      const { ctx } = ensureEngine();
      const ab = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      uploadedBufferRef.current = decoded;
      setUploadedFileName(file.name);
      setUploadedDuration(decoded.duration);
      setSourceMode('file');
      const { engine } = ensureEngine();
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.loop = true;
      src.connect(engine.input);
      src.start(0);
      bufferSourceRef.current = src;
      engine.setAmbienceActive(true);
      setIsPlaying(true);
    } catch {
      setAudioError('Could not decode this audio file. Try MP3, WAV, OGG, or M4A.');
    } finally {
      setIsLoadingAudio(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSelectSourceMode = (mode: AudioSourceMode) => {
    if (mode === sourceMode) return;
    stopAllSources();
    setAudioError(null);
    setSourceMode(mode);
  };

  const handleSelectDemo = (trackId: string) => {
    setSelectedDemoId(trackId);
    setSourceMode('demo');
    if (isPlaying && sourceMode === 'demo') {
      startDemoTrack(trackId);
    }
  };

  const updateParam = <K extends keyof CarAudioParams>(key: K, value: CarAudioParams[K]) => {
    setActivePresetId('custom');
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const handleSelectAmbience = (type: AmbienceType) => {
    setActivePresetId('custom');
    setParams((prev) => ({
      ...prev,
      ambienceType: type,
      ambienceLevel: type === 'none' ? 0 : prev.ambienceLevel > 0 ? prev.ambienceLevel : 46,
    }));
  };

  const handleSelectVehicleType = (vehicleType: VehicleType) => {
    const profile = VEHICLE_PROFILES[vehicleType];
    setActivePresetId('custom');
    setParams((prev) => ({
      ...prev,
      vehicleType,
      ...profile.tuning,
    }));
    showNotice(`Car type: ${profile.label}`);
  };

  const handleSelectPreset = (preset: PresetDefinition, jumpToStudio = false) => {
    setActivePresetId(preset.id);
    setParams({ ...preset.params });
    if (jumpToStudio) setActiveView('studio');
    showNotice(`Loaded preset: ${preset.name}`);
  };

  const handleResetParams = () => {
    setActivePresetId(DEFAULT_PRESETS[0].id);
    setParams({ ...DEFAULT_PRESETS[0].params });
    showNotice('Reset to SUV Highway Cruise');
  };

  const handleSaveCustomPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = savingPresetName.trim();
    if (!trimmed) return;
    const id = `custom-${Date.now()}`;
    const newPreset: PresetDefinition = {
      id,
      name: trimmed,
      subtitle: `${VEHICLE_PROFILES[params.vehicleType].shortLabel} · ${AMBIENCE_OPTIONS[params.ambienceType].shortLabel}`,
      vehicleClass: VEHICLE_PROFILES[params.vehicleType].label,
      micSummary: MIC_PROFILES[params.micCharacter].shortLabel,
      description: 'User-tuned balanced stereo car acoustics profile saved locally in your browser.',
      params: { ...params },
      isCustom: true,
    };
    setCustomPresets((prev) => [...prev, newPreset]);
    setActivePresetId(id);
    setSavingPresetName('');
    setShowSaveInput(false);
    showNotice(`Saved custom preset: ${trimmed}`);
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
    if (activePresetId === id) {
      setActivePresetId(DEFAULT_PRESETS[0].id);
      setParams({ ...DEFAULT_PRESETS[0].params });
    }
  };

  const handleDownloadExtension = async () => {
    setIsDownloadingExt(true);
    try {
      await downloadExtensionZip(params, activePresetId, activePresetName);
      showNotice(`Downloaded cabinmic-chrome-extension.zip v1.5.1 (${activePresetName})`);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Failed to build extension zip.');
    } finally {
      setIsDownloadingExt(false);
    }
  };

  const handleExportWav = async () => {
    if (sourceMode === 'tab' || sourceMode === 'mic') {
      showNotice('Switch to Demo Track or Upload Audio to export a processed WAV file.');
      return;
    }
    setIsExportingWav(true);
    setAudioError(null);
    try {
      let buffer: AudioBuffer | null | undefined = null;
      let fileBase = 'cabinmic-recording';
      if (sourceMode === 'file' && uploadedBufferRef.current) {
        buffer = uploadedBufferRef.current;
        fileBase = (uploadedFileName || 'audio').replace(/\.[^.]+$/, '') + '-car-vibe';
      } else {
        const sr = ctxRef.current?.sampleRate || 44100;
        buffer = demoBuffersRef.current.get(selectedDemoId);
        if (!buffer) {
          buffer = await renderDemoTrack(selectedDemoId, sr);
          demoBuffersRef.current.set(selectedDemoId, buffer);
        }
        fileBase = `${selectedDemoId}-car-vibe`;
      }
      const wavBlob = await renderCarWav(buffer, params);
      const url = URL.createObjectURL(wavBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileBase}.wav`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showNotice(`Exported ${fileBase}.wav`);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Failed to export processed WAV.');
    } finally {
      setIsExportingWav(false);
    }
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-[#0E1012] text-[#ECEEF0] flex flex-col">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onDownloadExtension={handleDownloadExtension}
        isDownloading={isDownloadingExt}
      />

      {/* Mobile navigation strip */}
      <div className="flex md:hidden items-center gap-1 border-b border-[#23272E] bg-[#111417] px-3 py-2 overflow-x-auto">
        {(
          [
            { id: 'studio', label: 'Studio' },
            { id: 'presets', label: 'Presets' },
            { id: 'code', label: 'Code' },
            { id: 'guide', label: 'Install' },
          ] as Array<{ id: AppView; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveView(item.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
              activeView === item.id
                ? 'bg-[#222730] text-[#E59A38]'
                : 'text-[#9AA2AC] hover:text-[#ECEEF0]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {notice && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-lg border border-[#3B424D] bg-[#191D23] px-4 py-2.5 text-xs font-medium text-[#ECEEF0] shadow-xl"
        >
          {notice}
        </div>
      )}

      <main className="flex-1">
        {activeView === 'studio' && (
          <div className="mx-auto max-w-[1320px] px-5 pb-16 pt-6 sm:px-8 space-y-8">
            {/* Hero Banner */}
            <section className="relative overflow-hidden rounded-xl border border-[#242830] bg-[#14171B]">
              {!heroImgFailed && (
                <img
                  src="/src/assets/images/cabin_interior_dusk_1797704748038.jpg"
                  alt="Inside a dark car cabin at dusk with amber instrument cluster lighting and rain on the glass"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-50"
                />
              )}
              <div className="relative z-10 bg-gradient-to-r from-[#0E1012]/95 via-[#0E1012]/80 to-[#0E1012]/35 px-6 py-8 sm:px-9 sm:py-10">
                <div className="max-w-2xl space-y-3">
                  <p className="text-xs font-medium text-[#E59A38]">
                    Chrome Extension Builder · Balanced Stereo &amp; Live Ambience
                  </p>
                  <h1 className="font-display text-3xl font-semibold tracking-tight text-[#ECEEF0] sm:text-[40px] sm:leading-[1.08] text-balance">
                    Turn any tab into a late-night car ride.
                  </h1>
                  <p className="max-w-xl text-[15px] leading-relaxed text-[#C2C8D0]">
                    Warm, evenly balanced stereo car acoustics wrapped in soft rain, rolling distant thunder, windshield wipers, wet city streets, coastal waves, or summer night crickets.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSourceMode('demo');
                        if (isPlaying) stopAllSources();
                        else startDemoTrack(selectedDemoId);
                      }}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#ECEEF0] px-4 py-2 text-sm font-semibold text-[#0E1012] transition-colors hover:bg-white whitespace-nowrap"
                    >
                      {isPlaying && sourceMode === 'demo' ? (
                        <>
                          <Pause className="h-4 w-4" aria-hidden="true" />
                          <span>Stop Audition</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-4 w-4" aria-hidden="true" />
                          <span>Play Live Demo</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleVibeSolo}
                      className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                        isVibeSolo && !isPlaying
                          ? 'border-[#E59A38] bg-[#E59A38]/15 text-[#FCE7C3]'
                          : 'border-[#383F49] bg-[#14171B]/80 text-[#ECEEF0] hover:bg-[#1E232A]'
                      }`}
                    >
                      <CloudRain className="h-4 w-4" aria-hidden="true" />
                      <span>{isVibeSolo && !isPlaying ? 'Stop Rain & Vibe' : 'Preview Vibe Alone'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView('code')}
                      className="px-2 py-2 text-sm font-medium text-[#C2C8D0] underline-offset-4 hover:text-[#ECEEF0] hover:underline whitespace-nowrap"
                    >
                      Inspect code
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Primary Studio Split */}
            <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-12">
              {/* LEFT: Source Deck + Transport + Visualizer + Background Vibe Mixer */}
              <div className="space-y-6 lg:col-span-7">
                <section className="rounded-xl border border-[#242830] bg-[#14171B] p-5 sm:p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-semibold text-[#ECEEF0]">
                      Audio Source
                    </h2>
                    <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#0F1215] p-1 border border-[#22262C]">
                      {(
                        [
                          { id: 'demo', label: 'Demo Tracks', Icon: FileAudio },
                          { id: 'file', label: 'Upload File', Icon: Upload },
                          { id: 'tab', label: 'Browser Tab', Icon: MonitorSpeaker },
                          { id: 'mic', label: 'Live Mic', Icon: Mic },
                        ] as const
                      ).map(({ id, label, Icon }) => {
                        const active = sourceMode === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => handleSelectSourceMode(id)}
                            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                              active
                                ? 'bg-[#22272F] text-[#ECEEF0]'
                                : 'text-[#8C95A0] hover:text-[#ECEEF0]'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {sourceMode === 'demo' && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {DEMO_TRACKS.map((track) => {
                        const selected = selectedDemoId === track.id;
                        return (
                          <button
                            key={track.id}
                            type="button"
                            onClick={() => handleSelectDemo(track.id)}
                            className={`flex flex-col items-start rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                              selected
                                ? 'border-[#E59A38] bg-[#1C1F24]'
                                : 'border-[#23272E] bg-[#111417] hover:border-[#373E49]'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <span className="text-sm font-medium text-[#ECEEF0] truncate">
                                {track.title}
                              </span>
                              <span className="font-mono text-[11px] tabular-nums text-[#7E8894] shrink-0">
                                {track.bpm} BPM
                              </span>
                            </div>
                            <span className="text-xs text-[#8D96A1]">{track.genre}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {sourceMode === 'file' && (
                    <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-dashed border-[#343B46] bg-[#111417] p-5 sm:flex-row sm:items-center">
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-medium text-[#ECEEF0] truncate">
                          {uploadedFileName || 'Drop or pick an audio file to test'}
                        </p>
                        <p className="text-xs text-[#8C95A0]">
                          {uploadedDuration
                            ? `Loaded locally · ${formatTime(uploadedDuration)} · balanced stereo processing`
                            : 'Supports MP3, WAV, OGG, M4A, or FLAC. Processed locally in your browser.'}
                        </p>
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="audio/*"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 rounded-md border border-[#343B46] bg-[#1B2026] px-3.5 py-2 text-xs font-medium text-[#ECEEF0] transition-colors hover:bg-[#252B33] whitespace-nowrap shrink-0"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{uploadedFileName ? 'Replace File' : 'Choose Audio'}</span>
                      </button>
                    </div>
                  )}

                  {sourceMode === 'tab' && (
                    <div className="rounded-lg border border-[#242830] bg-[#111417] p-4 text-sm text-[#9AA2AC] space-y-1.5">
                      <p className="font-medium text-[#ECEEF0]">Preview another Chrome tab live</p>
                      <p className="text-xs leading-relaxed">
                        Click <span className="text-[#ECEEF0]">Capture Tab Audio</span> below, pick a tab playing YouTube or Spotify, and check <span className="text-[#ECEEF0]">Also share tab audio</span>. Download the extension for one-click toolbar activation.
                      </p>
                    </div>
                  )}

                  {sourceMode === 'mic' && (
                    <div className="rounded-lg border border-[#242830] bg-[#111417] p-4 text-sm text-[#9AA2AC] space-y-1.5">
                      <p className="font-medium text-[#ECEEF0]">Speak through the car cabin</p>
                      <p className="text-xs leading-relaxed">
                        Put on headphones first to avoid feedback, then click <span className="text-[#ECEEF0]">Start Live Mic</span> to hear your voice blended cleanly with the cabin acoustics and rain/thunder vibe.
                      </p>
                    </div>
                  )}

                  {audioError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
                    >
                      {audioError}
                    </div>
                  )}

                  {/* Transport & A/B Bypass */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#22262C] pt-5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        disabled={isLoadingAudio}
                        className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                          isPlaying
                            ? 'bg-[#262C35] text-[#ECEEF0] hover:bg-[#313945]'
                            : 'bg-[#E59A38] text-[#0E1012] hover:bg-[#EEAC52]'
                        }`}
                      >
                        {isPlaying ? (
                          <>
                            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            <span>{sourceMode === 'tab' || sourceMode === 'mic' ? 'Stop Capture' : 'Stop'}</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            <span>
                              {isLoadingAudio
                                ? 'Loading...'
                                : sourceMode === 'tab'
                                  ? 'Capture Tab Audio'
                                  : sourceMode === 'mic'
                                    ? 'Start Live Mic'
                                    : 'Play'}
                            </span>
                          </>
                        )}
                      </button>

                      <div className="inline-flex items-center rounded-lg border border-[#282D34] bg-[#0F1215] p-1">
                        <button
                          type="button"
                          onClick={() => setBypassed(false)}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            !bypassed
                              ? 'bg-[#E59A38] text-[#0E1012]'
                              : 'text-[#8C95A0] hover:text-[#ECEEF0]'
                          }`}
                        >
                          Inside Car
                        </button>
                        <button
                          type="button"
                          onClick={() => setBypassed(true)}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            bypassed
                              ? 'bg-[#2B313A] text-[#ECEEF0]'
                              : 'text-[#8C95A0] hover:text-[#ECEEF0]'
                          }`}
                        >
                          Original
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleExportWav}
                      disabled={isExportingWav || sourceMode === 'tab' || sourceMode === 'mic'}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#2E343E] bg-[#191D23] px-3 py-2 text-xs font-medium text-[#DDE1E6] transition-colors hover:bg-[#232830] disabled:opacity-45 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isExportingWav ? 'Rendering WAV...' : 'Export .wav'}</span>
                    </button>
                  </div>

                  <div className="border-t border-[#22262C] pt-5">
                    <Visualizer
                      engine={engineRef.current}
                      isPlaying={isPlaying || isVibeSolo}
                      bypassed={bypassed}
                      params={params}
                    />
                  </div>
                </section>

                {/* Dedicated Creative Vibe & Atmosphere Mixer */}
                <section className="rounded-xl border border-[#242830] bg-[#14171B] p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-[#ECEEF0]">
                        Background Vibe &amp; Ambience
                      </h2>
                      <p className="text-xs text-[#8C95A0]">
                        Auto-quiets whenever music pauses or goes silent — or preview solo anytime.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleVibeSolo}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        isVibeSolo && !isPlaying
                          ? 'border-[#E59A38] bg-[#E59A38] text-[#0E1012]'
                          : 'border-[#2E343E] bg-[#191D23] text-[#ECEEF0] hover:bg-[#232830]'
                      }`}
                    >
                      {isVibeSolo && !isPlaying ? (
                        <>
                          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span>Stop Vibe</span>
                        </>
                      ) : (
                        <>
                          <CloudLightning className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Listen Solo</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {AMBIENCE_ORDER.map((key) => {
                      const opt = AMBIENCE_OPTIONS[key];
                      const active = params.ambienceType === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectAmbience(key)}
                          className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#E59A38] bg-[#1C1F24]'
                              : 'border-[#23272E] bg-[#111417] hover:border-[#3A414D]'
                          }`}
                        >
                          <span className="text-xs font-semibold text-[#ECEEF0]">
                            {opt.label}
                          </span>
                          <span className="mt-0.5 text-[11px] leading-tight text-[#848D99]">
                            {key === 'none'
                              ? 'Silent cabin'
                              : key === 'rain'
                                ? 'Roof & glass drops'
                                : key === 'thunderstorm'
                                  ? 'Heavy rain + boom'
                                  : key === 'wipers'
                                    ? 'Soft wiper sweeps'
                                    : key === 'city-rain'
                                      ? 'Wet street traffic'
                                      : key === 'highway'
                                        ? 'Road hum & wind'
                                        : key === 'coastal'
                                          ? 'Ocean surf waves'
                                          : key === 'summer-night'
                                            ? 'Distant crickets'
                                            : 'Calm vent cushion'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-5 border-t border-[#22262C] pt-4 sm:grid-cols-2">
                    <SliderControl
                      id="ambienceLevel"
                      label="Vibe Scene Level"
                      value={params.ambienceLevel}
                      min={0}
                      max={100}
                      displayValue={`${Math.round(params.ambienceLevel)}%`}
                      hint={AMBIENCE_OPTIONS[params.ambienceType].description}
                      onChange={(v) => updateParam('ambienceLevel', v)}
                    />
                    <SliderControl
                      id="thunderLevel"
                      label="Distant Thunder Layer"
                      value={params.thunderLevel}
                      min={0}
                      max={100}
                      displayValue={`${Math.round(params.thunderLevel)}%`}
                      hint="Adds rolling stereo thunder swells on top of any ambience scene."
                      onChange={(v) => updateParam('thunderLevel', v)}
                    />
                  </div>
                </section>

                {/* Quick Presets */}
                <section className="rounded-xl border border-[#242830] bg-[#14171B] p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-semibold text-[#ECEEF0]">
                        Quick Cabin Presets
                      </h2>
                      <p className="text-xs text-[#8C95A0]">
                        Your selected preset is baked straight into the Chrome extension download.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView('presets')}
                      className="text-xs font-medium text-[#E59A38] hover:underline whitespace-nowrap shrink-0"
                    >
                      View all
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-4">
                    {allPresets.map((preset) => {
                      const active = activePresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPreset(preset)}
                          className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors ${
                            active
                              ? 'border-[#E59A38] bg-[#1C1F24]'
                              : 'border-[#23272E] bg-[#111417] hover:border-[#3A414D]'
                          }`}
                        >
                          <span className="text-xs font-semibold text-[#ECEEF0] truncate w-full">
                            {preset.name}
                          </span>
                          <span className="mt-0.5 text-[11px] text-[#8C95A0] truncate w-full">
                            {preset.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* RIGHT: Clean Balanced Stereo DSP Console */}
              <aside className="rounded-xl border border-[#242830] bg-[#14171B] p-5 sm:p-6 lg:col-span-5 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <h2 className="font-display text-lg font-semibold text-[#ECEEF0]">
                      Acoustic Controls
                    </h2>
                    <p className="text-xs text-[#8C95A0] truncate">
                      Active: <span className="text-[#E59A38] font-medium">{activePresetName}</span> · Balanced L/R Stereo
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowSaveInput((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#2D333C] bg-[#1A1E24] px-2.5 py-1.5 text-xs font-medium text-[#ECEEF0] transition-colors hover:bg-[#242A32] whitespace-nowrap"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Save</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleResetParams}
                      title="Reset controls"
                      className="inline-flex items-center gap-1 rounded-md border border-[#2D333C] bg-[#1A1E24] px-2.5 py-1.5 text-xs font-medium text-[#9AA2AC] transition-colors hover:bg-[#242A32] hover:text-[#ECEEF0] whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>

                {showSaveInput && (
                  <form onSubmit={handleSaveCustomPreset} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={savingPresetName}
                      onChange={(e) => setSavingPresetName(e.target.value)}
                      placeholder="Name this vibe (e.g. Late Rain Civic)"
                      className="flex-1 min-w-0 rounded-md border border-[#343B46] bg-[#0F1215] px-3 py-1.5 text-xs text-[#ECEEF0] placeholder:text-[#68717C] focus:border-[#E59A38] focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="rounded-md bg-[#E59A38] px-3 py-1.5 text-xs font-semibold text-[#0E1012] hover:bg-[#EEAC52] whitespace-nowrap shrink-0"
                    >
                      Save
                    </button>
                  </form>
                )}

                {/* Stage 0: Car Type Selector */}
                <div className="space-y-3 border-t border-[#22262C] pt-5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#9AA2AC]">Car Type</h3>
                    <span className="text-[11px] text-[#78828E]">
                      {VEHICLE_PROFILES[params.vehicleType].cabinNote}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {VEHICLE_ORDER.map((vKey) => {
                      const v = VEHICLE_PROFILES[vKey];
                      const active = params.vehicleType === vKey;
                      return (
                        <button
                          key={vKey}
                          type="button"
                          onClick={() => handleSelectVehicleType(vKey)}
                          className={`rounded-md border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'border-[#E59A38] bg-[#1C1F24] text-[#FCE7C3]'
                              : 'border-[#23272E] bg-[#111417] text-[#9AA2AC] hover:text-[#ECEEF0] hover:border-[#363D47]'
                          }`}
                        >
                          <span className="block text-xs font-semibold truncate">{v.shortLabel}</span>
                          <span className="block text-[10px] text-[#7E8894] truncate">
                            {v.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Stage 1: Car Speakers */}
                <div className="space-y-4 border-t border-[#22262C] pt-5">
                  <h3 className="text-xs font-semibold text-[#9AA2AC]">
                    Car Door Speakers
                  </h3>
                  <SliderControl
                    id="bassBoost"
                    label="Cabin Bass Boost"
                    value={params.bassBoost}
                    min={0}
                    max={14}
                    step={0.5}
                    displayValue={`+${params.bassBoost.toFixed(1)} dB`}
                    onChange={(v) => updateParam('bassBoost', v)}
                  />
                  <SliderControl
                    id="bassFreq"
                    label="Cabin Bass Resonance"
                    value={params.bassFreq}
                    min={48}
                    max={110}
                    step={1}
                    displayValue={`${Math.round(params.bassFreq)} Hz`}
                    onChange={(v) => updateParam('bassFreq', v)}
                  />
                  <SliderControl
                    id="cabinBoxiness"
                    label="Door Panel Warmth"
                    value={params.cabinBoxiness}
                    min={0}
                    max={100}
                    displayValue={`${Math.round(params.cabinBoxiness)}%`}
                    onChange={(v) => updateParam('cabinBoxiness', v)}
                  />
                  <SliderControl
                    id="speakerDrive"
                    label="Cone Warmth & Soft Buzz"
                    value={params.speakerDrive}
                    min={0}
                    max={100}
                    displayValue={`${Math.round(params.speakerDrive)}%`}
                    onChange={(v) => updateParam('speakerDrive', v)}
                  />
                  <SliderControl
                    id="speakerCutoff"
                    label="Speaker Treble Roll-off"
                    value={params.speakerCutoff}
                    min={6000}
                    max={16000}
                    step={100}
                    displayValue={`${(params.speakerCutoff / 1000).toFixed(1)} kHz`}
                    onChange={(v) => updateParam('speakerCutoff', v)}
                  />
                </div>

                {/* Stage 2: Cabin Space */}
                <div className="space-y-4 border-t border-[#22262C] pt-5">
                  <h3 className="text-xs font-semibold text-[#9AA2AC]">
                    Cabin Space (Symmetrical Stereo)
                  </h3>
                  <SliderControl
                    id="cabinSize"
                    label="Cabin Size & Glass Reflections"
                    value={params.cabinSize}
                    min={0}
                    max={100}
                    displayValue={`${Math.round(params.cabinSize)}%`}
                    onChange={(v) => updateParam('cabinSize', v)}
                  />
                  <SliderControl
                    id="cabinBleed"
                    label="Stereo Cabin Crossfeed"
                    value={params.cabinBleed}
                    min={0}
                    max={100}
                    displayValue={`${Math.round(params.cabinBleed)}%`}
                    hint="Evenly blends left and right reflections with equal volume on both sides."
                    onChange={(v) => updateParam('cabinBleed', v)}
                  />
                </div>

                {/* Stage 3: Microphone Capture */}
                <div className="space-y-4 border-t border-[#22262C] pt-5">
                  <h3 className="text-xs font-semibold text-[#9AA2AC]">
                    Microphone Character
                  </h3>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(Object.keys(MIC_PROFILES) as MicCharacter[]).map((micKey) => {
                      const active = params.micCharacter === micKey;
                      return (
                        <button
                          key={micKey}
                          type="button"
                          onClick={() => updateParam('micCharacter', micKey)}
                          className={`rounded-md border px-2.5 py-2 text-center text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'border-[#E59A38] bg-[#1C1F24] text-[#FCE7C3]'
                              : 'border-[#23272E] bg-[#111417] text-[#9AA2AC] hover:text-[#ECEEF0] hover:border-[#363D47]'
                          }`}
                        >
                          {MIC_PROFILES[micKey].shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] leading-snug text-[#78828E]">
                    {MIC_PROFILES[params.micCharacter].description}
                  </p>
                  <SliderControl
                    id="micCompression"
                    label="Mic AGC Breathing"
                    value={params.micCompression}
                    min={0}
                    max={100}
                    displayValue={`${Math.round(params.micCompression)}%`}
                    hint="Subtle natural ducking when loud bass kicks hit the cabin."
                    onChange={(v) => updateParam('micCompression', v)}
                  />
                </div>

                {/* Stage 4: Master */}
                <div className="space-y-4 border-t border-[#22262C] pt-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <SliderControl
                      id="mix"
                      label="Effect Mix"
                      value={params.mix}
                      min={0}
                      max={100}
                      displayValue={`${Math.round(params.mix)}%`}
                      onChange={(v) => updateParam('mix', v)}
                    />
                    <SliderControl
                      id="outputGain"
                      label="Output Volume"
                      value={params.outputGain}
                      min={0.2}
                      max={1.5}
                      step={0.02}
                      displayValue={`${Math.round(params.outputGain * 100)}%`}
                      onChange={(v) => updateParam('outputGain', v)}
                    />
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}

        {activeView === 'presets' && (
          <PresetGrid
            presets={allPresets}
            activePresetId={activePresetId}
            onSelectPreset={(preset) => handleSelectPreset(preset, true)}
            onDeleteCustomPreset={handleDeleteCustomPreset}
          />
        )}

        {activeView === 'code' && (
          <ExtensionInspector
            params={params}
            presetId={activePresetId}
            presetName={activePresetName}
            onDownloadZip={handleDownloadExtension}
            isDownloading={isDownloadingExt}
          />
        )}

        {activeView === 'guide' && (
          <InstallGuide
            onDownloadZip={handleDownloadExtension}
            isDownloading={isDownloadingExt}
            presetName={activePresetName}
          />
        )}
      </main>

      <footer className="border-t border-[#1E2228] py-6">
        <div className="mx-auto flex max-w-[1320px] flex-col items-start justify-between gap-3 px-5 text-xs text-[#68717C] sm:flex-row sm:items-center sm:px-8">
          <span>CabinMic · All-tabs balanced stereo car audio &amp; auto-quiet ambience for Chrome (v1.5.1)</span>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => setActiveView('studio')} className="hover:text-[#ECEEF0]">
              Studio
            </button>
            <button type="button" onClick={() => setActiveView('code')} className="hover:text-[#ECEEF0]">
              Extension Code
            </button>
            <button type="button" onClick={() => setActiveView('guide')} className="hover:text-[#ECEEF0]">
              Install Guide
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
