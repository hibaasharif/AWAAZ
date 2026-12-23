// Audit log, written by the `awaaz-audit` consumer group from every topic (voice commands,
// interpretations, confirmations, domain events and dead letters). The owner can read their own
// business's log. Tenant-scoped like every business collection; (tenantId, eventId) is unique, so a
// redelivered event is recorded once.
import { Router } from 'express';
import { Schema, model } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { parse } from '../../platform/validate';
import type { BusMessage } from '../../platform/bus';

const auditSchema = new Schema(
  {
    eventId: { type: String, required: true },
    topic: { type: String, required: true },
    type: { type: String, required: true },
    userId: { type: String },
    requestId: { type: String },
    occurredAt: { type: Date, required: true },
    data: { type: Schema.Types.Mixed },   // the event payload, minus anything bulky
  },
  { timestamps: { createdAt: 'recordedAt', updatedAt: false }, versionKey: false },
);
auditSchema.plugin(tenantPlugin);
auditSchema.index({ tenantId: 1, eventId: 1 }, { unique: true });
auditSchema.index({ tenantId: 1, occurredAt: -1 });
auditSchema.index({ tenantId: 1, type: 1, occurredAt: -1 });
export const AuditLog = model('AuditLog', auditSchema, 'auditLogs');

const MAX_DATA = 4000;
function trimPayload(payload: unknown) {
  const json = JSON.stringify(payload ?? {});
  return json.length <= MAX_DATA ? payload : { truncated: true, preview: json.slice(0, MAX_DATA) };
}

/** Consumer (group awaaz-audit). Runs in the event's tenant context. */
export async function recordAudit(topic: string, msg: BusMessage<any>) {
  await AuditLog.updateOne(
    { eventId: msg.eventId },
    { $setOnInsert: { eventId: msg.eventId, topic, type: msg.type, userId: msg.userId, requestId: msg.requestId, occurredAt: new Date(msg.occurredAt), data: trimPayload(msg.payload) } },
    { upsert: true },
  );
}

export const auditRouter = Router();
auditRouter.get('/', async (req, res) => {
  const q = parse(z.object({ type: z.string().max(60).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
  const rows = await AuditLog.find(q.type ? { type: q.type } : {}).sort({ occurredAt: -1 }).limit(q.limit).lean();
  res.json({ entries: rows.map(({ tenantId: _t, ...r }) => r) });
});
