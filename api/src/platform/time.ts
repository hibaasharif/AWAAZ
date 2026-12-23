// Business days are Pakistan days (Asia/Karachi, UTC+5, no daylight saving).
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' of `d` in Pakistan time. */
export function pktDate(d = new Date()): string {
  return new Date(d.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);
}

/** [start, end) of a Pakistan calendar day as UTC instants. */
export function dayRange(date = pktDate()): { start: Date; end: Date } {
  const start = new Date(new Date(`${date}T00:00:00.000Z`).getTime() - PKT_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

/** Start of a period ending now: today, this week (Mon), this month, or all time. */
export function periodStart(period: 'today' | 'week' | 'month' | 'all', now = new Date()): Date {
  if (period === 'all') return new Date(0);
  const today = dayRange(pktDate(now)).start;
  if (period === 'today') return today;
  const local = new Date(now.getTime() + PKT_OFFSET_MS);
  if (period === 'week') {
    const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
    return new Date(today.getTime() - dow * 86_400_000);
  }
  const first = `${local.toISOString().slice(0, 7)}-01`;
  return dayRange(first).start;
}
