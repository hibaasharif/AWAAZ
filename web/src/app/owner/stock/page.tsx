'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Coins, Minus, Package, Plus, Search } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { rs, t, unitLabel } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { BigNumber, Button, Card, EmptyState, ErrorNote, Modal, Pill, Skeleton, SuccessToast, cx } from '@/components/ui';

export default function Stock() { return <OwnerShell><View /></OwnerShell>; }

function View() {
  const { L } = useOwner();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'low'>('all');
  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('piece');
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 3000); };
  const q = useQuery({ queryKey: ['inventory'], queryFn: () => api('/reports/inventory') });

  const create = useMutation({
    mutationFn: () =>
      api('/products', {
        method: 'POST',
        json: { name: name.trim(), unit, price: price ? Number(price) : undefined, stockQty: qty ? Number(qty) : 0 },
      }),
    onMutate: () => setErr(null),
    onSuccess: () => {
      setName(''); setPrice(''); setQty(''); setAddOpen(false);
      qc.invalidateQueries({ queryKey: ['inventory'] });
      showToast(t(L, 'itemCreated'));
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : String(e)),
  });

  const adjust = useMutation({
    mutationFn: ({ productId, action, amount }: { productId: string; action: 'add' | 'reduce'; amount: number }) =>
      api('/inventory/stock', { method: 'POST', json: { productId, action, qty: amount } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['inventory'] }); showToast(t(L, 'stockUpdated')); },
    onError: (e) => setErr(e instanceof ApiError ? e.message : String(e)),
  });

  const filtered = useMemo(() => {
    const items = q.data?.items ?? [];
    const term = search.trim().toLowerCase();
    return items.filter((p: any) => {
      if (filter === 'low' && !p.lowStock) return false;
      if (term && !String(p.name ?? '').toLowerCase().includes(term)) return false;
      return true;
    });
  }, [q.data, filter, search]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="heading-script text-3xl sm:text-4xl">{t(L, 'products')}</h1>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <label className="relative flex flex-1 items-center sm:w-56">
            <Search className="pointer-events-none absolute start-3 size-4 text-ink-3" aria-hidden />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(L, 'search')}
              className="h-10 w-full rounded-xl border border-line bg-surface ps-9 pe-3 text-sm outline-none focus:border-accent"
            />
          </label>
          <Button tone="accent" className="min-h-10 px-4 text-sm" onClick={() => { setErr(null); setAddOpen(true); }}>
            <Plus className="size-4" aria-hidden />{t(L, 'addItem')}
          </Button>
        </div>
      </div>

      {(q.isError || err) && <ErrorNote text={err ?? t(L, 'offline')} onRetry={q.isError ? () => q.refetch() : undefined} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="flex flex-col gap-2">
          <span className="flex items-center gap-2 text-xs font-medium text-ink-3 sm:text-sm"><Package className="size-4 text-accent-dark" aria-hidden />{t(L, 'items')}</span>
          <BigNumber value={q.data?.productCount ?? '—'} />
        </Card>
        <Card className="flex flex-col gap-2 border-warning/30 bg-warning-soft/50">
          <span className="flex items-center gap-2 text-xs font-medium text-warning sm:text-sm"><AlertTriangle className="size-4" aria-hidden />{t(L, 'lowStock')}</span>
          <BigNumber value={q.data?.lowStockCount ?? '—'} className="text-warning" />
        </Card>
        <Card tone="ink" className="surface-grid flex flex-col gap-2">
          <span className="flex items-center gap-2 text-sm font-bold text-white"><Coins className="size-5 text-accent-soft" aria-hidden />{t(L, 'stockValue')}</span>
          <BigNumber value={rs(q.data?.totalStockValue)} className="text-white" />
        </Card>
      </div>

      <div className="flex w-fit gap-1 rounded-xl border border-line bg-surface p-1" role="tablist">
        <button type="button" role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')}
          className={cx('cursor-pointer rounded-lg px-4 py-1.5 text-sm font-medium transition', filter === 'all' ? 'bg-pine text-white' : 'text-ink-2 hover:bg-muted')}>
          {t(L, 'all')}
        </button>
        <button type="button" role="tab" aria-selected={filter === 'low'} onClick={() => setFilter('low')}
          className={cx('inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium transition', filter === 'low' ? 'bg-pine text-white' : 'text-ink-2 hover:bg-muted')}>
          <AlertTriangle className="size-3.5" aria-hidden />{t(L, 'lowStock')}
        </button>
      </div>

      <Card className="p-2 sm:p-3">
        {q.isLoading ? <Skeleton className="h-48" /> : !filtered.length ? (
          <EmptyState icon={<Package className="size-6" aria-hidden />} text={search ? t(L, 'noMatches') : t(L, 'nothingYet')} />
        ) : (
          <ul className="flex flex-col divide-y divide-line/70">
            {filtered.map((p: any) => (
              <li key={p.productId} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', p.lowStock ? 'bg-warning-soft text-warning' : 'bg-accent-tint text-pine')}>
                  <Package className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-medium">{p.name}</p>
                  {p.stockValue != null && <p className="num text-xs text-ink-3">{t(L, 'stockValue')}: {rs(p.stockValue)}</p>}
                </div>
                {p.lowStock && <Pill tone="warning"><AlertTriangle className="size-3.5" aria-hidden />{t(L, 'lowStock')}</Pill>}
                <div className="ms-auto flex items-center gap-2">
                  <div className="flex items-center gap-1 rounded-xl border border-line bg-muted p-0.5">
                    <button type="button" aria-label={t(L, 'reduceQty')} disabled={adjust.isPending || p.stockQty <= 0}
                      onClick={() => adjust.mutate({ productId: p.productId, action: 'reduce', amount: 1 })}
                      className="grid size-7 cursor-pointer place-items-center rounded-lg hover:bg-surface disabled:opacity-40">
                      <Minus className="size-3.5" aria-hidden />
                    </button>
                    <span className="num min-w-20 px-1.5 text-center text-sm font-bold text-ink">{p.stockQty} {unitLabel(p.unit, L)}</span>
                    <button type="button" aria-label={t(L, 'addQty')} disabled={adjust.isPending}
                      onClick={() => adjust.mutate({ productId: p.productId, action: 'add', amount: 1 })}
                      className="grid size-7 cursor-pointer place-items-center rounded-lg bg-accent-soft text-pine hover:bg-accent hover:text-white disabled:opacity-40">
                      <Plus className="size-3.5" aria-hidden />
                    </button>
                  </div>
                  <span className="num min-w-20 text-end text-sm font-semibold text-pine">{rs(p.price)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title={t(L, 'addItem')} closeLabel={t(L, 'close')} dir="rtl">
        <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-ink-2">{t(L, 'itemName')}</span>
            <input required value={name} onChange={(e) => setName(e.target.value)}
              className="h-11 rounded-xl border border-line bg-muted px-3 outline-none focus:border-accent focus:bg-surface" />
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-ink-2">{t(L, 'price')}</span>
              <input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)}
                className="num h-11 rounded-xl border border-line bg-muted px-3 outline-none focus:border-accent focus:bg-surface" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-ink-2">{t(L, 'qty')}</span>
              <input type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value)}
                className="num h-11 rounded-xl border border-line bg-muted px-3 outline-none focus:border-accent focus:bg-surface" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-ink-2">{t(L, 'unit')}</span>
                  <select value={unit} onChange={(e) => setUnit(e.target.value)}
                className="h-11 rounded-xl border-2 border-line bg-muted px-2 font-bold text-ink outline-none focus:border-accent focus:bg-surface">
                <option value="piece">{unitLabel('piece', L)}</option>
                <option value="kg">{unitLabel('kg', L)}</option>
                <option value="litre">{unitLabel('litre', L)}</option>
                <option value="packet">{unitLabel('packet', L)}</option>
                <option value="box">{unitLabel('box', L)}</option>
                <option value="dozen">{unitLabel('dozen', L)}</option>
              </select>
            </label>
          </div>
          {err && <ErrorNote text={err} />}
          <Button type="submit" tone="accent" loading={create.isPending} className="mt-1">{t(L, 'save')}</Button>
        </form>
      </Modal>

      <SuccessToast text={toast} />
    </div>
  );
}
