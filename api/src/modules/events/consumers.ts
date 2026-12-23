// Every consumer group in one place (Kafka topics -> groups -> handlers).
//
//   voice.command.received  -> awaaz-pipeline  (interpret: AI + validation + resolution)   pipeline.ts
//                           -> awaaz-audit
//   command.interpreted     -> awaaz-audit
//   command.confirmed       -> awaaz-executor  (execute the confirmed actions)            pipeline.ts
//                           -> awaaz-audit
//   domain.events           -> awaaz-notifier  (simulated customer notifications)
//                           -> awaaz-audit
//                           -> awaaz-cache     (drop the tenant's dashboard keys)
//                           -> awaaz-realtime  (push "business.updated" to the owner's room)
//   awaaz.dlq               -> awaaz-audit     (failed messages become visible in the audit log)
//
// Each group receives every message of its topics; consume() adds idempotency, retry and DLQ.
// Note: awaaz-realtime pushes to sockets connected to THIS process. Running several API instances
// would need the Socket.IO Redis adapter (documented, not needed for the single-instance setup).
import { TOPICS, consume } from '../../platform/bus';
import { emitToTenant } from '../../platform/realtime';
import { registerVoiceConsumers, voiceEvents } from '../voice/pipeline';
import { notifyCustomer } from '../notifications/notification.module';
import { recordAudit } from '../audit/audit.module';
import { invalidateDashboard } from '../reports/dashboardCache';

export const GROUPS = {
  pipeline: 'awaaz-pipeline', executor: 'awaaz-executor', notifier: 'awaaz-notifier',
  audit: 'awaaz-audit', cache: 'awaaz-cache', realtime: 'awaaz-realtime',
} as const;

let registered = false;
export function registerConsumers() {
  if (registered) return;
  registered = true;
  registerVoiceConsumers();
  for (const topic of [TOPICS.voiceReceived, TOPICS.interpreted, TOPICS.confirmed, TOPICS.domain, TOPICS.dlq]) {
    consume(topic, GROUPS.audit, (msg) => recordAudit(topic, msg));
  }
  consume(TOPICS.domain, GROUPS.notifier, notifyCustomer);
  consume(TOPICS.domain, GROUPS.cache, invalidateDashboard);
  consume(TOPICS.domain, GROUPS.realtime, async (msg) => {
    emitToTenant(msg.tenantId, 'business.updated', { type: msg.type, eventId: msg.eventId, at: msg.occurredAt });
  });
  // Live command status: the pipeline emits every status change in-process; forward it to the room.
  voiceEvents.on('update', (u: { tenantId: string; command: unknown }) => emitToTenant(u.tenantId, 'command.status', u.command));
}
