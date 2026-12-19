import { Download } from 'lucide-react';
import type { AppView } from '../audio/types';

interface TopBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onDownloadExtension: () => void;
  isDownloading: boolean;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'presets', label: 'Presets' },
  { id: 'code', label: 'Extension Code' },
  { id: 'guide', label: 'Install Guide' },
];

export function TopBar({ activeView, onSelectView, onDownloadExtension, isDownloading }: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[#23272E] bg-[#0E1012]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1320px] items-center justify-between gap-8 px-5 sm:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectView('studio')}
          className="font-display text-xl font-semibold tracking-tight text-[#ECEEF0] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E59A38] rounded"
        >
          CabinMic
        </button>

        {/* Zone 2: 4 single-line text nav links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E59A38] rounded ${
                  isActive ? 'text-[#ECEEF0]' : 'text-[#9AA2AC] hover:text-[#ECEEF0]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-[#E59A38]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onDownloadExtension}
            disabled={isDownloading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E59A38] px-4 py-2 text-sm font-semibold text-[#0E1012] transition-colors hover:bg-[#EEAC52] disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ECEEF0]"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isDownloading ? 'Packaging...' : 'Download Extension'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
