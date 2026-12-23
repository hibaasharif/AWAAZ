// The action catalogue: the ONLY things a voice command can ever do.
//
// One descriptor per action generates three things, so they can never drift apart:
//   1. the JSON Schema given to the AI service (prompt + grammar that constrains the model's output),
//   2. the strict structural check applied to whatever JSON the AI returns,
//   3. the per-field business validation (amounts are positive whole rupees, phones are valid, ...).
// AI output is data, never code: anything that is not exactly one of these shapes is rejected.
import { z } from 'zod';
import * as S from '../../platform/schemas';
import { UNITS } from '../products/product.model';
import { EXPENSE_CATEGORIES } from '../expenses/expense.module';
import { PAYMENT_METHODS } from '../payments/payment.module';

type Field =
  | { kind: 'text' | 'phone' | 'money' | 'qty' | 'date'; required?: boolean; description: string }
  | { kind: 'enum'; values: readonly string[]; required?: boolean; description: string }
  | { kind: 'items'; item: Record<string, Field>; required?: boolean; description: string };

const f = {
  text: (description: string, required = false): Field => ({ kind: 'text', description, required }),
  phone: (description = 'mobile number, digits only', required = false): Field => ({ kind: 'phone', description, required }),
  money: (description: string, required = false): Field => ({ kind: 'money', description, required }),
  qty: (description = 'quantity', required = false): Field => ({ kind: 'qty', description, required }),
  date: (description = '"today", "yesterday" or YYYY-MM-DD'): Field => ({ kind: 'date', description }),
  enumOf: (values: readonly string[], description: string, required = false): Field => ({ kind: 'enum', values, description, required }),
  items: (item: Record<string, Field>, description: string): Field => ({ kind: 'items', item, description, required: true }),
};

export type ActionKind = 'change' | 'query' | 'none';
export interface ActionDef { kind: ActionKind; description: string; params: Record<string, Field> }

const saleItem = { productName: f.text('product or item name', true), qty: f.qty('quantity; 1 if the owner says "a" or "one"', true), unitPrice: f.money('price per unit in rupees, only if the owner said it') };
const PERIODS = ['today', 'week', 'month', 'all'] as const;

