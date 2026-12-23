'use client';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Clock, Loader2, X } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({
  children,
  className,
  tone = 'white',
}: {
  children: ReactNode;
  className?: string;
  tone?: 'white' | 'frame' | 'accent' | 'ink' | 'muted' | 'tint';
}) {
  const tones = {
    white: 'bg-surface border border-line shadow-[var(--shadow-card)] text-ink',
    frame: 'bg-frame border border-line text-ink',
    muted: 'bg-muted border border-line text-ink',
    tint: 'bg-accent-tint border-2 border-accent/35 text-ink',
    accent: 'hero-voice text-white shadow-[var(--shadow-card-hover)] border border-pine-2',
    ink: 'bg-pine text-white shadow-[var(--shadow-card)] border border-pine-2',
  };
  return (
    <section className={cx('min-w-0 rounded-[var(--radius-card)] p-4 sm:p-5', tones[tone], className)}>
      {children}
    </section>
  );
}

type BtnTone = 'ink' | 'outline' | 'ghost' | 'accent' | 'danger' | 'success';
export function Button({
  tone = 'ink',
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: BtnTone; loading?: boolean }) {
  const tones: Record<BtnTone, string> = {
    ink: 'bg-pine text-white hover:bg-pine-2 shadow-sm',
    outline: 'bg-surface text-ink border-2 border-line hover:bg-muted hover:border-ink-3',
    ghost: 'bg-transparent text-ink-2 hover:bg-frame',
    accent: 'bg-accent text-white font-bold hover:bg-accent-dark shadow-sm',
    danger: 'bg-danger text-white hover:brightness-95 shadow-sm',
    success: 'bg-success text-white hover:brightness-95 shadow-sm',
  };
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl px-5 text-base font-bold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
        tones[tone],
        className,
      )}
    >
      {loading && <Loader2 className="size-5 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      title={label}
      className={cx(
        'grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-line bg-surface text-ink transition hover:bg-muted active:scale-95',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Pill({
  children,
  tone = 'muted',
  className,
}: {
  children: ReactNode;
  tone?: 'muted' | 'accent' | 'ink' | 'success' | 'warning' | 'danger' | 'white';
  className?: string;
}) {
  const tones = {
    muted: 'bg-frame text-ink-2 border border-line/80',
    white: 'bg-surface text-ink border border-line',
    accent: 'bg-accent-soft text-pine border border-accent/35',
    ink: 'bg-pine text-white',
    success: 'bg-success-soft text-success border border-success/25',
    warning: 'bg-warning-soft text-warning border border-warning/30',
    danger: 'bg-danger-soft text-danger border border-danger/25',
  };
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold sm:text-sm', tones[tone], className)}>
      {children}
    </span>
  );
}

export function BigNumber({ value, unit, className }: { value: ReactNode; unit?: ReactNode; className?: string }) {
  return (
    <span className={cx('num inline-flex max-w-full flex-wrap items-baseline gap-2', className)}>
      <span className="truncate text-2xl font-bold tracking-tight sm:text-3xl xl:text-[2.1rem]">{value}</span>
      {unit && <span className="text-sm font-semibold text-ink-3">{unit}</span>}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-6 animate-spin text-accent', className)} aria-hidden />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-2xl bg-frame', className)} aria-hidden />;
}

export function EmptyState({ icon, text, hint }: { icon: ReactNode; text: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <div className="grid size-14 place-items-center rounded-2xl bg-accent-tint text-accent-dark">{icon}</div>
      <p className="text-base font-bold text-ink-2 sm:text-lg">{text}</p>
      {hint && <p className="max-w-xs text-sm font-medium text-ink-3">{hint}</p>}
    </div>
  );
}

export function ErrorNote({ text, onRetry, retryLabel }: { text: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger sm:text-base">
      <span className="flex items-center gap-2.5"><AlertCircle className="size-5 shrink-0" aria-hidden />{text}</span>
      {onRetry && <button className="cursor-pointer underline" onClick={onRetry}>{retryLabel ?? 'دوبارہ'}</button>}
    </div>
  );
}

export function SuccessToast({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div role="status" className="animate-slide-up fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-pine px-5 py-3.5 text-base font-bold text-white shadow-2xl lg:bottom-6">
      <CheckCircle2 className="size-5 shrink-0 text-accent-soft" aria-hidden />
      <span>{text}</span>
    </div>
  );
}

export function StatusBadge({
  status,
  labels,
}: {
  status: 'paid' | 'partly_paid' | 'unpaid';
  labels: { paid: string; partly: string; unpaid: string };
}) {
  if (status === 'paid') {
    return <Pill tone="success"><CheckCircle2 className="size-4" aria-hidden />{labels.paid}</Pill>;
  }
  if (status === 'partly_paid') {
    return <Pill tone="warning"><Clock className="size-4" aria-hidden />{labels.partly}</Pill>;
  }
  return <Pill tone="danger"><AlertCircle className="size-4" aria-hidden />{labels.unpaid}</Pill>;
}

/** 4-step live pipeline indicator styled for high readability on the dark teal voice hub. */
export function CommandStatusStepper({
  activeStep,
  labels,
}: {
  activeStep: 0 | 1 | 2 | 3 | 4;
  labels: [string, string, string, string];
}) {
  return (
    <ol className="grid w-full grid-cols-4 gap-1.5 sm:gap-2" aria-label="Command progress">
      {labels.map((label, idx) => {
        const step = idx + 1;
        const done = activeStep > step || activeStep === 4;
        const current = activeStep === step && activeStep !== 4;
        return (
          <li
            key={label}
            className={cx(
              'flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center text-xs font-bold transition-all sm:flex-row sm:gap-1.5 sm:text-sm',
              done
                ? 'bg-accent-soft text-pine'
                : current
                  ? 'bg-white text-pine shadow-md ring-2 ring-accent-soft'
                  : 'bg-white/15 text-white',
            )}
          >
            <span className={cx('num grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold', done ? 'bg-pine text-accent-soft' : current ? 'bg-accent text-white' : 'bg-white/25 text-white')}>
              {done ? '✓' : step}
            </span>
            <span className="truncate">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Modal({
  open,
  onClose,
  title,
  closeLabel = 'بند کریں',
  dir,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  closeLabel?: string;
  dir?: 'rtl' | 'ltr';
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        dir={dir}
        onClick={(e) => e.stopPropagation()}
        className="animate-slide-up max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-[24px] border-2 border-line bg-surface p-5 shadow-2xl sm:rounded-[24px] sm:p-6"
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3">
          <div className="min-w-0 text-xl font-bold text-ink">{title}</div>
          <IconButton label={closeLabel} onClick={onClose} className="bg-muted">
            <X className="size-5" aria-hidden />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}
