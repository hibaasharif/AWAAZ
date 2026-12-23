// Stage 4: strict validation of the AI's JSON. Whatever the model returns is treated as untrusted data.
import { describe, it, expect } from 'vitest';
import { validateIntent, intentJsonSchema, ACTION_TYPES, CATALOGUE } from '../../src/modules/voice/catalogue';

const sale = (params: object) => ({ actions: [{ type: 'invoice.create', params }] });

describe('validateIntent: accepts well-formed actions', () => {
  it('a sale and a payment, with normalised values', () => {
    const r = validateIntent({ actions: [
      { type: 'invoice.create', params: { customerName: ' Ahmed ', items: [{ productName: 'sewing machine', qty: 1, unitPrice: 12000 }] } },
      { type: 'payment.record', params: { customerName: 'Ahmed', amount: 2000, method: null } },
    ] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.actions.map((a) => [a.type, a.kind, a.missing, a.invalid])).toEqual([['invoice.create', 'change', [], []], ['payment.record', 'change', [], []]]);
    expect(r.actions[0].params.customerName).toBe('Ahmed');
  });

  it('questions are queries; params may be omitted', () => {
    const r = validateIntent({ actions: [{ type: 'report.pending_dues', params: {} }, { type: 'report.best_customer' }] });
    expect(r.ok && r.actions.map((a) => a.kind)).toEqual(['query', 'query']);
  });

  it('phones are normalised; spoken phone numbers with spaces work', () => {
    const r = validateIntent({ actions: [{ type: 'customer.create', params: { name: 'Bilal', phone: '0300 1234567' } }] });
    expect(r.ok && r.actions[0].params.phone).toBe('+923001234567');
  });
});

describe('validateIntent: missing or invalid values become questions, not guesses', () => {
  it('missing required fields are listed (including inside items)', () => {
    const r = validateIntent(sale({ customerName: null, items: [{ productName: 'dupatta', qty: 1, unitPrice: null }] }));
    expect(r.ok && r.actions[0].missing).toEqual(['customerName']); // unitPrice is optional (catalogue price may exist)
    const r2 = validateIntent({ actions: [{ type: 'payment.record', params: { customerName: 'Ahmed', amount: null, method: null } }] });
    expect(r2.ok && r2.actions[0].missing).toEqual(['amount']);
  });

  it.each([
    ['negative amount', { customerName: 'A', amount: -500, method: null }, 'amount'],
    ['fractional rupees', { customerName: 'A', amount: 10.5, method: null }, 'amount'],
    ['absurd amount', { customerName: 'A', amount: 1e12, method: null }, 'amount'],
    ['unknown payment method', { customerName: 'A', amount: 100, method: 'bitcoin' }, 'method'],
  ])('%s -> invalid', (_label, params, field) => {
    const r = validateIntent({ actions: [{ type: 'payment.record', params }] });
    expect(r.ok && r.actions[0].invalid).toEqual([field]);
  });

  it('an empty item list is missing', () => {
    const r = validateIntent(sale({ customerName: 'A', items: [] }));
    expect(r.ok && r.actions[0].missing).toEqual(['items']);
  });
});

describe('validateIntent: rejects anything that is not exactly a catalogue action', () => {
  it.each([
    ['not an object', 'DROP TABLE invoices'],
    ['null', null],
    ['array at top level', [{ type: 'report.inventory', params: {} }]],
    ['no actions', { actions: [] }],
    ['extra top-level field', { actions: [{ type: 'report.inventory', params: {} }], execute: true }],
    ['unknown action type', { actions: [{ type: 'invoice.delete_all', params: {} }] }],
    ['prototype key as type', { actions: [{ type: 'constructor', params: {} }] }],
    ['extra field in action', { actions: [{ type: 'report.inventory', params: {}, code: 'process.exit()' }] }],
    ['unknown param (mongo operator)', sale({ customerName: 'A', items: [{ productName: 'x', qty: 1, unitPrice: 1 }], $where: '1' })],
    ['unknown param inside item', sale({ customerName: 'A', items: [{ productName: 'x', qty: 1, unitPrice: 1, tenantId: 'other' }] })],
    ['amount as string', { actions: [{ type: 'payment.record', params: { customerName: 'A', amount: '2000', method: null } }] }],
    ['object where a name is expected', { actions: [{ type: 'payment.record', params: { customerName: { $ne: null }, amount: 1, method: null } }] }],
    ['params is an array', { actions: [{ type: 'report.inventory', params: [] }] }],
    ['too many actions', { actions: Array.from({ length: 6 }, () => ({ type: 'report.inventory', params: {} })) }],
    ['raw unparsed model text', { _raw: '{"actions": [' }],
  ])('%s', (_label, raw) => {
    expect(validateIntent(raw).ok).toBe(false);
  });

  it('a __proto__ key is rejected and does not pollute objects', () => {
    const raw = JSON.parse('{"actions":[{"type":"report.inventory","params":{"__proto__":{"admin":true}}}]}');
    expect(validateIntent(raw).ok).toBe(false);
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
  });
});

describe('the exported JSON Schema matches the catalogue', () => {
  it('has one variant per action type, closed objects, nullable optional values', () => {
    const s = intentJsonSchema() as any;
    const variants = s.properties.actions.items.anyOf;
    expect(variants.map((v: any) => v.properties.type.const)).toEqual(ACTION_TYPES);
    expect(variants.every((v: any) => v.additionalProperties === false && v.properties.params.additionalProperties === false)).toBe(true);
    const pay = variants.find((v: any) => v.properties.type.const === 'payment.record').properties.params.properties;
    expect(pay.amount.anyOf).toEqual([{ type: 'integer' }, { type: 'null' }]);
    expect(Object.values(CATALOGUE).filter((c) => c.kind === 'change')).toHaveLength(15);
  });
});
