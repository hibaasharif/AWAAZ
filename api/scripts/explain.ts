// Produces MongoDB EXPLAIN evidence for the main queries: each query is explained twice,
// once forced to a collection scan ({$natural:1} hint = "without index") and once with the
// planner's choice (the index). Uses its own database `awaaz_explain` with generated data.
// Run: npx tsx scripts/explain.ts   (writes docs/report/performance_evidence/explain.json + .md)
import fs from 'node:fs';
import path from 'node:path';
import mongoose, { Types } from 'mongoose';
process.env.MONGO_URL = 'mongodb://localhost:27017/awaaz_explain?directConnection=true';
import '../src/app';
import { connectDb, syncAllIndexes } from '../src/platform/db';
import { runWithTenant } from '../src/platform/context';
import { Invoice } from '../src/modules/invoices/invoice.model';
import { Customer } from '../src/modules/customers/customer.model';

const TENANTS = 20, CUSTOMERS = 50, INVOICES = 1000; // per tenant => 20,000 invoices in total

async function seed() {
  await mongoose.connection.dropDatabase();
  await syncAllIndexes();
  const tenants = Array.from({ length: TENANTS }, () => new Types.ObjectId().toString());
  for (const [t, tid] of tenants.entries()) {
    await runWithTenant(tid, 'seed', async () => {
      const customers = await Customer.insertMany(Array.from({ length: CUSTOMERS }, (_, i) => ({
        name: `Customer ${i}`, nameNormalized: `customer ${i}`, phone: `+92300${String(t).padStart(2, '0')}${String(i).padStart(5, '0')}`,
      })));
      const docs = Array.from({ length: INVOICES }, (_, i) => {
        const c = customers[i % CUSTOMERS];
        const total = 500 + ((i * 37) % 5000);
        const paid = i % 3 === 0 ? total : i % 3 === 1 ? Math.floor(total / 2) : 0;
        return {
          invoiceNumber: `INV-${String(i + 1).padStart(6, '0')}`, customerId: c._id, customerName: c.name, customerPhone: c.phone,
          items: [{ name: 'Item', qty: 1, unitPrice: total, lineTotal: total }], subtotal: total, total, paid, balance: total - paid,
          status: paid === total ? 'paid' : paid ? 'partly_paid' : 'unpaid', date: new Date(Date.now() - i * 3600_000),
        };
      });
      await Invoice.insertMany(docs);
    });
  }
  return tenants;
}

type Row = { query: string; mode: string; stage: string; index: string; keysExamined: number; docsExamined: number; returned: number; ms: number };

function summarize(query: string, mode: string, ex: any): Row {
  const stats = ex.executionStats;
  const stages: string[] = [];
  let index = '';
  const walk = (s: any) => { if (!s) return; stages.push(s.stage); if (s.indexName) index = s.indexName; walk(s.inputStage); (s.inputStages ?? []).forEach(walk); };
  walk(ex.queryPlanner.winningPlan.queryPlan ?? ex.queryPlanner.winningPlan);
  return { query, mode, stage: stages.join(' > '), index: index || '—', keysExamined: stats.totalKeysExamined, docsExamined: stats.totalDocsExamined, returned: stats.nReturned, ms: stats.executionTimeMillis };
}

async function main() {
  await connectDb();
  const tenants = await seed();
  const tid = new Types.ObjectId(tenants[7]);
  const coll = mongoose.connection.collection('invoices');
  const someone = await mongoose.connection.collection('customers').findOne({ tenantId: tid });
  const queries: { name: string; filter: object; sort?: object; limit?: number }[] = [
    { name: 'Invoice list (latest 50 of one business)', filter: { tenantId: tid }, sort: { date: -1 }, limit: 50 },
    { name: 'Invoice by number', filter: { tenantId: tid, invoiceNumber: 'INV-000500' } },
    { name: 'Pending dues (balance > 0)', filter: { tenantId: tid, balance: { $gt: 0 } } },
    { name: 'A customer\'s unpaid bills (payment allocation)', filter: { tenantId: tid, customerId: someone!.customerId ?? someone!._id, balance: { $gt: 0 } }, sort: { date: 1 } },
    { name: 'Customer portal: my invoices across businesses', filter: { customerPhone: someone!.phone }, sort: { date: -1 }, limit: 50 },
  ];
  const rows: Row[] = [];
  for (const q of queries) {
    for (const mode of ['collection scan (no index)', 'with index']) {
      let cur = coll.find(q.filter);
      if (q.sort) cur = cur.sort(q.sort as any);
      if (q.limit) cur = cur.limit(q.limit);
      if (mode.startsWith('collection')) cur = cur.hint({ $natural: 1 });
      rows.push(summarize(q.name, mode, await cur.explain('executionStats')));
    }
  }
  // Customer name lookup used by the voice resolver
  const cc = mongoose.connection.collection('customers');
  for (const mode of ['collection scan (no index)', 'with index']) {
    let cur = cc.find({ tenantId: tid, nameNormalized: 'customer 7' });
    if (mode.startsWith('collection')) cur = cur.hint({ $natural: 1 });
    rows.push(summarize('Customer by spoken name', mode, await cur.explain('executionStats')));
  }

  const outDir = path.resolve(__dirname, '../../docs/report/performance_evidence');
  fs.mkdirSync(outDir, { recursive: true });
  const meta = { generatedAt: new Date().toISOString(), mongo: (await mongoose.connection.db!.admin().serverInfo()).version, invoices: TENANTS * INVOICES, customers: TENANTS * CUSTOMERS, tenants: TENANTS };
  fs.writeFileSync(path.join(outDir, 'explain.json'), JSON.stringify({ meta, rows }, null, 2));
  const md = [`# EXPLAIN evidence (${meta.generatedAt}, MongoDB ${meta.mongo}, ${meta.invoices} invoices / ${meta.tenants} businesses)`, '',
    '| Query | Mode | Plan | Index | Keys examined | Docs examined | Returned | ms |', '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.query} | ${r.mode} | ${r.stage} | ${r.index} | ${r.keysExamined} | ${r.docsExamined} | ${r.returned} | ${r.ms} |`)].join('\n');
  fs.writeFileSync(path.join(outDir, 'explain.md'), md);
  console.log(md);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
