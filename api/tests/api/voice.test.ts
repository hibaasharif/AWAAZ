// Voice pipeline end to end through the API, with a scripted fake AI service.
// (The real AI service has its own tests; here we test what the API does with ANY AI output.)
import fs from 'node:fs';
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app, onboardedOwner, login } from '../helpers';
import { setAiClient, type InterpretRequest, type InterpretResponse } from '../../src/modules/voice/aiClient';
import { registerVoiceConsumers } from '../../src/modules/voice/pipeline';
import { memoryTransport, setTransport } from '../../src/platform/bus';
import { PendingAction, VoiceCommand } from '../../src/modules/voice/voice.model';
import { Invoice } from '../../src/modules/invoices/invoice.model';
import { Customer } from '../../src/modules/customers/customer.model';
import { AppError } from '../../src/platform/errors';
import { recentEvents } from '../../src/platform/events';
import { runWithTenant } from '../../src/platform/context';

/** Direct database checks run inside the test owner's tenant (the plugin refuses them otherwise). */
const tid = (o: { accessToken: string }) => JSON.parse(Buffer.from(o.accessToken.split('.')[1], 'base64url').toString()).tid as string;
const db = <T>(fn: () => PromiseLike<T>) => runWithTenant(tid(O), 'test-db', async () => await fn());

// ---- fake AI: the "text" we send is a key into this script
type Script = { intent: unknown; english?: string; confidence?: number };
const script = new Map<string, Script>();
const seen: InterpretRequest[] = [];
let aiDown = false;
setAiClient({
  async interpret(req): Promise<InterpretResponse> {
    seen.push(req);
    if (aiDown) throw new AppError(503, 'AI_UNAVAILABLE', 'The voice service is not reachable');
    const key = req.text ?? (req.audioPath ? 'audio' : '');
    if (req.audioPath && !fs.existsSync(req.audioPath)) throw new Error('audio missing during processing');
    const s = req.context ? script.get(`answer:${key}`)! : script.get(key)!;
    return {
      language: req.language, input: req.audioPath ? 'audio' : 'text', transcript: key, transcriptDisplay: key,
      english: s.english ?? key, sttConfidence: s.confidence ?? 1, audioSeconds: req.audioPath ? 2 : null,
      intent: s.intent, models: { intent: 'fake' }, timingsMs: {}, engine: 'fake',
    };
  },
});
registerVoiceConsumers();

const act = (type: string, params: object = {}) => ({ type, params });
const saleTo = (customerName: string, items: object[]) => act('invoice.create', { customerName, items });
const item = (productName: string, qty = 1, unitPrice: number | null = null) => ({ productName, qty, unitPrice });

type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let O: Owner;
const say = async (o: Owner, text: string, s: Script | unknown, extra: object = {}) => {
  script.set(text, (s as Script)?.intent !== undefined ? (s as Script) : { intent: s });
  const r = await request(app).post('/api/v1/voice/commands').set(o.auth).send({ text, ...extra }).expect(202);
  await memoryTransport.drain();
  return (await request(app).get(`/api/v1/voice/commands/${r.body.id}`).set(o.auth).expect(200)).body;
};
const confirm = async (o: Owner, id: string, status = 202) => {
  const r = await request(app).post(`/api/v1/voice/commands/${id}/confirm`).set(o.auth).expect(status);
  await memoryTransport.drain();
  return r;
};
const get = async (o: Owner, id: string) => (await request(app).get(`/api/v1/voice/commands/${id}`).set(o.auth)).body;
const choose = (o: Owner, id: string, optionId: string, extra: object = {}) => request(app).post(`/api/v1/voice/commands/${id}/choose`).set(o.auth).send({ optionId, ...extra });
const post = (o: Owner, url: string, body: object) => request(app).post(`/api/v1/${url}`).set(o.auth).send(body).expect(201);

beforeAll(async () => { O = await onboardedOwner('Voice Store'); });
afterEach(() => { aiDown = false; setTransport(memoryTransport); });

describe('questions are answered from MongoDB without confirmation', () => {
  it('pending dues', async () => {
    const c = await say(O, 'who owes', { actions: [act('report.pending_dues')] });
    expect(c.status).toBe('answered');
    expect(c.answer[0]).toMatchObject({ type: 'report.pending_dues', data: { totalDue: 0 } });
    expect(await db(() => PendingAction.countDocuments({ commandId: c.id }))).toBe(0);
  });
});

