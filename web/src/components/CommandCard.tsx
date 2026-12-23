'use client';
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  CircleHelp,
  Clock,
  Loader2,
  Mic,
  Package,
  Receipt,
  UserRound,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { LANG_INFO, actionName, answerFieldLabel, localizedMessage, rs, t, unitLabel, type Lang, type UiLang } from '@/lib/i18n';
import { Button, Card, Pill, cx } from './ui';

export interface Command {
  id: string;
  status: string;
  language: string;
  transcript: string | null;
  transcriptDisplay: string | null;
  english: string | null;
  sttConfidence: number | null;
  actions: any[] | null;
  notes: { code: string; text: string; vars?: Record<string, unknown> }[];
  answer: any[] | null;
  results: any[] | null;
  clarification: { question: { code?: string; text: string; vars?: Record<string, unknown> }; missing: string[] } | null;
  choice: {
    query: string;
    entity: string;
    options: { id: string; label: string; detail?: string }[];
    allowNew: boolean;
    requiresPhone?: boolean;
    suggestedPhone?: string | null;
    question: { code?: string; text: string; vars?: Record<string, unknown> };
  } | null;
  message: { code: string; text: string; vars?: Record<string, unknown> } | null;
  expiresAt: string | null;
  createdAt: string;
}

const PROGRESS = ['received', 'transcribing', 'interpreting', 'queued', 'processing', 'executing'];
export const isBusy = (s: string) => PROGRESS.includes(s);

export function statusPill(status: string, L: UiLang) {
  switch (status) {
    case 'executed': return <Pill tone="success"><CheckCircle2 className="size-4" aria-hidden />{t(L, 'done')}</Pill>;
    case 'partly_executed': return <Pill tone="warning"><AlertTriangle className="size-4" aria-hidden />{t(L, 'partly')}</Pill>;
    case 'answered': return <Pill tone="ink"><CircleHelp className="size-4" aria-hidden />{t(L, 'answered')}</Pill>;
    case 'awaiting_confirmation': return <Pill tone="accent"><Clock className="size-4" aria-hidden />{t(L, 'awaiting')}</Pill>;
    case 'needs_clarification':
    case 'needs_choice': return <Pill tone="accent"><CircleHelp className="size-4" aria-hidden />{t(L, 'question')}</Pill>;
    case 'executing': return <Pill tone="accent"><Loader2 className="size-4 animate-spin" aria-hidden />{t(L, 'executing')}</Pill>;
    case 'cancelled': return <Pill><X className="size-4" aria-hidden />{t(L, 'cancelled')}</Pill>;
    case 'superseded': return <Pill>{t(L, 'superseded')}</Pill>;
    case 'expired': return <Pill><Clock className="size-4" aria-hidden />{t(L, 'expired')}</Pill>;
    case 'needs_repeat': return <Pill tone="warning"><AlertTriangle className="size-4" aria-hidden />{t(L, 'tryAgain')}</Pill>;
    case 'rejected': return <Pill tone="danger"><XCircle className="size-4" aria-hidden />{t(L, 'rejected')}</Pill>;
    case 'failed': return <Pill tone="danger"><XCircle className="size-4" aria-hidden />{t(L, 'failed')}</Pill>;
    default: return <Pill tone="accent"><Loader2 className="size-4 animate-spin" aria-hidden />{t(L, 'understanding')}</Pill>;
  }
}

function iconFor(type: string) {
  if (type.startsWith('invoice')) return Receipt;
  if (type.startsWith('payment')) return Banknote;
  if (type.startsWith('customer') || type.startsWith('supplier') || type.startsWith('reminder')) return UserRound;
  return Package;
}

