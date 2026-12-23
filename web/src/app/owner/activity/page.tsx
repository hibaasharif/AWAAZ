'use client';
// System Health & Kafka Audit Event Log (Task 4 & Task 5 viva/observability screen).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Database, Radio, Server, ShieldCheck } from 'lucide-react';
import { API_URL, api } from '@/lib/api';
import { formatDate, formatTime, t } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { Card, EmptyState, ErrorNote, Pill, Skeleton, cx } from '@/components/ui';

export default function ActivityPage() {
  return <OwnerShell><View /></OwnerShell>;
}

function View() {
  const { L } = useOwner();
  const [filterType, setFilterType] = useState('');

  const audit = useQuery({
    queryKey: ['audit', filterType],
    queryFn: () => api<{ entries: any[] }>(`/audit?limit=60${filterType ? `&type=${encodeURIComponent(filterType)}` : ''}`),
  });

  const ready = useQuery({
    queryKey: ['ready-health'],
    queryFn: async () => {
      const r = await fetch(`${API_URL}/ready`);
      return r.json();
    },
  });
  const dashCache = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api('/dashboard/summary'),
  });

  const deps = ready.data?.deps ?? {};
  const isUp = (v: unknown) => typeof v === 'string' && (v === 'up' || v.startsWith('not used'));

  const types = ['', 'voice.command.received', 'command.interpreted', 'command.confirmed', 'invoice.created', 'payment.recorded', 'reminder.sent'];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="heading-script text-3xl sm:text-4xl">{t(L, 'activity')}</h1>
        <Pill tone="white"><ShieldCheck className="size-3.5 text-accent-dark" aria-hidden />{t(L, 'systemHealth')}</Pill>
      </div>

      {/* Live Infrastructure Health */}
      <div className="grid gap-3.5 sm:grid-cols-3">
        {[
          { label: t(L, 'mongoDb'), val: deps.mongo, icon: Database },
          { label: t(L, 'redisCache'), val: deps.redis, icon: Server },
          { label: t(L, 'kafkaBroker'), val: deps.kafka, icon: Radio },
        ].map(({ label, val, icon: Icon }) => {
          const ok = isUp(val);
          return (
            <Card key={label} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className={cx('grid size-10 place-items-center rounded-xl', ok ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-semibold">{label}</p>
                  <p className="num text-xs text-ink-3">{val ?? '…'}</p>
                </div>
              </div>
              <Pill tone={ok ? 'success' : 'warning'}>{ok ? t(L, 'healthy') : t(L, 'degraded')}</Pill>
            </Card>
          );
        })}
      </div>

      {/* Redis cache performance readout (cleanly placed here instead of cluttering the shopkeeper home screen) */}
      {dashCache.data?.cache && (
        <Card className="flex flex-wrap items-center justify-between gap-3 py-3.5" data-testid="cache-status">
          <span className="flex items-center gap-2 text-sm font-bold text-ink">
            <Server className="size-4 text-pine" aria-hidden />
            {t(L, 'speedLabel')}
          </span>
          <span className="num flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className={cx('rounded-lg px-2.5 py-1', dashCache.data.cache.sales.status === 'HIT' ? 'bg-success-soft text-success' : 'bg-frame text-ink-2')}>
              sales {dashCache.data.cache.sales.status} {dashCache.data.cache.sales.ms}ms
            </span>
            <span className={cx('rounded-lg px-2.5 py-1', dashCache.data.cache.dues.status === 'HIT' ? 'bg-success-soft text-success' : 'bg-frame text-ink-2')}>
              dues {dashCache.data.cache.dues.status} {dashCache.data.cache.dues.ms}ms
            </span>
          </span>
        </Card>
      )}

      {/* Event type filter */}
      <div className="flex w-full gap-1.5 overflow-x-auto pb-1">
        {types.map((tp) => (
          <button
            key={tp || 'all'}
            type="button"
            onClick={() => setFilterType(tp)}
            className={cx(
              'num shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium transition',
              filterType === tp ? 'border-pine bg-pine text-white' : 'border-line bg-surface text-ink-2 hover:border-accent',
            )}
          >
            {tp || t(L, 'all')}
          </button>
        ))}
      </div>

      {audit.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => audit.refetch()} retryLabel={t(L, 'retry')} />}

      <Card className="flex flex-col gap-3 p-3 sm:p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-base">
          <Activity className="size-4 text-accent-dark" aria-hidden />
          {t(L, 'eventLog')}
        </h2>

        {audit.isLoading ? (
          <Skeleton className="h-48" />
        ) : !(audit.data?.entries ?? []).length ? (
          <EmptyState icon={<Activity className="size-6" aria-hidden />} text={t(L, 'nothingYet')} />
        ) : (
          <ul className="flex flex-col divide-y divide-line/70">
            {(audit.data?.entries ?? []).map((ev) => (
              <li key={ev.eventId} className="flex flex-wrap items-center gap-3 py-3 text-xs sm:text-sm">
                <Pill tone={ev.topic?.includes('dlq') ? 'danger' : ev.topic?.includes('domain') ? 'success' : 'accent'} className="num text-[11px]">
                  {ev.topic}
                </Pill>
                <span className="num font-semibold text-pine">{ev.type}</span>
                {ev.requestId && (
                  <span className="num rounded bg-frame px-1.5 py-0.5 text-[10px] text-ink-3" title={t(L, 'requestId')}>
                    {String(ev.requestId).slice(0, 8)}
                  </span>
                )}
                <span className="num ms-auto text-xs text-ink-3">
                  {formatDate(ev.occurredAt, L)} · {formatTime(ev.occurredAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
