'use client';
// Owner layout: authentic WhatsApp Business–inspired Deep Teal app shell.
// High-contrast, big readable native-script labels on both desktop rail and mobile bottom bar.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Check,
  Globe2,
  Home,
  LogOut,
  Mic,
  Package,
  Receipt,
  Users,
} from 'lucide-react';
import { api, logout } from '@/lib/api';
import { LANGS, LANG_INFO, t, type Lang } from '@/lib/i18n';
import { useMe, useSession } from '@/lib/session';
import { useSocketConnected } from '@/lib/socket';
import { Modal, Spinner, cx } from './ui';

export function useOwner() {
  const session = useSession();
  const router = useRouter();
  const me = useMe(session?.role === 'owner');
  useEffect(() => {
    if (session === null || (session && session.role !== 'owner')) router.replace('/login/owner');
    else if (me.data && !me.data.business?.onboarded) router.replace('/onboarding');
  }, [session, me.data, router]);
  const L: Lang = me.data?.business?.language ?? 'ur';
  return { ready: Boolean(me.data?.business?.onboarded), L, business: me.data?.business, me };
}

export function OwnerShell({ children }: { children: ReactNode }) {
  const { ready, L, business } = useOwner();
  const path = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const live = useSocketConnected();
  const [langOpen, setLangOpen] = useState(false);
  const [savingLang, setSavingLang] = useState(false);

  const nav = [
    { href: '/owner', icon: Home, label: t(L, 'home') },
    { href: '/owner/invoices', icon: Receipt, label: t(L, 'invoices') },
    { href: '/owner/customers', icon: Users, label: t(L, 'customers') },
    { href: '/owner/stock', icon: Package, label: t(L, 'products') },
    { href: '/owner/reports', icon: BarChart3, label: t(L, 'reports') },
    { href: '/owner/activity', icon: Activity, label: t(L, 'activity') },
  ];

  async function switchLanguage(next: Lang) {
    setSavingLang(true);
    try {
      await api('/business/language', { method: 'PUT', json: { language: next } });
      await qc.invalidateQueries({ queryKey: ['me'] });
      setLangOpen(false);
    } finally {
      setSavingLang(false);
    }
  }

  if (!ready) {
    return (
      <div className="wa-canvas grid min-h-dvh place-items-center">
        <div className="flex flex-col items-center gap-4">
          <span className="hero-mint grid size-16 place-items-center rounded-2xl shadow-[var(--shadow-mic)]">
            <Mic className="size-8 text-white" aria-hidden />
          </span>
          <Spinner className="size-7" />
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" lang={L} className="wa-canvas min-h-dvh overflow-x-clip text-ink">
      <div className="flex min-h-dvh">
        {/* Desktop WhatsApp Business Deep Teal Navigation Rail */}
        <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 flex-col bg-pine text-white shadow-xl lg:flex">
          <div className="flex items-center gap-3.5 border-b border-white/15 px-5 py-5">
            <span className="hero-mint relative grid size-12 shrink-0 place-items-center rounded-2xl shadow-md">
              <Mic className="size-6 text-white" aria-hidden />
              <span
                title={live ? t(L, 'live') : t(L, 'offlineLive')}
                className={cx('absolute -bottom-0.5 -end-0.5 size-3.5 rounded-full ring-2 ring-pine', live ? 'bg-accent-soft' : 'bg-warning')}
              />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-bold leading-snug text-white">{business?.name}</p>
              <p className="truncate text-sm font-semibold text-accent-soft">
                {t(L, 'appName')} · {LANG_INFO[L].native}
              </p>
            </div>
          </div>

          <nav className="flex flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-5">
            {nav.map((n) => {
              const active = path === n.href;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'flex items-center gap-3.5 rounded-2xl px-4 py-3 text-base font-bold transition',
                    active
                      ? 'bg-accent text-white shadow-md'
                      : 'text-white/95 hover:bg-white/15',
                  )}
                >
                  <n.icon className="size-5 shrink-0" aria-hidden />
                  <span className="truncate">{n.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex flex-col gap-2 border-t border-white/15 p-3.5">
            <button
              type="button"
              onClick={() => setLangOpen(true)}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl bg-white/15 px-4 py-3 text-base font-bold text-white transition hover:bg-white/25"
            >
              <span className="flex items-center gap-2.5">
                <Globe2 className="size-5 text-accent-soft" aria-hidden />
                {t(L, 'changeLanguage')}
              </span>
              <span className="rounded-full bg-accent-soft px-3 py-0.5 text-sm font-bold text-pine">
                {LANG_INFO[L].native}
              </span>
            </button>
            <button
              type="button"
              onClick={async () => { await logout(); router.replace('/'); }}
              className="flex cursor-pointer items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-bold text-white/90 transition hover:bg-white/15"
            >
              <LogOut className="size-4" aria-hidden />
              {t(L, 'signOut')}
            </button>
          </div>
        </aside>

        {/* Main workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile WhatsApp Business Teal Top App Bar */}
          <header className="sticky top-0 z-20 flex items-center justify-between gap-2 bg-pine px-4 py-3.5 text-white shadow-md lg:hidden">
            <div className="flex min-w-0 items-center gap-3">
              <span className="hero-mint relative grid size-10 shrink-0 place-items-center rounded-xl">
                <Mic className="size-5 text-white" aria-hidden />
                <span className={cx('absolute -bottom-0.5 -end-0.5 size-3 rounded-full ring-2 ring-pine', live ? 'bg-accent-soft' : 'bg-warning')} />
              </span>
              <p className="truncate text-lg font-bold text-white">{business?.name}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-label={t(L, 'changeLanguage')}
                onClick={() => setLangOpen(true)}
                className="flex cursor-pointer items-center gap-1.5 rounded-full bg-white/20 px-3.5 py-1.5 text-sm font-bold text-white"
              >
                <Globe2 className="size-4 text-accent-soft" aria-hidden />
                <span>{LANG_INFO[L].native}</span>
              </button>
              <button
                type="button"
                aria-label={t(L, 'signOut')}
                onClick={async () => { await logout(); router.replace('/'); }}
                className="grid size-9 cursor-pointer place-items-center rounded-full bg-white/20 text-white"
              >
                <LogOut className="size-4" aria-hidden />
              </button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1220px] min-w-0 flex-1 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-10">
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar — crisp, high-contrast, big readable labels */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t-2 border-line bg-surface px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgb(17_27_33/0.12)] lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-6 gap-0.5">
          {nav.map((n) => {
            const active = path === n.href;
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'flex flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-xs font-bold transition',
                  active ? 'bg-pine text-white' : 'text-ink-2',
                )}
              >
                <n.icon className="size-5" aria-hidden />
                <span className="max-w-full truncate px-0.5">{n.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Pure Native-Script Language Switcher Modal */}
      <Modal open={langOpen} onClose={() => setLangOpen(false)} title={t(L, 'chooseLanguage')} closeLabel={t(L, 'close')} dir="rtl">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {LANGS.map((code) => {
            const selected = code === L;
            return (
              <button
                key={code}
                type="button"
                disabled={savingLang}
                onClick={() => void switchLanguage(code)}
                className={cx(
                  'flex cursor-pointer flex-col items-start justify-between gap-2 rounded-2xl border-2 p-4 text-start transition',
                  selected
                    ? 'border-pine bg-pine text-white'
                    : 'border-line bg-muted text-ink hover:border-accent hover:bg-accent-tint',
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="heading-script text-2xl">{LANG_INFO[code].native}</span>
                  {selected && <Check className="size-5 text-accent-soft" aria-hidden />}
                </div>
                {!LANG_INFO[code].voice && (
                  <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-bold', selected ? 'bg-white/20 text-white' : 'bg-frame text-ink-2')}>
                    جلد آرہی ہے
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
