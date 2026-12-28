import { useEffect, useRef } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

export function PWAUpdatePrompt() {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      registrationRef.current = registration || null;
    },
    onRegisterError(error) {
      console.warn('Service worker registration skipped:', error);
    },
  });

  useEffect(() => {
    const checkForUpdate = () => {
      const reg = registrationRef.current;
      if (!reg || !navigator.onLine) return;
      reg.update().catch(() => {
        // Ignore transient update check failures on flaky connections.
      });
    };

    const intervalId = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };
    const onOnline = () => checkForUpdate();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      role="alert"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-sm z-50 rounded-2xl border border-ink/25 bg-surface p-4 shadow-card animate-fade-up mb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="shrink-0 mt-0.5 w-7 h-7 rounded-lg border border-line-strong bg-paper flex items-center justify-center text-ink">
            <RefreshCw className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">Update available</p>
            <p className="text-xs text-ink-muted mt-0.5 leading-snug">
              A newer version of Studylog is ready. Reload when you’re ready to apply it.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          aria-label="Dismiss update notice"
          className="shrink-0 w-7 h-7 rounded-md border border-line bg-paper flex items-center justify-center text-ink-muted hover:text-ink btn-tactile cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => updateServiceWorker(true)}
          className="flex-1 h-9 px-3.5 rounded-lg border border-ink bg-ink text-white text-xs font-medium hover:bg-ink/90 shadow-btn btn-tactile cursor-pointer"
        >
          Reload to update
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="h-9 px-3 rounded-lg border border-line bg-surface text-xs font-medium text-ink-muted hover:text-ink hover:border-line-strong btn-tactile cursor-pointer"
        >
          Later
        </button>
      </div>
    </div>
  );
}
