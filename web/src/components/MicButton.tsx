'use client';
// Large tactile WhatsApp Business–style voice microphone button.
// Tap to start speaking, tap again to stop (auto-stops at 30 s).
import { Loader2, Mic, Square } from 'lucide-react';
import { cx } from './ui';

export type MicPhase = 'idle' | 'recording' | 'busy';

const BARS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export function MicButton({
  phase,
  label,
  onPress,
  elapsedMs = 0,
  maxMs = 30_000,
  disabled,
  darkSurface = false,
}: {
  phase: MicPhase;
  label: string;
  onPress: () => void;
  elapsedMs?: number;
  maxMs?: number;
  disabled?: boolean;
  darkSurface?: boolean;
}) {
  const pct = Math.min(100, (elapsedMs / maxMs) * 100);
  const secs = Math.floor(elapsedMs / 1000);
  const maxSecs = Math.round(maxMs / 1000);

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative grid place-items-center py-2">
        {phase === 'recording' && (
          <>
            <span className="pulse-ring absolute size-28 rounded-full bg-danger/50 sm:size-32" aria-hidden />
            <span className="pulse-ring absolute size-28 rounded-full bg-danger/30 sm:size-32" style={{ animationDelay: '0.55s' }} aria-hidden />
          </>
        )}
        {phase === 'idle' && (
          <span
            className={cx('absolute size-[8.2rem] rounded-full sm:size-[9rem]', darkSurface ? 'bg-accent/25' : 'bg-accent/20')}
            aria-hidden
          />
        )}
        <button
          type="button"
          onClick={onPress}
          disabled={disabled || phase === 'busy'}
          aria-label={label}
          aria-pressed={phase === 'recording'}
          className={cx(
            'relative grid size-28 cursor-pointer place-items-center rounded-full shadow-[var(--shadow-mic)] transition-all duration-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-75 sm:size-32',
            phase === 'recording'
              ? 'bg-danger text-white ring-4 ring-white/70'
              : 'hero-mint text-white ring-4 ring-white/50 hover:scale-[1.04]',
          )}
        >
          {phase === 'busy' ? (
            <Loader2 className="size-12 animate-spin" aria-hidden />
          ) : phase === 'recording' ? (
            <Square className="size-10 fill-current" aria-hidden />
          ) : (
            <Mic className="size-12 sm:size-14" aria-hidden />
          )}
        </button>
      </div>

      <span className={cx('text-xl font-bold tracking-tight sm:text-2xl', darkSurface ? 'text-white' : 'text-ink')}>
        {label}
      </span>

      {phase === 'recording' && (
        <div className="flex flex-col items-center gap-2.5">
          <div className="flex h-7 items-center gap-1.5" aria-hidden>
            {BARS.map((i) => (
              <span
                key={i}
                className="wave-bar w-1.5 rounded-full bg-accent-soft"
                style={{ height: i % 2 === 0 ? '24px' : '12px', animationDelay: `${i * 0.08}s` }}
              />
            ))}
          </div>
          <div className="flex items-center gap-2.5">
            <div className={cx('h-2 w-40 overflow-hidden rounded-full', darkSurface ? 'bg-white/25' : 'bg-frame')} aria-hidden>
              <div className="h-full rounded-full bg-accent-soft transition-[width] duration-150" style={{ width: `${pct}%` }} />
            </div>
            <span className={cx('num text-sm font-bold', darkSurface ? 'text-white' : 'text-ink')}>
              0:{String(secs).padStart(2, '0')} / 0:{String(maxSecs).padStart(2, '0')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
