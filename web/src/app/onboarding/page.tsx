'use client';
// First-time owner onboarding (strictly per project spec):
// Step 1: choose language shown in each language's own native script.
// Step 2: speak the business name using the big microphone, then confirm.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Globe2, Mic, RotateCcw, Store } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { LANGS, LANG_INFO, localizedMessage, t, type Lang } from '@/lib/i18n';
import { useMe, useSession } from '@/lib/session';
import { useRecorder } from '@/lib/recorder';
import { MicButton } from '@/components/MicButton';
import { Button, Card, ErrorNote, Pill, Spinner, cx } from '@/components/ui';

export default function Onboarding() {
  const router = useRouter();
  const qc = useQueryClient();
  const session = useSession();
  const me = useMe(Boolean(session));
  const [lang, setLang] = useState<Lang | null>(null);
  const [heard, setHeard] = useState<{ display: string; transcript: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');

  useEffect(() => { if (session === null) router.replace('/login/owner'); }, [session, router]);
  useEffect(() => {
    if (me.data?.business?.onboarded) router.replace('/owner');
    if (me.data?.business?.language && !lang) setLang(me.data.business.language);
  }, [me.data, lang, router]);

  async function chooseLanguage(l: Lang) {
    setError(null);
    await api('/business/language', { method: 'PUT', json: { language: l } });
    setLang(l);
  }

  const onAudio = useCallback(async (blob: Blob) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('audio', blob, 'name');
      const r = await api('/business/name/speech', { method: 'POST', body: form });
      setHeard({ display: r.display, transcript: r.transcript });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'AUDIO_NOT_AVAILABLE_IN_MOCK') setTyping(true);
      else if (e instanceof ApiError) setError(localizedMessage({ code: e.code, text: e.message }, lang ?? 'ur'));
      else setError('کوئی مسئلہ پیش آیا۔ دوبارہ بولیں۔');
    } finally {
      setBusy(false);
    }
  }, [lang]);
  const rec = useRecorder(onAudio);

  async function saveName(name: string, transcript: string) {
    setBusy(true);
    try {
      await api('/business/name', { method: 'PUT', json: { name, transcript } });
      await qc.invalidateQueries({ queryKey: ['me'] });
      router.replace('/owner');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Error');
      setBusy(false);
    }
  }

  const L = lang ?? 'ur';
  return (
    <div dir="rtl" lang={L} className="wa-canvas flex min-h-dvh flex-col">
      <header className="bg-pine text-white shadow-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-3">
            <span className="hero-mint grid size-10 place-items-center rounded-xl">
              <Mic className="size-5 text-white" aria-hidden />
            </span>
            <span className="text-xl font-bold text-white">{t(L, 'appName')}</span>
          </div>
          <div className="flex items-center gap-2">
            <Pill tone={lang ? 'accent' : 'white'} className="num">1</Pill>
            <span className={cx('h-1 w-6 rounded-full', lang ? 'bg-accent-soft' : 'bg-white/30')} />
            <Pill tone={lang ? 'white' : 'muted'} className="num">2</Pill>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-8">
        {!lang ? (
          <Card className="flex flex-col gap-6 p-6 sm:p-8">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2 text-accent-dark">
                <Globe2 className="size-5" aria-hidden />
                <span className="text-base font-bold">{t('ur', 'chooseLanguage')}</span>
              </div>
              <h1 className="heading-script text-3xl text-ink sm:text-4xl">زبان چنیں</h1>
            </div>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
              {LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => void chooseLanguage(l)}
                  className="group flex min-h-28 cursor-pointer flex-col items-start justify-between rounded-2xl border-2 border-line bg-muted p-5 text-start transition hover:border-pine hover:bg-pine hover:text-white"
                >
                  <span className="heading-script text-3xl font-bold group-hover:text-white">{LANG_INFO[l].native}</span>
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className={cx(
                      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold',
                      LANG_INFO[l].voice
                        ? 'bg-accent-soft text-pine group-hover:bg-white/20 group-hover:text-white'
                        : 'bg-frame text-ink-2 group-hover:bg-white/20 group-hover:text-white',
                    )}>
                      {LANG_INFO[l].voice ? 'آواز فعال' : 'جلد'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </Card>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="heading-script flex items-center gap-2.5 text-3xl text-ink sm:text-4xl">
                <Store className="size-8 text-pine" aria-hidden />
                {t(L, 'sayBusinessName')}
              </h1>
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-line bg-surface px-4 py-2 text-base font-bold text-ink hover:bg-muted"
                onClick={() => { setLang(null); setHeard(null); setError(null); }}
              >
                <ArrowRight className="size-4" aria-hidden />
                <span>{LANG_INFO[L].native}</span>
              </button>
            </div>

            {!LANG_INFO[L].voice && <ErrorNote text={t(L, 'voiceNotSupported')} />}

            <Card tone={heard ? 'white' : 'accent'} className={cx('flex flex-col items-center gap-6 py-12', !heard && 'surface-grid')}>
              {heard ? (
                <>
                  <Pill tone="accent" className="text-base">{t(L, 'isThisRight')}</Pill>
                  <p className="heading-script text-center text-4xl text-ink sm:text-5xl">{heard.display}</p>
                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    <Button tone="accent" className="min-h-14 min-w-40 text-lg" onClick={() => void saveName(heard.display, heard.transcript)} loading={busy}>
                      <Check className="size-6" aria-hidden />
                      {t(L, 'confirm')}
                    </Button>
                    <Button tone="outline" className="min-h-14 min-w-40 text-lg" onClick={() => setHeard(null)}>
                      <RotateCcw className="size-5" aria-hidden />
                      {t(L, 'tryAgain')}
                    </Button>
                  </div>
                </>
              ) : (
                <MicButton
                  darkSurface
                  phase={busy ? 'busy' : rec.state === 'recording' ? 'recording' : 'idle'}
                  label={busy ? t(L, 'understanding') : rec.state === 'recording' ? t(L, 'listening') : t(L, 'tapToSpeak')}
                  onPress={() => (rec.state === 'recording' ? rec.stop() : void rec.start())}
                  elapsedMs={rec.elapsed}
                  maxMs={rec.maxMs}
                />
              )}
              {rec.state === 'denied' && <ErrorNote text={t(L, 'micDenied')} />}
              {busy && !heard && <Spinner />}
            </Card>

            {(typing || rec.state === 'denied' || rec.state === 'unsupported') && !heard && (
              <Card tone="white" className="flex flex-col gap-3">
                <p className="text-sm font-bold text-ink-2">
                  مائیک دستیاب نہ ہونے کی صورت میں اپنی دکان کا نام لکھیں:
                </p>
                <form
                  className="flex flex-wrap gap-2 sm:flex-nowrap"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (typed.trim()) setHeard({ display: typed.trim(), transcript: typed.trim() });
                  }}
                >
                  <input
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder={t(L, 'sayBusinessName')}
                    className="h-13 min-w-0 flex-1 rounded-2xl border-2 border-line bg-muted px-4 text-lg font-bold text-ink outline-none focus:border-accent focus:bg-surface"
                  />
                  <Button type="submit" tone="accent" disabled={!typed.trim()}>{t(L, 'send')}</Button>
                </form>
              </Card>
            )}
            {error && <ErrorNote text={error} />}
          </div>
        )}
      </main>
    </div>
  );
}
