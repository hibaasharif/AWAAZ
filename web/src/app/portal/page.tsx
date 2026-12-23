'use client';
// Customer portal: Deep Pine & Emerald design with bills, payments, reminders, real-time notifications,
// invoice detail + printable receipt modal, and full Urdu / English toggle.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  Bell,
  BellRing,
  Calendar,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Package,
  Printer,
  Receipt,
  Store,
  Wallet,
} from 'lucide-react';
import { api, logout } from '@/lib/api';
import { formatDate, paymentMethodLabel, rs, t, type UiLang } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useSocketConnected, useSocketEvent } from '@/lib/socket';
import { BigNumber, Button, Card, EmptyState, ErrorNote, Modal, Pill, Skeleton, StatusBadge, cx } from '@/components/ui';

type Tab = 'invoices' | 'payments' | 'reminders';

export default function Portal() {
  const session = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const live = useSocketConnected();
  const [lang, setLang] = useState<UiLang>('ur');
  const [tab, setTab] = useState<Tab>('invoices');
  const [toast, setToast] = useState<any | null>(null);
  const [selectedInv, setSelectedInv] = useState<any | null>(null);

  useEffect(() => {
    if (session === null || (session && session.role !== 'customer')) router.replace('/login/customer');
  }, [session, router]);
  const enabled = session?.role === 'customer';

  const invoices = useQuery({ queryKey: ['p-invoices'], queryFn: () => api('/portal/invoices'), enabled });
  const payments = useQuery({ queryKey: ['p-payments'], queryFn: () => api('/portal/payments'), enabled });
  const reminders = useQuery({ queryKey: ['p-reminders'], queryFn: () => api('/portal/reminders'), enabled });
  const notes = useQuery({ queryKey: ['p-notes'], queryFn: () => api('/portal/notifications'), enabled });
  const markRead = useMutation({
    mutationFn: () => api('/portal/notifications/read', { method: 'POST', json: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['p-notes'] }),
  });

  useSocketEvent('notification', useCallback((n: any) => {
    setToast(n);
    setTimeout(() => setToast(null), 6000);
    ['p-notes', 'p-invoices', 'p-payments', 'p-reminders'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  }, [qc]));

  const L = lang;
  const labels = { paid: t(L, 'paid'), partly: t(L, 'partlyPaid'), unpaid: t(L, 'unpaid') };
  const owed = (invoices.data?.invoices ?? []).reduce((a: number, i: any) => a + (i.balance ?? 0), 0);
  const totalPaid = (payments.data?.payments ?? []).filter((p: any) => p.direction !== 'sent').reduce((a: number, p: any) => a + (p.amount ?? 0), 0);
  const totalReceived = (payments.data?.payments ?? []).filter((p: any) => p.direction === 'sent').reduce((a: number, p: any) => a + (p.amount ?? 0), 0);
  const Chevron = L === 'en' ? ChevronRight : ChevronLeft;

  const noteText = (n: any) =>
    ({
      'invoice.created': `${t(L, 'newBill')} ${n.invoiceNumber ? `#${n.invoiceNumber}` : ''}`.trim(),
      'payment.recorded': t(L, 'paymentReceived'),
      'payment.sent': `${t(L, 'moneyReceived')} ${n.invoiceNumber ? `#${n.invoiceNumber}` : ''}`.trim(),
      'reminder.sent': t(L, 'reminder'),
      'invoice.discounted': `${t(L, 'discount')} ${n.invoiceNumber ? `#${n.invoiceNumber}` : ''}`.trim(),
    } as Record<string, string>)[n.type] ?? n.type;

  if (!enabled) return null;

  return (
    <div dir={L === 'en' ? 'ltr' : 'rtl'} lang={L} className="wa-canvas min-h-dvh">
      {/* Top WhatsApp Business Teal Banner */}
      <header className="hero-voice surface-grid text-white shadow-md">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6">
          <div>
            <p className="text-xs font-medium text-accent">{t(L, 'customer')}</p>
            <h1 className={cx('text-2xl sm:text-3xl', L !== 'en' ? 'heading-script' : 'font-semibold')}>
              {t(L, 'appName')}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium">
              <span className={cx('size-2 rounded-full', live ? 'bg-accent' : 'bg-warning')} />
              <span>{live ? t(L, 'live') : t(L, 'offlineLive')}</span>
            </span>
            <button
              type="button"
              className="cursor-pointer rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              onClick={() => setLang(L === 'en' ? 'ur' : 'en')}
            >
              {L === 'en' ? 'اردو' : 'English'}
            </button>
            <button
              type="button"
              aria-label={t(L, 'signOut')}
              className="grid size-9 cursor-pointer place-items-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
              onClick={async () => { await logout(); router.replace('/'); }}
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
        {toast && (
          <div
            role="status"
            data-testid="live-toast"
            className="animate-slide-up fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-accent/40 bg-pine p-4 text-white shadow-2xl"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-pine">
              <BellRing className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{noteText(toast)}</p>
              <p className="truncate text-xs text-white/70">{toast.businessName}</p>
            </div>
            {toast.amount != null && <span className="num shrink-0 font-semibold text-accent">{rs(toast.amount)}</span>}
          </div>
        )}

        {/* KPI + Notifications */}
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="flex flex-col gap-4">
            <Card tone="ink" className="surface-grid flex flex-col gap-2">
              <p className="flex items-center gap-2 text-sm font-bold text-white"><Wallet className="size-5 text-accent-soft" aria-hidden />{t(L, 'balance')}</p>
              <BigNumber value={rs(owed)} className="text-white" />
            </Card>
            <Card className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-sm font-bold text-ink-2"><Banknote className="size-4 text-success" aria-hidden />{t(L, 'paid')}</span>
              <span className="num text-xl font-bold text-success">{rs(totalPaid)}</span>
            </Card>
            {totalReceived > 0 && (
              <Card tone="tint" className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-sm font-bold text-pine"><Receipt className="size-4 text-accent-dark" aria-hidden />{t(L, 'moneyReceived')}</span>
                <span className="num text-xl font-bold text-pine">{rs(totalReceived)}</span>
              </Card>
            )}
          </div>

          <Card className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold"><Bell className="size-4 text-accent-dark" aria-hidden />{t(L, 'notifications')}</span>
              {notes.data?.unread > 0 && (
                <Pill tone="accent"><span className="num font-semibold">{notes.data.unread}</span><span className="size-2 rounded-full bg-accent" />{t(L, 'live')}</Pill>
              )}
            </div>
            <ul className="flex max-h-44 flex-col divide-y divide-line/70 overflow-auto">
              {(notes.data?.notifications ?? []).slice(0, 8).map((n: any) => (
                <li key={n.id} className={cx('flex items-center justify-between gap-3 py-2 text-sm', !n.read && 'font-semibold')}>
                  <span className="min-w-0 truncate">{noteText(n)} · <span className="font-normal text-ink-3">{n.businessName}</span></span>
                  {n.amount != null && <span className="num shrink-0">{rs(n.amount)}</span>}
                </li>
              ))}
              {notes.data && !notes.data.notifications.length && <li className="py-4 text-center text-sm text-ink-3">{t(L, 'nothingYet')}</li>}
            </ul>
            {notes.data?.unread > 0 && <Button tone="ghost" className="min-h-8 self-start px-2 text-xs" onClick={() => markRead.mutate()}>{t(L, 'markRead')}</Button>}
          </Card>
        </div>

        {/* Section Tabs */}
        <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1" role="tablist">
          {(['invoices', 'payments', 'reminders'] as Tab[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cx('shrink-0 cursor-pointer rounded-lg px-4 py-2 text-sm font-medium transition', tab === k ? 'bg-pine text-white' : 'text-ink-2 hover:bg-muted')}
            >
              {t(L, k)}
            </button>
          ))}
        </div>

        {[invoices, payments, reminders].some((q) => q.isError) && <ErrorNote text={t(L, 'offline')} />}

        <Card className="p-2 sm:p-3">
          {tab === 'invoices' && (
            invoices.isLoading ? <Skeleton className="h-40" /> : !invoices.data?.invoices?.length ? (
              <EmptyState icon={<Receipt className="size-6" aria-hidden />} text={t(L, 'nothingYet')} />
            ) : (
              <ul className="flex flex-col divide-y divide-line/70" data-testid="portal-invoices">
                {invoices.data.invoices.map((i: any) => (
                  <li key={i._id ?? i.id}>
                    <button type="button" onClick={() => setSelectedInv(i)}
                      className="flex w-full cursor-pointer flex-wrap items-center gap-3 rounded-xl p-3 text-start transition hover:bg-muted sm:flex-nowrap">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-tint text-pine"><Store className="size-5" aria-hidden /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">
                          {i.businessName ?? ''}{' '}
                          <span className="num ms-1 rounded-md border border-line bg-frame px-2 py-0.5 text-xs font-semibold text-ink-2">#{i.invoiceNumber ?? i.number}</span>
                        </p>
                        <p className="num mt-0.5 flex items-center gap-1 text-xs text-ink-3"><Calendar className="size-3" aria-hidden />{formatDate(i.date, L)}</p>
                      </div>
                      <div className="ms-auto flex items-center gap-2.5">
                        <StatusBadge status={i.status} labels={labels} />
                        <div className="text-end">
                          <p className="num font-bold text-pine">{rs(i.total)}</p>
                          {i.balance > 0 && <p className="num text-xs font-bold text-danger">{t(L, 'balance')} {rs(i.balance)}</p>}
                        </div>
                        <Chevron className="hidden size-4 text-ink-3 sm:block" aria-hidden />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}

          {tab === 'payments' && (
            payments.isLoading ? <Skeleton className="h-40" /> : !payments.data?.payments?.length ? (
              <EmptyState icon={<Banknote className="size-6" aria-hidden />} text={t(L, 'nothingYet')} />
            ) : (
              <ul className="flex flex-col divide-y divide-line/70">
                {payments.data.payments.map((p: any) => (
                  <li key={p._id ?? p.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                    <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', p.direction === 'sent' ? 'bg-accent-soft text-pine' : 'bg-success-soft text-success')}>
                      {p.direction === 'sent' ? <Receipt className="size-5" aria-hidden /> : <Banknote className="size-5" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 truncate font-bold text-ink">
                        <span>{p.businessName ?? ''}</span>
                        {p.receiptNumber && <span className="num rounded-md border border-accent/35 bg-accent-soft px-2 py-0.5 text-xs font-bold text-pine">#{p.receiptNumber}</span>}
                        {p.direction === 'sent' && <Pill tone="accent" className="text-xs">{t(L, 'moneyReceived')}</Pill>}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-2">
                        <span>{paymentMethodLabel(p.method, L)}</span>
                        <span className="num">{formatDate(p.receivedAt ?? p.date ?? p.createdAt, L)}</span>
                        {p.note && <span>· {p.note}</span>}
                      </p>
                    </div>
                    <span className={cx('num ms-auto text-base font-bold', p.direction === 'sent' ? 'text-pine' : 'text-success')}>
                      {p.direction === 'sent' ? `+ ${rs(p.amount)}` : rs(p.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )
          )}

          {tab === 'reminders' && (
            reminders.isLoading ? <Skeleton className="h-40" /> : !reminders.data?.reminders?.length ? (
              <EmptyState icon={<Bell className="size-6" aria-hidden />} text={t(L, 'nothingYet')} />
            ) : (
              <ul className="flex flex-col divide-y divide-line/70">
                {reminders.data.reminders.map((r: any) => (
                  <li key={r._id ?? r.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning"><Bell className="size-5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{r.businessName ?? ''}{r.invoiceNumber && <span className="num ms-2 text-xs text-ink-3">#{r.invoiceNumber}</span>}</p>
                      <p className="num mt-0.5 text-xs text-ink-3">{formatDate(r.createdAt, L)}</p>
                    </div>
                    <span className="num ms-auto text-base font-semibold text-warning">{rs(r.amountDue ?? r.amount ?? r.totalDue)}</span>
                  </li>
                ))}
              </ul>
            )
          )}
        </Card>

        <Modal
          open={Boolean(selectedInv)}
          onClose={() => setSelectedInv(null)}
          title={
            <span className="flex items-center gap-2">
              <Receipt className="size-5 text-accent-dark" aria-hidden />
              <span className="num">#{selectedInv?.invoiceNumber ?? selectedInv?.number}</span>
            </span>
          }
          closeLabel={t(L, 'close')}
          dir={L === 'en' ? 'ltr' : 'rtl'}
        >
          {selectedInv && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-muted p-3.5">
                <div><p className="font-semibold">{selectedInv.businessName}</p><p className="num text-xs text-ink-3">{formatDate(selectedInv.date, L)}</p></div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={selectedInv.status} labels={labels} />
                  <button type="button" onClick={() => window.print()} title={t(L, 'printReceipt')}
                    className="no-print grid size-9 cursor-pointer place-items-center rounded-lg border border-line bg-surface text-ink-2 hover:border-accent">
                    <Printer className="size-4" aria-hidden />
                  </button>
                </div>
              </div>
              {Array.isArray(selectedInv.items) && selectedInv.items.length > 0 && (
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-3"><Package className="size-3.5" aria-hidden />{t(L, 'items')}</h3>
                  <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-muted px-3">
                    {selectedInv.items.map((it: any, idx: number) => (
                      <li key={idx} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <span className="min-w-0 flex-1 truncate font-medium">{it.name}</span>
                        <span className="num text-xs text-ink-3">{it.qty} × {rs(it.unitPrice)}</span>
                        <span className="num font-semibold">{rs(it.lineTotal)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-frame p-3.5 text-sm">
                <div className="flex justify-between text-ink-2"><span>{t(L, 'subtotal')}</span><span className="num">{rs(selectedInv.subtotal ?? selectedInv.total)}</span></div>
                {selectedInv.discount > 0 && <div className="flex justify-between text-success"><span>{t(L, 'discount')}</span><span className="num">- {rs(selectedInv.discount)}</span></div>}
                <div className="flex justify-between border-t border-line pt-2 text-base font-semibold text-ink"><span>{t(L, 'total')}</span><span className="num">{rs(selectedInv.total)}</span></div>
                <div className="flex justify-between text-ink-2"><span>{t(L, 'paid')}</span><span className="num text-success">{rs(selectedInv.paid)}</span></div>
                <div className="flex justify-between font-semibold text-ink"><span>{t(L, 'balance')}</span><span className="num text-danger">{rs(selectedInv.balance)}</span></div>
              </div>
            </div>
          )}
        </Modal>
      </main>
    </div>
  );
}
