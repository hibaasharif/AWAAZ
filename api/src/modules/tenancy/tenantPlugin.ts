// Tenant isolation, enforced in ONE place.
//
// Every tenant-owned schema uses this plugin. It:
//   1. adds a required, indexed `tenantId` field;
//   2. adds `{ tenantId: <ctx.tenantId> }` to every query, update, delete, count and aggregate;
//   3. stamps (and checks) `tenantId` on every document that is saved or inserted;
//   4. FAILS CLOSED: if there is no tenant in the request context the operation throws.
//
// The tenant id comes only from the AsyncLocalStorage context, which is filled from the verified
// JWT (HTTP) or the Kafka message key (workers) — never from request bodies, query strings or headers.
//
// The only other access path is the customer portal: a query with option `{ scope: 'customer' }`
// is allowed for a logged-in customer and is forced to `{ customerPhone: <verified phone> }`,
// i.e. a customer can see their own records across businesses and nothing else.
import mongoose, { Schema, type Query } from 'mongoose';
import { getContext } from '../../platform/context';
import { AppError, TenantContextMissingError } from '../../platform/errors';

const QUERY_OPS = [
  'find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace',
  'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany', 'countDocuments', 'distinct',
] as const;

export type ScopeOption = { scope?: 'customer' };

function modelName(x: any): string {
  return x.model?.modelName ?? x.constructor?.modelName ?? 'unknown';
}

/** Returns the filter that must be applied for the current context, or throws. */
function requiredFilter(name: string, scope: string | undefined, schema: Schema): Record<string, unknown> {
  const ctx = getContext();
  if (scope === 'customer') {
    if (ctx?.role !== 'customer' || !ctx.phone) throw new AppError(403, 'FORBIDDEN', 'Customer scope requires a customer login');
    if (!schema.path('customerPhone')) throw new AppError(500, 'SCOPE_NOT_SUPPORTED', `${name} cannot be read in customer scope`);
    return { customerPhone: ctx.phone };
  }
  if (!ctx?.tenantId) throw new TenantContextMissingError(name);
  return { tenantId: new mongoose.Types.ObjectId(ctx.tenantId) };
}

export function tenantPlugin(schema: Schema): void {
  schema.add({ tenantId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true, immutable: true } });

  // 2 + 4: queries
  for (const op of QUERY_OPS) {
    schema.pre(op, function (this: Query<unknown, unknown>) {
      const name = modelName(this);
      const { scope } = this.getOptions() as ScopeOption;
      const filter = requiredFilter(name, scope, schema);
      const existing = this.getFilter();
      // A query that names a different tenant is a bug or an attack: refuse instead of silently overriding.
      if (filter.tenantId && existing.tenantId && String(existing.tenantId) !== String(filter.tenantId)) {
        throw new AppError(403, 'CROSS_TENANT_QUERY', `Cross-tenant query on ${name} refused`);
      }
      this.where(filter);
      // An update must never move a document to another tenant.
      const update = this.getUpdate() as Record<string, any> | null;
      if (update && (update.tenantId || update.$set?.tenantId)) throw new AppError(403, 'CROSS_TENANT_UPDATE', 'tenantId cannot be changed');
    });
  }

  schema.pre('aggregate', function () {
    const name = (this as any)._model?.modelName ?? 'unknown';
    const { scope } = (this.options ?? {}) as ScopeOption;
    const filter = requiredFilter(name, scope, schema);
    this.pipeline().unshift({ $match: filter });
  });

  // 3 + 4: writes of whole documents
  // 'validate' runs before 'save' (and before the required-field check), so the tenant is stamped here.
  schema.pre('validate', function () {
    const ctx = getContext();
    if (!ctx?.tenantId) throw new TenantContextMissingError(modelName(this as any));
    if (!this.get('tenantId')) this.set('tenantId', ctx.tenantId);
    else if (String(this.get('tenantId')) !== ctx.tenantId) throw new AppError(403, 'CROSS_TENANT_WRITE', 'Document belongs to another tenant');
  });

  schema.pre('insertMany', function (next: (err?: Error) => void, docs: Array<Record<string, unknown>>) {
    const ctx = getContext();
    if (!ctx?.tenantId) return next(new TenantContextMissingError((this as any).modelName));
    for (const d of Array.isArray(docs) ? docs : [docs]) {
      if (d.tenantId && String(d.tenantId) !== ctx.tenantId) return next(new AppError(403, 'CROSS_TENANT_WRITE', 'Document belongs to another tenant'));
      d.tenantId = ctx.tenantId;
    }
    next();
  });

  // bulkWrite and estimatedDocumentCount cannot be filtered safely, so they are refused.
  schema.pre('bulkWrite', function (next: (err?: Error) => void) {
    next(new AppError(500, 'UNSAFE_OPERATION', 'bulkWrite is not allowed on tenant-scoped models'));
  });
  schema.pre('estimatedDocumentCount', function () {
    throw new AppError(500, 'UNSAFE_OPERATION', 'estimatedDocumentCount is not allowed on tenant-scoped models');
  });
}
