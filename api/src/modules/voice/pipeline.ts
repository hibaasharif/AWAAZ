// The voice pipeline consumers.
//
//   voice.command.received --(group awaaz-pipeline)--> interpret: AI service, strict validation, resolution
//   command.confirmed      --(group awaaz-executor)--> execute the confirmed actions with the business services
//
// Both handlers are idempotent: they only act on a command in the status they expect, so a message
// delivered twice does nothing the second time. Status changes are emitted for live updates.
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { config } from '../../config';
import { logger } from '../../platform/logger';
import { AppError } from '../../platform/errors';
import { TOPICS, consume, publish } from '../../platform/bus';
import { validateIntent, type ValidatedAction } from './catalogue';
import { resolve } from './resolver';
import { answerQueries, executeChanges } from './executor';
import { aiClient } from './aiClient';
import { PendingAction, VoiceCommand } from './voice.model';

/** Live status updates (Phase 6 forwards these to the owner's Socket.IO room). */
export const voiceEvents = new EventEmitter();

export function toView(cmd: any, detail = false) {
  let status = cmd.status;
  if (status === 'awaiting_confirmation' && cmd.expiresAt && cmd.expiresAt.getTime() <= Date.now()) {
    status = 'expired';
    VoiceCommand.updateOne({ _id: cmd._id, status: 'awaiting_confirmation' }, { status: 'expired' }).catch(() => undefined);
    PendingAction.updateOne({ commandId: cmd._id, status: 'pending' }, { status: 'expired' }).catch(() => undefined);
  }
  return {
    id: String(cmd._id), status, language: cmd.language, input: cmd.input, replyTo: cmd.replyTo ? String(cmd.replyTo) : null,
    transcript: cmd.transcript ?? null, transcriptDisplay: cmd.transcriptDisplay ?? null, english: cmd.english ?? null,
    sttConfidence: cmd.sttConfidence ?? null, audioSeconds: cmd.audioSeconds ?? null,
    actions: cmd.actions ?? null, notes: cmd.notes ?? [], clarification: cmd.clarification ?? null, choice: cmd.choice ?? null,
    answer: cmd.answer ?? null, results: cmd.results ?? null, message: cmd.message ?? null,
    expiresAt: cmd.expiresAt ?? null, createdAt: cmd.createdAt, completedAt: cmd.completedAt ?? null,
    timingsMs: cmd.timingsMs ?? null, models: cmd.models ?? null,
    ...(detail && { intent: cmd.intentRaw ?? null }),
  };
}

const emit = (cmd: any) => voiceEvents.emit('update', { tenantId: String(cmd.tenantId), userId: String(cmd.userId), command: toView(cmd) });

async function save(cmd: any, patch: Record<string, unknown>) {
  Object.assign(cmd, patch);
  for (const k of Object.keys(patch)) cmd.markModified(k);
  await cmd.save();
  emit(cmd);
}

export async function deleteAudio(cmd: any) {
  if (!cmd.audioPath) return;
  await fs.rm(cmd.audioPath, { force: true }).catch((err) => logger.warn({ err: err.message }, 'audio delete failed'));
  cmd.audioPath = undefined;
  cmd.audioDeletedAt = new Date();
}

/** Decide what happens next for an interpreted command (also re-run after the owner picks a choice). */
export async function decide(cmd: any) {
  const res = await resolve(cmd.intentActions as ValidatedAction[], cmd.overrides ?? {}, cmd.newCustomerData ?? {});
  if (res.state === 'reject') return save(cmd, { status: 'rejected', message: res.message, clarification: null, choice: null });
  if (res.state === 'clarify') return save(cmd, { status: 'needs_clarification', clarification: res.clarification, choice: null });
  if (res.state === 'choose') return save(cmd, { status: 'needs_choice', choice: res.choice, clarification: null });

  const queries = res.actions.filter((a) => a.kind === 'query');
  const changes = res.actions.filter((a) => a.kind === 'change');
  const answer = queries.length ? await answerQueries(queries) : null;
  if (!changes.length) return save(cmd, { status: 'answered', answer, actions: res.actions, notes: res.notes, clarification: null, choice: null, completedAt: new Date() });

  const expiresAt = new Date(Date.now() + config.PENDING_ACTION_TTL_SEC * 1000);
  await PendingAction.findOneAndUpdate(
    { commandId: cmd._id },
    { $set: { actions: changes, status: 'pending', expiresAt } },
    { upsert: true, new: true },
  );
  return save(cmd, { status: 'awaiting_confirmation', actions: res.actions, answer, notes: res.notes, expiresAt, clarification: null, choice: null });
}

