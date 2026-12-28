import { useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { ASSET_URLS, FIELD_LIMITS, type UnlockResponse } from '../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { FIRESTORE_RULES_SNIPPET } from '../lib/firebase.ts';
import { OfflineBanner } from './OfflineBanner.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface RoomGateProps {
  configured: boolean;
  bootError?: string | null;
  onRetryStatus?: () => void;
  onSetupComplete: () => void;
  onUnlocked: (payload: UnlockResponse) => void;
}

export function RoomGate({
  configured,
  bootError,
  onRetryStatus,
  onSetupComplete,
  onUnlocked,
}: RoomGateProps) {
  const [deskFailed, setDeskFailed] = useState(false);

  // Unlock state
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);

  // First-run setup state
  const [vortyxCode, setVortyxCode] = useState('');
  const [vyraxiaCode, setVyraxiaCode] = useState('');
  const [showSetupCodes, setShowSetupCodes] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);

  async function handleCopyRules() {
    try {
      await navigator.clipboard.writeText(FIRESTORE_RULES_SNIPPET);
      setCopiedRules(true);
      window.setTimeout(() => setCopiedRules(false), 2600);
    } catch {
      setCopiedRules(false);
    }
  }

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmed = code.trim();
    if (!trimmed) {
      setError('Enter your room code to continue.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const payload = await api.unlock(trimmed);
      setCode('');
      onUnlocked(payload);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to unlock room. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSetup(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const vCode = vortyxCode.trim();
    const yCode = vyraxiaCode.trim();

    if (vCode.length < FIELD_LIMITS.roomCodeMin || yCode.length < FIELD_LIMITS.roomCodeMin) {
      setError(`Each room code must be at least ${FIELD_LIMITS.roomCodeMin} characters.`);
      return;
    }
    if (vCode === yCode) {
      setError('Choose two distinct codes so each room keeps its own edit access.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.setupRoomCodes(vCode, yCode);
      setVortyxCode('');
      setVyraxiaCode('');
      onSetupComplete();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save room codes.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <header className="w-full bg-surface/95 backdrop-blur-sm border-b border-line shadow-[0_1px_0_rgba(30,32,40,0.03)]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <span className="font-display text-lg sm:text-xl font-semibold tracking-tight text-ink whitespace-nowrap">
            Studylog
          </span>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <span className="hidden sm:inline text-xs text-ink-muted whitespace-nowrap">
              India Standard Time (UTC+5:30)
            </span>
            <PWAInstallButton />
          </div>
        </div>
        <OfflineBanner />
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-6 sm:py-10 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
          {/* Left visual editorial panel */}
          <div className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-line-strong bg-surface-muted shadow-card min-h-[220px] sm:min-h-[300px] lg:min-h-[520px] animate-fade-up">
            {!deskFailed ? (
              <img
                src={ASSET_URLS.roomGateDesk}
                alt="Sunlit wooden study desk with an open journal notebook, brass fountain pen, tea mug, and eucalyptus"
                referrerPolicy="no-referrer"
                onError={() => setDeskFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-vortyx-soft via-paper to-vyraxia-soft flex items-center justify-center p-8 sm:p-12">
                <p className="font-display text-2xl text-ink-muted">Two quiet desks, one shared rhythm.</p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex flex-col justify-end p-5 sm:p-10">
              <p className="text-xs text-white/80 mb-2">
                Vortyx · Vyraxia
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white leading-tight max-w-lg">
                Two quiet desks, one shared study journal.
              </h1>
              <p className="mt-3 text-sm sm:text-base text-white/85 max-w-md leading-relaxed">
                Track daily quests, focus sessions, and subject history on IST midnight rollovers—with a read-only peek into each other’s progress.
              </p>
            </div>
          </div>

          {/* Right room code panel */}
          <div className="lg:col-span-5 flex flex-col justify-center animate-fade-up-1">
            <div className="bg-surface border border-line-strong rounded-2xl p-5 sm:p-10 shadow-card">
              <div className="flex items-center gap-2.5 text-ink-muted text-sm mb-3">
                {configured ? <KeyRound className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                <span>{configured ? 'Private room access' : 'First-time room setup'}</span>
              </div>

              {bootError && (
                <div
                  role="alert"
                  className="mb-5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger space-y-2.5"
                >
                  <p className="leading-relaxed">{bootError}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {!bootError.toLowerCase().includes('offline') && (
                      <button
                        type="button"
                        onClick={handleCopyRules}
                        className="h-8 px-3 rounded-md border border-danger/30 bg-surface text-xs font-medium text-danger hover:bg-danger/10 btn-tactile inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedRules ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedRules ? 'Rules copied' : 'Copy Firestore rules'}</span>
                      </button>
                    )}
                    {onRetryStatus && (
                      <button
                        type="button"
                        onClick={onRetryStatus}
                        className="h-8 px-3 rounded-md border border-ink bg-ink text-white text-xs font-medium hover:bg-ink/90 btn-tactile cursor-pointer"
                      >
                        Retry connection
                      </button>
                    )}
                  </div>
                </div>
              )}

              {configured ? (
                <>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
                    Unlock your room
                  </h2>
                  <p className="mt-2 text-sm text-ink-muted leading-relaxed">
                    Enter your personal room code for full edit access. Your partner’s room stays read-only.
                  </p>

                  <form onSubmit={handleUnlock} className="mt-7 space-y-5">
                    <div>
                      <label htmlFor="room-code-input" className="block text-sm font-medium text-ink mb-2">
                        Room code
                      </label>
                      <div className="relative">
                        <input
                          id="room-code-input"
                          type={showCode ? 'text' : 'password'}
                          value={code}
                          onChange={(e) => setCode(e.target.value)}
                          autoComplete="off"
                          autoFocus
                          maxLength={FIELD_LIMITS.roomCodeMax}
                          placeholder="Enter your code"
                          className="w-full h-12 rounded-lg border border-line-strong bg-paper px-4 pr-12 text-base text-ink placeholder:text-ink-subtle focus:bg-surface focus:border-ink transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCode((s) => !s)}
                          aria-label={showCode ? 'Hide room code' : 'Show room code'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
                        >
                          {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {error && (
                      <p role="alert" className="text-sm text-danger bg-danger-soft border border-danger/20 rounded-lg px-3.5 py-2.5">
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-12 rounded-lg border border-ink bg-ink text-white text-sm font-medium hover:bg-ink/90 disabled:opacity-60 shadow-btn btn-tactile cursor-pointer"
                    >
                      {submitting ? 'Checking code…' : 'Open room'}
                    </button>
                  </form>

                  <div className="mt-8 pt-6 border-t border-line flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs text-ink-muted">
                    <span>Vortyx · Physics, Chemistry, Math</span>
                    <span>Vyraxia · Physics, Chemistry, Biology</span>
                  </div>
                </>
              ) : (
                <>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
                    Set room codes
                  </h2>
                  <p className="mt-2 text-sm text-ink-muted leading-relaxed">
                    Create two separate codes—one for Vortyx and one for Vyraxia. Codes are stored as salted hashes and never shown again.
                  </p>

                  <form onSubmit={handleSetup} className="mt-7 space-y-5">
                    <div>
                      <label htmlFor="vortyx-code-setup" className="block text-sm font-medium text-ink mb-2">
                        Vortyx room code
                      </label>
                      <input
                        id="vortyx-code-setup"
                        type={showSetupCodes ? 'text' : 'password'}
                        value={vortyxCode}
                        onChange={(e) => setVortyxCode(e.target.value)}
                        autoComplete="new-password"
                        minLength={FIELD_LIMITS.roomCodeMin}
                        maxLength={FIELD_LIMITS.roomCodeMax}
                        placeholder="At least 4 characters"
                        className="w-full h-12 rounded-lg border border-line-strong bg-paper px-4 text-base text-ink placeholder:text-ink-subtle focus:bg-surface focus:border-vortyx transition-colors"
                      />
                    </div>

                    <div>
                      <label htmlFor="vyraxia-code-setup" className="block text-sm font-medium text-ink mb-2">
                        Vyraxia room code
                      </label>
                      <input
                        id="vyraxia-code-setup"
                        type={showSetupCodes ? 'text' : 'password'}
                        value={vyraxiaCode}
                        onChange={(e) => setVyraxiaCode(e.target.value)}
                        autoComplete="new-password"
                        minLength={FIELD_LIMITS.roomCodeMin}
                        maxLength={FIELD_LIMITS.roomCodeMax}
                        placeholder="Must differ from Vortyx’s code"
                        className="w-full h-12 rounded-lg border border-line-strong bg-paper px-4 text-base text-ink placeholder:text-ink-subtle focus:bg-surface focus:border-vyraxia transition-colors"
                      />
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showSetupCodes}
                        onChange={(e) => setShowSetupCodes(e.target.checked)}
                        className="w-4 h-4 rounded border-line-strong accent-ink"
                      />
                      Show codes while typing
                    </label>

                    {error && (
                      <p role="alert" className="text-sm text-danger bg-danger-soft border border-danger/20 rounded-lg px-3.5 py-2.5">
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-12 rounded-lg border border-ink bg-ink text-white text-sm font-medium hover:bg-ink/90 disabled:opacity-60 shadow-btn btn-tactile cursor-pointer"
                    >
                      {submitting ? 'Saving room codes…' : 'Save codes and continue'}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
