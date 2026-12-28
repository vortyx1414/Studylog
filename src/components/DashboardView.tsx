import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  LogOut,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  ROOM_PROFILES,
  SUBJECT_COLORS,
  type ActiveTimerDraft,
  type DaySummary,
  type QuestItem,
  type RoomId,
  type StudySession,
  type SubjectName,
} from '../shared/types.ts';
import {
  formatClock,
  formatCountdown,
  formatDateLong,
  formatDurationCompact,
  getMsUntilNextISTMidnight,
  shiftDateKey,
} from '../shared/ist.ts';
import { api, ApiError } from '../lib/api.ts';
import { RoomAvatar } from './RoomAvatar.tsx';
import { SlidingTabs } from './SlidingTabs.tsx';

interface DashboardViewProps {
  roomId: RoomId;
  todayKey: string;
  summary: DaySummary | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenExport: (mode: 'quests' | 'study') => void;
  onLogout: () => void;
  onError: (msg: string | null) => void;
}

function timerStorageKey(roomId: RoomId): string {
  return `studylog_timer_draft_${roomId}`;
}

function readTimerDraft(roomId: RoomId, defaultSubject: SubjectName, todayKey: string): ActiveTimerDraft {
  try {
    const raw = localStorage.getItem(timerStorageKey(roomId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ActiveTimerDraft>;
      if (parsed && parsed.dateKey === todayKey && typeof parsed.elapsedSeconds === 'number') {
        const validSubject = ROOM_PROFILES[roomId].subjects.includes(parsed.subject as SubjectName)
          ? (parsed.subject as SubjectName)
          : defaultSubject;
        return {
          subject: validSubject,
          elapsedSeconds: Math.max(0, parsed.elapsedSeconds),
          running: Boolean(parsed.running),
          startedAtMs: typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : null,
          dateKey: todayKey,
        };
      }
    }
  } catch {
    // ignore storage read issues
  }
  return {
    subject: defaultSubject,
    elapsedSeconds: 0,
    running: false,
    startedAtMs: null,
    dateKey: todayKey,
  };
}

export function DashboardView({
  roomId,
  todayKey,
  summary,
  loading,
  onRefresh,
  onOpenExport,
  onLogout,
  onError,
}: DashboardViewProps) {
  const profile = ROOM_PROFILES[roomId];

  // Live IST midnight countdown
  const [countdownMs, setCountdownMs] = useState<number>(() => getMsUntilNextISTMidnight());
  useEffect(() => {
    const interval = window.setInterval(() => {
      setCountdownMs(getMsUntilNextISTMidnight());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  // Add Quest form
  const [questTitle, setQuestTitle] = useState('');
  const [questSubject, setQuestSubject] = useState<SubjectName | ''>('');
  const [questTag, setQuestTag] = useState('');
  const [addingQuest, setAddingQuest] = useState(false);

  // Edit Quest inline
  const [editingQuestId, setEditingQuestId] = useState<string | null>(null);
  const [editQuestTitle, setEditQuestTitle] = useState('');
  const [editQuestSubject, setEditQuestSubject] = useState<SubjectName | ''>('');
  const [editQuestTag, setEditQuestTag] = useState('');

  // Duplicate-submission guard for rapid clicks
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);

  // Study Timer draft persisted locally (never writes to server on ticks)
  const [timer, setTimer] = useState<ActiveTimerDraft>(() =>
    readTimerDraft(roomId, profile.subjects[0], todayKey),
  );
  const [timerNote, setTimerNote] = useState('');
  const [savingTimer, setSavingTimer] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());

  // Reset timer if IST day rolls over
  useEffect(() => {
    if (timer.dateKey !== todayKey) {
      setTimer({
        subject: profile.subjects[0],
        elapsedSeconds: 0,
        running: false,
        startedAtMs: null,
        dateKey: todayKey,
      });
    }
  }, [todayKey, timer.dateKey, profile.subjects]);

  // Persist timer draft locally
  useEffect(() => {
    try {
      localStorage.setItem(timerStorageKey(roomId), JSON.stringify(timer));
    } catch {
      // ignore storage quota issues
    }
  }, [roomId, timer]);

  // Tick while running
  useEffect(() => {
    if (!timer.running) return;
    const interval = window.setInterval(() => {
      setTickNow(Date.now());
    }, 500);
    return () => window.clearInterval(interval);
  }, [timer.running]);

  const displayedTimerSeconds =
    timer.running && timer.startedAtMs
      ? timer.elapsedSeconds + Math.max(0, Math.floor((tickNow - timer.startedAtMs) / 1000))
      : timer.elapsedSeconds;

  // Manual study log form
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualSubject, setManualSubject] = useState<SubjectName>(profile.subjects[0]);
  const [manualHours, setManualHours] = useState('0');
  const [manualMinutes, setManualMinutes] = useState('45');
  const [manualNote, setManualNote] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  // Edit existing session inline
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessionSubject, setEditSessionSubject] = useState<SubjectName>(profile.subjects[0]);
  const [editSessionHours, setEditSessionHours] = useState('0');
  const [editSessionMinutes, setEditSessionMinutes] = useState('0');
  const [editSessionNote, setEditSessionNote] = useState('');

  // Carry over state
  const [carryingOver, setCarryingOver] = useState(false);

  // Scoped inline errors so failed saves/ticks are unmistakably visible next to the action
  const [questError, setQuestError] = useState<string | null>(null);
  const [timerError, setTimerError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  function addPending(id: string) {
    setPendingIds((prev) => new Set(prev).add(id));
  }

  function removePending(id: string) {
    setPendingIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  async function handleAddQuest(e: FormEvent) {
    e.preventDefault();
    if (addingQuest) return;
    const title = questTitle.trim();
    if (!title) return;
    setAddingQuest(true);
    setQuestError(null);
    onError(null);
    try {
      await api.createQuest({
        title,
        subject: questSubject || null,
        tag: questTag.trim() || null,
        dateKey: todayKey,
      });
      setQuestTitle('');
      setQuestTag('');
      await onRefresh();
    } catch (err) {
      setQuestError(err instanceof ApiError ? err.message : 'Failed to add quest. Please try again.');
    } finally {
      setAddingQuest(false);
    }
  }

  async function handleToggleQuest(quest: QuestItem) {
    if (pendingIds.has(quest.id)) return;
    const nextCompleted = !quest.completed;
    addPending(quest.id);
    setQuestError(null);
    onError(null);
    try {
      await api.updateQuest(quest.id, { completed: nextCompleted });
      if (nextCompleted) {
        setJustCompletedId(quest.id);
        window.setTimeout(() => setJustCompletedId((id) => (id === quest.id ? null : id)), 320);
      }
      await onRefresh();
    } catch (err) {
      setQuestError(err instanceof ApiError ? err.message : 'Failed to update quest. Please try again.');
    } finally {
      removePending(quest.id);
    }
  }

  function startEditQuest(quest: QuestItem) {
    setEditingQuestId(quest.id);
    setEditQuestTitle(quest.title);
    setEditQuestSubject(quest.subject || '');
    setEditQuestTag(quest.tag || '');
  }

  async function handleSaveEditQuest(e: FormEvent, questId: string) {
    e.preventDefault();
    if (pendingIds.has(questId)) return;
    const title = editQuestTitle.trim();
    if (!title) return;
    addPending(questId);
    setQuestError(null);
    onError(null);
    try {
      await api.updateQuest(questId, {
        title,
        subject: editQuestSubject || null,
        tag: editQuestTag.trim() || null,
      });
      setEditingQuestId(null);
      await onRefresh();
    } catch (err) {
      setQuestError(err instanceof ApiError ? err.message : 'Failed to save quest changes.');
    } finally {
      removePending(questId);
    }
  }

  async function handleDeleteQuest(questId: string) {
    if (pendingIds.has(questId)) return;
    addPending(questId);
    setQuestError(null);
    onError(null);
    try {
      await api.deleteQuest(questId);
      await onRefresh();
    } catch (err) {
      setQuestError(err instanceof ApiError ? err.message : 'Failed to delete quest.');
    } finally {
      removePending(questId);
    }
  }

  async function handleCarryOver() {
    if (carryingOver) return;
    setCarryingOver(true);
    setQuestError(null);
    onError(null);
    try {
      const yesterday = shiftDateKey(todayKey, -1);
      const res = await api.carryOverQuests(yesterday, todayKey);
      if (res.copied.length === 0) {
        setQuestError('No unfinished quests found from yesterday to carry over.');
      }
      await onRefresh();
    } catch (err) {
      setQuestError(err instanceof ApiError ? err.message : 'Could not carry over quests.');
    } finally {
      setCarryingOver(false);
    }
  }

  function handleTimerStartPause() {
    const now = Date.now();
    if (timer.running && timer.startedAtMs) {
      const added = Math.max(0, Math.floor((now - timer.startedAtMs) / 1000));
      setTimer((prev) => ({
        ...prev,
        elapsedSeconds: prev.elapsedSeconds + added,
        running: false,
        startedAtMs: null,
      }));
    } else {
      setTickNow(now);
      setTimer((prev) => ({
        ...prev,
        running: true,
        startedAtMs: now,
      }));
    }
  }

  function handleTimerReset() {
    setTimer((prev) => ({
      ...prev,
      elapsedSeconds: 0,
      running: false,
      startedAtMs: null,
    }));
  }

  async function handleSaveTimerSession() {
    if (savingTimer) return;
    const totalSec =
      timer.running && timer.startedAtMs
        ? timer.elapsedSeconds + Math.max(0, Math.floor((Date.now() - timer.startedAtMs) / 1000))
        : timer.elapsedSeconds;
    if (totalSec < 10) {
      setTimerError('Record at least 10 seconds before saving a study session.');
      return;
    }
    setSavingTimer(true);
    setTimerError(null);
    onError(null);
    try {
      await api.createSession({
        subject: timer.subject,
        durationSeconds: totalSec,
        note: timerNote.trim() || null,
        source: 'timer',
        dateKey: todayKey,
      });
      setTimer((prev) => ({
        ...prev,
        elapsedSeconds: 0,
        running: false,
        startedAtMs: null,
      }));
      setTimerNote('');
      await onRefresh();
    } catch (err) {
      setTimerError(err instanceof ApiError ? err.message : 'Failed to save study session. Your timer was kept here.');
    } finally {
      setSavingTimer(false);
    }
  }

  async function handleAddManualSession(e: FormEvent) {
    e.preventDefault();
    if (savingManual) return;
    const h = Math.max(0, Number(manualHours) || 0);
    const m = Math.max(0, Number(manualMinutes) || 0);
    const durationSeconds = Math.round(h * 3600 + m * 60);
    if (durationSeconds <= 0) {
      setSessionError('Enter a duration greater than 0 minutes.');
      return;
    }
    if (durationSeconds > FIELD_LIMITS.maxSessionSeconds) {
      setSessionError('A single study session cannot exceed 24 hours.');
      return;
    }
    setSavingManual(true);
    setSessionError(null);
    onError(null);
    try {
      await api.createSession({
        subject: manualSubject,
        durationSeconds,
        note: manualNote.trim() || null,
        source: 'manual',
        dateKey: todayKey,
      });
      setManualHours('0');
      setManualMinutes('45');
      setManualNote('');
      setShowManualForm(false);
      await onRefresh();
    } catch (err) {
      setSessionError(err instanceof ApiError ? err.message : 'Failed to log session.');
    } finally {
      setSavingManual(false);
    }
  }

  function startEditSession(session: StudySession) {
    setEditingSessionId(session.id);
    setEditSessionSubject(session.subject);
    const h = Math.floor(session.durationSeconds / 3600);
    const m = Math.max(1, Math.round((session.durationSeconds % 3600) / 60));
    setEditSessionHours(String(h));
    setEditSessionMinutes(String(m === 60 ? 0 : m));
    if (m === 60) setEditSessionHours(String(h + 1));
    setEditSessionNote(session.note || '');
  }

  async function handleSaveEditSession(e: FormEvent, sessionId: string) {
    e.preventDefault();
    if (pendingIds.has(sessionId)) return;
    const h = Math.max(0, Number(editSessionHours) || 0);
    const m = Math.max(0, Number(editSessionMinutes) || 0);
    const durationSeconds = Math.round(h * 3600 + m * 60);
    if (durationSeconds <= 0 || durationSeconds > FIELD_LIMITS.maxSessionSeconds) {
      setSessionError('Duration must be between 1 minute and 24 hours.');
      return;
    }
    addPending(sessionId);
    setSessionError(null);
    onError(null);
    try {
      await api.updateSession(sessionId, {
        subject: editSessionSubject,
        durationSeconds,
        note: editSessionNote.trim() || null,
      });
      setEditingSessionId(null);
      await onRefresh();
    } catch (err) {
      setSessionError(err instanceof ApiError ? err.message : 'Failed to update session.');
    } finally {
      removePending(sessionId);
    }
  }

  async function handleDeleteSession(sessionId: string) {
    if (pendingIds.has(sessionId)) return;
    addPending(sessionId);
    setSessionError(null);
    onError(null);
    try {
      await api.deleteSession(sessionId);
      await onRefresh();
    } catch (err) {
      setSessionError(err instanceof ApiError ? err.message : 'Failed to delete session.');
    } finally {
      removePending(sessionId);
    }
  }

  const quests = summary?.quests || [];
  const sessions = summary?.sessions || [];
  const questsTotal = summary?.questsTotal || 0;
  const questsCompleted = summary?.questsCompleted || 0;
  const completionPct = questsTotal > 0 ? Math.round((questsCompleted / questsTotal) * 100) : 0;
  const totalSeconds = summary?.totalSeconds || 0;

  return (
    <div className="space-y-6">
      {/* Personal Workspace Header — crisp bordered separation */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-5 bg-surface border border-line rounded-2xl px-6 py-5 shadow-card animate-fade-up">
        <div className="flex items-center gap-4">
          <RoomAvatar roomId={roomId} size="lg" />
          <div>
            <p className="text-xs text-ink-muted">
              {formatDateLong(todayKey)} · IST
            </p>
            <h1 className="font-display text-3xl sm:text-[34px] font-semibold tracking-tight text-ink mt-0.5 leading-tight">
              {profile.name}’s Desk
            </h1>
            <p className="mt-1 text-xs text-ink-muted">
              {profile.subjects.join(' · ')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onLogout}
            className="h-10 px-4 rounded-lg border border-line bg-surface text-sm font-medium text-ink-muted hover:text-ink hover:border-line-strong hover:bg-surface-muted shadow-btn btn-tactile inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Lock room</span>
          </button>
        </div>
      </section>

      {/* Framed KPI Strip with hairline vertical dividers */}
      <section className="bg-surface border border-line rounded-2xl shadow-card grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-line overflow-hidden animate-fade-up-1">
        <div className="px-6 py-5">
          <p className="text-xs text-ink-muted">Quests completed today</p>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="font-mono text-3xl font-semibold tabular-nums text-ink">
              {questsCompleted}/{questsTotal}
            </span>
            <span className="text-sm text-ink-muted tabular-nums">
              {completionPct}%
            </span>
          </div>
        </div>

        <div className="px-6 py-5">
          <p className="text-xs text-ink-muted">Total studied today</p>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="font-mono text-3xl font-semibold tabular-nums text-ink">
              {formatDurationCompact(totalSeconds)}
            </span>
            <span className="text-sm text-ink-muted">
              {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
            </span>
          </div>
        </div>

        <div className="px-6 py-5">
          <p className="text-xs text-ink-muted">Next daily reset (12:00 AM IST)</p>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="font-mono text-3xl font-semibold tabular-nums text-ink">
              {formatCountdown(countdownMs)}
            </span>
            <span className="text-sm text-ink-muted">remaining</span>
          </div>
        </div>
      </section>

      {/* Main 2-column personal workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Today's Quests */}
        <section className="lg:col-span-7 bg-surface border border-line rounded-2xl p-4 sm:p-8 shadow-card animate-fade-up-2">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-ink">
                Today’s Quests
              </h2>
              <p className="mt-1 text-sm text-ink-muted tabular-nums">
                {questsCompleted}/{questsTotal} quests completed
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenExport('quests')}
              className="h-9 px-3.5 rounded-lg border border-line-strong bg-paper text-xs font-medium text-ink hover:bg-surface-muted hover:border-ink/40 shadow-btn btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Export quests</span>
            </button>
          </div>

          {/* Framed quest progress bar track */}
          <div
            className="mt-4 h-3 p-0.5 rounded-full border border-line bg-surface-muted overflow-hidden"
            aria-label={`Quest progress ${completionPct}%`}
          >
            <div
              className="h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
              style={{
                width: `${completionPct}%`,
                backgroundColor: completionPct === 100 && questsTotal > 0 ? '#2D6A4F' : profile.accentHex,
              }}
            />
          </div>

          {/* Add Quest composer */}
          <form onSubmit={handleAddQuest} className="mt-6 pb-6 border-b border-line space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={questTitle}
                onChange={(e) => setQuestTitle(e.target.value)}
                maxLength={FIELD_LIMITS.questTitleMax}
                placeholder="Add a quest for today…"
                aria-label="Quest title"
                className="flex-1 h-11 rounded-lg border border-line-strong bg-paper px-3.5 text-sm text-ink placeholder:text-ink-subtle focus:bg-surface focus:border-ink focus:ring-2 focus:ring-ink/10 transition-all"
              />
              <button
                type="submit"
                disabled={addingQuest || !questTitle.trim()}
                className="h-11 px-5 rounded-lg border border-ink bg-ink text-white text-sm font-medium hover:bg-ink/90 disabled:opacity-50 shadow-btn btn-tactile inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{addingQuest ? 'Adding…' : 'Add quest'}</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={questSubject}
                onChange={(e) => setQuestSubject(e.target.value as SubjectName | '')}
                aria-label="Quest subject (optional)"
                className="h-9 sm:w-44 rounded-lg border border-line-strong bg-paper px-3 text-xs text-ink focus:bg-surface focus:border-ink focus:ring-2 focus:ring-ink/10 transition-all"
              >
                <option value="">Any subject</option>
                {profile.subjects.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={questTag}
                onChange={(e) => setQuestTag(e.target.value)}
                maxLength={FIELD_LIMITS.questTagMax}
                placeholder="Optional tag (e.g. Revision, Mock test)"
                aria-label="Quest tag (optional)"
                className="flex-1 h-9 rounded-lg border border-line-strong bg-paper px-3 text-xs text-ink placeholder:text-ink-subtle focus:bg-surface focus:border-ink focus:ring-2 focus:ring-ink/10 transition-all"
              />
            </div>
          </form>

          {questError && (
            <div
              role="alert"
              className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-danger/35 bg-danger-soft px-3.5 py-2.5 text-xs text-danger animate-fade-up"
            >
              <span className="leading-relaxed">{questError}</span>
              <button
                type="button"
                onClick={() => setQuestError(null)}
                aria-label="Dismiss quest error"
                className="shrink-0 w-6 h-6 rounded-md border border-danger/20 bg-surface/80 flex items-center justify-center hover:bg-danger/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Quest Checklist */}
          {loading && !summary ? (
            <div className="pt-5 space-y-2.5">
              <div className="h-12 rounded-xl border border-line bg-surface-muted/70 animate-pulse" />
              <div className="h-12 rounded-xl border border-line bg-surface-muted/70 animate-pulse" />
              <div className="h-12 rounded-xl border border-line bg-surface-muted/70 animate-pulse" />
            </div>
          ) : quests.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-line-strong bg-paper/70 px-6 py-11 text-center space-y-3">
              <p className="font-display text-xl text-ink">
                A blank page for today.
              </p>
              <p className="text-sm text-ink-muted max-w-sm mx-auto leading-relaxed">
                Add your first study quest above. Everything resets cleanly at midnight IST while keeping past days in Stats.
              </p>
              <button
                type="button"
                onClick={handleCarryOver}
                disabled={carryingOver}
                className="mt-2 h-9 px-4 rounded-lg border border-line-strong bg-surface text-xs font-medium text-ink hover:bg-surface-muted hover:border-ink/40 disabled:opacity-50 shadow-btn btn-tactile cursor-pointer"
              >
                {carryingOver ? 'Checking yesterday…' : 'Carry over unfinished from yesterday'}
              </button>
            </div>
          ) : (
            <ul className="mt-5 space-y-2">
              {quests.map((quest) => {
                const isBusy = pendingIds.has(quest.id);
                const isEditing = editingQuestId === quest.id;
                const popped = justCompletedId === quest.id;

                if (isEditing) {
                  return (
                    <li
                      key={quest.id}
                      className="p-3.5 rounded-xl border border-ink/40 bg-paper shadow-btn"
                    >
                      <form onSubmit={(e) => handleSaveEditQuest(e, quest.id)} className="space-y-2.5">
                        <input
                          type="text"
                          value={editQuestTitle}
                          onChange={(e) => setEditQuestTitle(e.target.value)}
                          maxLength={FIELD_LIMITS.questTitleMax}
                          autoFocus
                          className="w-full h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-ink focus:ring-2 focus:ring-ink/10"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={editQuestSubject}
                            onChange={(e) => setEditQuestSubject(e.target.value as SubjectName | '')}
                            className="h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink"
                          >
                            <option value="">Any subject</option>
                            {profile.subjects.map((subj) => (
                              <option key={subj} value={subj}>{subj}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={editQuestTag}
                            onChange={(e) => setEditQuestTag(e.target.value)}
                            maxLength={FIELD_LIMITS.questTagMax}
                            placeholder="Tag"
                            className="h-9 flex-1 min-w-[120px] rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink"
                          />
                          <button
                            type="submit"
                            disabled={isBusy || !editQuestTitle.trim()}
                            className="h-9 px-3.5 rounded-lg border border-ink bg-ink text-white text-xs font-medium btn-tactile cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingQuestId(null)}
                            className="h-9 px-3 rounded-lg border border-line bg-surface text-xs text-ink-muted hover:text-ink btn-tactile cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    </li>
                  );
                }

                return (
                  <li
                    key={quest.id}
                    className={`group px-3.5 py-3 rounded-xl border flex items-start gap-3 transition-all duration-200 ${
                      quest.completed
                        ? 'border-sage/35 bg-sage-soft/65'
                        : 'border-line bg-paper/45 hover:border-line-strong hover:bg-paper/85'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleQuest(quest)}
                      disabled={isBusy}
                      aria-label={quest.completed ? `Mark "${quest.title}" incomplete` : `Complete "${quest.title}"`}
                      aria-pressed={quest.completed}
                      className="mt-0.5 w-11 h-11 -m-2.5 flex items-center justify-center shrink-0 rounded-lg focus-visible:outline-2 cursor-pointer disabled:opacity-60"
                    >
                      <span
                        className={`w-6 h-6 rounded-md flex items-center justify-center border transition-colors ${
                          quest.completed
                            ? 'border-sage bg-sage text-white shadow-sm'
                            : 'border-line-strong bg-surface hover:border-ink'
                        } ${popped ? 'animate-check-pop' : ''}`}
                      >
                        {quest.completed && <Check className="w-4 h-4" strokeWidth={2.5} />}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 pt-0.5">
                      <span
                        className={`inline text-[15px] leading-snug break-words quest-title-strike ${
                          quest.completed ? 'is-completed text-ink-subtle' : 'text-ink'
                        }`}
                      >
                        {quest.title}
                      </span>
                      {(quest.subject || quest.tag) && (
                        <p className="mt-1 text-xs text-ink-muted">
                          {[quest.subject, quest.tag].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => startEditQuest(quest)}
                        aria-label={`Edit "${quest.title}"`}
                        className="w-9 h-9 sm:w-8 sm:h-8 rounded-md border border-line bg-surface flex items-center justify-center text-ink-muted hover:text-ink hover:border-line-strong btn-tactile cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteQuest(quest.id)}
                        disabled={isBusy}
                        aria-label={`Delete "${quest.title}"`}
                        className="w-9 h-9 sm:w-8 sm:h-8 rounded-md border border-line bg-surface flex items-center justify-center text-ink-muted hover:text-danger hover:border-danger/30 hover:bg-danger-soft btn-tactile cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Study Timer & Sessions */}
        <section className="lg:col-span-5 space-y-6">
          {/* Timer card */}
          <div className="bg-surface border border-line rounded-2xl p-4 sm:p-8 shadow-card animate-fade-up-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-2xl font-semibold text-ink">
                Study Timer
              </h2>
              <button
                type="button"
                onClick={() => onOpenExport('study')}
                className="h-9 px-3.5 rounded-lg border border-line-strong bg-paper text-xs font-medium text-ink hover:bg-surface-muted hover:border-ink/40 shadow-btn btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Export time</span>
              </button>
            </div>

            {/* Smooth sliding subject selector */}
            <div className="mt-5">
              <SlidingTabs
                options={profile.subjects.map((subject) => ({
                  id: subject,
                  label: subject,
                  accentHex: SUBJECT_COLORS[subject],
                }))}
                value={timer.subject}
                onChange={(subject) => setTimer((prev) => ({ ...prev, subject }))}
                ariaLabel="Study subject"
                fullWidth
              />
            </div>

            {/* Framed tabular clock with subtle active pulse/ring while running */}
            <div
              className={`my-6 py-6 sm:py-7 px-3 sm:px-4 rounded-xl border text-center transition-colors duration-200 ${
                timer.running
                  ? 'border-amber/50 bg-amber-soft/55 animate-timer-pulse'
                  : 'border-line bg-paper/70'
              }`}
            >
              <p
                className="font-mono text-4xl sm:text-[52px] font-semibold tabular-nums tracking-tight text-ink leading-none"
                aria-live="off"
              >
                {formatClock(displayedTimerSeconds)}
              </p>
              <p className="mt-2.5 text-xs text-ink-muted">
                {timer.running
                  ? `Recording ${timer.subject}…`
                  : `${timer.subject} · ${timer.elapsedSeconds > 0 ? 'Paused' : 'Ready'}`}
              </p>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTimerStartPause}
                className="flex-1 h-11 rounded-lg border text-sm font-medium text-white shadow-btn btn-tactile inline-flex items-center justify-center gap-2 cursor-pointer"
                style={{
                  backgroundColor: timer.running ? '#B4691E' : profile.accentHex,
                  borderColor: timer.running ? '#965416' : profile.accentHex,
                }}
              >
                {timer.running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{timer.running ? 'Pause' : timer.elapsedSeconds > 0 ? 'Resume' : 'Start'}</span>
              </button>

              <button
                type="button"
                onClick={handleTimerReset}
                disabled={displayedTimerSeconds === 0 && !timer.running}
                aria-label="Reset timer"
                className="h-11 w-11 rounded-lg border border-line-strong bg-paper flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-muted hover:border-ink/40 disabled:opacity-40 shadow-btn btn-tactile cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            {displayedTimerSeconds > 0 && (
              <div className="mt-4 pt-4 border-t border-line space-y-2.5 animate-fade-up">
                <input
                  type="text"
                  value={timerNote}
                  onChange={(e) => setTimerNote(e.target.value)}
                  maxLength={FIELD_LIMITS.sessionNoteMax}
                  placeholder="Optional note (e.g. Electrostatics PYQs)"
                  className="w-full h-9 rounded-lg border border-line-strong bg-paper px-3 text-xs text-ink placeholder:text-ink-subtle focus:bg-surface focus:border-ink focus:ring-2 focus:ring-ink/10"
                />
                <button
                  type="button"
                  onClick={handleSaveTimerSession}
                  disabled={savingTimer}
                  className="w-full h-10 rounded-lg border border-sage bg-sage text-white text-sm font-medium hover:bg-sage/90 disabled:opacity-60 shadow-btn btn-tactile cursor-pointer"
                >
                  {savingTimer
                    ? 'Saving session…'
                    : `Save ${formatDurationCompact(displayedTimerSeconds)} to ${timer.subject}`}
                </button>
              </div>
            )}

            {timerError && (
              <div
                role="alert"
                className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-danger/35 bg-danger-soft px-3.5 py-2.5 text-xs text-danger animate-fade-up"
              >
                <span className="leading-relaxed">{timerError}</span>
                <button
                  type="button"
                  onClick={() => setTimerError(null)}
                  aria-label="Dismiss timer error"
                  className="shrink-0 w-6 h-6 rounded-md border border-danger/20 bg-surface/80 flex items-center justify-center hover:bg-danger/10 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Today's subject totals inline */}
            <div className="mt-6 pt-5 border-t border-line space-y-3">
              {profile.subjects.map((subject) => {
                const sec = summary?.subjectSeconds[subject] || 0;
                const max = Math.max(
                  ...profile.subjects.map((s) => summary?.subjectSeconds[s] || 0),
                  1,
                );
                const widthPct = sec > 0 ? Math.max(4, (sec / max) * 100) : 0;
                return (
                  <div key={subject} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink">{subject}</span>
                      <span className="font-mono tabular-nums text-ink-muted">
                        {formatDurationCompact(sec)}
                      </span>
                    </div>
                    <div className="h-2 p-px rounded-full border border-line bg-surface-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: SUBJECT_COLORS[subject],
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Framed Today's Sessions card */}
          <div className="bg-surface border border-line rounded-2xl p-6 shadow-card animate-fade-up-3">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="font-display text-xl font-semibold text-ink">
                Today’s Sessions
              </h3>
              <button
                type="button"
                onClick={() => setShowManualForm((s) => !s)}
                className="h-8 px-3 rounded-lg border border-line-strong bg-paper text-xs font-medium text-ink hover:bg-surface-muted hover:border-ink/40 shadow-btn btn-tactile inline-flex items-center gap-1 cursor-pointer"
              >
                {showManualForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{showManualForm ? 'Close' : 'Log manually'}</span>
              </button>
            </div>

            {sessionError && (
              <div
                role="alert"
                className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-danger/35 bg-danger-soft px-3.5 py-2.5 text-xs text-danger animate-fade-up"
              >
                <span className="leading-relaxed">{sessionError}</span>
                <button
                  type="button"
                  onClick={() => setSessionError(null)}
                  aria-label="Dismiss session error"
                  className="shrink-0 w-6 h-6 rounded-md border border-danger/20 bg-surface/80 flex items-center justify-center hover:bg-danger/10 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {showManualForm && (
              <form
                onSubmit={handleAddManualSession}
                className="mb-4 p-4 rounded-xl bg-paper border border-line-strong space-y-3 animate-fade-up"
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <select
                    value={manualSubject}
                    onChange={(e) => setManualSubject(e.target.value as SubjectName)}
                    aria-label="Subject"
                    className="col-span-2 sm:col-span-1 h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink focus:border-ink"
                  >
                    {profile.subjects.map((subj) => (
                      <option key={subj} value={subj}>{subj}</option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={manualHours}
                      onChange={(e) => setManualHours(e.target.value)}
                      className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-mono tabular-nums text-ink focus:border-ink"
                    />
                    <span>h</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={manualMinutes}
                      onChange={(e) => setManualMinutes(e.target.value)}
                      className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-mono tabular-nums text-ink focus:border-ink"
                    />
                    <span>m</span>
                  </label>
                </div>

                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  maxLength={FIELD_LIMITS.sessionNoteMax}
                  placeholder="Optional note (e.g. Organic mechanisms)"
                  className="w-full h-9 rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink placeholder:text-ink-subtle focus:border-ink"
                />

                <button
                  type="submit"
                  disabled={savingManual}
                  className="w-full h-9 rounded-lg border border-ink bg-ink text-white text-xs font-medium hover:bg-ink/90 disabled:opacity-50 shadow-btn btn-tactile cursor-pointer"
                >
                  {savingManual ? 'Saving…' : 'Add study log'}
                </button>
              </form>
            )}

            {sessions.length === 0 ? (
              <p className="text-sm text-ink-muted py-6 px-4 text-center rounded-xl border border-dashed border-line-strong bg-paper/60">
                No study sessions recorded yet today.
              </p>
            ) : (
              <ul className="space-y-2">
                {sessions.map((session) => {
                  const isEditing = editingSessionId === session.id;
                  const isBusy = pendingIds.has(session.id);

                  if (isEditing) {
                    return (
                      <li key={session.id} className="p-3 rounded-xl border border-ink/40 bg-paper">
                        <form onSubmit={(e) => handleSaveEditSession(e, session.id)} className="space-y-2.5">
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            <select
                              value={editSessionSubject}
                              onChange={(e) => setEditSessionSubject(e.target.value as SubjectName)}
                              className="col-span-2 sm:col-span-1 h-9 rounded-lg border border-line-strong bg-surface px-2 text-xs text-ink"
                            >
                              {profile.subjects.map((subj) => (
                                <option key={subj} value={subj}>{subj}</option>
                              ))}
                            </select>
                            <label className="flex items-center gap-1 text-xs text-ink-muted">
                              <input
                                type="number"
                                min={0}
                                max={24}
                                value={editSessionHours}
                                onChange={(e) => setEditSessionHours(e.target.value)}
                                className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-xs font-mono tabular-nums text-ink"
                              />
                              <span>h</span>
                            </label>
                            <label className="flex items-center gap-1 text-xs text-ink-muted">
                              <input
                                type="number"
                                min={0}
                                max={59}
                                value={editSessionMinutes}
                                onChange={(e) => setEditSessionMinutes(e.target.value)}
                                className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-xs font-mono tabular-nums text-ink"
                              />
                              <span>m</span>
                            </label>
                          </div>
                          <input
                            type="text"
                            value={editSessionNote}
                            onChange={(e) => setEditSessionNote(e.target.value)}
                            maxLength={FIELD_LIMITS.sessionNoteMax}
                            placeholder="Note"
                            className="w-full h-9 rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="h-8 px-3 rounded-lg border border-ink bg-ink text-white text-xs font-medium btn-tactile cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSessionId(null)}
                              className="h-8 px-2.5 rounded-lg border border-line bg-surface text-xs text-ink-muted hover:text-ink btn-tactile cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      </li>
                    );
                  }

                  return (
                    <li
                      key={session.id}
                      className="px-3.5 py-2.5 rounded-xl border border-line bg-paper/45 hover:border-line-strong hover:bg-paper/85 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">
                          {session.subject}
                          <span className="ml-2 text-xs font-normal text-ink-subtle">
                            {session.source === 'timer' ? 'Timer' : 'Manual'}
                          </span>
                        </p>
                        {session.note && (
                          <p className="text-xs text-ink-muted truncate mt-0.5">{session.note}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-sm font-medium tabular-nums text-ink mr-1">
                          {formatDurationCompact(session.durationSeconds)}
                        </span>
                        <button
                          type="button"
                          onClick={() => startEditSession(session)}
                          aria-label="Edit session"
                          className="w-7 h-7 rounded-md border border-line bg-surface flex items-center justify-center text-ink-muted hover:text-ink hover:border-line-strong btn-tactile cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSession(session.id)}
                          disabled={isBusy}
                          aria-label="Delete session"
                          className="w-7 h-7 rounded-md border border-line bg-surface flex items-center justify-center text-ink-muted hover:text-danger hover:border-danger/30 hover:bg-danger-soft btn-tactile cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
