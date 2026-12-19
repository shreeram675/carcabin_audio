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
    title: 'Enable on any audio tab',
    body: 'Open YouTube, Spotify Web, SoundCloud, or a podcast tab. Click the CabinMic icon and press Enable on This Tab. Adjust presets, seat position, mic type, and ambience live.',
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
              <span>Manifest V3 · tabCapture + Offscreen Web Audio</span>
              <span className="font-mono tabular-nums text-[#E59A38]">v1.1.0</span>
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
            Why it sounds recorded inside a car
          </h2>
          <p className="text-sm leading-relaxed text-[#9AA2AC]">
            Simple EQ filters only muffle music. CabinMic models the full physical chain: pressurized low-end cabin gain, hollow plastic door-panel resonance, subtle cone saturation and door-trim buzz on bass hits, micro-delays for your chosen seat, dense 2–42 ms glass early reflections, and finally a microphone capsule with realistic AGC pumping that ducks the track whenever a kick hits.
          </p>
        </div>

        <div className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[#ECEEF0]">
            Good to know in Chrome
          </h2>
          <ul className="space-y-2 text-sm leading-relaxed text-[#9AA2AC]">
            <li>Chrome blocks audio capture on internal pages like chrome://settings or the Chrome Web Store.</li>
            <li>For Spotify Web or YouTube, click inside the page once if playback pauses when first capturing.</li>
            <li>Only one tab is processed at a time. Clicking Enable on a new tab automatically moves the car effect over.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
