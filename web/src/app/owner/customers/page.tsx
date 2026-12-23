'use client';
// Customers directory + full Customer Statement / Khata modal with one-tap payment & reminder.
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Bell, Phone, Plus, Receipt, Search, Users, Wallet } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatDate, paymentMethodLabel, rs, t } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { BigNumber, Button, Card, EmptyState, ErrorNote, Modal, Pill, Skeleton, StatusBadge, SuccessToast } from '@/components/ui';

export default function Customers() {
  return <OwnerShell><View /></OwnerShell>;
}

function View() {
  const { L } = useOwner();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [addErr, setAddErr] = useState<string | null>(null);

  const validPkPhone = (raw: string) => /^(?:\+?92|0)3\d{9}$/.test(raw.replace(/[\s\-()]/g, ''));

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const customers = useQuery({ queryKey: ['customers'], queryFn: () => api<{ items: any[] }>('/customers?limit=100') });
  const dues = useQuery({ queryKey: ['pending-dues'], queryFn: () => api<{ totalDue: number; customerCount: number; customers: any[] }>('/reports/pending-dues?limit=50') });

  const cid = selected ? String(selected._id ?? selected.id) : null;
  const custBills = useQuery({
    queryKey: ['cust-bills', cid],
    queryFn: () => api<{ items: any[] }>(`/invoices?customerId=${cid}&limit=50`),
    enabled: Boolean(cid),
  });
  const custPays = useQuery({
    queryKey: ['cust-pays', cid],
    queryFn: () => api<{ items: any[] }>(`/payments?customerId=${cid}&limit=50`),
    enabled: Boolean(cid),
  });

  const refresh = () => {
    ['customers', 'pending-dues', 'cust-bills', 'cust-pays', 'dashboard', 'trend', 'invoices', 'summary'].forEach((k) =>
      qc.invalidateQueries({ queryKey: [k] }),
    );
  };

  const pay = useMutation({
    mutationFn: () => api('/payments', { method: 'POST', json: { customerId: cid, amount: Number(payAmount), method: 'cash' } }),
    onMutate: () => setErr(null),
    onSuccess: () => { setPayAmount(''); refresh(); showToast(t(L, 'paidOk')); },
    onError: (e) => setErr(e instanceof ApiError ? e.message : String(e)),
  });

  const remind = useMutation({
    mutationFn: () => api('/reminders', { method: 'POST', json: { customerId: cid } }),
    onMutate: () => setErr(null),
    onSuccess: () => showToast(t(L, 'reminderSent')),
    onError: (e) => setErr(e instanceof ApiError ? e.message : String(e)),
  });

  const createCust = useMutation({
    mutationFn: () => api('/customers', { method: 'POST', json: { name: newName.trim(), phone: newPhone.trim() } }),
    onMutate: () => setAddErr(null),
    onSuccess: () => {
      setNewName('');
      setNewPhone('');
      setAddOpen(false);
      refresh();
      showToast(t(L, 'savedOk'));
    },
    onError: (e) => setAddErr(e instanceof ApiError ? e.message : String(e)),
  });

  const dueMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of dues.data?.customers ?? []) m.set(String(d.customerId), d.due ?? 0);
    return m;
  }, [dues.data]);

  const list = useMemo(() => {
    const items = customers.data?.items ?? [];
    const term = search.trim().toLowerCase();
    const filtered = term
      ? items.filter((c) => String(c.name ?? '').toLowerCase().includes(term) || String(c.phone ?? '').includes(term))
      : items;
    return filtered.sort((a, b) => (dueMap.get(String(b._id ?? b.id)) ?? 0) - (dueMap.get(String(a._id ?? a.id)) ?? 0));
  }, [customers.data, search, dueMap]);

  const selectedDue = cid ? dueMap.get(cid) ?? 0 : 0;
  const labels = { paid: t(L, 'paid'), partly: t(L, 'partlyPaid'), unpaid: t(L, 'unpaid') };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="heading-script text-3xl sm:text-4xl">{t(L, 'customers')}</h1>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <label className="relative flex min-w-0 flex-1 items-center sm:w-64">
            <Search className="pointer-events-none absolute start-3.5 size-4 text-ink-3" aria-hidden />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(L, 'search')}
              className="h-10 w-full rounded-xl border border-line bg-surface ps-10 pe-4 text-sm outline-none focus:border-accent"
            />
          </label>
          <Button tone="accent" className="min-h-10 px-4 text-sm" onClick={() => { setAddErr(null); setAddOpen(true); }}>
            <Plus className="size-4" aria-hidden />{t(L, 'addCustomer')}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="flex flex-col gap-2">
          <span className="flex items-center gap-2 text-xs font-medium text-ink-3 sm:text-sm"><Users className="size-4 text-accent-dark" aria-hidden />{t(L, 'customers')}</span>
          <BigNumber value={customers.data?.items?.length ?? '—'} />
        </Card>
        <Card tone="ink" className="surface-grid flex flex-col gap-2">
          <span className="flex items-center gap-2 text-sm font-bold text-white"><Wallet className="size-5 text-accent-soft" aria-hidden />{t(L, 'topDebtors')}</span>
          <BigNumber value={rs(dues.data?.totalDue)} className="text-white" />
        </Card>
      </div>

      {customers.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => customers.refetch()} retryLabel={t(L, 'retry')} />}

      <Card className="p-2 sm:p-3">
        {customers.isLoading ? (
          <Skeleton className="h-48" />
        ) : !list.length ? (
          <EmptyState icon={<Users className="size-6" aria-hidden />} text={search ? t(L, 'noMatches') : t(L, 'nothingYet')} />
        ) : (
          <ul className="flex flex-col divide-y divide-line/70" data-testid="customers-list">
            {list.map((c) => {
              const id = String(c._id ?? c.id);
              const due = dueMap.get(id) ?? 0;
              return (
                <li key={id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                  <button
                    type="button"
                    onClick={() => { setSelected(c); setErr(null); setPayAmount(''); }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-start"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-tint text-base font-semibold text-pine">
                      {c.name?.[0] ?? '?'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-medium hover:text-accent-dark">{c.name}</p>
                      {c.phone && <p className="num flex items-center gap-1 text-xs text-ink-3"><Phone className="size-3" aria-hidden />{c.phone}</p>}
                    </div>
                  </button>
                  <div className="ms-auto flex items-center gap-2">
                    {due > 0 ? <Pill tone="warning"><span className="num font-semibold">{rs(due)}</span></Pill> : <Pill tone="success">{t(L, 'paid')}</Pill>}
                    <Button tone="outline" className="min-h-8 px-3 text-xs" onClick={() => { setSelected(c); setErr(null); }}>
                      {t(L, 'ledger')}
                    </Button>
                    <Link
                      href={`/owner/invoices?customerId=${id}`}
                      className="inline-flex h-8 items-center gap-1 rounded-xl border border-line bg-muted px-2.5 text-xs font-medium text-ink hover:border-accent"
                    >
                      <Receipt className="size-3.5" aria-hidden />
                      <span className="hidden sm:inline">{t(L, 'viewBills')}</span>
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Customer Statement / Khata Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={
          <span className="flex items-center gap-2">
            <span>{selected?.name}</span>
            <Pill tone="muted" className="text-xs">{t(L, 'ledger')}</Pill>
          </span>
        }
        closeLabel={t(L, 'close')}
        dir="rtl"
      >
        {selected && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-pine bg-pine p-4 text-white">
              <div>
                <p className="text-sm font-bold text-accent-soft">{t(L, 'balance')}</p>
                <p className="num text-2xl font-bold text-white">{rs(selectedDue)}</p>
              </div>
              <div className="text-end">
                <p className="text-sm font-bold text-accent-soft">{t(L, 'phone')}</p>
                <p className="num text-base font-bold text-white">{selected.phone ?? '—'}</p>
              </div>
            </div>

            {selectedDue > 0 && (
              <div className="flex flex-wrap gap-2 rounded-xl border border-accent/25 bg-accent-tint p-3">
                <form className="flex flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); if (Number(payAmount) > 0) pay.mutate(); }}>
                  <input
                    type="number"
                    min={1}
                    max={selectedDue}
                    placeholder={`${t(L, 'amount')} (${selectedDue})`}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="num h-9 min-w-28 flex-1 rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-accent"
                  />
                  <Button type="submit" tone="accent" loading={pay.isPending} disabled={!payAmount || Number(payAmount) <= 0} className="min-h-9 px-3 text-xs">
                    <Banknote className="size-3.5" aria-hidden />{t(L, 'recordPayment')}
                  </Button>
                </form>
                <Button tone="ink" loading={remind.isPending} onClick={() => remind.mutate()} className="min-h-9 px-3 text-xs">
                  <Bell className="size-3.5" aria-hidden />{t(L, 'sendReminder')}
                </Button>
              </div>
            )}

            {err && <ErrorNote text={err} />}

            <div>
              <h3 className="mb-2 text-xs font-semibold text-ink-3">{t(L, 'invoices')}</h3>
              {custBills.isLoading ? <Skeleton className="h-20" /> : !(custBills.data?.items ?? []).length ? (
                <p className="py-2 text-sm text-ink-3">{t(L, 'nothingYet')}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-muted px-3">
                  {(custBills.data?.items ?? []).map((inv) => (
                    <li key={inv._id ?? inv.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                      <div>
                        <span className="num font-semibold">#{inv.invoiceNumber}</span>
                        <span className="num ms-2 text-xs text-ink-3">{formatDate(inv.date, L)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={inv.status} labels={labels} />
                        <span className="num font-semibold">{rs(inv.total)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold text-ink-3">{t(L, 'payments')}</h3>
              {custPays.isLoading ? <Skeleton className="h-16" /> : !(custPays.data?.items ?? []).length ? (
                <p className="py-2 text-sm text-ink-3">{t(L, 'nothingYet')}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-muted px-3">
                  {(custPays.data?.items ?? []).map((p) => (
                    <li key={p._id ?? p.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                      <span className="text-xs text-ink-2">{paymentMethodLabel(p.method, L)} · <span className="num">{formatDate(p.receivedAt, L)}</span></span>
                      <span className="num font-semibold text-success">{rs(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t(L, 'addCustomer')}
        closeLabel={t(L, 'close')}
        dir="rtl"
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            if (!newPhone.trim()) { setAddErr(t(L, 'phoneRequired')); return; }
            if (!validPkPhone(newPhone)) { setAddErr(t(L, 'invalidPhone')); return; }
            createCust.mutate();
          }}
        >
          <label className="flex flex-col gap-1 text-sm font-bold text-ink-2">
            <span>{t(L, 'customerNameLabel')}</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
              dir="auto"
              className="h-11 rounded-xl border-2 border-line bg-muted px-3 text-base font-bold text-ink outline-none focus:border-accent focus:bg-surface"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold text-ink-2">
            <span>{t(L, 'phone')} *</span>
            <input
              type="tel"
              inputMode="tel"
              dir="ltr"
              placeholder="0300-1234567"
              value={newPhone}
              onChange={(e) => { setNewPhone(e.target.value); if (addErr) setAddErr(null); }}
              required
              className="num h-11 rounded-xl border-2 border-line bg-muted px-3 text-base font-bold text-ink outline-none focus:border-accent focus:bg-surface"
            />
          </label>
          {addErr && <ErrorNote text={addErr} />}
          <Button type="submit" tone="accent" loading={createCust.isPending} disabled={!newName.trim() || !validPkPhone(newPhone)}>
            {t(L, 'save')}
          </Button>
        </form>
      </Modal>

      <SuccessToast text={toast} />
    </div>
  );
}
