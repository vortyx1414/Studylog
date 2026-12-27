import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { type DaySummary, type RoomId } from '../shared/types.ts';
import {
  formatDateMedium,
  formatDateShort,
  getShortWeekday,
  getWeekDateKeys,
} from '../shared/ist.ts';
import { api, ApiError } from '../lib/api.ts';
import {
  canvasToBlob,
  renderExportCard,
  type ExportMode,
  type ExportTheme,
} from '../lib/exportCanvas.ts';
import { SlidingTabs } from './SlidingTabs.tsx';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  roomId: RoomId;
  todayKey: string;
  initialMode: ExportMode;
  initialDateKey?: string;
}

const THEMES: { id: ExportTheme; label: string; swatch: string }[] = [
  { id: 'pastel', label: 'Pastel Journal', swatch: '#F5DFE2' },
  { id: 'starry', label: 'Starry Night', swatch: '#1C2946' },
  { id: 'paper', label: 'Warm Paper', swatch: '#F2F0EB' },
];

export function ExportModal({
  open,
  onClose,
  roomId,
  todayKey,
  initialMode,
  initialDateKey,
}: ExportModalProps) {
  const [mode, setMode] = useState<ExportMode>(initialMode);
  const [theme, setTheme] = useState<ExportTheme>('pastel');
  const [dateKey, setDateKey] = useState<string>(initialDateKey || todayKey);

  const [summary, setSummary] = useState<DaySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setDateKey(initialDateKey || todayKey);
      setCopyStatus('idle');
    }
  }, [open, initialMode, initialDateKey, todayKey]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getDay(dateKey, roomId)
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Unable to load data for export.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, dateKey, roomId]);

  useEffect(() => {
    if (!open || !summary || !canvasRef.current) return;
    let cancelled = false;
    setRendering(true);
    renderExportCard(canvasRef.current, { mode, theme, summary })
      .catch(() => {
        if (!cancelled) setError('Could not render preview card.');
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, summary, mode, theme]);

  if (!open) return null;

  const weekKeys = getWeekDateKeys(dateKey).dateKeys;

  async function handleCopyImage() {
    if (!canvasRef.current) return;
    setCopyStatus('idle');
    try {
      const blob = await canvasToBlob(canvasRef.current);
      if (!blob) throw new Error('Failed to create image.');
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob }),
        ]);
        setCopyStatus('copied');
        window.setTimeout(() => setCopyStatus('idle'), 2800);
      } else {
        setCopyStatus('fallback');
      }
    } catch {
      setCopyStatus('fallback');
    }
  }

  async function handleDownloadPng() {
    if (!canvasRef.current) return;
    const blob = await canvasToBlob(canvasRef.current);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `studylog-${roomId}-${mode}-${dateKey}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Export card to Discord"
    >
      <button
        type="button"
        aria-label="Close export modal"
        onClick={onClose}
        className="fixed inset-0 bg-ink/40 backdrop-blur-[2px] animate-backdrop-in cursor-pointer"
      />

      <div className="relative z-10 w-full max-w-5xl max-h-[94dvh] bg-paper border border-line-strong rounded-xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-modal-in">
        {/* Top bar */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-line bg-surface flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-semibold text-ink">
              Export to Discord
            </h2>
            <p className="text-xs text-ink-muted">
              Rendered right in your browser—nothing is uploaded or stored on the server.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-lg border border-line-strong bg-paper flex items-center justify-center text-ink-muted hover:text-ink hover:border-ink/40 shadow-btn btn-tactile cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Controls column */}
          <div className="lg:col-span-4 p-6 border-b lg:border-b-0 lg:border-r border-line bg-surface space-y-6">
            {/* Mode switch */}
            <div>
              <p className="text-xs font-medium text-ink-muted mb-2">Card type</p>
              <SlidingTabs
                options={[
                  { id: 'quests', label: 'Quest Card' },
                  { id: 'study', label: 'Study Time' },
                ]}
                value={mode}
                onChange={setMode}
                ariaLabel="Export card mode"
                fullWidth
              />
            </div>

            {/* Theme switch */}
            <div>
              <p className="text-xs font-medium text-ink-muted mb-2">Card theme</p>
              <div className="space-y-2">
                {THEMES.map((t) => {
                  const active = theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTheme(t.id)}
                      className={`w-full h-11 px-3.5 rounded-lg border flex items-center justify-between text-sm shadow-btn btn-tactile cursor-pointer ${
                        active
                          ? 'border-ink bg-paper font-medium text-ink ring-1 ring-ink/15'
                          : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <span
                          className="w-5 h-5 rounded-full border border-line-strong shrink-0"
                          style={{ backgroundColor: t.swatch }}
                        />
                        <span>{t.label}</span>
                      </span>
                      {active && <Check className="w-4 h-4 text-ink animate-check-pop" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Date selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label htmlFor="export-date-input" className="text-xs font-medium text-ink-muted">
                  IST Date
                </label>
                {dateKey !== todayKey && (
                  <button
                    type="button"
                    onClick={() => setDateKey(todayKey)}
                    className="text-xs text-ink hover:underline cursor-pointer"
                  >
                    Jump to today
                  </button>
                )}
              </div>

              <input
                id="export-date-input"
                type="date"
                value={dateKey}
                onChange={(e) => {
                  if (e.target.value) setDateKey(e.target.value);
                }}
                className="w-full h-10 rounded-lg border border-line-strong bg-paper px-3 text-sm font-mono tabular-nums text-ink focus:bg-surface focus:border-ink"
              />

              <div className="grid grid-cols-7 gap-1 pt-1">
                {weekKeys.map((wk) => {
                  const active = wk === dateKey;
                  return (
                    <button
                      key={wk}
                      type="button"
                      onClick={() => setDateKey(wk)}
                      title={formatDateShort(wk)}
                      className={`py-1.5 rounded-md border text-[11px] font-medium btn-tactile cursor-pointer ${
                        active
                          ? 'border-ink bg-ink text-white shadow-btn'
                          : 'border-line bg-surface-muted text-ink-muted hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      {getShortWeekday(wk).slice(0, 2)}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-ink-subtle">
                Selected: {formatDateMedium(dateKey)}
              </p>
            </div>

            {error && (
              <p role="alert" className="text-xs text-danger bg-danger-soft border border-danger/30 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            {/* Both required output actions */}
            <div className="pt-2 space-y-2.5">
              <button
                type="button"
                onClick={handleCopyImage}
                disabled={loading || rendering || !summary}
                className="w-full h-11 rounded-lg border border-ink bg-ink text-white text-sm font-medium hover:bg-ink/90 disabled:opacity-50 shadow-btn btn-tactile inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {copyStatus === 'copied' ? (
                  <>
                    <Check className="w-4 h-4 animate-check-pop" />
                    <span>Copied to clipboard</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy to Clipboard</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={loading || rendering || !summary}
                className="w-full h-11 rounded-lg border border-line-strong bg-surface text-ink text-sm font-medium hover:bg-surface-muted hover:border-ink/40 disabled:opacity-50 shadow-btn btn-tactile inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download PNG</span>
              </button>

              {copyStatus === 'fallback' && (
                <p className="text-xs text-ink-muted text-center">
                  Clipboard image write isn’t allowed in this browser context—use Download PNG above to post to Discord.
                </p>
              )}
            </div>
          </div>

          {/* Live canvas preview column */}
          <div className="lg:col-span-8 p-4 sm:p-8 flex items-center justify-center bg-surface-muted/65 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="w-full max-w-[600px]">
              <canvas
                ref={canvasRef}
                className={`block w-full h-auto rounded-xl border border-line-strong shadow-card transition-opacity duration-200 ${
                  loading || rendering ? 'opacity-60' : 'opacity-100'
                }`}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