function ActionRow({ a, L }: { a: any; L: UiLang }) {
  const Icon = iconFor(a.type);
  const p = a.params ?? {};
  const who = a.customer?.name ?? a.supplier?.name ?? p.customerName ?? p.supplierName ?? p.name;
  const amount = a.total ?? p.amount ?? p.price ?? p.newPrice ?? null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-line bg-muted p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-pine text-accent-soft">
          <Icon className="size-6" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-lg font-bold text-ink">{actionName(a.type, L)}</span>
        {amount != null && <span className="num text-2xl font-bold text-pine">{rs(amount)}</span>}
      </div>

      {who && (
        <div className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">
          <UserRound className="size-5 shrink-0 text-pine" aria-hidden />
          <span>{who}</span>
          {(a.customer?.phone ?? p.phone) && (
            <span className="num rounded-full border border-line bg-surface px-2.5 py-0.5 text-sm font-bold text-ink-2">
              {a.customer?.phone ?? p.phone}
            </span>
          )}
          {a.customer?.isNew && <Pill tone="accent">{t(L, 'addNew')}</Pill>}
          {a.customer?.due ? (
            <span className="num ms-auto rounded-full border border-line bg-surface px-3 py-1 text-sm font-bold text-ink">
              {t(L, 'dues')} {rs(a.customer.due)}
            </span>
          ) : null}
        </div>
      )}

      {a.product && !a.items && (
        <div className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">
          <Package className="size-5 shrink-0 text-pine" aria-hidden />
          <span>{a.product.name}</span>
          {p.qty != null && (
            <span className="num ms-auto font-bold text-pine">
              × {p.qty} {unitLabel(a.product.unit, L)}
            </span>
          )}
        </div>
      )}

      {Array.isArray(a.items) && a.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-surface px-3.5">
          {a.items.map((it: any, i: number) => (
            <li key={i} className="flex flex-wrap items-center gap-2 py-3 text-base">
              <Package className="size-4 shrink-0 text-accent-dark" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-bold text-ink">{it.name}</span>
              <span className="num text-sm font-semibold text-ink-3">{it.qty} × {rs(it.unitPrice ?? it.unitCost)}</span>
              <span className="num min-w-22 text-end font-bold text-pine">{rs(it.lineTotal)}</span>
            </li>
          ))}
        </ul>
      )}

      {a.invoice && (
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-2">
          <span className="num rounded-lg border border-line bg-surface px-2.5 py-0.5 font-bold text-ink">
            #{a.invoice.invoiceNumber ?? a.invoice.number}
          </span>
          <span>{t(L, 'balance')}: <span className="num font-bold text-pine">{rs(a.invoice.balance)}</span></span>
        </div>
      )}
    </div>
  );
}

function Answer({ ans, L }: { ans: any; L: UiLang }) {
  const d = ans.data;
  const rows: [string, number][] = [];
  const list: { label: string; value?: number | string }[] = [];
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    for (const [k, v] of Object.entries(d)) if (typeof v === 'number') rows.push([k, v]);
    const arr = (d.customers ?? d.items ?? d.lines) as any[] | undefined;
    arr?.slice(0, 6).forEach((x) =>
      list.push({ label: x.customerName ?? x.name ?? x.invoiceNumber ?? x.number, value: x.due ?? x.spent ?? x.stockQty ?? x.total }),
    );
  } else if (Array.isArray(d)) {
    d.slice(0, 6).forEach((x: any) => {
      const invNum = x.invoiceNumber ?? x.number;
      list.push({
        label: invNum ? `#${invNum} ${x.customerName ?? x.customer?.name ?? ''}` : (x.name ?? x.customerName),
        value: x.balance ?? x.total ?? x.stockQty ?? x.due,
      });
    });
  }
  const money = (k: string) => /total|due|received|sales|value|spent|amount|expense|purchase|profit/i.test(k);
  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-accent/35 bg-accent-tint p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-white">
          <CircleHelp className="size-6" aria-hidden />
        </span>
        <span className="text-lg font-bold text-ink">{actionName(ans.type, L)}</span>
      </div>
      {rows.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {rows.slice(0, 6).map(([k, v]) => (
            <div key={k} className="rounded-xl border border-line bg-surface p-3.5">
              <div className="num text-xl font-bold text-pine">{money(k) ? rs(v) : v}</div>
              <div className="mt-1 text-sm font-bold text-ink-2">{answerFieldLabel(k, L)}</div>
            </div>
          ))}
        </div>
      )}
      {list.length > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-surface px-3.5">
          {list.map((x, i) => (
            <li key={i} className="flex items-center justify-between gap-3 py-3 text-base">
              <span className="truncate font-bold text-ink">{x.label}</span>
              <span className="num shrink-0 font-bold text-pine">{typeof x.value === 'number' ? rs(x.value) : x.value}</span>
            </li>
          ))}
        </ul>
      )}
      {d == null || (Array.isArray(d) && d.length === 0) ? <p className="text-base font-semibold text-ink-2">{t(L, 'nothingYet')}</p> : null}
    </div>
  );
}

function Countdown({ until, L }: { until: string; L: UiLang }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  const s = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000));
  const pct = Math.min(100, (s / 300) * 100);
  return (
    <div className="flex items-center gap-3 pt-1">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-frame" aria-hidden>
        <div
          className={cx('h-full rounded-full transition-[width] duration-500', s < 45 ? 'bg-danger' : 'bg-accent')}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={cx('num shrink-0 text-sm font-bold', s < 45 ? 'text-danger' : 'text-ink-2')}>
        {t(L, 'expiresIn')} {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
      </span>
    </div>
  );
}

