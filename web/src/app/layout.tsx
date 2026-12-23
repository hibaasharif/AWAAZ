import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import '@fontsource/noto-naskh-arabic/400.css';
import '@fontsource/noto-naskh-arabic/500.css';
import '@fontsource/noto-naskh-arabic/600.css';
import '@fontsource/noto-naskh-arabic/700.css';
import '@fontsource/noto-nastaliq-urdu/400.css';
import '@fontsource/noto-nastaliq-urdu/700.css';
import './globals.css';
import { Providers } from '@/components/Providers';

export const metadata: Metadata = {
  title: 'آواز بزنس · Awaaz Business',
  description: 'Voice-first bookkeeping for small businesses in Pakistan',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#075E54' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ur" dir="rtl">
      <body className="min-h-dvh bg-canvas text-ink"><Providers>{children}</Providers></body>
    </html>
  );
}
