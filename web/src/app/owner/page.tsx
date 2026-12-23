'use client';
// Owner Main Screen — Authentic WhatsApp Business Voice-First Layout
// Zero English and zero developer jargon for the shopkeeper:
// - 3 bold high-contrast summary tiles (Sales, Collected, Pending Dues)
// - One large, unmistakable microphone hub with 4-step live status indicator
// - Confirmation card directly attached with big Confirm / Cancel buttons
// - WhatsApp-style command history with clear status pills
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpLeft,
  Banknote,
  Calendar,
  History,
  Keyboard,
  Mic,
  Receipt,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { OWNER_EXAMPLES, actionName, formatDate, formatTime, rs, t } from '@/lib/i18n';
import { useRecorder } from '@/lib/recorder';
import { useSocketConnected, useSocketEvent } from '@/lib/socket';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { MicButton } from '@/components/MicButton';
import { CommandCard, isBusy, statusPill, type Command } from '@/components/CommandCard';
import { SalesTrendChart, type TrendPoint } from '@/components/SalesTrendChart';
import { BigNumber, Button, Card, CommandStatusStepper, EmptyState, ErrorNote, Pill, Skeleton, cx } from '@/components/ui';

export default function OwnerHome() {
  return <OwnerShell><Dashboard /></OwnerShell>;
}

