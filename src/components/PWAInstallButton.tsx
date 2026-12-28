import { useState } from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install Studylog app"
        className="h-9 px-3 sm:px-3.5 rounded-lg border border-line-strong bg-paper text-xs font-medium text-ink hover:bg-surface-muted hover:border-ink/40 shadow-btn btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? 'hidden sm:inline' : 'inline'}>Install app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install Studylog on iPhone or iPad"
          className="h-9 px-3 sm:px-3.5 rounded-lg border border-line-strong bg-paper text-xs font-medium text-ink hover:bg-surface-muted hover:border-ink/40 shadow-btn btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className={compact ? 'hidden sm:inline' : 'inline'}>Install</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/45 backdrop-blur-[2px] p-4 animate-backdrop-in"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl border border-line-strong bg-surface p-6 shadow-card space-y-4 animate-modal-in pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-ink-muted">iPhone &amp; iPad</p>
                  <h2 id="ios-install-title" className="font-display text-xl font-semibold text-ink mt-0.5">
                    Install Studylog
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="w-8 h-8 rounded-lg border border-line bg-paper flex items-center justify-center text-ink-muted hover:text-ink hover:border-line-strong btn-tactile cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="space-y-3 text-sm text-ink">
                <li className="flex items-start gap-3 p-3 rounded-xl border border-line bg-paper/70">
                  <span className="shrink-0 w-7 h-7 rounded-md border border-line-strong bg-surface flex items-center justify-center text-ink">
                    <Share className="w-4 h-4" />
                  </span>
                  <span className="leading-snug">
                    Tap the <strong>Share</strong> button in Safari’s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-3 p-3 rounded-xl border border-line bg-paper/70">
                  <span className="shrink-0 w-7 h-7 rounded-md border border-line-strong bg-surface flex items-center justify-center text-ink">
                    <PlusSquare className="w-4 h-4" />
                  </span>
                  <span className="leading-snug">
                    Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-10 rounded-lg border border-ink bg-ink text-white text-sm font-medium hover:bg-ink/90 shadow-btn btn-tactile cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
