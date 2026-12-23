// Name normalisation used for matching what the owner said against stored names.
// Honorifics are dropped so "Mr. Ahmed", "Ahmed Sahib" and "ahmed bhai" all match "ahmed".
const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'miss', 'sahib', 'sahab', 'saab', 'bhai', 'ji', 'janab', 'mian', 'chaudhry', 'baji', 'bibi', 'sb']);

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[.,'"()\-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !HONORIFICS.has(w))
    .join(' ')
    .trim();
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
