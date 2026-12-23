// Voice command API (owner only).
//   POST /voice/commands                 audio upload (multipart "audio") or text injection {text|english}; 202
//   GET  /voice/commands                 command history
//   GET  /voice/commands/:id             one command (with the raw AI output, for transparency)
//   POST /voice/commands/:id/confirm     the ONLY way a business change is executed
//   POST /voice/commands/:id/cancel
//   POST /voice/commands/:id/choose      pick a customer/product/supplier for an ambiguous name
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { isValidObjectId, Types } from 'mongoose';
import { z } from 'zod';
import { config } from '../../config';
import { getContext, runWithContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { parse } from '../../platform/validate';
import { TOPICS, publish } from '../../platform/bus';
import { logger } from '../../platform/logger';
import { Business, LANGUAGES } from '../businesses/business.model';
import { Customer } from '../customers/customer.model';
import { normalizePhone } from '../auth/phone';
import { OPEN_STATUSES, PendingAction, VoiceCommand } from './voice.model';
import { decide, deleteAudio, toView } from './pipeline';

const AUDIO_TYPES = new Set(['audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/x-m4a', 'video/webm']);

const upload = multer({
  storage: multer.diskStorage({
    // The tenant is captured in audioUpload before the stream starts: busboy runs these callbacks
    // in stream events, where the AsyncLocalStorage request context can be lost. Never throw here,
    // a throw inside a stream callback crashes the whole process.
    destination: (req, _file, cb) => {
      const tenantId = (req as UploadRequest).uploadTenantId;
      if (!tenantId) return cb(new AppError(401, 'TENANT_REQUIRED', 'No business context for upload'), '');
      const dir = path.join(config.AUDIO_DIR, tenantId);
      fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
    },
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.audio`),   // never the client's file name
  }),
  limits: { fileSize: config.AUDIO_MAX_BYTES, files: 1, fields: 5, fieldSize: 1000 },
  fileFilter: (_req, file, cb) => {
    const type = file.mimetype.split(';')[0].trim().toLowerCase();
    if (AUDIO_TYPES.has(type)) cb(null, true);
    else cb(new AppError(415, 'AUDIO_TYPE_NOT_ALLOWED', 'Upload an audio recording'));
  },
});
type UploadRequest = Request & { uploadTenantId?: string };
export function audioUpload(req: Request, res: Response, next: NextFunction) {
  const ctx = getContext();
  if (!ctx?.tenantId) return next(new AppError(401, 'TENANT_REQUIRED', 'No business context for upload'));
  (req as UploadRequest).uploadTenantId = ctx.tenantId;
  // Re-enter the request context for everything after the upload (route handler, tenant-scoped queries).
  upload.single('audio')(req, res, (err: unknown) => runWithContext(ctx, () => {
    if (err instanceof multer.MulterError) {
      return next(err.code === 'LIMIT_FILE_SIZE'
        ? new AppError(413, 'AUDIO_TOO_LARGE', `Recording is larger than ${Math.round(config.AUDIO_MAX_BYTES / 1024 / 1024)} MB`)
        : new AppError(400, 'BAD_UPLOAD', 'Invalid upload'));
    }
    next(err);
  }));
}

const createSchema = z.object({
  text: z.string().trim().min(1).max(500).optional(),
  english: z.string().trim().min(1).max(500).optional(),
  replyTo: z.string().refine(isValidObjectId, 'Invalid id').optional(),
  language: z.enum(LANGUAGES).optional(),
}).strict();

export const voiceRouter = Router();

voiceRouter.get('/status', async (_req, res) => {
  try {
    const r = await fetch(`${config.AI_SERVICE_URL}/health`, { signal: AbortSignal.timeout(2500) });
    if (!r.ok) return res.json({ ready: false, engine: 'unavailable', sttAvailable: false });
    const data = (await r.json()) as { ready?: boolean; engine?: string; sttAvailable?: boolean; groqLanguages?: string[] };
    res.json({
      ready: Boolean(data.ready),
      engine: data.engine ?? 'unknown',
      sttAvailable: data.sttAvailable ?? data.engine !== 'mock',
      groqLanguages: data.groqLanguages ?? [],
    });
  } catch {
    res.json({ ready: false, engine: 'unavailable', sttAvailable: false });
  }
});

voiceRouter.post('/commands', audioUpload, async (req, res) => {
  const file = req.file;
  try {
    const body = parse(createSchema, req.body ?? {});
    const ctx = getContext()!;
    if (!file && !body.text && !body.english) throw Errors.badRequest('Send an audio recording');
    if (!file && !config.voiceTextInput) throw new AppError(403, 'TEXT_INPUT_DISABLED', 'Text input is disabled; send audio');
    const business = await Business.findById(ctx.tenantId).lean();
    const language = body.language ?? business?.language;
    if (!language) throw new AppError(409, 'LANGUAGE_NOT_SET', 'Choose a language first');

    if (body.replyTo) {
      const parent = await VoiceCommand.findById(body.replyTo).lean();
      if (!parent) throw Errors.notFound('Command');
      if (parent.status !== 'needs_clarification') throw new AppError(409, 'NOT_WAITING_FOR_ANSWER', 'That command is not waiting for an answer');
    }
    // A new command replaces any unfinished one (this is how "no, I meant ..." corrections work).
    const open = await VoiceCommand.find({ userId: ctx.userId, status: { $in: OPEN_STATUSES.filter((s) => s !== 'received' && s !== 'processing') }, ...(body.replyTo && { _id: { $ne: new Types.ObjectId(body.replyTo) } }) }, { _id: 1 }).lean();
    if (open.length) {
      const ids = open.map((o) => o._id);
      await VoiceCommand.updateMany({ _id: { $in: ids } }, { status: 'superseded' });
      await PendingAction.updateMany({ commandId: { $in: ids }, status: 'pending' }, { status: 'cancelled' });
    }

    const cmd = await VoiceCommand.create({
      userId: ctx.userId, language, status: 'received', replyTo: body.replyTo,
      input: file ? 'audio' : body.english ? 'english' : 'text',
      textInput: file ? undefined : body.english ?? body.text,
      audioPath: file?.path, mimeType: file?.mimetype,
    });
    try {
      await publish(TOPICS.voiceReceived, 'voice.command.received', { commandId: String(cmd._id), language, input: cmd.input });
    } catch (err) {
      // Kafka unavailable: voice fails with a clear message; the rest of the API keeps working.
      logger.warn({ err: (err as Error).message }, 'voice.command.received not published');
      await deleteAudio(cmd);
      cmd.status = 'failed';
      cmd.message = { code: 'VOICE_UNAVAILABLE', text: 'Voice commands are not available right now. Please try again shortly.' };
      await cmd.save();
      throw new AppError(503, 'VOICE_UNAVAILABLE', 'Voice commands are not available right now');
    }
    res.status(202).json(toView(cmd));
  } catch (err) {
    if (file) fs.rm(file.path, { force: true }, () => undefined);
    throw err;
  }
});

voiceRouter.get('/commands', async (req, res) => {
  const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }), req.query);
  const items = await VoiceCommand.find({}).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ items: items.map((c) => toView(c)) });
});

async function load(id: string) {
  const cmd = isValidObjectId(id) ? await VoiceCommand.findById(id) : null;
  if (!cmd) throw Errors.notFound('Command');
  return cmd as any;
}

voiceRouter.get('/commands/:id', async (req, res) => { res.json(toView(await load(req.params.id), true)); });

voiceRouter.post('/commands/:id/confirm', async (req, res) => {
  const cmd = await load(req.params.id);
  // One atomic step: only a pending, unexpired action can be confirmed, and only once.
  const pending = await PendingAction.findOneAndUpdate(
    { commandId: cmd._id, status: 'pending', expiresAt: { $gt: new Date() } },
    { $set: { status: 'confirmed' } },
    { new: true },
  );
  if (!pending) {
    const existing = await PendingAction.findOne({ commandId: cmd._id }).lean();
    if (existing?.status === 'pending' || existing?.status === 'expired' || toView(cmd).status === 'expired') {
      await PendingAction.updateOne({ commandId: cmd._id, status: 'pending' }, { status: 'expired' });
      if (cmd.status === 'awaiting_confirmation') { cmd.status = 'expired'; await cmd.save(); }
      throw new AppError(410, 'CONFIRMATION_EXPIRED', 'This command has expired. Please say it again.');
    }
    throw new AppError(409, 'NOT_AWAITING_CONFIRMATION', 'This command is not waiting for confirmation');
  }
  cmd.status = 'executing';
  cmd.confirmedAt = new Date();
  await cmd.save();
  try {
    await publish(TOPICS.confirmed, 'command.confirmed', { commandId: String(cmd._id) });
  } catch {
    // Broker down: undo the confirmation so the owner can try again; nothing was executed.
    await PendingAction.updateOne({ _id: pending._id }, { status: 'pending' });
    cmd.status = 'awaiting_confirmation';
    await cmd.save();
    throw new AppError(503, 'VOICE_UNAVAILABLE', 'Could not confirm right now. Please try again.');
  }
  res.status(202).json(toView(cmd));
});

voiceRouter.post('/commands/:id/cancel', async (req, res) => {
  const cmd = await load(req.params.id);
  if (!OPEN_STATUSES.includes(cmd.status)) throw new AppError(409, 'NOT_CANCELLABLE', 'This command can no longer be cancelled');
  await PendingAction.updateOne({ commandId: cmd._id, status: 'pending' }, { status: 'cancelled' });
  cmd.status = 'cancelled';
  await cmd.save();
  res.json(toView(cmd));
});

voiceRouter.post('/commands/:id/choose', async (req, res) => {
  const { optionId, phone, name } = parse(z.object({
    optionId: z.string().min(1).max(40),
    phone: z.string().max(24).optional(),
    name: z.string().trim().min(1).max(80).optional(),
  }).strict(), req.body);
  const cmd = await load(req.params.id);
  if (cmd.status !== 'needs_choice' || !cmd.choice) throw new AppError(409, 'NOT_WAITING_FOR_CHOICE', 'This command is not waiting for a choice');
  const { choice } = cmd;
  const valid = optionId === 'new' ? choice.allowNew : choice.options.some((o: { id: string }) => o.id === optionId);
  if (!valid) throw Errors.badRequest('Not one of the offered options');
  const key = `${choice.actionIndex}:${choice.path}`;
  if (optionId === 'new' && choice.entity === 'customer') {
    const normalized = normalizePhone(phone ?? '');
    if (!normalized) throw new AppError(400, 'PHONE_REQUIRED', 'Please enter a valid mobile number to add a new customer');
    if (await Customer.exists({ phone: normalized })) throw Errors.conflict('A customer with this phone already exists');
    cmd.newCustomerData = { ...(cmd.newCustomerData ?? {}), [key]: { name: name?.trim() || choice.query, phone: normalized } };
    cmd.markModified('newCustomerData');
  }
  cmd.overrides = { ...(cmd.overrides ?? {}), [key]: optionId };
  cmd.markModified('overrides');
  await decide(cmd);
  res.json(toView(cmd));
});
