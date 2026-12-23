'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Award, Banknote, Phone, Receipt, ShoppingBag, TrendingDown, TrendingUp, Truck, Users, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { formatDate, rs, t } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { SalesTrendChart, type TrendPoint } from '@/components/SalesTrendChart';
import { BigNumber, Card, EmptyState, ErrorNote, Pill, Skeleton, cx } from '@/components/ui';

type Period = 'today' | 'week' | 'month' | 'all';

export default function Reports() { return <OwnerShell><View /></OwnerShell>; }

function View() {
  const { L } = useOwner();
  const [period, setPeriod] = useState<Period>('month');
  const day = useQuery({ queryKey: ['summary'], queryFn: () => api('/reports/daily-summary') });
  const trend = useQuery({ queryKey: ['trend'], queryFn: () => api<{ series: TrendPoint[] }>('/reports/trend?days=7') });
  const best = useQuery({ queryKey: ['best', period], queryFn: () => api(`/reports/best-customers?period=${period}&limit=6`) });
  const expenses = useQuery({ queryKey: ['expenses'], queryFn: () => api<{ items: any[] }>('/expenses?limit=6') });
  const purchases = useQuery({ queryKey: ['purchases'], queryFn: () => api<{ items: any[] }>('/purchases?limit=6') });
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => api<{ items: any[] }>('/suppliers?limit=10') });

  const d = day.data;
  const max = Math.max(1, ...(best.data?.customers ?? []).map((c: any) => c.spent ?? 0));
  const periods: Period[] = ['today', 'week', 'month', 'all'];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="heading-script text-3xl sm:text-4xl">{t(L, 'reports')}</h1>
        {d?.newCustomers != null && (
          <Pill tone="white"><Users className="size-3.5 text-accent-dark" aria-hidden /><span className="num font-semibold">{d.newCustomers}</span>{t(L, 'newCustomers')}</Pill>
        )}
      </div>

      {day.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => day.refetch()} retryLabel={t(L, 'retry')} />}

      {day.isLoading ? <Skeleton className="h-28" /> : d && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="flex flex-col gap-2"><p className="flex items-center gap-2 text-xs font-medium text-ink-3"><Receipt className="size-4 text-accent-dark" aria-hidden />{t(L, 'sales')}</p><BigNumber value={rs(d.salesTotal)} /></Card>
          <Card className="flex flex-col gap-2"><p className="flex items-center gap-2 text-xs font-medium text-ink-3"><Banknote className="size-4 text-success" aria-hidden />{t(L, 'received')}</p><BigNumber value={rs(d.paymentsReceived)} /></Card>
          <Card className="flex flex-col gap-2"><p className="flex items-center gap-2 text-xs font-medium text-ink-3"><TrendingDown className="size-4 text-danger" aria-hidden />{t(L, 'expenses')} · {t(L, 'purchases')}</p><BigNumber value={rs((d.expensesTotal ?? 0) + (d.purchasesTotal ?? 0))} /></Card>
          <Card tone="ink" className="surface-grid flex flex-col gap-2"><p className="flex items-center gap-2 text-sm font-bold text-white"><Wallet className="size-5 text-accent-soft" aria-hidden />{t(L, 'dues')}</p><BigNumber value={rs(d.pendingDuesTotal)} className="text-white" /></Card>
        </div>
      )}

      {/* 7-day trend chart */}
      <Card className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold"><TrendingUp className="size-5 text-accent-dark" aria-hidden />{t(L, 'salesTrend')}</h2>
        {trend.isLoading ? <Skeleton className="h-44" /> : <SalesTrendChart series={trend.data?.series ?? []} salesLabel={t(L, 'sales')} receivedLabel={t(L, 'received')} lang={L} />}
      </Card>

      {/* Best customers bar chart */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold"><Award className="size-5 text-accent-dark" aria-hidden />{t(L, 'bestCustomers')}</h2>
          <div className="flex gap-1 rounded-xl border border-line bg-muted p-1" role="tablist">
            {periods.map((p) => (
              <button key={p} type="button" role="tab" aria-selected={period === p} onClick={() => setPeriod(p)}
                className={cx('cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition', period === p ? 'bg-pine text-white' : 'text-ink-2 hover:bg-surface')}>
                {t(L, p)}
              </button>
            ))}
          </div>
        </div>
        {best.isLoading ? <Skeleton className="h-32" /> : !(best.data?.customers ?? []).length ? (
          <EmptyState icon={<Award className="size-6" aria-hidden />} text={t(L, 'nothingYet')} />
        ) : (
          <div className="flex flex-col gap-3">
            {(best.data?.customers ?? []).map((c: any, i: number) => (
              <div key={c.customerId} className="flex items-center gap-3">
                <span className={cx('num grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold', i === 0 ? 'bg-accent text-pine' : 'bg-frame text-ink-2')}>{i + 1}</span>
                <span className="w-24 truncate text-sm font-medium sm:w-32">{c.customerName}</span>
                <div className="h-7 flex-1 overflow-hidden rounded-lg bg-frame">
                  <div className={cx('h-full rounded-lg transition-all', i === 0 ? 'bg-accent' : 'bg-pine')} style={{ width: `${Math.max(8, Math.round(((c.spent ?? 0) / max) * 100))}%` }} />
                </div>
                <span className="num min-w-20 text-end text-sm font-semibold text-pine">{rs(c.spent)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><TrendingDown className="size-4 text-danger" aria-hidden />{t(L, 'expenses')}</h2>
          {expenses.isLoading ? <Skeleton className="h-20" /> : !expenses.data?.items?.length ? <p className="py-4 text-center text-sm text-ink-3">{t(L, 'nothingYet')}</p> : (
            <ul className="flex flex-col divide-y divide-line/70">
              {expenses.data.items.map((ex) => (
                <li key={ex._id ?? ex.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium capitalize">{ex.category}</p><p className="num text-xs text-ink-3">{formatDate(ex.date, L)}</p></div>
                  <span className="num font-semibold text-danger">{rs(ex.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><ShoppingBag className="size-4 text-accent-dark" aria-hidden />{t(L, 'purchases')}</h2>
          {purchases.isLoading ? <Skeleton className="h-20" /> : !purchases.data?.items?.length ? <p className="py-4 text-center text-sm text-ink-3">{t(L, 'nothingYet')}</p> : (
            <ul className="flex flex-col divide-y divide-line/70">
              {purchases.data.items.map((pu) => (
                <li key={pu._id ?? pu.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium">{pu.supplierName}</p><p className="num text-xs text-ink-3">{formatDate(pu.date, L)}</p></div>
                  <span className="num font-semibold">{rs(pu.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Truck className="size-4 text-pine" aria-hidden />{t(L, 'suppliers')}</h2>
          {suppliers.isLoading ? <Skeleton className="h-20" /> : !suppliers.data?.items?.length ? <p className="py-4 text-center text-sm text-ink-3">{t(L, 'nothingYet')}</p> : (
            <ul className="flex flex-col divide-y divide-line/70">
              {suppliers.data.items.map((s) => (
                <li key={s._id ?? s.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="truncate font-medium">{s.name}</span>
                  {s.phone && <span className="num inline-flex items-center gap-1 text-xs text-ink-3"><Phone className="size-3" aria-hidden />{s.phone}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {d?.lowStockItems?.length > 0 && (
        <Card className="flex flex-wrap items-center gap-2 border-warning/30 bg-warning-soft/40">
          <span className="me-2 flex items-center gap-1.5 text-sm font-semibold text-warning"><AlertTriangle className="size-4" aria-hidden />{t(L, 'lowStock')}:</span>
          {d.lowStockItems.map((name: string) => <Pill key={name} tone="warning">{name}</Pill>)}
        </Card>
      )}
    </div>
  );
}
