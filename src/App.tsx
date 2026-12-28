import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type DaySummary,
  type RoomId,
  type UnlockResponse,
} from './shared/types.ts';
import { getISTDateKey, getMsUntilNextISTMidnight } from './shared/ist.ts';
import { api, ApiError, setAuthToken, setUnauthorizedHandler } from './lib/api.ts';
import type { ExportMode } from './lib/exportCanvas.ts';
import { RoomGate } from './components/RoomGate.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { StatsView } from './components/StatsView.tsx';
import { LeaderboardView } from './components/LeaderboardView.tsx';
import { ExportModal } from './components/ExportModal.tsx';
import { SlidingTabs } from './components/SlidingTabs.tsx';
import { OfflineBanner } from './components/OfflineBanner.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt.tsx';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';

type NavTab = 'dashboard' | 'stats' | 'leaderboard';

interface SessionState {
  roomId: RoomId;
  partnerId: RoomId;
}

const NAV_OPTIONS: { id: NavTab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'stats', label: 'Stats' },
  { id: 'leaderboard', label: 'Leaderboard' },
];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [todayKey, setTodayKey] = useState<string>(() => getISTDateKey());

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  // Own today summary
  const [todaySummary, setTodaySummary] = useState<DaySummary | null>(null);
  const [loadingToday, setLoadingToday] = useState(false);

  // Export modal
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState<ExportMode>('quests');
  const [exportDate, setExportDate] = useState<string | undefined>(undefined);

  // Wire global 401 handler to return cleanly to the Room Gate
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setSession(null);
      setTodaySummary(null);
      setExportOpen(false);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Check whether room codes have been set up in Firestore (exposes zero quest/session data)
  const checkAuthStatus = useCallback(async () => {
    setBooting(true);
    setBootError(null);
    try {
      const res = await api.getAuthStatus();
      setConfigured(res.configured);
    } catch (err) {
      setBootError(
        err instanceof ApiError
          ? err.message
          : 'Unable to reach Firebase Firestore right now.',
      );
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  // Automatic 12:00 AM IST rollover watcher
  useEffect(() => {
    let timeoutId: number;
    function scheduleNextRollover() {
      const waitMs = getMsUntilNextISTMidnight() + 1000;
      timeoutId = window.setTimeout(() => {
        const nextKey = getISTDateKey();
        setTodayKey(nextKey);
        scheduleNextRollover();
      }, waitMs);
    }
    scheduleNextRollover();

    function onVisibility() {
      if (document.visibilityState === 'visible') {
        const current = getISTDateKey();
        setTodayKey((prev) => (prev !== current ? current : prev));
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const refreshToday = useCallback(async () => {
    if (!session) return;
    setLoadingToday(true);
    try {
      const data = await api.getDay(todayKey, session.roomId);
      setTodaySummary(data);
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Unable to refresh today’s data.');
    } finally {
      setLoadingToday(false);
    }
  }, [session, todayKey]);

  useEffect(() => {
    if (session) {
      refreshToday();
    }
  }, [session, todayKey, refreshToday]);

  // Automatically re-sync verified server state when connectivity returns
  useEffect(() => {
    if (!isOnline) return;
    if (session) {
      setErrorBanner(null);
      refreshToday();
    } else if (bootError) {
      checkAuthStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  function handleUnlocked(payload: UnlockResponse) {
    setAuthToken(payload.token);
    setTodayKey(payload.todayKey || getISTDateKey());
    setSession({
      roomId: payload.roomId,
      partnerId: payload.profile.partnerId,
    });
    setActiveTab('dashboard');
    setErrorBanner(null);
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // clear client session regardless
    }
    setAuthToken(null);
    setSession(null);
    setTodaySummary(null);
    setExportOpen(false);
    setErrorBanner(null);
  }

  function handleOpenExport(mode: ExportMode, dateOverride?: string) {
    setExportMode(mode);
    setExportDate(dateOverride);
    setExportOpen(true);
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-paper flex flex-col">
        <OfflineBanner />
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="px-6 py-4 rounded-xl border border-line bg-surface shadow-card">
            <p className="font-display text-lg text-ink-muted">Opening Studylog…</p>
          </div>
        </div>
        <PWAUpdatePrompt />
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <RoomGate
          configured={configured}
          bootError={bootError}
          onRetryStatus={checkAuthStatus}
          onSetupComplete={() => {
            setBootError(null);
            setConfigured(true);
          }}
          onUnlocked={handleUnlocked}
        />
        <PWAUpdatePrompt />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col">
      {/* Crisp bordered Top Bar: 3-zone on md+, compact 2-zone on mobile (zero overflow, well under 15% sticky cap) */}
      <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur-sm border-b border-line shadow-[0_1px_0_rgba(30,32,40,0.03)]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="font-display text-lg sm:text-xl font-semibold tracking-tight text-ink whitespace-nowrap shrink-0 cursor-pointer btn-tactile"
          >
            Studylog
          </button>

          <div className="hidden md:flex">
            <SlidingTabs
              options={NAV_OPTIONS}
              value={activeTab}
              onChange={setActiveTab}
              ariaLabel="Primary navigation"
              size="sm"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => handleOpenExport('quests')}
              className="h-9 px-3.5 sm:px-4 rounded-lg border border-ink bg-ink text-white text-xs sm:text-sm font-medium hover:bg-ink/90 shadow-btn btn-tactile whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export Card
            </button>
          </div>
        </div>
        <OfflineBanner />
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-5 sm:py-10 overflow-x-clip">
        {/* Mobile/small-tablet navigation row (keeps sticky chrome minimal on all phones) */}
        <div className="md:hidden mb-5">
          <SlidingTabs
            options={NAV_OPTIONS}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel="Primary navigation"
            size="md"
            fullWidth
          />
        </div>
        {errorBanner && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger shadow-btn animate-fade-up"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="Dismiss message"
              className="shrink-0 w-7 h-7 rounded-md border border-danger/20 bg-surface/70 flex items-center justify-center hover:bg-danger/10 btn-tactile cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div key={activeTab} className="animate-fade-up">
          {activeTab === 'dashboard' && (
            <DashboardView
              roomId={session.roomId}
              todayKey={todayKey}
              summary={todaySummary}
              loading={loadingToday}
              onRefresh={refreshToday}
              onOpenExport={(mode) => handleOpenExport(mode, todayKey)}
              onLogout={handleLogout}
              onError={setErrorBanner}
            />
          )}

          {activeTab === 'stats' && (
            <StatsView
              roomId={session.roomId}
              todayKey={todayKey}
              onOpenExport={(mode, dateKey) => handleOpenExport(mode, dateKey)}
            />
          )}

          {activeTab === 'leaderboard' && (
            <LeaderboardView todayKey={todayKey} />
          )}
        </div>
      </main>

      <footer className="border-t border-line bg-surface/60 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 text-xs text-ink-subtle">
          <span>Studylog · Vortyx &amp; Vyraxia</span>
          <span>Daily rollovers occur automatically at 12:00 AM IST (UTC+5:30)</span>
        </div>
      </footer>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        roomId={session.roomId}
        todayKey={todayKey}
        initialMode={exportMode}
        initialDateKey={exportDate}
      />

      <PWAUpdatePrompt />
    </div>
  );
}
