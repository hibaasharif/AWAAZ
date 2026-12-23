'use client';
import { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  Bell,
  Calendar,
  ChevronLeft,
  Package,
  Percent,
  Printer,
  Receipt,
  Search,
  UserRound,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatDate, rs, t } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { Button, Card, EmptyState, ErrorNote, Modal, Pill, Skeleton, StatusBadge, SuccessToast, cx } from '@/components/ui';

export default function Invoices() {
  return (
    <OwnerShell>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <List />
      </Suspense>
    </OwnerShell>
  );
}

function List() {
  const { L } = useOwner();
  const qc = useQueryClient();
  const params = useSearchParams();
  const customerId = params.get('customerId') ?? '';
  const [status, setStatus] = useState<'' | 'unpaid' | 'partly_paid' | 'paid'>('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'easypaisa' | 'jazzcash' | 'bank'>('cash');
  const [discAmount, setDiscAmount] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const q = useQuery({
    queryKey: ['invoices', status, customerId],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '50' });
      if (status) qs.set('status', status);
      if (customerId) qs.set('customerId', customerId);
      return api<{ items: any[] }>(`/invoices?${qs.toString()}`);
    },
  });

  const detail = useQuery({
    queryKey: ['invoice-detail', selectedId],
    queryFn: () => api(`/invoices/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const refreshAfterMutation = () => {
    ['invoices', 'invoice-detail', 'dashboard', 'trend', 'pending-dues', 'summary', 'best'].forEach((k) =>
      qc.invalidateQueries({ queryKey: [k] }),
    );
  };

  const pay = useMutation({
    mutationFn: () =>
      api('/payments', {
        method: 'POST',
        json: {
          customerId: detail.data.customerId,
          invoiceId: detail.data._id ?? detail.data.id,
          amount: Number(payAmount),
          method: payMethod,
        },
      }),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      setPayAmount('');
      refreshAfterMutation();
      showToast(t(L, 'paidOk'));
    },
    onError: (e) => setActionError(e instanceof ApiError ? e.message : String(e)),
  });

  const discount = useMutation({
    mutationFn: () =>
      api('/invoices/discount', {
        method: 'POST',
        json: { invoiceId: detail.data._id ?? detail.data.id, amount: Number(discAmount) },
      }),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      setDiscAmount('');
      refreshAfterMutation();
      showToast(t(L, 'discountApplied'));
    },
    onError: (e) => setActionError(e instanceof ApiError ? e.message : String(e)),
  });

  const remind = useMutation({
    mutationFn: () =>
      api('/reminders', {
        method: 'POST',
        json: { customerId: detail.data.customerId, invoiceId: detail.data._id ?? detail.data.id },
      }),
    onMutate: () => setActionError(null),
    onSuccess: () => showToast(t(L, 'reminderSent')),
    onError: (e) => setActionError(e instanceof ApiError ? e.message : String(e)),
  });

  const filtered = useMemo(() => {
    const items = q.data?.items ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (inv) =>
        String(inv.invoiceNumber ?? '').toLowerCase().includes(term) ||
        String(inv.customerName ?? inv.customer?.name ?? '').toLowerCase().includes(term),
    );
  }, [q.data, search]);

  const labels = { paid: t(L, 'paid'), partly: t(L, 'partlyPaid'), unpaid: t(L, 'unpaid') };
  const tabs: [typeof status, string][] = [
    ['', t(L, 'all')],
    ['unpaid', labels.unpaid],
    ['partly_paid', labels.partly],
    ['paid', labels.paid],
  ];

  const totalShown = filtered.reduce((acc, i) => acc + (i.total ?? 0), 0);
  const balanceShown = filtered.reduce((acc, i) => acc + (i.balance ?? 0), 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="heading-script text-3xl sm:text-4xl">{t(L, 'invoices')}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="white">
            <span className="num font-semibold">{filtered.length}</span> {t(L, 'bills')}
          </Pill>
          <Pill tone="ink">
            {t(L, 'balance')}: <span className="num font-semibold">{rs(balanceShown)}</span>
          </Pill>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1" role="tablist">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={status === k}
              onClick={() => setStatus(k)}
              className={cx(
                'shrink-0 cursor-pointer rounded-lg px-3.5 py-2 text-xs font-medium transition sm:text-sm',
                status === k ? 'bg-pine text-white' : 'text-ink-2 hover:bg-muted',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="relative flex w-full items-center sm:w-64">
          <Search className="pointer-events-none absolute start-3.5 size-4 text-ink-3" aria-hidden />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(L, 'search')}
            className="h-10 w-full rounded-xl border border-line bg-surface ps-10 pe-4 text-sm outline-none focus:border-accent"
          />
        </label>
      </div>

      {q.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => q.refetch()} retryLabel={t(L, 'retry')} />}

      <Card className="p-2 sm:p-3">
        {q.isLoading ? (
          <Skeleton className="h-48" />
        ) : !filtered.length ? (
          <EmptyState icon={<Receipt className="size-6" aria-hidden />} text={search ? t(L, 'noMatches') : t(L, 'nothingYet')} />
        ) : (
          <ul className="flex flex-col divide-y divide-line/70" data-testid="invoice-list">
            {filtered.map((inv) => {
              const id = inv._id ?? inv.id;
              const num = inv.invoiceNumber ?? inv.number;
              const ratio = inv.total > 0 ? Math.min(100, Math.round(((inv.paid ?? 0) / inv.total) * 100)) : 0;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => { setSelectedId(String(id)); setActionError(null); setPayAmount(''); setDiscAmount(''); }}
                    className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 rounded-xl p-3 text-start transition hover:bg-muted sm:flex-nowrap sm:gap-4"
                  >
            <span className="num grid h-10 shrink-0 place-items-center rounded-xl border border-line bg-accent-tint px-3 text-sm font-bold text-pine">
                      #{num}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-medium">{inv.customerName ?? inv.customer?.name}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                        <span className="num inline-flex items-center gap-1">
                          <Calendar className="size-3" aria-hidden />
                          {formatDate(inv.date, L)}
                        </span>
                        {inv.status === 'partly_paid' && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-frame">
                              <span className="block h-full rounded-full bg-accent" style={{ width: `${ratio}%` }} />
                            </span>
                            <span className="num">{ratio}%</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="ms-auto flex shrink-0 items-center gap-2.5 sm:gap-4">
                      <StatusBadge status={inv.status} labels={labels} />
                      <div className="text-end">
                        <p className="num text-base font-bold text-pine">{rs(inv.total)}</p>
                        {inv.balance > 0 && (
                          <p className="num text-xs font-bold text-danger">{t(L, 'balance')} {rs(inv.balance)}</p>
                        )}
                      </div>
                      <ChevronLeft className="hidden size-4 text-ink-3 sm:block" aria-hidden />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {filtered.length > 0 && (
          <div className="mt-2 flex items-center justify-between border-t border-line px-3 pt-3 text-sm text-ink-3">
            <span>{t(L, 'total')}</span>
            <span className="num text-lg font-semibold text-pine">{rs(totalShown)}</span>
          </div>
        )}
      </Card>

      {/* Invoice Detail + Actions Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={
          <span className="flex items-center gap-2">
            <Receipt className="size-5 text-accent-dark" aria-hidden />
            <span className="num">#{detail.data?.invoiceNumber ?? '…'}</span>
          </span>
        }
        closeLabel={t(L, 'close')}
        dir="rtl"
      >
        {detail.isLoading ? (
          <Skeleton className="h-44" />
        ) : detail.isError ? (
          <ErrorNote text={t(L, 'offline')} onRetry={() => detail.refetch()} retryLabel={t(L, 'retry')} />
        ) : detail.data ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-muted p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="grid size-10 place-items-center rounded-xl bg-accent-tint text-pine">
                  <UserRound className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="font-semibold">{detail.data.customerName}</p>
                  <p className="num text-xs text-ink-3">{formatDate(detail.data.date, L)}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={detail.data.status} labels={labels} />
                <button
                  type="button"
                  onClick={() => window.print()}
                  title={t(L, 'printReceipt')}
                  className="no-print grid size-9 cursor-pointer place-items-center rounded-lg border border-line bg-surface text-ink-2 hover:border-accent"
                >
                  <Printer className="size-4" aria-hidden />
                </button>
              </div>
            </div>

            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-3">
                <Package className="size-3.5" aria-hidden />
                {t(L, 'items')}
              </h3>
              <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-muted px-3">
                {(detail.data.items ?? []).map((it: any, idx: number) => (
                  <li key={idx} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">{it.name}</span>
                    <span className="num text-xs text-ink-3">{it.qty} × {rs(it.unitPrice)}</span>
                    <span className="num font-semibold">{rs(it.lineTotal)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-frame p-3.5 text-sm">
              <div className="flex justify-between text-ink-2"><span>{t(L, 'subtotal')}</span><span className="num">{rs(detail.data.subtotal)}</span></div>
              {detail.data.discount > 0 && (
                <div className="flex justify-between text-success"><span>{t(L, 'discount')}</span><span className="num">- {rs(detail.data.discount)}</span></div>
              )}
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold text-ink"><span>{t(L, 'total')}</span><span className="num">{rs(detail.data.total)}</span></div>
              <div className="flex justify-between text-ink-2"><span>{t(L, 'paid')}</span><span className="num text-success">{rs(detail.data.paid)}</span></div>
              <div className="flex justify-between font-semibold text-ink"><span>{t(L, 'balance')}</span><span className="num text-danger">{rs(detail.data.balance)}</span></div>
            </div>

            {/* Real actions when balance > 0 */}
            {detail.data.balance > 0 && (
              <div className="no-print flex flex-col gap-3 rounded-xl border border-accent/25 bg-accent-tint p-3.5">
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => { e.preventDefault(); if (Number(payAmount) > 0) pay.mutate(); }}
                >
                  <input
                    type="number"
                    min={1}
                    max={detail.data.balance}
                    placeholder={`${t(L, 'amount')} (${detail.data.balance})`}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="num h-10 min-w-28 flex-1 rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-accent"
                  />
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    className="h-10 rounded-lg border border-line bg-surface px-2 text-xs outline-none focus:border-accent"
                  >
                    <option value="cash">{t(L, 'methodCash')}</option>
                    <option value="easypaisa">{t(L, 'methodEasypaisa')}</option>
                    <option value="jazzcash">{t(L, 'methodJazzcash')}</option>
                    <option value="bank">{t(L, 'methodBank')}</option>
                  </select>
                  <Button type="submit" tone="accent" loading={pay.isPending} disabled={!payAmount || Number(payAmount) <= 0} className="min-h-10 px-4 text-xs">
                    <Banknote className="size-4" aria-hidden />
                    {t(L, 'recordPayment')}
                  </Button>
                </form>

                <div className="flex flex-wrap gap-2">
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={(e) => { e.preventDefault(); if (Number(discAmount) > 0) discount.mutate(); }}
                  >
                    <input
                      type="number"
                      min={1}
                      max={detail.data.balance}
                      placeholder={t(L, 'discount')}
                      value={discAmount}
                      onChange={(e) => setDiscAmount(e.target.value)}
                      className="num h-9 min-w-24 flex-1 rounded-lg border border-line bg-surface px-3 text-xs outline-none focus:border-accent"
                    />
                    <Button type="submit" tone="outline" loading={discount.isPending} disabled={!discAmount || Number(discAmount) <= 0} className="min-h-9 px-3 text-xs">
                      <Percent className="size-3.5" aria-hidden />
                      {t(L, 'applyDiscount')}
                    </Button>
                  </form>
                  <Button tone="ink" loading={remind.isPending} onClick={() => remind.mutate()} className="min-h-9 px-3 text-xs">
                    <Bell className="size-3.5" aria-hidden />
                    {t(L, 'sendReminder')}
                  </Button>
                </div>
              </div>
            )}

            {actionError && <ErrorNote text={actionError} />}
            {detail.data.notes && <p className="rounded-lg bg-muted px-3 py-2 text-sm text-ink-2">{detail.data.notes}</p>}
          </div>
        ) : null}
      </Modal>

      <SuccessToast text={toast} />
    </div>
  );
}
