'use client';
// Clean, warm, Urdu-first WhatsApp Business–style landing screen.
// Zero technical jargon; two unmistakable role cards + all 6 native-script languages.
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, BellRing, Mic, ShieldCheck, Store, UserRound } from 'lucide-react';
import { useSession } from '@/lib/session';
import { LANGS, LANG_INFO } from '@/lib/i18n';

export default function Landing() {
  const s = useSession();
  const router = useRouter();
  useEffect(() => {
    if (s) router.replace(s.role === 'owner' ? '/owner' : '/portal');
  }, [s, router]);

  return (
    <div dir="rtl" lang="ur" className="wa-canvas flex min-h-dvh flex-col">
      {/* Top WhatsApp Business Teal Bar */}
      <header className="bg-pine text-white shadow-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="hero-mint grid size-12 place-items-center rounded-2xl shadow-md">
              <Mic className="size-6 text-white" aria-hidden />
            </span>
            <div>
              <h1 className="heading-script text-2xl text-white">آواز بزنس</h1>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-sm font-bold text-accent-soft">
            <span className="size-2.5 rounded-full bg-accent-soft" />
            آواز سے حساب
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-8 px-4 py-8 sm:px-6 sm:py-12">
        <div className="grid items-center gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          {/* Hero Message Card */}
          <section className="hero-voice surface-grid flex flex-col gap-6 rounded-[28px] p-7 text-white shadow-xl sm:p-10">
            <h2 className="heading-script text-3xl text-white sm:text-5xl">
              بولیں، دکان کا حساب خود ہو جائے
            </h2>
            <p className="text-lg font-semibold leading-relaxed text-white/95 sm:text-xl">
              بل بنائیں، ادائیگی لکھیں، سامان سنبھالیں اور گاہکوں کو فوراً اطلاع بھیجیں — بغیر کچھ ٹائپ کیے۔
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              {LANGS.map((l) => (
                <span
                  key={l}
                  className="rounded-full border border-white/30 bg-white/15 px-4 py-1.5 text-base font-bold text-white"
                >
                  {LANG_INFO[l].native}
                </span>
              ))}
            </div>
          </section>

          {/* Two Big Unmistakable Role Cards */}
          <section className="flex flex-col gap-4 rounded-[28px] border-2 border-line bg-surface p-6 shadow-lg sm:p-8">
            <div className="flex flex-col gap-1">
              <h3 className="heading-script text-2xl text-ink sm:text-3xl">آپ کون ہیں؟</h3>
              <p className="text-base font-semibold text-ink-2">موبائل نمبر سے فوراً شروع کریں</p>
            </div>

            <Link
              href="/login/owner"
              className="group flex items-center gap-4 rounded-2xl border-2 border-pine bg-pine p-5 text-white shadow-md transition hover:border-accent hover:bg-pine-2 sm:p-6"
            >
              <span className="hero-mint grid size-16 shrink-0 place-items-center rounded-2xl shadow-sm">
                <Store className="size-8 text-white" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="heading-script text-2xl text-white sm:text-3xl">دکاندار</p>
                <p className="text-base font-semibold text-accent-soft">بول کر بل اور کھاتہ چلائیں</p>
              </div>
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white/20 text-white transition group-hover:bg-accent">
                <ArrowLeft className="size-5" aria-hidden />
              </span>
            </Link>

            <Link
              href="/login/customer"
              className="group flex items-center gap-4 rounded-2xl border-2 border-line bg-accent-tint p-5 text-ink transition hover:border-accent hover:bg-accent-soft sm:p-6"
            >
              <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-surface text-pine shadow-xs border border-line">
                <UserRound className="size-8" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="heading-script text-2xl text-ink sm:text-3xl">گاہک</p>
                <p className="text-base font-semibold text-ink-2">اپنے بل اور ادائیگیاں دیکھیں</p>
              </div>
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-pine border border-line transition group-hover:bg-pine group-hover:text-white">
                <ArrowLeft className="size-5" aria-hidden />
              </span>
            </Link>

            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-4 text-sm font-bold text-ink-2">
              <span className="inline-flex items-center gap-1.5">
                <Mic className="size-4 text-accent-dark" aria-hidden />
                آواز محفوظ نہیں رہتی
              </span>
              <span className="inline-flex items-center gap-1.5">
                <BellRing className="size-4 text-accent-dark" aria-hidden />
                لائیو اطلاع
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="size-4 text-accent-dark" aria-hidden />
                محفوظ کھاتہ
              </span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
