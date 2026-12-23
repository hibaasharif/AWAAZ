'use client';
// Clean phone-number-only OTP login in WhatsApp Business Teal style.
// Urdu-first for owners (zero English jargon); clean Urdu/English clarity for customers.
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowRight, KeyRound, Mic, Phone, RefreshCw, ShieldCheck, Store, UserRound } from 'lucide-react';
import Link from 'next/link';
import { api, setSession, ApiError } from '@/lib/api';
import { Button, Card, ErrorNote, Pill, cx } from '@/components/ui';

export default function Login() {
  const role = useParams<{ role: string }>().role === 'customer' ? 'customer' : 'owner';
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'کوئی مسئلہ پیش آیا۔ دوبارہ کوشش کریں۔');

  async function sendOtp() {
    setBusy(true);
    setError(null);
    try {
      await api('/auth/otp/request', { method: 'POST', json: { phone, role } });
      setStep('code');
      setCooldown(30);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    await sendOtp();
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api('/auth/otp/verify', { method: 'POST', json: { phone, role, code } });
      setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, role: r.role });
      router.replace(role === 'customer' ? '/portal' : r.onboarded ? '/owner' : '/onboarding');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div dir="rtl" lang="ur" className="wa-canvas flex min-h-dvh flex-col">
      <header className="bg-pine text-white shadow-md">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3.5">
          <Link href="/" className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3.5 py-2 text-sm font-bold text-white transition hover:bg-white/25">
            <ArrowRight className="size-4" aria-hidden />
            <span>آواز بزنس</span>
          </Link>
          <span className="hero-mint grid size-10 place-items-center rounded-xl">
            <Mic className="size-5 text-white" aria-hidden />
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-5 px-4 py-8">
        {/* Role switcher */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border-2 border-line bg-surface p-1.5 shadow-sm">
          <Link
            href="/login/owner"
            className={cx(
              'flex items-center justify-center gap-2 rounded-xl py-3 text-base font-bold transition',
              role === 'owner' ? 'bg-pine text-white shadow-sm' : 'text-ink-2 hover:bg-muted',
            )}
          >
            <Store className="size-5" aria-hidden />
            <span>دکاندار</span>
          </Link>
          <Link
            href="/login/customer"
            className={cx(
              'flex items-center justify-center gap-2 rounded-xl py-3 text-base font-bold transition',
              role === 'customer' ? 'bg-pine text-white shadow-sm' : 'text-ink-2 hover:bg-muted',
            )}
          >
            <UserRound className="size-5" aria-hidden />
            <span>گاہک</span>
          </Link>
        </div>

        <Card className="flex flex-col gap-5 p-6 sm:p-7">
          <div className="flex flex-col gap-1">
            <h1 className="heading-script text-3xl text-ink">{role === 'owner' ? 'دکاندار لاگ ان' : 'گاہک لاگ ان'}</h1>
            <p className="text-base font-semibold text-ink-2">
              {step === 'phone' ? 'اپنا موبائل نمبر درج کریں' : 'موبائل پر آیا 6 ہندسوں کا کوڈ لکھیں'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Pill tone={step === 'phone' ? 'accent' : 'ink'} className="num">1</Pill>
            <span className={cx('h-1 flex-1 rounded-full', step === 'code' ? 'bg-accent' : 'bg-frame')} />
            <Pill tone={step === 'code' ? 'accent' : 'muted'} className="num">2</Pill>
          </div>

          {step === 'phone' ? (
            <form onSubmit={requestCode} className="flex flex-col gap-4">
              <label className="flex flex-col gap-2">
                <span className="flex items-center gap-2 text-base font-bold text-ink">
                  <Phone className="size-5 text-accent-dark" aria-hidden />
                  موبائل نمبر
                </span>
                <input
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  dir="ltr"
                  placeholder="0300 1234567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
                  className="num h-15 rounded-2xl border-2 border-line bg-muted px-4 text-center text-2xl font-bold tracking-wider text-ink outline-none transition focus:border-accent focus:bg-surface"
                />
              </label>
              <Button type="submit" tone="accent" loading={busy} disabled={phone.replace(/\D/g, '').length < 10} className="min-h-14 w-full text-lg">
                کوڈ بھیجیں
              </Button>
            </form>
          ) : (
            <form onSubmit={verify} className="flex flex-col gap-4">
              <div className="flex items-center justify-between rounded-2xl border border-line bg-muted px-4 py-3 text-base">
                <span className="num font-bold text-ink">{phone}</span>
                <button
                  type="button"
                  className="cursor-pointer text-sm font-bold text-accent-dark hover:underline"
                  onClick={() => { setStep('phone'); setCode(''); setError(null); }}
                >
                  نمبر بدلیں
                </button>
              </div>
              <label className="flex flex-col gap-2">
                <span className="flex items-center gap-2 text-base font-bold text-ink">
                  <KeyRound className="size-5 text-accent-dark" aria-hidden />
                  6 ہندسوں کا کوڈ
                </span>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  dir="ltr"
                  value={code}
                  autoFocus
                  placeholder="••••••"
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="num h-16 rounded-2xl border-2 border-line bg-muted px-4 text-center text-3xl font-bold tracking-[0.45em] text-ink outline-none transition focus:border-accent focus:bg-surface"
                />
              </label>

              <div className="flex items-start gap-2.5 rounded-2xl border border-accent/30 bg-accent-tint px-4 py-3 text-sm font-semibold text-ink-2">
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent-dark" aria-hidden />
                <span>6 ہندسوں کا کوڈ جاری کر دیا گیا ہے (ٹیسٹنگ: سرور کنسول میں دیکھیں)</span>
              </div>

              <Button type="submit" tone="accent" loading={busy} disabled={code.length !== 6} className="min-h-14 w-full text-lg">
                آگے بڑھیں
              </Button>

              <button
                type="button"
                disabled={cooldown > 0 || busy}
                onClick={() => void sendOtp()}
                className="inline-flex cursor-pointer items-center justify-center gap-2 text-sm font-bold text-ink-2 hover:text-pine disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw className="size-4" aria-hidden />
                <span>{cooldown > 0 ? `دوبارہ بھیجنے میں ${cooldown} سیکنڈ` : 'دوبارہ کوڈ بھیجیں'}</span>
              </button>
            </form>
          )}
          {error && <ErrorNote text={error} />}
        </Card>
      </main>
    </div>
  );
}
