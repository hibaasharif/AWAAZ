'use client';
// Clean dependency-free SVG grouped bar chart for 7-day Sales vs Collections.
import { formatShortDay, rs, type UiLang } from '@/lib/i18n';

export interface TrendPoint {
  date: string;
  sales: number;
  received: number;
  invoices?: number;
}

export function SalesTrendChart({
  series,
  salesLabel,
  receivedLabel,
  lang,
}: {
  series: TrendPoint[];
  salesLabel: string;
  receivedLabel: string;
  lang?: UiLang | null;
}) {
  if (!series.length) return null;
  const maxVal = Math.max(100, ...series.flatMap((d) => [d.sales, d.received]));
  const height = 160;
  const barW = 16;
  const gap = 5;
  const slotW = 72;
  const padX = 20;
  const width = series.length * slotW + padX * 2;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-5 text-sm font-bold text-ink-2">
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-sm bg-pine" />
          {salesLabel}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-sm bg-accent" />
          {receivedLabel}
        </span>
      </div>

      <div className="w-full overflow-x-auto pb-1">
        <svg viewBox={`0 0 ${width} ${height + 38}`} className="h-52 w-full min-w-[340px]" role="img" aria-label={`${salesLabel} vs ${receivedLabel}`}>
          {[0, 0.5, 1].map((t) => {
            const y = 12 + (height - 20) * (1 - t);
            return (
              <line key={t} x1={0} x2={width} y1={y} y2={y} stroke="#cfd7da" strokeDasharray={t === 0 ? undefined : '4 4'} strokeWidth={1.2} />
            );
          })}
          {series.map((d, i) => {
            const cx = padX + i * slotW + slotW / 2;
            const sH = Math.max(d.sales > 0 ? 6 : 3, Math.round((d.sales / maxVal) * (height - 24)));
            const rH = Math.max(d.received > 0 ? 6 : 3, Math.round((d.received / maxVal) * (height - 24)));
            const base = height - 8;
            return (
              <g key={d.date}>
                <rect x={cx - barW - gap / 2} y={base - sH} width={barW} height={sH} rx={5} fill={d.sales > 0 ? '#075e54' : '#d5dce0'}>
                  <title>{`${d.date} · ${salesLabel}: ${rs(d.sales)}`}</title>
                </rect>
                <rect x={cx + gap / 2} y={base - rH} width={barW} height={rH} rx={5} fill={d.received > 0 ? '#00a884' : '#dce6e2'}>
                  <title>{`${d.date} · ${receivedLabel}: ${rs(d.received)}`}</title>
                </rect>
                <text x={cx} y={height + 20} textAnchor="middle" fill="#111b21" fontSize="13" fontWeight="700" fontFamily="Noto Naskh Arabic, Inter Variable, sans-serif">
                  {formatShortDay(d.date, lang)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
