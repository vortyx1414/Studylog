import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Share2 } from 'lucide-react';
import {
  ROOM_PROFILES,
  SUBJECT_COLORS,
  type DaySummary,
  type MonthSummary,
  type RoomId,
  type WeekSummary,
} from '../shared/types.ts';
import {
  formatDateLong,
  formatDateShort,
  formatDurationCompact,
  formatMonthLong,
  getISTMonthKey,
  getMonthDateKeys,
  getShortWeekday,
  shiftDateKey,
  shiftMonthKey,
} from '../shared/ist.ts';
import { api, ApiError } from '../lib/api.ts';
import { SlidingTabs } from './SlidingTabs.tsx';

type StatsGranularity = 'day' | 'week' | 'month';

interface StatsViewProps {
  roomId: RoomId;
  todayKey: string;
  onOpenExport: (mode: 'quests' | 'study', dateKey: string) => void;
}

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function heatColor(seconds: number, questsCompleted: number, accentHex: string): string {
  const hours = seconds / 3600;
  if (hours >= 4) return accentHex;
  if (hours >= 2) return `${accentHex}C0`;
  if (hours >= 1) return `${accentHex}80`;
  if (seconds > 0 || questsCompleted > 0) return `${accentHex}40`;
  return 'transparent';
}

export function StatsView({ roomId, todayKey, onOpenExport }: StatsViewProps) {
  const [targetRoom, setTargetRoom] = useState<RoomId>(roomId);
  const [granularity, setGranularity] = useState<StatsGranularity>('day');
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [calendarMonth, setCalendarMonth] = useState<string>(() => getISTMonthKey(todayKey));
  const [switchPulseKey, setSwitchPulseKey] = useState(0);

  const [dayData, setDayData] = useState<DaySummary | null>(null);
  const [weekData, setWeekData] = useState<WeekSummary | null>(null);
  const [monthData, setMonthData] = useState<MonthSummary | null>(null);
  const [heatmapData, setHeatmapData] = useState<MonthSummary | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profile = ROOM_PROFILES[targetRoom];
  const partnerId = ROOM_PROFILES[roomId].partnerId;

  function handleSwitchRoom(nextRoom: RoomId) {
    if (nextRoom === targetRoom) return;
    setTargetRoom(nextRoom);
    setSwitchPulseKey((k) => k + 1);
  }

  useEffect(() => {
    setCalendarMonth(getISTMonthKey(selectedDate));
  }, [selectedDate]);

  useEffect(() => {
    let active = true;
    api
      .getMonthStats(calendarMonth, targetRoom)
      .then((res) => {
        if (active) setHeatmapData(res);
      })
      .catch(() => {
        if (active) setHeatmapData(null);
      });
    return () => {
      active = false;
    };
  }, [calendarMonth, targetRoom]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const req =
      granularity === 'day'
        ? api.getDay(selectedDate, targetRoom).then((d) => {
            if (active) setDayData(d);
          })
        : granularity === 'week'
          ? api.getWeekStats(selectedDate, targetRoom).then((w) => {
              if (active) setWeekData(w);
            })
          : api.getMonthStats(calendarMonth, targetRoom).then((m) => {
              if (active) setMonthData(m);
            });

    req
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Unable to load stats.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [granularity, selectedDate, calendarMonth, targetRoom]);

  function handlePrev() {
    if (granularity === 'day') {
      setSelectedDate((d) => shiftDateKey(d, -1));
    } else if (granularity === 'week') {
      setSelectedDate((d) => shiftDateKey(d, -7));
    } else {
      const nextMonth = shiftMonthKey(calendarMonth, -1);
      setCalendarMonth(nextMonth);
      setSelectedDate(`${nextMonth}-01`);
    }
  }

  function handleNext() {
    if (granularity === 'day') {
      setSelectedDate((d) => shiftDateKey(d, 1));
    } else if (granularity === 'week') {
      setSelectedDate((d) => shiftDateKey(d, 7));
    } else {
      const nextMonth = shiftMonthKey(calendarMonth, 1);
      setCalendarMonth(nextMonth);
      setSelectedDate(`${nextMonth}-01`);
    }
  }

  function handleJumpToday() {
    setSelectedDate(todayKey);
    setCalendarMonth(getISTMonthKey(todayKey));
  }

  const monthMeta = getMonthDateKeys(calendarMonth);
  const heatMapByDate = new Map(
    (heatmapData?.days || []).map((pt) => [pt.dateKey, pt]),
  );

  const periodHeading =
    granularity === 'day'
      ? formatDateLong(selectedDate)
      : granularity === 'week' && weekData
        ? `${formatDateShort(weekData.startDate)} – ${formatDateShort(weekData.endDate)}`
        : formatMonthLong(calendarMonth);

  const activeSubjectSeconds =
    granularity === 'day'
      ? dayData?.subjectSeconds || {}
      : granularity === 'week'
        ? weekData?.subjectSeconds || {}
        : monthData?.subjectSeconds || {};

  const activeTotalSeconds =
    granularity === 'day'
      ? dayData?.totalSeconds || 0
      : granularity === 'week'
        ? weekData?.totalSeconds || 0
        : monthData?.totalSeconds || 0;

  const activeQuestsCompleted =
    granularity === 'day'
      ? dayData?.questsCompleted || 0
      : granularity === 'week'
        ? weekData?.questsCompleted || 0
        : monthData?.questsCompleted || 0;

  const activeQuestsTotal =
    granularity === 'day'
      ? dayData?.questsTotal || 0
      : granularity === 'week'
        ? weekData?.questsTotal || 0
        : monthData?.questsTotal || 0;

  const maxSubjectSec = Math.max(
    ...profile.subjects.map((s) => activeSubjectSeconds[s] || 0),
    1,
  );

  return (
    <div className="space-y-6">
      {/* Header card with gentle highlight on room switch */}
      <section
        key={`stats-hdr-${switchPulseKey}`}
        className={`flex flex-col md:flex-row md:items-center justify-between gap-5 bg-surface border rounded-2xl px-4 sm:px-6 py-5 shadow-card transition-colors ${
          switchPulseKey > 0 ? 'animate-room-flash' : 'animate-fade-up'
        }`}
        style={
          targetRoom !== roomId
            ? {
                borderColor: profile.accentBorderHex,
                backgroundColor: `${profile.accentSoftHex}55`,
              }
            : { borderColor: '#dcd6ca' }
        }
      >
        <div>
          <p className="text-xs text-ink-muted">
            Historical Analytics · IST
          </p>
          <h1 className="font-display text-2xl sm:text-[34px] font-semibold tracking-tight text-ink mt-0.5 leading-tight">
            {profile.name}’s Study History
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            {targetRoom === roomId ? 'Your records' : 'Read-only partner records'} · {profile.subjects.join(' · ')}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full md:w-auto">
          <SlidingTabs
            options={[
              { id: roomId, label: ROOM_PROFILES[roomId].name, accentHex: ROOM_PROFILES[roomId].accentHex },
              { id: partnerId, label: ROOM_PROFILES[partnerId].name, accentHex: ROOM_PROFILES[partnerId].accentHex },
            ]}
            value={targetRoom}
            onChange={handleSwitchRoom}
            ariaLabel="Select room history"
            fullWidth
            className="sm:w-auto"
          />

          <SlidingTabs
            options={[
              { id: 'day', label: 'Day' },
              { id: 'week', label: 'Week' },
              { id: 'month', label: 'Month' },
            ]}
            value={granularity}
            onChange={setGranularity}
            ariaLabel="Time period"
            fullWidth
            className="sm:w-auto"
          />
        </div>
      </section>

      {/* Date Navigation bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-line rounded-xl px-3 sm:px-4 py-3 shadow-btn animate-fade-up-1">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={handlePrev}
            aria-label={`Previous ${granularity}`}
            className="w-9 h-9 shrink-0 rounded-lg border border-line-strong bg-paper flex items-center justify-center text-ink hover:bg-surface-muted hover:border-ink/40 btn-tactile cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-display text-base sm:text-xl font-semibold text-ink px-1 sm:px-2 truncate">
            {periodHeading}
          </span>
          <button
            type="button"
            onClick={handleNext}
            aria-label={`Next ${granularity}`}
            className="w-9 h-9 shrink-0 rounded-lg border border-line-strong bg-paper flex items-center justify-center text-ink hover:bg-surface-muted hover:border-ink/40 btn-tactile cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleJumpToday}
            className="h-9 px-3 rounded-lg border border-line bg-surface text-xs font-medium text-ink-muted hover:text-ink hover:border-line-strong hover:bg-surface-muted btn-tactile cursor-pointer"
          >
            Today
          </button>
        </div>

        <div className="flex items-center gap-2">
          {granularity === 'day' && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              aria-label="Jump to date"
              className="h-9 rounded-lg border border-line-strong bg-paper px-3 text-xs font-mono tabular-nums text-ink focus:bg-surface focus:border-ink"
            />
          )}
          {targetRoom === roomId && granularity === 'day' && (
            <button
              type="button"
              onClick={() => onOpenExport('study', selectedDate)}
              className="h-9 px-3.5 rounded-lg border border-line-strong bg-paper text-xs font-medium text-ink hover:bg-surface-muted hover:border-ink/40 shadow-btn btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Export date</span>
            </button>
          )}
        </div>
      </section>

      {error && (
        <p role="alert" className="text-sm text-danger bg-danger-soft border border-danger/30 rounded-xl px-4 py-3">
          {error}
        </p>
      )}

      {/* Framed KPI Strip */}
      <section className="bg-surface border border-line rounded-2xl shadow-card grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-line overflow-hidden animate-fade-up-1">
        <div className="px-6 py-5">
          <p className="text-xs text-ink-muted">Total study time</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-ink">
            {loading ? '—' : formatDurationCompact(activeTotalSeconds)}
          </p>
        </div>
        <div className="px-6 py-5">
          <p className="text-xs text-ink-muted">Quests completed</p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-ink">
            {loading ? '—' : `${activeQuestsCompleted}/${activeQuestsTotal}`}
          </p>
        </div>
        <div className="px-6 py-5">
          <p className="text-xs text-ink-muted">
            {granularity === 'day' ? 'Recorded sessions' : 'Active study days'}
          </p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-ink">
            {loading
              ? '—'
              : granularity === 'day'
                ? dayData?.sessions.length || 0
                : granularity === 'week'
                  ? `${weekData?.activeDays || 0}/7`
                  : `${monthData?.activeDays || 0}/${monthMeta.daysInMonth}`}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main breakdown panel */}
        <section className="lg:col-span-7 space-y-6 animate-fade-up-2">
          <div className="bg-surface border border-line rounded-2xl p-6 sm:p-8 shadow-card">
            <h2 className="font-display text-2xl font-semibold text-ink mb-5">
              Subject breakdown
            </h2>

            <div className="space-y-5">
              {profile.subjects.map((subj) => {
                const sec = activeSubjectSeconds[subj] || 0;
                const widthPct = sec > 0 ? Math.max(4, (sec / maxSubjectSec) * 100) : 0;
                const share = activeTotalSeconds > 0 ? Math.round((sec / activeTotalSeconds) * 100) : 0;
                return (
                  <div key={subj} className="space-y-2">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-medium text-ink">{subj}</span>
                      <div className="flex items-baseline gap-3">
                        <span className="font-mono text-xs tabular-nums text-ink-muted">
                          {share}%
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-ink">
                          {formatDurationCompact(sec)}
                        </span>
                      </div>
                    </div>
                    <div className="h-3 p-0.5 rounded-full border border-line bg-surface-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: SUBJECT_COLORS[subj],
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {granularity === 'week' && weekData && (
            <div className="bg-surface border border-line rounded-2xl p-6 sm:p-8 shadow-card animate-fade-up">
              <div className="flex items-baseline justify-between mb-6">
                <h2 className="font-display text-xl font-semibold text-ink">
                  Daily focus (Sun – Sat)
                </h2>
                <span className="text-xs text-ink-muted">Click a bar to inspect that day</span>
              </div>

              {(() => {
                const maxDay = Math.max(...weekData.days.map((d) => d.totalSeconds), 1);
                return (
                  <div className="grid grid-cols-7 gap-1.5 sm:gap-3 items-end h-48">
                    {weekData.days.map((pt) => {
                      const heightPct = pt.totalSeconds > 0 ? Math.max(10, (pt.totalSeconds / maxDay) * 100) : 4;
                      const isSelected = pt.dateKey === selectedDate;
                      return (
                        <button
                          key={pt.dateKey}
                          type="button"
                          onClick={() => {
                            setSelectedDate(pt.dateKey);
                            setGranularity('day');
                          }}
                          className="h-full min-w-0 flex flex-col items-center justify-end gap-1.5 sm:gap-2 group cursor-pointer btn-tactile"
                          title={`${formatDateShort(pt.dateKey)}: ${formatDurationCompact(pt.totalSeconds)}`}
                        >
                          <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-ink-muted group-hover:text-ink whitespace-nowrap">
                            {pt.totalSeconds > 0 ? formatDurationCompact(pt.totalSeconds) : '0m'}
                          </span>
                          <div className="w-full max-w-[44px] flex-1 flex items-end rounded-t-md border border-line/70 bg-paper/60 p-0.5">
                            <div
                              className="w-full rounded-t-sm transition-[height] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                              style={{
                                height: `${heightPct}%`,
                                backgroundColor:
                                  pt.totalSeconds > 0
                                    ? isSelected
                                      ? profile.accentHex
                                      : `${profile.accentHex}B3`
                                    : '#DDD8CE',
                              }}
                            />
                          </div>
                          <span className="text-[11px] sm:text-xs text-ink-muted group-hover:text-ink">
                            {getShortWeekday(pt.dateKey).slice(0, 3)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {granularity === 'day' && dayData && (
            <div className="bg-surface border border-line rounded-2xl p-6 sm:p-8 shadow-card space-y-6 animate-fade-up">
              <div>
                <h2 className="font-display text-xl font-semibold text-ink mb-3">
                  Quests on {formatDateShort(selectedDate)}
                </h2>
                {dayData.quests.length === 0 ? (
                  <p className="text-sm text-ink-muted py-5 px-4 text-center rounded-xl border border-dashed border-line-strong bg-paper/60">
                    No quests logged on this date.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {dayData.quests.map((q) => (
                      <li
                        key={q.id}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-start gap-3 ${
                          q.completed
                            ? 'border-sage/35 bg-sage-soft/60'
                            : 'border-line bg-paper/45'
                        }`}
                      >
                        <span
                          className={`mt-0.5 w-5 h-5 rounded-md shrink-0 flex items-center justify-center border ${
                            q.completed ? 'border-sage bg-sage text-white' : 'border-line-strong bg-surface'
                          }`}
                        >
                          {q.completed && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm ${q.completed ? 'line-through text-ink-subtle' : 'text-ink'}`}>
                            {q.title}
                          </p>
                          {(q.subject || q.tag) && (
                            <p className="text-xs text-ink-muted">
                              {[q.subject, q.tag].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h2 className="font-display text-xl font-semibold text-ink mb-3">
                  Sessions on {formatDateShort(selectedDate)}
                </h2>
                {dayData.sessions.length === 0 ? (
                  <p className="text-sm text-ink-muted py-5 px-4 text-center rounded-xl border border-dashed border-line-strong bg-paper/60">
                    No study sessions recorded on this date.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {dayData.sessions.map((s) => (
                      <li
                        key={s.id}
                        className="px-3.5 py-2.5 rounded-xl border border-line bg-paper/45 flex items-center justify-between gap-4 text-sm"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-ink">{s.subject}</span>
                          {s.note && <span className="ml-2 text-xs text-ink-muted">{s.note}</span>}
                        </div>
                        <span className="font-mono tabular-nums text-ink shrink-0">
                          {formatDurationCompact(s.durationSeconds)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right: Visual Calendar Heatmap */}
        <aside className="lg:col-span-5 bg-surface border border-line rounded-2xl p-6 sm:p-8 shadow-card animate-fade-up-3">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="font-display text-xl font-semibold text-ink">
                {formatMonthLong(calendarMonth)}
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Tap any date to jump directly to it
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCalendarMonth((m) => shiftMonthKey(m, -1))}
                aria-label="Previous calendar month"
                className="w-8 h-8 rounded-lg border border-line bg-paper flex items-center justify-center text-ink-muted hover:text-ink hover:border-line-strong hover:bg-surface-muted btn-tactile cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCalendarMonth((m) => shiftMonthKey(m, 1))}
                aria-label="Next calendar month"
                className="w-8 h-8 rounded-lg border border-line bg-paper flex items-center justify-center text-ink-muted hover:text-ink hover:border-line-strong hover:bg-surface-muted btn-tactile cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center mb-2">
            {WEEKDAY_HEADERS.map((wd) => (
              <span key={wd} className="text-[11px] font-medium text-ink-subtle py-1">
                {wd}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: monthMeta.firstWeekday }).map((_, idx) => (
              <div key={`blank-${idx}`} className="aspect-square" />
            ))}
            {monthMeta.dateKeys.map((dateKey) => {
              const pt = heatMapByDate.get(dateKey);
              const dayNum = Number(dateKey.slice(8, 10));
              const seconds = pt?.totalSeconds || 0;
              const qDone = pt?.questsCompleted || 0;
              const isSelected = dateKey === selectedDate && granularity === 'day';
              const isToday = dateKey === todayKey;
              const fill = heatColor(seconds, qDone, profile.accentHex);
              const darkText = seconds / 3600 < 2;

              return (
                <button
                  key={dateKey}
                  type="button"
                  onClick={() => {
                    setSelectedDate(dateKey);
                    setGranularity('day');
                  }}
                  title={`${formatDateShort(dateKey)}: ${formatDurationCompact(seconds)} · ${qDone}/${pt?.questsTotal || 0} quests`}
                  className={`aspect-square rounded-lg border flex flex-col items-center justify-center text-xs font-mono tabular-nums transition-transform duration-150 hover:scale-105 cursor-pointer ${
                    isSelected
                      ? 'border-ink ring-2 ring-ink/20 font-semibold'
                      : isToday
                        ? 'border-ink/45'
                        : 'border-line'
                  }`}
                  style={{
                    backgroundColor: fill === 'transparent' ? '#F6F4EF' : fill,
                    color: darkText ? '#1E2028' : '#FFFFFF',
                  }}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>

          <div className="mt-5 pt-4 border-t border-line flex items-center justify-between text-[11px] text-ink-muted">
            <span>Less</span>
            <div className="flex items-center gap-1.5">
              {[0, 0.5, 1.5, 2.5, 4.5].map((hrs) => (
                <span
                  key={hrs}
                  className="w-3.5 h-3.5 rounded-sm border border-line-strong/60"
                  style={{
                    backgroundColor:
                      hrs === 0
                        ? '#F6F4EF'
                        : heatColor(hrs * 3600, 0, profile.accentHex),
                  }}
                />
              ))}
            </div>
            <span>4h+</span>
          </div>
        </aside>
      </div>
    </div>
  );
}
