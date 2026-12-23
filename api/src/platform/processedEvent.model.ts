// Idempotent consumers: one row per (consumer group, event id) that the group has finished with.
// Kafka delivers "at least once", so after a crash or rebalance a message can arrive again; the
// consumer wrapper in bus.ts skips any event its group has already recorded here.
// Not tenant-scoped on purpose: it is infrastructure written by the bus, keyed by globally unique
// event ids. It still stores the tenant id for tracing.
import mongoose, { Schema } from 'mongoose';

const processedEventSchema = new Schema(
  {
    group: { type: String, required: true },
    eventId: { type: String, required: true },
    topic: { type: String, required: true },
    type: { type: String, required: true },
    tenantId: { type: String, required: true },
    outcome: { type: String, enum: ['done', 'dead-lettered'], required: true },
    attempts: { type: Number, required: true },
    processedAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);
processedEventSchema.index({ group: 1, eventId: 1 }, { unique: true });
processedEventSchema.index({ processedAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 }); // keep a week

export const ProcessedEvent = mongoose.model('ProcessedEvent', processedEventSchema, 'processedEvents');
