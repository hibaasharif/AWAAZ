// Pakistani mobile numbers in any common form -> E.164 (+923XXXXXXXXX).
// Accepts: 03001234567, 0300-1234567, 923001234567, +92 300 1234567
export function normalizePhone(input: string): string | null {
  const digits = String(input ?? '').replace(/[\s\-()]/g, '');
  let m = digits.match(/^(?:\+?92|0)(3\d{9})$/);
  return m ? `+92${m[1]}` : null;
}
