// Answers to the owner's questions, computed from MongoDB with aggregation pipelines.
// Every pipeline is tenant-scoped by the plugin (it prepends { $match: { tenantId } }).
import { Invoice } from '../invoices/invoice.model';
import { Payment } from '../payments/payment.module';
import { Expense } from '../expenses/expense.module';
import { Purchase } from '../purchases/purchase.module';
import { Product } from '../products/product.model';
import { Customer } from '../customers/customer.model';
import { dayRange, pktDate, periodStart } from '../../platform/time';
import { cached, cacheKeysForTenant } from './dashboardCache';

const sumIn = async (model: typeof Invoice | typeof Payment | typeof Expense | typeof Purchase, field: string, dateField: string, start: Date, end: Date) => {
  const [r] = await (model as typeof Invoice).aggregate([
    { $match: { [dateField]: { $gte: start, $lt: end } } },
    { $group: { _id: null, total: { $sum: `$${field}` }, count: { $sum: 1 } } },
  ]);
  return { total: r?.total ?? 0, count: r?.count ?? 0 };
};

export async function dailySales(date = pktDate()) {
  const { start, end } = dayRange(date);
  const [sales, received] = await Promise.all([sumIn(Invoice, 'total', 'date', start, end), sumIn(Payment, 'amount', 'receivedAt', start, end)]);
  return { date, salesTotal: sales.total, invoiceCount: sales.count, paymentsReceived: received.total, paymentCount: received.count };
}

export async function pendingDues(limit = 10) {
  const rows = await Invoice.aggregate([
    { $match: { balance: { $gt: 0 } } },
    { $group: { _id: '$customerId', customerName: { $first: '$customerName' }, due: { $sum: '$balance' }, invoices: { $sum: 1 }, oldest: { $min: '$date' } } },
    { $sort: { due: -1 } },
    { $facet: { top: [{ $limit: limit }], totals: [{ $group: { _id: null, total: { $sum: '$due' }, customers: { $sum: 1 } } }] } },
  ]);
  const { top, totals } = rows[0];
  return {
    totalDue: totals[0]?.total ?? 0,
    customerCount: totals[0]?.customers ?? 0,
    customers: top.map((r: any) => ({ customerId: r._id, customerName: r.customerName, due: r.due, invoices: r.invoices, oldest: r.oldest })),
  };
}

export async function bestCustomers(period: 'today' | 'week' | 'month' | 'all' = 'month', limit = 5) {
  const rows = await Invoice.aggregate([
    { $match: { date: { $gte: periodStart(period) } } },
    { $group: { _id: '$customerId', customerName: { $first: '$customerName' }, spent: { $sum: '$total' }, invoices: { $sum: 1 } } },
    { $sort: { spent: -1, invoices: -1 } },
    { $limit: limit },
  ]);
  return { period, customers: rows.map((r) => ({ customerId: r._id, customerName: r.customerName, spent: r.spent, invoices: r.invoices })) };
}

export async function inventoryReport() {
  const products = await Product.find().sort({ name: 1 }).lean();
  const items = products.map((p) => ({
    productId: p._id, name: p.name, unit: p.unit, stockQty: p.stockQty, price: p.price ?? null,
    stockValue: p.price ? Math.round(p.stockQty * p.price) : null, lowStock: p.stockQty <= (p.lowStockThreshold ?? 5),
  }));
  return {
    productCount: items.length,
    lowStockCount: items.filter((i) => i.lowStock).length,
    totalStockValue: items.reduce((a, i) => a + (i.stockValue ?? 0), 0),
    items,
  };
}

export async function dailySummary(date = pktDate()) {
  const { start, end } = dayRange(date);
  const [sales, expenses, purchases, dues, inv, newCustomers] = await Promise.all([
    dailySales(date), sumIn(Expense, 'amount', 'date', start, end), sumIn(Purchase, 'total', 'date', start, end),
    pendingDues(3), inventoryReport(), Customer.countDocuments({ createdAt: { $gte: start, $lt: end } }),
  ]);
  return {
    ...sales,
    expensesTotal: expenses.total, purchasesTotal: purchases.total,
    pendingDuesTotal: dues.totalDue, topDebtors: dues.customers,
    lowStockCount: inv.lowStockCount, lowStockItems: inv.items.filter((i) => i.lowStock).map((i) => i.name),
    newCustomers,
  };
}

/**
 * Multi-day sales & payments trend for dashboard/reports charts.
 * Two tenant-scoped aggregations total (no N+1 per day).
 */
export async function salesTrend(days = 7) {
  const safeDays = Math.min(30, Math.max(3, Math.floor(days)));
  const todayStr = pktDate();
  const keys: string[] = [];
  const startDate = new Date(`${todayStr}T00:00:00+05:00`);
  startDate.setDate(startDate.getDate() - (safeDays - 1));
  for (let i = 0; i < safeDays; i++) {
    const d = new Date(startDate.getTime() + i * 86_400_000);
    keys.push(pktDate(d));
  }
  const endDate = dayRange(todayStr).end;

  const groupByPktDay = (dateField: string, sumField: string) => [
    { $match: { [dateField]: { $gte: startDate, $lt: endDate } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: `$${dateField}`, timezone: '+05:00' } },
        total: { $sum: `$${sumField}` },
        count: { $sum: 1 },
      },
    },
  ];

  const [invRows, payRows] = await Promise.all([
    Invoice.aggregate(groupByPktDay('date', 'total')),
    Payment.aggregate(groupByPktDay('receivedAt', 'amount')),
  ]);

  const invMap = new Map(invRows.map((r: any) => [r._id, r]));
  const payMap = new Map(payRows.map((r: any) => [r._id, r]));

  return {
    days: safeDays,
    series: keys.map((date) => ({
      date,
      sales: invMap.get(date)?.total ?? 0,
      invoices: invMap.get(date)?.count ?? 0,
      received: payMap.get(date)?.total ?? 0,
      payments: payMap.get(date)?.count ?? 0,
    })),
  };
}

/**
 * Dashboard tiles: today's sales and pending dues, through the Redis cache (dashboardCache.ts).
 * `cache` reports HIT/MISS/BYPASS and the time taken, as evidence for the report and for testing.
 */
export async function dashboardSummary() {
  const keys = cacheKeysForTenant();
  const [today, dues] = await Promise.all([cached(keys.sales, () => dailySales()), cached(keys.dues, () => pendingDues(5))]);
  return {
    today: today.value, dues: dues.value,
    cache: { sales: { status: today.cache, ms: today.ms }, dues: { status: dues.cache, ms: dues.ms } },
  };
}
