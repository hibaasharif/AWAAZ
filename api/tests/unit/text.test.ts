import { describe, it, expect } from 'vitest';
import { normalizePhone } from '../../src/modules/auth/phone';
import { normalizeName } from '../../src/platform/text';
import { maskPhone, scrubPhones } from '../../src/platform/logger';

describe('normalizePhone', () => {
  it.each([
    ['03001234567', '+923001234567'],
    ['0300-1234567', '+923001234567'],
    ['+92 300 1234567', '+923001234567'],
    ['923001234567', '+923001234567'],
  ])('%s -> %s', (i, o) => expect(normalizePhone(i)).toBe(o));
  it.each(['12345', '04212345678', '+14155550100', '', '0300123456'])('rejects %s', (i) => expect(normalizePhone(i)).toBeNull());
});

describe('normalizeName', () => {
  it('drops honorifics and punctuation', () => {
    expect(normalizeName('Mr. Ahmed')).toBe('ahmed');
    expect(normalizeName('Ahmed Sahib')).toBe('ahmed');
    expect(normalizeName('Bilal bhai')).toBe('bilal');
    expect(normalizeName('Sana  Khan')).toBe('sana khan');
  });
});

describe('phone masking in logs', () => {
  it('masks', () => expect(maskPhone('+923001234567')).toBe('+92300****567'));
  it('scrubs phones inside strings', () => expect(scrubPhones('call 0300-1234567 now')).not.toContain('1234567'));
});