function Dashboard() {
  const { L, business } = useOwner();
  const qc = useQueryClient();
  const live = useSocketConnected();
  const [current, setCurrent] = useState<Command | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');

  const voiceStatus = useQuery({
    queryKey: ['voice-status'],
    queryFn: () => api<{ ready: boolean; engine: string; sttAvailable: boolean }>('/voice/status'),
    staleTime: 30_000,
  });
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard/summary') });
  const trend = useQuery({ queryKey: ['trend'], queryFn: () => api<{ series: TrendPoint[] }>('/reports/trend?days=7') });
  const history = useQuery({ queryKey: ['commands'], queryFn: () => api<{ items: Command[] }>('/voice/commands?limit=8') });

  const refreshAll = useCallback(() => {
    ['dashboard', 'trend', 'invoices', 'customers', 'inventory', 'summary', 'best', 'audit'].forEach((k) =>
      qc.invalidateQueries({ queryKey: [k] }),
    );
  }, [qc]);

  useSocketEvent<Command>('command.status', useCallback((c: Command) => {
    setCurrent((cur) => (!cur || cur.id === c.id ? c : cur));
    qc.invalidateQueries({ queryKey: ['commands'] });
    if (c.status === 'executed' || c.status === 'partly_executed') refreshAll();
  }, [qc, refreshAll]));

  useSocketEvent('business.updated', refreshAll);

  const fail = (e: unknown) =>
    setError(
      e instanceof ApiError
        ? e.code === 'KAFKA_UNAVAILABLE' || e.code === 'AI_UNAVAILABLE' || e.code === 'VOICE_UNAVAILABLE'
          ? t(L, 'voiceUnavailable')
          : e.message
        : String(e),
    );

  const send = useMutation({
    mutationFn: async (input: { audio?: Blob; text?: string }) => {
      const form = new FormData();
      if (input.audio) form.set('audio', input.audio, 'command');
      if (input.text) form.set('text', input.text);
      if (replyTo) form.set('replyTo', replyTo);
      return api<Command>('/voice/commands', { method: 'POST', body: form });
    },
    onMutate: () => setError(null),
    onSuccess: (c) => {
      setCurrent(c);
      setReplyTo(null);
      setTyped('');
      qc.invalidateQueries({ queryKey: ['commands'] });
    },
    onError: fail,
  });

  const act = useMutation({
    mutationFn: ({ id, op, optionId, name, phone }: { id: string; op: 'confirm' | 'cancel' | 'choose'; optionId?: string; name?: string; phone?: string }) =>
      api<Command>(`/voice/commands/${id}/${op}`, {
        method: 'POST',
        json: op === 'choose' ? { optionId, ...(name && { name }), ...(phone && { phone }) } : {},
      }),
    onMutate: () => setError(null),
    onSuccess: (c) => {
      setCurrent(c);
      qc.invalidateQueries({ queryKey: ['commands'] });
    },
    onError: fail,
  });

  const rec = useRecorder(useCallback((blob: Blob) => send.mutate({ audio: blob }), [send]));
  const busy = send.isPending || (current ? isBusy(current.status) : false);
  const phase = rec.state === 'recording' ? 'recording' : busy ? 'busy' : 'idle';
  const label =
    rec.state === 'recording'
      ? t(L, 'listening')
      : send.isPending
        ? t(L, 'uploading')
        : current?.status === 'executing'
          ? t(L, 'executing')
          : busy
            ? t(L, 'understanding')
            : replyTo
              ? t(L, 'replyVoice')
              : t(L, 'tapToSpeak');

  const stepperPhase: 0 | 1 | 2 | 3 | 4 =
    rec.state === 'recording'
      ? 1
      : send.isPending || (current && ['received', 'processing', 'transcribing', 'interpreting', 'queued'].includes(current.status))
        ? 2
        : current && ['awaiting_confirmation', 'needs_clarification', 'needs_choice', 'executing'].includes(current.status)
          ? 3
          : current && ['executed', 'answered'].includes(current.status)
            ? 4
            : 0;

  const today = summary.data?.today;
  const dues = summary.data?.dues;
  const maxDue = Math.max(1, ...(dues?.customers ?? []).map((c: any) => c.due ?? 0));
  const examples = OWNER_EXAMPLES[L] ?? OWNER_EXAMPLES.ur ?? [];

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      {/* Crisp Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-ink-2">{t(L, 'welcome')}</p>
          <h1 className="heading-script truncate text-3xl text-ink sm:text-4xl">{business?.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {voiceStatus.data && (
            <Pill tone={voiceStatus.data.sttAvailable ? 'success' : 'warning'}>
              <Mic className="size-4" aria-hidden />
              <span>{voiceStatus.data.sttAvailable ? t(L, 'voiceReady') : t(L, 'voiceMock')}</span>
            </Pill>
          )}
          <Pill tone="white">
            <span className={cx('size-2.5 rounded-full', live ? 'bg-accent' : 'bg-warning')} />
            <span>{live ? t(L, 'live') : t(L, 'offlineLive')}</span>
          </Pill>
          <Pill tone="white" className="hidden sm:inline-flex">
            <Calendar className="size-4 text-pine" aria-hidden />
            <span className="text-sm font-bold">{formatDate(new Date(), L)}</span>
          </Pill>
        </div>
      </header>

      {/* Top 3 Bold Today Summary Tiles */}
      <div className="grid gap-3.5 sm:grid-cols-3 sm:gap-4">
        <Card className="flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-base font-bold text-ink-2">
              <span className="grid size-9 place-items-center rounded-xl bg-accent-tint text-accent-dark"><Receipt className="size-5" aria-hidden /></span>
              {t(L, 'today')} · {t(L, 'sales')}
            </span>
            <Link href="/owner/invoices" aria-label={t(L, 'invoices')} className="text-pine hover:text-accent-dark">
              <ArrowUpLeft className="size-5" aria-hidden />
            </Link>
          </div>
          {summary.isLoading ? <Skeleton className="h-10" /> : <BigNumber value={rs(today?.salesTotal)} className="text-ink" />}
          <span className="text-sm font-bold text-ink-2"><span className="num font-bold text-pine">{today?.invoiceCount ?? 0}</span> {t(L, 'bills')}</span>
        </Card>

        <Card className="flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-base font-bold text-ink-2">
              <span className="grid size-9 place-items-center rounded-xl bg-success-soft text-success"><Banknote className="size-5" aria-hidden /></span>
              {t(L, 'today')} · {t(L, 'received')}
            </span>
          </div>
          {summary.isLoading ? <Skeleton className="h-10" /> : <BigNumber value={rs(today?.paymentsReceived)} className="text-success" />}
          <span className="text-sm font-bold text-ink-2"><span className="num font-bold text-success">{today?.paymentCount ?? 0}</span> {t(L, 'payments')}</span>
        </Card>

        <Card tone="ink" className="surface-grid flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-base font-bold text-white">
              <span className="grid size-9 place-items-center rounded-xl bg-white/15 text-accent-soft"><Wallet className="size-5" aria-hidden /></span>
              {t(L, 'dues')}
            </span>
            <Link href="/owner/customers" aria-label={t(L, 'customers')} className="text-accent-soft hover:text-white">
              <ArrowUpLeft className="size-5" aria-hidden />
            </Link>
          </div>
          {summary.isLoading ? <Skeleton className="h-10 bg-white/15" /> : <BigNumber value={rs(dues?.totalDue)} className="text-white" />}
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-accent-soft">
            <Users className="size-4" aria-hidden />
            <span className="num font-bold text-white">{dues?.customerCount ?? 0}</span> {t(L, 'customers')}
          </span>
        </Card>
      </div>

      {summary.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => summary.refetch()} retryLabel={t(L, 'retry')} />}

      {/* Main Split: Big Voice Hub + Command Confirmation & WhatsApp History */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          {/* WhatsApp Business Voice Command Hub */}
          <Card tone="accent" className="surface-grid flex flex-col items-center gap-6 px-4 py-8 sm:px-7 sm:py-9">
            <CommandStatusStepper
              activeStep={stepperPhase}
              labels={[t(L, 'stepListen'), t(L, 'stepUnderstand'), t(L, 'stepConfirm'), t(L, 'stepDone')]}
            />

            <MicButton
              darkSurface
              phase={phase}
              label={label}
              elapsedMs={rec.elapsed}
              maxMs={rec.maxMs}
              onPress={() => (rec.state === 'recording' ? rec.stop() : void rec.start())}
            />

            {rec.state === 'denied' && <ErrorNote text={t(L, 'micDenied')} />}
            {rec.state === 'unsupported' && <ErrorNote text={t(L, 'voiceUnavailable')} />}

            <p className="inline-flex items-center gap-2 text-center text-sm font-semibold text-accent-soft">
              <ShieldCheck className="size-4 shrink-0" aria-hidden />
              <span>{t(L, 'audioPolicy')}</span>
            </p>

            {/* Unobtrusive collapsible test input (Task 1.4 mock/text fallback, fully in owner's language) */}
            <div className="flex w-full flex-col items-center gap-3">
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/30 bg-white/15 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/25"
                onClick={() => setTyping((v) => !v)}
              >
                <Keyboard className="size-4 text-accent-soft" aria-hidden />
                <span>{t(L, 'typeInstead')}</span>
              </button>

              {typing && (
                <div className="flex w-full max-w-lg flex-col gap-3 rounded-2xl bg-surface p-4 text-ink shadow-xl">
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (typed.trim()) send.mutate({ text: typed.trim() });
                    }}
                  >
                    <input
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                      dir="auto"
                      placeholder={t(L, 'typePlaceholder')}
                      aria-label={t(L, 'typeInstead')}
                      data-testid="command-text"
                      className="h-12 min-w-0 flex-1 rounded-xl border-2 border-line bg-muted px-3.5 text-base font-bold text-ink outline-none focus:border-accent focus:bg-surface"
                    />
                    <Button type="submit" tone="accent" loading={send.isPending} className="min-h-12 shrink-0 px-5 text-base">
                      {t(L, 'send')}
                    </Button>
                  </form>
                  {examples.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Sparkles className="size-4 shrink-0 text-accent-dark" aria-hidden />
                      {examples.map((ex) => (
                        <button
                          key={ex.text}
                          type="button"
                          onClick={() => setTyped(ex.text)}
                          className="cursor-pointer rounded-xl border border-line bg-accent-tint px-3 py-1 text-sm font-bold text-pine transition hover:border-accent hover:bg-accent-soft"
                        >
                          {ex.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>

          {error && <ErrorNote text={error} />}

          {current && (
            <CommandCard
              cmd={current}
              L={L}
              busy={act.isPending}
              onConfirm={() => act.mutate({ id: current.id, op: 'confirm' })}
              onCancel={() => act.mutate({ id: current.id, op: 'cancel' })}
              onChoose={(optionId, extra) => act.mutate({ id: current.id, op: 'choose', optionId, ...extra })}
              onAgain={() => { setReplyTo(current.id); void rec.start(); }}
            />
          )}
        </div>

        {/* Right Column: WhatsApp-style Command History + Dues + 7-day Trend */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* Command History (Primary Task 2.6 requirement right on top!) */}
          <Card className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
              <History className="size-5 text-pine" aria-hidden />
              {t(L, 'history')}
            </h2>
            {history.isLoading ? (
              <Skeleton className="h-28" />
            ) : !history.data?.items.length ? (
              <EmptyState icon={<History className="size-6" aria-hidden />} text={t(L, 'nothingYet')} />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {history.data.items.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setCurrent(c)}
                      className={cx(
                        'flex w-full cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-3 text-start transition',
                        current?.id === c.id
                          ? 'border-accent bg-accent-soft/65'
                          : 'border-line bg-muted hover:border-accent/60 hover:bg-accent-tint',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p dir="auto" className="truncate text-base font-bold text-ink">
                          {c.transcriptDisplay ?? c.transcript ?? '…'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-2">
                          <span>{(c.actions ?? []).map((a) => actionName(a.type, L)).join(' · ')}</span>
                          <span className="num text-xs font-bold text-ink-3">{formatTime(c.createdAt)}</span>
                        </div>
                      </div>
                      {statusPill(c.status, L)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Pending Dues Leaderboard */}
          {dues?.customers?.length > 0 && (
            <Card className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
                  <Wallet className="size-5 text-pine" aria-hidden />
                  {t(L, 'topDebtors')}
                </h2>
                <Link href="/owner/customers" className="text-sm font-bold text-accent-dark hover:underline">
                  {t(L, 'customers')}
                </Link>
              </div>
              <ul className="flex flex-col divide-y divide-line">
                {dues.customers.slice(0, 5).map((c: any) => {
                  const pct = Math.max(10, Math.round(((c.due ?? 0) / maxDue) * 100));
                  return (
                    <li key={c.customerId} className="flex items-center gap-3 py-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-pine text-base font-bold text-white">
                        {c.customerName?.[0] ?? '?'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-base font-bold text-ink">{c.customerName}</p>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-frame">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <span className="num shrink-0 text-base font-bold text-pine">{rs(c.due)}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {/* 7-Day Sales & Collections Chart */}
          <Card className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
                <TrendingUp className="size-5 text-pine" aria-hidden />
                {t(L, 'salesTrend')}
              </h2>
              <Link href="/owner/reports" className="text-sm font-bold text-accent-dark hover:underline">
                {t(L, 'reports')}
              </Link>
            </div>
            {trend.isLoading ? (
              <Skeleton className="h-44" />
            ) : (
              <SalesTrendChart
                series={trend.data?.series ?? []}
                salesLabel={t(L, 'sales')}
                receivedLabel={t(L, 'received')}
                lang={L}
              />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