export const CATALOGUE = {
  // ---- changes (always need the owner's confirmation)
  'customer.create': { kind: 'change', description: 'Add a new customer', params: { name: f.text('customer name', true), phone: f.phone('mobile number, digits only', true) } },
  'customer.update': { kind: 'change', description: "Change a customer's name or phone", params: { customerName: f.text('current customer name', true), newName: f.text('new name'), phone: f.phone('new mobile number') } },
  'supplier.create': { kind: 'change', description: 'Add a new supplier', params: { name: f.text('supplier name', true), phone: f.phone() } },
  'product.create': { kind: 'change', description: 'Add a new product', params: { name: f.text('product name', true), unit: f.enumOf(UNITS, 'unit'), price: f.money('selling price per unit'), stockQty: f.qty('opening stock') } },
  'product.update': { kind: 'change', description: "Change a product's price, name or unit", params: { productName: f.text('current product name', true), price: f.money('new selling price per unit'), newName: f.text('new name'), unit: f.enumOf(UNITS, 'unit') } },
  'stock.add': { kind: 'change', description: 'Stock came in', params: { productName: f.text('product name', true), qty: f.qty('quantity added', true), unitPrice: f.money('selling price per unit, if said') } },
  'stock.reduce': { kind: 'change', description: 'Stock went out (damaged, used, lost)', params: { productName: f.text('product name', true), qty: f.qty('quantity removed', true), reason: f.text('reason') } },
  'stock.adjust': { kind: 'change', description: 'Set stock to the counted quantity', params: { productName: f.text('product name', true), qty: f.qty('counted quantity now in stock', true) } },
  'invoice.create': { kind: 'change', description: 'Sale to a customer (creates a bill)', params: { customerName: f.text('customer name', true), items: f.items(saleItem, 'items sold') } },
  'invoice.discount': { kind: 'change', description: 'Discount on a bill', params: { customerName: f.text('customer name', true), amount: f.money('discount in rupees', true), invoiceNumber: f.text('bill number like INV-000012, if said') } },
  'payment.record': { kind: 'change', description: 'Customer paid money', params: { customerName: f.text('customer name', true), amount: f.money('amount paid in rupees', true), method: f.enumOf(PAYMENT_METHODS, 'how they paid') } },
  'payment.send': { kind: 'change', description: 'Send money to a person/customer and generate a payment receipt (raseed)', params: { customerName: f.text('recipient name', true), amount: f.money('amount sent in rupees', true), phone: f.phone('recipient mobile number, if said'), method: f.enumOf(PAYMENT_METHODS, 'how it was sent'), note: f.text('short note or reason') } },
  'reminder.send': { kind: 'change', description: 'Send a payment reminder to a customer', params: { customerName: f.text('customer name', true) } },
  'purchase.record': { kind: 'change', description: 'Bought stock from a supplier', params: { supplierName: f.text('supplier name', true), items: f.items({ productName: f.text('product name', true), qty: f.qty('quantity', true), unitCost: f.money('cost per unit in rupees', true) }, 'items bought') } },
  'expense.record': { kind: 'change', description: 'Shop expense (rent, bills, salary, ...)', params: { category: f.enumOf(EXPENSE_CATEGORIES, 'expense type', true), amount: f.money('amount in rupees', true), note: f.text('short note') } },
  // ---- questions (read-only: answered from MongoDB straight away, no confirmation)
  'customer.search': { kind: 'query', description: 'Find customers', params: { query: f.text('name to look for') } },
  'supplier.search': { kind: 'query', description: 'Find suppliers', params: { query: f.text('name to look for') } },
  'product.search': { kind: 'query', description: 'Find products / check stock of a product', params: { query: f.text('product name') } },
  'invoice.search': { kind: 'query', description: 'List bills', params: { customerName: f.text('customer name'), status: f.enumOf(['unpaid', 'partly_paid', 'paid'], 'bill status') } },
  'invoice.get': { kind: 'query', description: 'Show one bill (by number, or a customer\'s last bill)', params: { invoiceNumber: f.text('bill number like INV-000012'), customerName: f.text('customer name, for their last bill') } },
  'report.daily_sales': { kind: 'query', description: 'Sales of a day', params: { date: f.date() } },
  'report.pending_dues': { kind: 'query', description: 'Who owes money / total dues', params: {} },
  'report.best_customer': { kind: 'query', description: 'Best customers by spending', params: { period: f.enumOf(PERIODS, 'period') } },
  'report.inventory': { kind: 'query', description: 'Stock report / low stock', params: {} },
  'report.daily_summary': { kind: 'query', description: 'Summary of the business day', params: { date: f.date() } },
  // ---- non-executable outcomes
  'unsupported': { kind: 'none', description: 'A business request this app cannot do', params: { request: f.text('what was asked, in English') } },
  'unrelated': { kind: 'none', description: 'Not about the business (chat, weather, jokes, ...)', params: {} },
} satisfies Record<string, ActionDef>;

export type ActionType = keyof typeof CATALOGUE;
export const ACTION_TYPES = Object.keys(CATALOGUE) as ActionType[];
export const MAX_ACTIONS = 5;
export const isChange = (t: ActionType) => CATALOGUE[t].kind === 'change';

// ---------------------------------------------------------------- 1. JSON Schema for the AI service
function fieldSchema(fd: Field): object {
  const nullable = (s: object) => ({ anyOf: [s, { type: 'null' }], description: fd.description });
  switch (fd.kind) {
    case 'text': case 'phone': case 'date': return nullable({ type: 'string' });
    case 'money': return nullable({ type: 'integer' });
    case 'qty': return nullable({ type: 'number' });
    case 'enum': return nullable({ type: 'string', enum: [...fd.values] });
    case 'items': return { type: 'array', minItems: 1, maxItems: 20, description: fd.description, items: objectSchema(fd.item) };
  }
}
const objectSchema = (params: Record<string, Field>) => ({
  type: 'object', additionalProperties: false, required: Object.keys(params),
  properties: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, fieldSchema(v)])),
});

export function intentJsonSchema() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Awaaz intent',
    type: 'object', additionalProperties: false, required: ['actions'],
    properties: {
      actions: {
        type: 'array', minItems: 1, maxItems: MAX_ACTIONS,
        items: { anyOf: ACTION_TYPES.map((t) => ({
          type: 'object', additionalProperties: false, required: ['type', 'params'], description: CATALOGUE[t].description,
          properties: { type: { const: t }, params: objectSchema(CATALOGUE[t].params) },
        })) },
      },
    },
  };
}

