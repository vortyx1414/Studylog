import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full border-b border-amber/45 bg-amber-soft text-ink shadow-[0_1px_0_rgba(180,105,30,0.12)] animate-fade-up"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-center sm:justify-start gap-2.5 text-xs sm:text-[13px] font-medium leading-snug">
        <span className="shrink-0 w-6 h-6 rounded-md border border-amber/40 bg-surface/80 flex items-center justify-center text-amber">
          <WifiOff className="w-3.5 h-3.5" strokeWidth={2.2} />
        </span>
        <span>
          You are offline. Your quests and study sessions may not be recorded until you reconnect.
        </span>
      </div>
    </div>
  );
}
