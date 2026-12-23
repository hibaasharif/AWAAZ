'use client';
// Microphone recording with MediaRecorder (webm/opus where supported). Stops itself at 30 s,
// which matches the API's duration limit. Audio is uploaded once and deleted by the server after use.
import { useCallback, useRef, useState } from 'react';

export type RecState = 'idle' | 'recording' | 'denied' | 'unsupported';
const MAX_MS = 30_000;

export function useRecorder(onDone: (blob: Blob) => void) {
  const [state, setState] = useState<RecState>('idle');
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    if (rec.current?.state === 'recording') rec.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setState('unsupported'); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); } catch { setState('denied'); return; }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    const began = Date.now();
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      stream.getTracks().forEach((tr) => tr.stop());
      if (timer.current) clearInterval(timer.current);
      setState('idle'); setElapsed(0);
      const blob = new Blob(chunks, { type: (r.mimeType || 'audio/webm').split(';')[0] });
      if (blob.size > 0) onDone(blob);
    };
    rec.current = r;
    r.start();
    setState('recording');
    timer.current = setInterval(() => {
      const ms = Date.now() - began;
      setElapsed(ms);
      if (ms >= MAX_MS) stop();
    }, 200);
  }, [onDone, stop]);

  return { state, elapsed, start, stop, maxMs: MAX_MS };
}