export function CommandCard({
  cmd,
  L,
  onConfirm,
  onCancel,
  onChoose,
  onAgain,
  busy,
}: {
  cmd: Command;
  L: UiLang;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onChoose: (id: string, extra?: { name?: string; phone?: string }) => void;
  onAgain: () => void;
}) {
  const s = cmd.status;
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [newName, setNewName] = useState(cmd.choice?.query ?? '');
  const [newPhone, setNewPhone] = useState(cmd.choice?.suggestedPhone ?? '');
  const [phoneErr, setPhoneErr] = useState<string | null>(null);

  useEffect(() => {
    setNewName(cmd.choice?.query ?? '');
    setNewPhone(cmd.choice?.suggestedPhone ?? '');
    setPhoneErr(null);
  }, [cmd.id, cmd.choice?.query, cmd.choice?.suggestedPhone]);

  const validPkPhone = (raw: string) => /^(?:\+?92|0)3\d{9}$/.test(raw.replace(/[\s\-()]/g, ''));

  function submitNewCustomer() {
    const cleanedName = newName.trim();
    if (!cleanedName) return;
    if (!newPhone.trim()) {
      setPhoneErr(t(L, 'phoneRequired'));
      return;
    }
    if (!validPkPhone(newPhone)) {
      setPhoneErr(t(L, 'invalidPhone'));
      return;
    }
    setPhoneErr(null);
    onChoose('new', { name: cleanedName, phone: newPhone.trim() });
  }

  function readAloud() {
    if (!canSpeak) return;
    const parts: string[] = [];
    if (cmd.transcriptDisplay ?? cmd.transcript) parts.push(cmd.transcriptDisplay ?? cmd.transcript ?? '');
    if (cmd.clarification?.question) parts.push(localizedMessage(cmd.clarification.question, L));
    if (cmd.choice?.question) parts.push(localizedMessage(cmd.choice.question, L));
    if (cmd.message) parts.push(localizedMessage(cmd.message, L));
    const utt = new SpeechSynthesisUtterance(parts.join('. '));
    utt.lang = L !== 'en' ? LANG_INFO[L as Lang].speechCode : 'en-PK';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utt);
  }

  return (
    <Card
      className={cx(
        'animate-slide-up flex flex-col gap-4 p-5 sm:p-6',
        s === 'awaiting_confirmation' && 'border-accent bg-accent-tint/50 ring-2 ring-accent/35',
        s === 'executed' && 'border-success/50',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-ink-2">{t(L, 'youSaid')}</span>
          {canSpeak && (
            <button
              type="button"
              onClick={readAloud}
              title={t(L, 'readAloud')}
              aria-label={t(L, 'readAloud')}
              className="grid size-8 cursor-pointer place-items-center rounded-xl border border-line bg-muted text-pine hover:border-accent hover:bg-accent-soft"
            >
              <Volume2 className="size-4" aria-hidden />
            </button>
          )}
        </div>
        {statusPill(s, L)}
      </div>

      {/* Big crystal-clear original transcript bubble */}
      <div className="rounded-2xl border border-accent/25 bg-accent-soft/75 px-4 py-3">
        <p dir="auto" className="heading-script text-xl text-ink sm:text-2xl">
          <bdi>{cmd.transcriptDisplay ?? cmd.transcript ?? '…'}</bdi>
        </p>
      </div>

      {cmd.sttConfidence != null && cmd.sttConfidence < 0.5 && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-warning/35 bg-warning-soft px-4 py-3 text-base font-bold text-warning">
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <span>{t(L, 'tryAgain')}</span>
        </div>
      )}

      {isBusy(s) && (
        <div className="flex flex-col gap-2" aria-live="polite">
          <div className="hatch h-14 rounded-2xl" />
          <span className="text-base font-bold text-ink-2">{s === 'executing' ? t(L, 'executing') : t(L, 'understanding')}</span>
        </div>
      )}

      {cmd.actions?.filter((a) => a.kind === 'change').map((a, i) => <ActionRow key={i} a={a} L={L} />)}
      {cmd.answer?.map((a, i) => <Answer key={i} ans={a} L={L} />)}
      {cmd.notes?.map((n, i) => (
        <p key={i} className="rounded-2xl border border-warning/35 bg-warning-soft px-4 py-2.5 text-sm font-bold text-warning">
          {localizedMessage(n, L)}
        </p>
      ))}

      {s === 'needs_clarification' && cmd.clarification && (
        <div className="flex items-center gap-3 rounded-2xl border-2 border-accent/40 bg-accent-tint p-4">
          <CircleHelp className="size-6 shrink-0 text-accent-dark" aria-hidden />
          <p className="text-lg font-bold text-ink">{localizedMessage(cmd.clarification.question, L)}</p>
        </div>
      )}

      {s === 'needs_choice' && cmd.choice && (
        <div className="flex flex-col gap-2.5">
          <p className="text-lg font-bold text-ink">{localizedMessage(cmd.choice.question, L)}</p>
          {cmd.choice.options.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => onChoose(o.id)}
              disabled={busy}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 border-line bg-surface px-4 py-3.5 text-start transition hover:border-accent hover:bg-accent-tint"
            >
              <span className="text-base font-bold text-ink">{o.label}</span>
              <span className="num text-sm font-bold text-ink-2">{o.detail}</span>
            </button>
          ))}
          {cmd.choice.allowNew && cmd.choice.entity === 'customer' ? (
            <form
              className="flex flex-col gap-2.5 rounded-2xl border-2 border-accent/45 bg-accent-tint/70 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                submitNewCustomer();
              }}
              data-testid="new-customer-form"
            >
              <p className="text-base font-bold text-pine">{t(L, 'addCustomer')}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm font-bold text-ink-2">
                  <span>{t(L, 'customerNameLabel')}</span>
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    dir="auto"
                    required
                    data-testid="new-customer-name"
                    className="h-11 rounded-xl border-2 border-line bg-surface px-3 text-base font-bold text-ink outline-none focus:border-accent"
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm font-bold text-ink-2">
                  <span>{t(L, 'phone')} *</span>
                  <input
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    value={newPhone}
                    onChange={(e) => { setNewPhone(e.target.value); if (phoneErr) setPhoneErr(null); }}
                    placeholder="0300-1234567"
                    required
                    data-testid="new-customer-phone"
                    className="num h-11 rounded-xl border-2 border-line bg-surface px-3 text-base font-bold text-ink outline-none focus:border-accent"
                  />
                </label>
              </div>
              {phoneErr && (
                <p className="text-sm font-bold text-danger" role="alert">{phoneErr}</p>
              )}
              <Button
                type="submit"
                tone="accent"
                disabled={busy || !newName.trim() || !validPkPhone(newPhone)}
                data-testid="new-customer-submit"
              >
                {t(L, 'addCustomer')}
              </Button>
            </form>
          ) : cmd.choice.allowNew ? (
            <Button tone="outline" onClick={() => onChoose('new')} disabled={busy}>
              {t(L, 'addNew')}
            </Button>
          ) : null}
        </div>
      )}

      {(s === 'rejected' || s === 'failed' || s === 'partly_executed' || s === 'needs_repeat') && cmd.message && (
        <div className="flex items-center gap-2.5 rounded-2xl border-2 border-danger/30 bg-danger-soft px-4 py-3 text-base font-bold text-danger">
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <span>{localizedMessage(cmd.message, L)}</span>
        </div>
      )}

      {cmd.results?.filter((r) => r.ok && r.ref?.receiptNumber).map((r, i) => (
        <div key={`rcp-${i}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-accent bg-accent-soft p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-pine text-accent-soft">
              <Receipt className="size-6" aria-hidden />
            </span>
            <div>
              <p className="text-base font-bold text-pine">{t(L, 'receipt')} <span className="num">#{String(r.ref.receiptNumber)}</span></p>
              <p className="num text-lg font-bold text-ink">{rs(Number(r.ref.amount ?? 0))}</p>
            </div>
          </div>
          <Button tone="ink" className="no-print min-h-10 px-4 text-sm" onClick={() => window.print()}>
            {t(L, 'printReceipt')}
          </Button>
        </div>
      ))}

      {cmd.results?.filter((r) => !r.ok).map((r, i) => (
        <p key={i} className="text-base font-bold text-danger">
          {actionName(r.type, L)}: {r.error?.message ?? t(L, 'failed')}
        </p>
      ))}

      {s === 'awaiting_confirmation' && (
        <div className="flex flex-col gap-3 pt-1">
          <div className="grid grid-cols-2 gap-3">
            <Button tone="accent" className="min-h-14 text-lg" onClick={onConfirm} loading={busy}>
              <Check className="size-6" aria-hidden />
              {t(L, 'confirm')}
            </Button>
            <Button tone="outline" className="min-h-14 text-lg" onClick={onCancel} disabled={busy}>
              <X className="size-6" aria-hidden />
              {t(L, 'cancel')}
            </Button>
          </div>
          {cmd.expiresAt && <Countdown until={cmd.expiresAt} L={L} />}
        </div>
      )}

      {(s === 'needs_clarification' || s === 'needs_choice') && (
        <div className="flex flex-wrap gap-3">
          <Button tone="accent" onClick={onAgain} className="min-h-13 flex-1 text-base">
            <Mic className="size-5" aria-hidden />
            {t(L, 'replyVoice')}
          </Button>
          <Button tone="outline" onClick={onCancel}>{t(L, 'cancel')}</Button>
        </div>
      )}
    </Card>
  );
}
