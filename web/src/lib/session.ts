'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, loadSession, onSession, type Session } from './api';
import type { Lang } from './i18n';

export function useSession(): Session | null | undefined {
  // undefined until mounted (no localStorage on the server), then the session or null.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const s = useSyncExternalStore((cb) => onSession(cb), () => loadSession(), () => null);
  return mounted ? s : undefined;
}

export interface Me {
  user: { id: string; role: 'owner' | 'customer'; displayLanguage?: Lang };
  business: { id: string; name?: string; language?: Lang; onboarded: boolean } | null;
}
export function useMe(enabled = true) {
  return useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), enabled });
}