async function onReceived(msg: { payload: { commandId: string } }) {
  const cmd: any = await VoiceCommand.findById(msg.payload.commandId);
  if (!cmd || cmd.status !== 'received') return;   // already handled (duplicate delivery)
  await save(cmd, { status: 'processing' });

  let parent: any = null;
  let context;
  if (cmd.replyTo) {
    parent = await VoiceCommand.findById(cmd.replyTo);
    if (parent?.status === 'needs_clarification') {
      const c = parent.clarification;
      const missing = [...(c.invalid ?? []), ...(c.missing ?? [])];
      context = { actions: (parent.intentActions as ValidatedAction[]).filter((a) => a.kind !== 'none').map((a) => ({ type: a.type, params: a.params })), missing, question: c.question.text };
    }
  }

  let ai;
  try {
    ai = await aiClient().interpret({ language: cmd.language, audioPath: cmd.audioPath, mimeType: cmd.mimeType, text: cmd.input === 'text' ? cmd.textInput : undefined, english: cmd.input === 'english' ? cmd.textInput : undefined, context });
  } catch (err) {
    const e = err instanceof AppError ? err : new AppError(502, 'AI_ERROR', 'The voice service failed');
    await deleteAudio(cmd);
    return save(cmd, { status: 'failed', message: { code: e.code, text: e.message } });
  } finally {
    await deleteAudio(cmd);   // retention: raw audio is deleted as soon as it has been interpreted
  }

  const base = {
    transcript: ai.transcript, transcriptDisplay: ai.transcriptDisplay, english: ai.english, sttConfidence: ai.sttConfidence,
    audioSeconds: ai.audioSeconds, intentRaw: ai.intent ?? null, models: ai.models, timingsMs: ai.timingsMs,
  };
  if (ai.input === 'audio' && (ai.sttConfidence ?? 0) < config.STT_MIN_CONFIDENCE) {
    return save(cmd, { ...base, status: 'needs_repeat', message: { code: 'LOW_CONFIDENCE', text: 'I could not hear that clearly. Please say it again.' } });
  }
  if (!ai.english || !ai.transcript) {
    return save(cmd, { ...base, status: 'needs_repeat', message: { code: 'NOT_UNDERSTOOD', text: 'I did not understand. Please say it again.' } });
  }
  const v = validateIntent(ai.intent);
  if (!v.ok) {
    logger.warn({ reason: v.reason }, 'AI output rejected by schema validation');
    return save(cmd, { ...base, status: 'rejected', message: { code: 'INVALID_INTENT', text: 'I did not understand that command. Please say it differently.', vars: { reason: v.reason } } });
  }
  if (parent && context) await save(parent, { status: 'superseded' });
  Object.assign(cmd, base, { intentActions: v.actions });
  cmd.markModified('intentActions');
  await decide(cmd);
  await publish(TOPICS.interpreted, 'command.interpreted', { commandId: String(cmd._id), status: cmd.status });
}

async function onConfirmed(msg: { payload: { commandId: string } }) {
  const cmd: any = await VoiceCommand.findById(msg.payload.commandId);
  if (!cmd || cmd.status !== 'executing') return;   // idempotent
  const pending = await PendingAction.findOne({ commandId: cmd._id, status: 'confirmed' }).lean();
  if (!pending) return save(cmd, { status: 'failed', message: { code: 'NOTHING_TO_EXECUTE', text: 'Nothing to execute.' } });
  const results = await executeChanges(pending.actions as any, String(cmd._id));
  const ok = results.filter((r) => r.ok).length;
  const status = ok === results.length ? 'executed' : ok ? 'partly_executed' : 'failed';
  await save(cmd, { status, results, completedAt: new Date(), ...(status !== 'executed' && { message: { code: 'SOME_ACTIONS_FAILED', text: `${results.length - ok} of ${results.length} actions could not be completed.` } }) });
}

let registered = false;
export function registerVoiceConsumers() {
  if (registered) return;
  registered = true;
  consume(TOPICS.voiceReceived, 'awaaz-pipeline', onReceived);
  consume(TOPICS.confirmed, 'awaaz-executor', onConfirmed);
}

/** Retention backstop: delete any audio file older than 10 minutes (e.g. after a crash). */
export async function sweepAudio(maxAgeMs = 10 * 60 * 1000) {
  const { readdir, stat, rm } = fs;
  let removed = 0;
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) await walk(p);
      else if (Date.now() - (await stat(p)).mtimeMs > maxAgeMs) { await rm(p, { force: true }); removed++; }
    }
  };
  await walk(config.AUDIO_DIR);
  return removed;
}
