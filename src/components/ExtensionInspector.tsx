import { Check, Copy, Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CarAudioParams } from '../audio/types';
import { buildExtensionFiles } from '../extension/generateExtension';

interface ExtensionInspectorProps {
  params: CarAudioParams;
  presetId: string;
  presetName: string;
  onDownloadZip: () => void;
  isDownloading: boolean;
}

export function ExtensionInspector({
  params,
  presetId,
  presetName,
  onDownloadZip,
  isDownloading,
}: ExtensionInspectorProps) {
  const files = useMemo(
    () => buildExtensionFiles(params, presetId, presetName),
    [params, presetId, presetName]
  );
  const [selectedPath, setSelectedPath] = useState<string>(files[0].path);
  const [copied, setCopied] = useState(false);

  const selectedFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleDownloadSingle = () => {
    const blob = new Blob([selectedFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedFile.path;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="mx-auto max-w-[1320px] px-5 py-10 sm:px-8 space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl space-y-2">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#ECEEF0] text-balance">
            Generated Chrome Extension Source
          </h1>
          <p className="text-[15px] leading-relaxed text-[#9AA2AC]">
            Built with Manifest V3 using <span className="font-mono text-xs text-[#ECEEF0]">tabCapture</span> and an offscreen Web Audio document. Your active preset (<span className="text-[#E59A38] font-medium">{presetName}</span>) is baked directly into <span className="font-mono text-xs text-[#ECEEF0]">background.js</span> and <span className="font-mono text-xs text-[#ECEEF0]">popup.js</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={isDownloading}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#E59A38] px-4 py-2.5 text-sm font-semibold text-[#0E1012] transition-colors hover:bg-[#EEAC52] disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>{isDownloading ? 'Packaging Zip...' : 'Download Full .zip'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-[#242830] bg-[#14171B] lg:grid-cols-[260px_1fr]">
        {/* File List Sidebar */}
        <aside className="border-b border-[#242830] bg-[#111417] p-3 lg:border-b-0 lg:border-r">
          <div className="px-2 pb-2 text-xs font-medium text-[#68717C]">
            Package contents (11 files)
          </div>
          <ul className="space-y-1">
            {files.map((file) => {
              const active = file.path === selectedFile.path;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`w-full rounded-md px-2.5 py-2 text-left font-mono text-xs transition-colors ${
                      active
                        ? 'bg-[#1E2229] text-[#E59A38]'
                        : 'text-[#B1B8C2] hover:bg-[#191D22] hover:text-[#ECEEF0]'
                    }`}
                  >
                    {file.path}
                  </button>
                </li>
              );
            })}
            <li className="px-2.5 pt-3 pb-1 font-mono text-[11px] text-[#68717C]">
              + icons/icon16.png, icon48.png, icon128.png (generated in .zip)
            </li>
          </ul>
        </aside>

        {/* Code Viewer Pane */}
        <div className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242830] px-5 py-3.5">
            <div className="min-w-0 space-y-0.5">
              <div className="font-mono text-sm font-medium text-[#ECEEF0] truncate">
                {selectedFile.path}
              </div>
              <p className="text-xs text-[#9AA2AC]">{selectedFile.description}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2C323B] bg-[#1A1E24] px-3 py-1.5 text-xs font-medium text-[#ECEEF0] transition-colors hover:bg-[#232830] whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#E59A38]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSingle}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2C323B] bg-[#1A1E24] px-3 py-1.5 text-xs font-medium text-[#ECEEF0] transition-colors hover:bg-[#232830] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Save File</span>
              </button>
            </div>
          </div>

          <pre className="studio-scroll max-h-[580px] overflow-auto bg-[#0D0F12] p-5 font-mono text-xs leading-relaxed text-[#D6DCE3]">
            <code>{selectedFile.content}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}