describe('a sale + payment in one sentence, for a new customer', () => {
  let id: string;
  it('asks whether to add the unknown customer', async () => {
    const c = await say(O, 'ahmed sale', { actions: [saleTo('Ahmed', [item('sewing machine', 1, 12000)]), act('payment.record', { customerName: 'Ahmed', amount: 2000, method: null })] });
    id = c.id;
    expect(c.status).toBe('needs_choice');
    expect(c.choice).toMatchObject({ entity: 'customer', query: 'Ahmed', options: [], allowNew: true, requiresPhone: true, question: { code: 'NEW_CUSTOMER_PHONE' } });
    expect(c.transcript).toBe('ahmed sale');
  });

  it('refuses "add new" customer without a valid phone number', async () => {
    const bad = await choose(O, id, 'new').expect(400);
    expect(bad.body.error.code).toBe('PHONE_REQUIRED');
  });

  it('after "add new" with phone, shows the confirmation card and still writes nothing', async () => {
    const r = await choose(O, id, 'new', { phone: '03001112233' }).expect(200);
    expect(r.body.status).toBe('awaiting_confirmation');
    expect(r.body.actions).toMatchObject([
      { type: 'invoice.create', customer: { name: 'Ahmed', isNew: true, phone: '+923001112233' }, items: [{ name: 'sewing machine', qty: 1, unitPrice: 12000, lineTotal: 12000, isNew: true }], total: 12000 },
      { type: 'payment.record', customer: { name: 'Ahmed', isNew: true, phone: '+923001112233', due: 12000 }, params: { amount: 2000 } },
    ]);
    expect(new Date(r.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(await db(() => Invoice.countDocuments())).toBe(0);
    expect(await db(() => Customer.countDocuments({ name: 'Ahmed' }))).toBe(0);
  });

  it('executes on confirm: one new customer, an invoice, and the payment, with events', async () => {
    await confirm(O, id);
    const c = await get(O, id);
    expect(c.status).toBe('executed');
    expect(c.results.map((r: { type: string; ok: boolean }) => [r.type, r.ok])).toEqual([['invoice.create', true], ['payment.record', true]]);
    expect(await db(() => Customer.countDocuments({ name: 'Ahmed' }))).toBe(1);
    const inv = await db(() => Invoice.findOne({}).lean());
    expect(inv).toMatchObject({ total: 12000, paid: 2000, balance: 10000, status: 'partly_paid' });
    expect(String(inv!.voiceCommandId)).toBe(id);
    expect(recentEvents.slice(-2).map((e) => e.type)).toEqual(['invoice.created', 'payment.recorded']);
  });

  it('cannot be confirmed twice', async () => {
    const r = await confirm(O, id, 409);
    expect(r.body.error.code).toBe('NOT_AWAITING_CONFIRMATION');
    expect(await db(() => Invoice.countDocuments())).toBe(1);
  });
});

describe('clarification: missing information is asked for, not guessed', () => {
  it('asks for the price, then completes with the answer', async () => {
    const c = await say(O, 'dupatta sale', { actions: [saleTo('Ahmed', [item('dupatta')])] });
    expect(c.status).toBe('needs_clarification');
    expect(c.clarification.question).toMatchObject({ code: 'ASK_PRICE', vars: { product: 'dupatta' } });

    script.set('answer:fifteen hundred', { intent: { actions: [saleTo('Ahmed', [item('dupatta', 1, 1500)])] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'fifteen hundred', replyTo: c.id }).expect(202);
    await memoryTransport.drain();
    const answered = await get(O, r.body.id);
    expect(seen.at(-1)!.context).toMatchObject({ missing: ['items[0].unitPrice'], question: 'What is the price of dupatta?' });
    expect(answered.status).toBe('awaiting_confirmation');
    expect(answered.actions[0].items[0]).toMatchObject({ name: 'dupatta', unitPrice: 1500 });
    expect((await get(O, c.id)).status).toBe('superseded');
    await request(app).post(`/api/v1/voice/commands/${r.body.id}/cancel`).set(O.auth).expect(200);
  });

  it('asks again for an invalid value', async () => {
    const c = await say(O, 'negative', { actions: [act('payment.record', { customerName: 'Ahmed', amount: -50, method: null })] });
    expect(c).toMatchObject({ status: 'needs_clarification', clarification: { invalid: ['amount'], question: { code: 'REPEAT_FIELD' } } });
  });
});

describe('ambiguous names: the owner chooses', () => {
  it('two customers called Bilal -> pick one', async () => {
    const b1 = await post(O, 'customers', { name: 'Bilal', phone: '03451110001' });
    await post(O, 'customers', { name: 'Bilal', phone: '03451110002' });
    const c = await say(O, 'bilal sale', { actions: [saleTo('Bilal', [item('Stitching', 2, 500)])] });
    expect(c.status).toBe('needs_choice');
    expect(c.choice.options).toHaveLength(2);
    expect(c.choice.options[0].detail).toMatch(/…000[12]/);
    await choose(O, c.id, '0123456789abcdef01234567').expect(400);   // not an offered option
    const r = await choose(O, c.id, b1.body._id).expect(200);
    expect(r.body.status).toBe('awaiting_confirmation');
    expect(r.body.actions[0].customer).toMatchObject({ id: b1.body._id, name: 'Bilal' });
  });
});

describe('business rules are checked before the confirmation card', () => {
  it('paying more than is owed', async () => {
    const c = await say(O, 'overpay', { actions: [act('payment.record', { customerName: 'Ahmed', amount: 999999, method: null })] });
    expect(c).toMatchObject({ status: 'rejected', message: { code: 'OVERPAYMENT', vars: { due: 10000 } } });
  });
  it('selling more than is in stock', async () => {
    await post(O, 'products', { name: 'Tea', unit: 'packet', price: 400, stockQty: 3 });
    const c = await say(O, 'too much tea', { actions: [saleTo('Ahmed', [item('tea', 10)])] });
    expect(c).toMatchObject({ status: 'rejected', message: { code: 'INSUFFICIENT_STOCK', vars: { available: 3 } } });
  });
  it('payment for someone who is not a customer', async () => {
    const c = await say(O, 'ghost', { actions: [act('payment.record', { customerName: 'Zubair', amount: 10, method: null })] });
    expect(c.message.code).toBe('NO_SUCH_CUSTOMER');
  });
});

describe('unrelated, unsupported and invalid AI output never execute', () => {
  it.each([
    ['weather', { actions: [act('unrelated')] }, 'UNRELATED'],
    ['tax', { actions: [act('unsupported', { request: 'file income tax' })] }, 'UNSUPPORTED'],
    ['bad type', { actions: [act('invoice.delete_all')] }, 'INVALID_INTENT'],
    ['extra field', { actions: [{ type: 'report.inventory', params: {}, run: 'rm -rf' }] }, 'INVALID_INTENT'],
    ['string amount', { actions: [act('payment.record', { customerName: 'Ahmed', amount: '500', method: null })] }, 'INVALID_INTENT'],
    ['garbage', { _raw: 'Sure! Here is the JSON' }, 'INVALID_INTENT'],
  ])('%s', async (text, intent, code) => {
    const before = await db(() => Invoice.countDocuments());
    const c = await say(O, text, { intent });
    expect(c).toMatchObject({ status: 'rejected', message: { code } });
    expect(await db(() => Invoice.countDocuments())).toBe(before);
    expect(await db(() => PendingAction.countDocuments({ commandId: c.id }))).toBe(0);
  });

  it('a question plus an unrelated remark: answers the question, notes the rest', async () => {
    const c = await say(O, 'mixed', { actions: [act('report.inventory'), act('unrelated')] });
    expect(c.status).toBe('answered');
    expect(c.notes[0].code).toBe('PART_IGNORED');
  });
});

describe('confirmation lifecycle', () => {
  const expense = { actions: [act('expense.record', { category: 'electricity', amount: 3500, note: null })] };

  it('only one of two simultaneous confirms executes', async () => {
    const c = await say(O, 'bill', expense);
    const [a, b] = await Promise.all([1, 2].map(() => request(app).post(`/api/v1/voice/commands/${c.id}/confirm`).set(O.auth)));
    await memoryTransport.drain();
    expect([a.status, b.status].sort()).toEqual([202, 409]);
    expect((await get(O, c.id)).results).toHaveLength(1);
  });

  it('expires: a late confirm is refused and nothing happens', async () => {
    const c = await say(O, 'bill late', expense);
    await db(() => PendingAction.updateOne({ commandId: c.id }, { expiresAt: new Date(Date.now() - 1000) }));
    await db(() => VoiceCommand.updateOne({ _id: c.id }, { expiresAt: new Date(Date.now() - 1000) }));
    const r = await confirm(O, c.id, 410);
    expect(r.body.error.code).toBe('CONFIRMATION_EXPIRED');
    expect((await get(O, c.id)).status).toBe('expired');
  });

  it('cancel; then confirm is refused', async () => {
    const c = await say(O, 'bill cancel', expense);
    await request(app).post(`/api/v1/voice/commands/${c.id}/cancel`).set(O.auth).expect(200);
    await confirm(O, c.id, 409);
    expect((await get(O, c.id)).status).toBe('cancelled');
  });

  it('a new command replaces an unconfirmed one (correction: "no, I meant ...")', async () => {
    const first = await say(O, 'rent 5000', { actions: [act('expense.record', { category: 'rent', amount: 5000, note: null })] });
    const second = await say(O, 'rent 15000', { actions: [act('expense.record', { category: 'rent', amount: 15000, note: null })] });
    expect((await get(O, first.id)).status).toBe('superseded');
    await confirm(O, first.id, 409);
    expect(second.status).toBe('awaiting_confirmation');
  });
});

describe('every catalogue action works by voice', () => {
  // Each row: what the "AI" returned -> expected outcome after confirming (for changes)
  beforeEach(async () => { await memoryTransport.drain(); });
  const changes: [string, object, (c: any) => void][] = [
    ['customer.create', act('customer.create', { name: 'Nadia', phone: '03001239876' }), (c) => expect(c.results[0].ref.name).toBe('Nadia')],
    ['customer.update', act('customer.update', { customerName: 'Nadia', newName: 'Nadia Khan', phone: null }), (c) => expect(c.results[0].ref.name).toBe('Nadia Khan')],
    ['supplier.create', act('supplier.create', { name: 'Lahore Wholesale', phone: null }), (c) => expect(c.results[0].ok).toBe(true)],
    ['product.create', act('product.create', { name: 'Sugar', unit: 'kg', price: 150, stockQty: 40 }), (c) => expect(c.results[0].ok).toBe(true)],
    ['product.update', act('product.update', { productName: 'sugar', price: 160, newName: null, unit: null }), (c) => expect(c.results[0].ref.price).toBe(160)],
    ['stock.add (existing)', act('stock.add', { productName: 'sugar', qty: 10, unitPrice: null }), (c) => expect(c.results[0].ref.stockQty).toBe(50)],
    ['stock.add (new product)', act('stock.add', { productName: 'Rice', qty: 25, unitPrice: 300 }), (c) => expect(c.results[0].ref.stockQty).toBe(25)],
    ['stock.reduce', act('stock.reduce', { productName: 'sugar', qty: 5, reason: 'damaged' }), (c) => expect(c.results[0].ref.stockQty).toBe(45)],
    ['stock.adjust', act('stock.adjust', { productName: 'sugar', qty: 44 }), (c) => expect(c.results[0].ref.stockQty).toBe(44)],
    ['invoice.create (catalogue price)', saleTo('Nadia Khan', [item('sugar', 4)]), (c) => expect(c.results[0].ref.total).toBe(640)],
    ['invoice.discount', act('invoice.discount', { customerName: 'Nadia Khan', amount: 40, invoiceNumber: null }), (c) => expect(c.results[0].ref.total).toBe(600)],
    ['payment.record', act('payment.record', { customerName: 'Nadia Khan', amount: 100, method: 'easypaisa' }), (c) => expect(c.results[0].ok).toBe(true)],
    ['payment.send', act('payment.send', { customerName: 'Nadia Khan', amount: 500, phone: null, method: 'jazzcash', note: null }), (c) => expect(c.results[0].ref.receiptNumber).toMatch(/^RCP-/)],
    ['reminder.send', act('reminder.send', { customerName: 'Nadia Khan' }), (c) => expect(c.results[0].ref.amountDue).toBe(500)],
    ['purchase.record', act('purchase.record', { supplierName: 'Lahore Wholesale', items: [{ productName: 'sugar', qty: 6, unitCost: 120 }] }), (c) => expect(c.results[0].ref.total).toBe(720)],
    ['expense.record', act('expense.record', { category: 'transport', amount: 800, note: 'delivery' }), (c) => expect(c.results[0].ok).toBe(true)],
  ];
  it.each(changes)('%s', async (label, action, check) => {
    const c = await say(O, `change ${label}`, { actions: [action] });
    expect(c.status).toBe('awaiting_confirmation');
    await confirm(O, c.id);
    const done = await get(O, c.id);
    expect(done.status, JSON.stringify(done.results ?? done.message)).toBe('executed');
    check(done);
  });

  const queries: [string, object, (d: any) => void][] = [
    ['customer.search', act('customer.search', { query: 'nadia' }), (d) => expect(d[0].name).toBe('Nadia Khan')],
    ['supplier.search', act('supplier.search', { query: 'lahore' }), (d) => expect(d).toHaveLength(1)],
    ['product.search', act('product.search', { query: 'sugar' }), (d) => expect(d[0].stockQty).toBe(46)],
    ['invoice.search', act('invoice.search', { customerName: 'Nadia Khan', status: null }), (d) => expect(d).toHaveLength(1)],
    ['invoice.get (last bill)', act('invoice.get', { invoiceNumber: null, customerName: 'Nadia Khan' }), (d) => expect(d.balance).toBe(500)],
    ['report.daily_sales', act('report.daily_sales', { date: 'today' }), (d) => expect(d.invoiceCount).toBeGreaterThan(0)],
    ['report.pending_dues', act('report.pending_dues'), (d) => expect(d.totalDue).toBeGreaterThan(0)],
    ['report.best_customer', act('report.best_customer', { period: 'month' }), (d) => expect(d.customers[0].customerName).toBe('Ahmed')],
    ['report.inventory', act('report.inventory'), (d) => expect(d.items.map((i: { name: string }) => i.name)).toContain('Rice')],
    ['report.daily_summary', act('report.daily_summary', { date: null }), (d) => expect(d.expensesTotal).toBeGreaterThan(0)],
  ];
  it.each(queries)('%s', async (label, action, check) => {
    const c = await say(O, `query ${label}`, { actions: [action] });
    expect(c.status).toBe('answered');
    check(c.answer[0].data);
  });
});

describe('audio upload', () => {
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(2000)]);
  it('accepts audio, and deletes the file once interpreted', async () => {
    script.set('audio', { intent: { actions: [act('report.inventory')] }, confidence: 0.9 });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', wav, { filename: 'c.wav', contentType: 'audio/wav' }).expect(202);
    const stored = await db(() => VoiceCommand.findById(r.body.id).lean());
    expect(fs.existsSync(stored!.audioPath!)).toBe(true);
    await memoryTransport.drain();
    const after = await db(() => VoiceCommand.findById(r.body.id).lean());
    expect(after).toMatchObject({ status: 'answered', input: 'audio' });
    expect(after!.audioPath).toBeUndefined();
    expect(after!.audioDeletedAt).toBeInstanceOf(Date);
    expect(fs.existsSync(stored!.audioPath!)).toBe(false);
  });
  it('a recording streamed in delayed chunks (as browsers send it) keeps the business context', async () => {
    // Regression: the tenant lookup ran inside busboy stream events, lost the request context and
    // crashed the process. Send the multipart body over a real socket in slow pieces.
    script.set('audio', { intent: { actions: [act('report.inventory')] }, confidence: 0.9 });
    const server = app.listen(0);
    const port = (server.address() as import('node:net').AddressInfo).port;
    const boundary = '----awaazTest';
    const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="rec.webm"\r\nContent-Type: audio/webm\r\n\r\n`);
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat([head, Buffer.alloc(200_000, 1), tail]);
    const http = await import('node:http');
    const res = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const rq = http.request({ port, method: 'POST', path: '/api/v1/voice/commands',
        headers: { ...O.auth, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length } }, (r) => {
        let data = ''; r.on('data', (c) => (data += c)); r.on('end', () => resolve({ status: r.statusCode!, body: data }));
      });
      rq.on('error', reject);
      rq.flushHeaders();   // headers first; the body arrives in later socket reads, outside the request's original tick
      let off = 0;
      const pump = () => { if (off >= body.length) return rq.end(); rq.write(body.subarray(off, off + 16_384)); off += 16_384; setTimeout(pump, 5); };
      setTimeout(pump, 100);
    });
    server.close();
    expect(res.status).toBe(202);
    const stored = await db(() => VoiceCommand.findById(JSON.parse(res.body).id).lean());
    expect(stored!.audioPath).toContain(String(stored!.tenantId));
    await memoryTransport.drain();
  });
  it('low-confidence transcription asks the owner to repeat', async () => {
    script.set('audio', { intent: { actions: [act('report.inventory')] }, confidence: 0.2 });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', wav, { filename: 'c.wav', contentType: 'audio/wav' }).expect(202);
    await memoryTransport.drain();
    expect(await get(O, r.body.id)).toMatchObject({ status: 'needs_repeat', message: { code: 'LOW_CONFIDENCE' }, transcript: 'audio' });
  });
  it('rejects non-audio and oversized uploads', async () => {
    const t = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', Buffer.from('<script>'), { filename: 'x.html', contentType: 'text/html' }).expect(415);
    expect(t.body.error.code).toBe('AUDIO_TYPE_NOT_ALLOWED');
    const big = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', Buffer.alloc(2 * 1024 * 1024 + 1), { filename: 'b.webm', contentType: 'audio/webm' }).expect(413);
    expect(big.body.error.code).toBe('AUDIO_TOO_LARGE');
  });
  it('rejects unknown body fields and empty commands', async () => {
    await request(app).post('/api/v1/voice/commands').set(O.auth).send({}).expect(400);
    await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'x', tenantId: 'other' }).expect(400);
  });
});

describe('failures are clear and safe', () => {
  it('AI service down -> command failed with a reason', async () => {
    aiDown = true;
    const c = await say(O, 'down', { actions: [act('report.inventory')] });
    expect(c).toMatchObject({ status: 'failed', message: { code: 'AI_UNAVAILABLE' } });
  });
  it('message broker down -> 503 for voice, other APIs keep working', async () => {
    setTransport({ publish: async () => { throw new Error('broker down'); }, subscribe: () => undefined });
    script.set('broker', { intent: { actions: [act('report.inventory')] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'broker' }).expect(503);
    expect(r.body.error.code).toBe('VOICE_UNAVAILABLE');
    await request(app).get('/api/v1/reports/pending-dues').set(O.auth).expect(200);
  });
});

describe('tenant isolation and roles', () => {
  it('another business cannot read, confirm, cancel or choose on my command', async () => {
    const B = await onboardedOwner('Other');
    const c = await say(O, 'iso', { actions: [act('expense.record', { category: 'rent', amount: 100, note: null })] });
    await request(app).get(`/api/v1/voice/commands/${c.id}`).set(B.auth).expect(404);
    await request(app).post(`/api/v1/voice/commands/${c.id}/confirm`).set(B.auth).expect(404);
    await request(app).post(`/api/v1/voice/commands/${c.id}/cancel`).set(B.auth).expect(404);
    await request(app).post(`/api/v1/voice/commands/${c.id}/choose`).set(B.auth).send({ optionId: 'new' }).expect(404);
    const list = await request(app).get('/api/v1/voice/commands').set(B.auth).expect(200);
    expect(list.body.items).toHaveLength(0);
    expect((await get(O, c.id)).status).toBe('awaiting_confirmation');
  });
  it('a customer cannot use owner voice commands', async () => {
    const cust = await login('customer');
    await request(app).post('/api/v1/voice/commands').set({ Authorization: `Bearer ${cust.accessToken}` }).send({ text: 'x' }).expect(403);
  });
  it("a name matching another business's customer is not found", async () => {
    const B = await onboardedOwner('Other 2');
    const c = await say(B, 'b pays ahmed', { actions: [act('payment.record', { customerName: 'Ahmed', amount: 10, method: null })] });
    expect(c.message.code).toBe('NO_SUCH_CUSTOMER');
  });
});