// ---------------------------------------------------------------- 2 + 3. Validation of AI output
const fieldValidators: Record<Exclude<Field['kind'], 'enum' | 'items'>, z.ZodTypeAny> = {
  text: S.name,
  phone: S.phone,
  money: S.money,
  qty: S.qty,
  date: z.union([z.enum(['today', 'yesterday']), S.isoDate]),
};
const jsonTypeOk = (fd: Field, v: unknown) =>
  fd.kind === 'items' ? Array.isArray(v)
    : fd.kind === 'money' || fd.kind === 'qty' ? typeof v === 'number' && Number.isFinite(v)
      : typeof v === 'string';

export interface ValidatedAction {
  type: ActionType;
  kind: ActionKind;
  params: Record<string, any>;
  missing: string[];   // required but not said => ask the owner
  invalid: string[];   // said, but not a valid value (e.g. negative amount) => ask again
}
export type IntentResult = { ok: true; actions: ValidatedAction[] } | { ok: false; reason: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function checkParams(defs: Record<string, Field>, raw: Record<string, unknown>, prefix: string, out: ValidatedAction): Record<string, any> | string {
  const unknownKeys = Object.keys(raw).filter((k) => !Object.hasOwn(defs, k));   // not `k in defs`: that is true for "__proto__"
  if (unknownKeys.length) return `unknown field ${prefix}${unknownKeys[0]}`;
  const params: Record<string, any> = {};
  for (const [key, fd] of Object.entries(defs)) {
    const v = raw[key];
    const path = `${prefix}${key}`;
    if (v === undefined || v === null || v === '') { if (fd.required) out.missing.push(path); continue; }
    if (!jsonTypeOk(fd, v)) return `wrong type for ${path}`;
    if (fd.kind === 'items') {
      const arr = v as unknown[];
      if (arr.length === 0) { out.missing.push(path); continue; }
      if (arr.length > 20) return `too many ${path}`;
      const items = [];
      for (const [i, it] of arr.entries()) {
        if (!isPlainObject(it)) return `wrong type for ${path}[${i}]`;
        const r = checkParams(fd.item, it, `${path}[${i}].`, out);
        if (typeof r === 'string') return r;
        items.push(r);
      }
      params[key] = items;
      continue;
    }
    const validator = fd.kind === 'enum' ? z.enum(fd.values as [string, ...string[]]) : fieldValidators[fd.kind];
    const r = validator.safeParse(typeof v === 'string' ? v.trim() : v);
    if (r.success) params[key] = r.data; else out.invalid.push(path);
  }
  return params;
}

/** Strictly validates the AI's JSON. Never throws; anything unexpected => { ok: false }. */
export function validateIntent(raw: unknown): IntentResult {
  if (!isPlainObject(raw)) return { ok: false, reason: 'not an object' };
  const extra = Object.keys(raw).filter((k) => k !== 'actions');
  if (extra.length) return { ok: false, reason: `unknown top-level field ${extra[0]}` };
  const list = raw.actions;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, reason: 'no actions' };
  if (list.length > MAX_ACTIONS) return { ok: false, reason: `more than ${MAX_ACTIONS} actions` };
  const actions: ValidatedAction[] = [];
  for (const a of list) {
    if (!isPlainObject(a)) return { ok: false, reason: 'action is not an object' };
    const keys = Object.keys(a);
    if (keys.some((k) => k !== 'type' && k !== 'params')) return { ok: false, reason: 'unknown field in action' };
    if (typeof a.type !== 'string' || !Object.hasOwn(CATALOGUE, a.type)) return { ok: false, reason: `unknown action type ${String(a.type).slice(0, 40)}` };
    const type = a.type as ActionType;
    const rawParams = a.params ?? {};
    if (!isPlainObject(rawParams)) return { ok: false, reason: 'params is not an object' };
    const out: ValidatedAction = { type, kind: CATALOGUE[type].kind, params: {}, missing: [], invalid: [] };
    const params = checkParams(CATALOGUE[type].params as Record<string, Field>, rawParams, '', out);
    if (typeof params === 'string') return { ok: false, reason: params };
    out.params = params;
    actions.push(out);
  }
  return { ok: true, actions };
}
