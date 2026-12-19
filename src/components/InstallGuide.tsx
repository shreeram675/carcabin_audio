import { Download, Volume2 } from 'lucide-react';
import { useState } from 'react';

interface InstallGuideProps {
  onDownloadZip: () => void;
  isDownloading: boolean;
  presetName: string;
}

const STEPS = [
  {
    number: '01',
    title: 'Download and extract the package',
    body: 'Click Download Extension to save cabinmic-chrome-extension.zip. Extract it to a permanent folder on your computer (like Documents/CabinMic) so Chrome can keep reading it.',
  },
  {
    number: '02',
    title: 'Open Chrome Extensions',
    body: 'In a new Chrome tab, navigate to chrome://extensions and turn on the Developer mode switch in the top-right corner.',
  },
  {
    number: '03',
    title: 'Load the unpacked folder',
    body: 'Click Load unpacked in the top-left toolbar and select the extracted folder containing manifest.json. Pin CabinMic from the puzzle-piece menu for easy access.',
  },
  {
    number: '04',
    title: 'Plays automatically across all tabs',
    body: 'Once loaded, CabinMic works on every tab automatically and syncs with your Chrome account. Ambience and thunder stay silent when paused, and only play while audio is playing.',
  },
];

export function InstallGuide({ onDownloadZip, isDownloading, presetName }: InstallGuideProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <section className="mx-auto max-w-[1320px] px-5 py-10 sm:px-8 space-y-12">
      <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
        <div className="flex flex-col justify-center space-y-5 lg:col-span-6">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#ECEEF0] sm:text-4xl text-balance">
            Load CabinMic into Chrome in under a minute
          </h1>
          <p className="text-[15px] leading-relaxed text-[#9AA2AC]">
            Because this extension runs locally with zero external servers or tracking, you load it directly into Chrome via Developer Mode. Your current tuning ({presetName}) is automatically baked in as the default startup preset.
          </p>
          <div>
            <button
              type="button"
              onClick={onDownloadZip}
              disabled={isDownloading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#E59A38] px-5 py-2.5 text-sm font-semibold text-[#0E1012] transition-colors hover:bg-[#EEAC52] disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{isDownloading ? 'Packaging Extension...' : 'Download Extension (.zip)'}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative h-full min-h-[260px] overflow-hidden rounded-xl border border-[#242830] bg-[#16191D]">
            {!imgFailed ? (
              <img
                src="/src/assets/images/car_speaker_macro_1797704749771.jpg"
                alt="Close-up of a perforated car door speaker grille inside dark stitched leather trim"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#1C2026] to-[#111417] p-8 text-[#9AA2AC]">
                <Volume2 className="h-10 w-10 text-[#E59A38]" />
                <span className="text-sm font-medium text-[#ECEEF0]">CabinMic Audio Engine</span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0E1012]/80 via-transparent to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 flex items-center justify-between text-xs text-[#D6DCE3]">
              <span>Manifest V3 · All-Tabs Auto + Chrome Sync</span>
              <span className="font-mono tabular-nums text-[#E59A38]">v1.5.1</span>
            </div>
          </div>
        </div>
      </div>

      {/* 4-Step Editorial Walkthrough */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step) => (
          <div
            key={step.number}
            className="flex flex-col space-y-3 rounded-xl border border-[#242830] bg-[#14171B] p-6"
          >
            <span className="font-mono text-sm font-medium tabular-nums text-[#E59A38]">
              {step.number}
            </span>
            <h2 className="font-display text-lg font-semibold text-[#ECEEF0] leading-snug">
              {step.title}
            </h2>
            <p className="text-sm leading-relaxed text-[#9AA2AC]">{step.body}</p>
          </div>
        ))}
      </div>

      {/* How It Sounds Authentic + Practical Tips */}
      <div className="grid grid-cols-1 gap-8 border-t border-[#22262C] pt-10 md:grid-cols-2">
        <div className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[#ECEEF0]">
            Balanced stereo, real cabin atmosphere
          </h2>
          <p className="text-sm leading-relaxed text-[#9AA2AC]">
            Left and right speakers stay perfectly balanced so audio never pulls to one ear. CabinMic models pressurized low-end cabin gain, subtle door-panel warmth, smooth Gaussian glass reflections, pleasant microphone curves, and rich stereo soundscapes including soft rain, rolling distant thunder, muffled wipers, wet city streets, coastal waves, and summer crickets.
          </p>
        </div>

        <div className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[#ECEEF0]">
            Good to know in Chrome
          </h2>
          <ul className="space-y-2 text-sm leading-relaxed text-[#9AA2AC]">
            <li>CabinMic stays enabled across all open and new tabs automatically and syncs across your signed-in Chrome account.</li>
            <li>Background rain, wipers, and thunder automatically fade to silence whenever music or video is paused.</li>
            <li>For DRM-protected sites (like Spotify Web), open the popup and click Use Tab Capture on This Tab.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
