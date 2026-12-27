import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  ROOM_PROFILES,
  type LeaderboardResponse,
  type SubjectName,
} from '../shared/types.ts';
import {
  formatDateLong,
  formatDateShort,
  formatDurationCompact,
  formatMonthLong,
  getISTMonthKey,
  shiftDateKey,
  shiftMonthKey,
} from '../shared/ist.ts';
import { api, ApiError } from '../lib/api.ts';
import { RoomAvatar } from './RoomAvatar.tsx';
import { SlidingTabs } from './SlidingTabs.tsx';

type Period = 'day' | 'week' | 'month';

interface LeaderboardViewProps {
  todayKey: string;
}

const SHARED_SUBJECTS: SubjectName[] = ['Physics', 'Chemistry'];

export function LeaderboardView({ todayKey }: LeaderboardViewProps) {
  const [period, setPeriod] = useState<Period>('week');
  const [anchorDate, setAnchorDate] = useState<string>(todayKey);
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getLeaderboard(period, anchorDate)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Unable to load comparison.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period, anchorDate]);

  function handlePrev() {
    if (period === 'day') setAnchorDate((d) => shiftDateKey(d, -1));
    else if (period === 'week') setAnchorDate((d) => shiftDateKey(d, -7));
    else setAnchorDate((d) => `${shiftMonthKey(getISTMonthKey(d), -1)}-01`);
  }

  function handleNext() {
    if (period === 'day') setAnchorDate((d) => shiftDateKey(d, 1));
    else if (period === 'week') setAnchorDate((d) => shiftDateKey(d, 7));
    else setAnchorDate((d) => `${shiftMonthKey(getISTMonthKey(d), 1)}-01`);
  }

  const label = !data
    ? period === 'day'
      ? formatDateLong(anchorDate)
      : formatMonthLong(getISTMonthKey(anchorDate))
    : period === 'day'
      ? formatDateLong(data.anchorDate)
      : period === 'week'
        ? `${formatDateShort(data.startDate)} – ${formatDateShort(data.endDate)}`
        : formatMonthLong(getISTMonthKey(data.startDate));

  const vortyx = data?.entries.vortyx;
  const vyraxia = data?.entries.vyraxia;
  const combinedSec = (vortyx?.totalSeconds || 0) + (vyraxia?.totalSeconds || 0);
  const vortyxShare = combinedSec > 0 ? ((vortyx?.totalSeconds || 0) / combinedSec) * 100 : 50;

  return (
    <div className="space-y-6">
      {/* Header card */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-5 bg-surface border border-line rounded-2xl px-4 sm:px-6 py-5 shadow-card animate-fade-up">
        <div>
          <p className="text-xs text-ink-muted">
            Side-by-side comparison · IST
          </p>
          <h1 className="font-display text-2xl sm:text-[34px] font-semibold tracking-tight text-ink mt-0.5 leading-tight">
            Vortyx &amp; Vyraxia
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            Study time, quests completed, and subject totals
          </p>
        </div>

        <SlidingTabs
          options={[
            { id: 'day', label: 'Day' },
            { id: 'week', label: 'Week' },
            { id: 'month', label: 'Month' },
          ]}
          value={period}
          onChange={setPeriod}
          ariaLabel="Comparison period"
          fullWidth
          className="md:w-auto"
        />
      </section>

      {/* Date Range Navigation bar */}
      <div className="flex flex-wrap items-center gap-2 bg-surface border border-line rounded-xl px-4 py-3 shadow-btn animate-fade-up-1">
        <button
          type="button"
          onClick={handlePrev}
          aria-label={`Previous ${period}`}
          className="w-9 h-9 rounded-lg border border-line-strong bg-paper flex items-center justify-center text-ink hover:bg-surface-muted hover:border-ink/40 btn-tactile cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="font-display text-lg sm:text-xl font-semibold text-ink px-2">
          {label}
        </span>
        <button
          type="button"
          onClick={handleNext}
          aria-label={`Next ${period}`}
          className="w-9 h-9 rounded-lg border border-line-strong bg-paper flex items-center justify-center text-ink hover:bg-surface-muted hover:border-ink/40 btn-tactile cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setAnchorDate(todayKey)}
          className="h-9 px-3 rounded-lg border border-line bg-surface text-xs font-medium text-ink-muted hover:text-ink hover:border-line-strong hover:bg-surface-muted btn-tactile cursor-pointer"
        >
          Today
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger bg-danger-soft border border-danger/30 rounded-xl px-4 py-3">
          {error}
        </p>
      )}

      {/* Side-by-side summary cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch animate-fade-up-2">
        {(['vortyx', 'vyraxia'] as const).map((id) => {
          const entry = data?.entries[id];
          const profile = ROOM_PROFILES[id];
          const questPct =
            entry && entry.questsTotal > 0
              ? Math.round((entry.questsCompleted / entry.questsTotal) * 100)
              : 0;

          return (
            <div
              key={id}
              className="bg-surface border rounded-2xl p-6 sm:p-8 shadow-card flex flex-col justify-between gap-6"
              style={{ borderColor: profile.accentBorderHex }}
            >
              <div className="flex items-center gap-4">
                <RoomAvatar roomId={id} size="lg" />
                <div>
                  <h2 className="font-display text-2xl font-semibold text-ink">
                    {profile.name}
                  </h2>
                  <p className="text-xs text-ink-muted">
                    {profile.subjects.join(' · ')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-paper/60 overflow-hidden">
                <div className="px-2.5 sm:px-3.5 py-3.5 min-w-0">
                  <p className="text-[11px] sm:text-xs text-ink-muted truncate">Study time</p>
                  <p className="mt-1 font-mono text-base sm:text-2xl font-semibold tabular-nums text-ink truncate">
                    {loading && !entry ? '—' : formatDurationCompact(entry?.totalSeconds || 0)}
                  </p>
                </div>
                <div className="px-2.5 sm:px-3.5 py-3.5 min-w-0">
                  <p className="text-[11px] sm:text-xs text-ink-muted truncate">Quests</p>
                  <p className="mt-1 font-mono text-base sm:text-2xl font-semibold tabular-nums text-ink truncate">
                    {loading && !entry ? '—' : `${entry?.questsCompleted || 0}/${entry?.questsTotal || 0}`}
                  </p>
                </div>
                <div className="px-2.5 sm:px-3.5 py-3.5 min-w-0">
                  <p className="text-[11px] sm:text-xs text-ink-muted truncate">
                    {period === 'day' ? 'Done' : 'Active'}
                  </p>
                  <p className="mt-1 font-mono text-base sm:text-2xl font-semibold tabular-nums text-ink truncate">
                    {loading && !entry ? '—' : period === 'day' ? `${questPct}%` : entry?.activeDays || 0}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Proportional Balance Bar */}
      <section className="bg-surface border border-line rounded-2xl p-6 sm:p-8 shadow-card animate-fade-up-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm mb-3">
          <span className="font-medium text-vortyx">
            Vortyx · {formatDurationCompact(vortyx?.totalSeconds || 0)}
          </span>
          <span className="text-xs text-ink-muted">
            Combined {formatDurationCompact(combinedSec)}
          </span>
          <span className="font-medium text-vyraxia">
            Vyraxia · {formatDurationCompact(vyraxia?.totalSeconds || 0)}
          </span>
        </div>

        <div className="h-3.5 p-0.5 rounded-full border border-line bg-surface-muted overflow-hidden flex">
          {combinedSec > 0 ? (
            <>
              <div
                className="h-full rounded-l-full bg-vortyx transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{ width: `${vortyxShare}%` }}
              />
              <div
                className="h-full rounded-r-full bg-vyraxia transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{ width: `${100 - vortyxShare}%` }}
              />
            </>
          ) : (
            <div className="w-full h-full rounded-full bg-surface-muted" />
          )}
        </div>
      </section>

      {/* Shared Subjects & Unique Subjects Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch animate-fade-up-3">
        <div className="bg-surface border border-line rounded-2xl p-6 sm:p-8 shadow-card space-y-6">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">
              Shared subjects
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Direct comparison for Physics and Chemistry
            </p>
          </div>

          <div className="space-y-6">
            {SHARED_SUBJECTS.map((subj) => {
              const vSec = vortyx?.subjectSeconds[subj] || 0;
              const ySec = vyraxia?.subjectSeconds[subj] || 0;
              const max = Math.max(vSec, ySec, 1);

              return (
                <div key={subj} className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-ink">{subj}</h3>

                  <div className="space-y-2">
                    <div className="flex items-center gap-3">
                      <span className="w-16 text-xs text-ink-muted shrink-0">Vortyx</span>
                      <div className="flex-1 h-3 p-0.5 rounded-full border border-line bg-surface-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-vortyx transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                          style={{ width: `${vSec > 0 ? Math.max(4, (vSec / max) * 100) : 0}%` }}
                        />
                      </div>
                      <span className="w-16 text-right font-mono text-xs tabular-nums text-ink shrink-0">
                        {formatDurationCompact(vSec)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="w-16 text-xs text-ink-muted shrink-0">Vyraxia</span>
                      <div className="flex-1 h-3 p-0.5 rounded-full border border-line bg-surface-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-vyraxia transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                          style={{ width: `${ySec > 0 ? Math.max(4, (ySec / max) * 100) : 0}%` }}
                        />
                      </div>
                      <span className="w-16 text-right font-mono text-xs tabular-nums text-ink shrink-0">
                        {formatDurationCompact(ySec)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-surface border border-line rounded-2xl p-6 sm:p-8 shadow-card flex flex-col justify-between gap-6">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">
              Individual subjects
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Math (Vortyx) alongside Biology (Vyraxia)
            </p>
          </div>

          {(() => {
            const mathSec = vortyx?.subjectSeconds['Math'] || 0;
            const bioSec = vyraxia?.subjectSeconds['Biology'] || 0;
            const max = Math.max(mathSec, bioSec, 1);
            return (
              <div className="space-y-6 my-auto">
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="font-medium text-ink">Math · Vortyx</span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {formatDurationCompact(mathSec)}
                    </span>
                  </div>
                  <div className="h-3 p-0.5 rounded-full border border-line bg-surface-muted overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                      style={{
                        width: `${mathSec > 0 ? Math.max(4, (mathSec / max) * 100) : 0}%`,
                        backgroundColor: '#B4691E',
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="font-medium text-ink">Biology · Vyraxia</span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {formatDurationCompact(bioSec)}
                    </span>
                  </div>
                  <div className="h-3 p-0.5 rounded-full border border-line bg-surface-muted overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                      style={{
                        width: `${bioSec > 0 ? Math.max(4, (bioSec / max) * 100) : 0}%`,
                        backgroundColor: '#9E4260',
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          <p className="text-xs text-ink-muted pt-4 border-t border-line">
            Comparison counts strictly verified IST logs with zero synthetic points or rankings.
          </p>
        </div>
      </section>
    </div>
  );
}
