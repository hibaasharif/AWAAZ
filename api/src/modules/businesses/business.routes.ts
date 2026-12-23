// Onboarding and "who am I". The business is always looked up by the tenant id in the context.
import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../platform/validate';
import { getContext } from '../../platform/context';
import fs from 'node:fs/promises';
import { AppError, Errors } from '../../platform/errors';
import { audioUpload } from '../voice/voice.routes';
import { aiClient } from '../voice/aiClient';
import { requireRole } from '../auth/auth.middleware';
import { Business, LANGUAGES } from './business.model';
import { User } from '../users/user.model';

export const meRouter = Router();
export const businessRouter = Router();

meRouter.get('/', async (_req, res) => {
  const ctx = getContext()!;
  const user = await User.findById(ctx.userId).lean();
  if (!user) throw Errors.unauthorized();
  const business = ctx.tenantId ? await Business.findById(ctx.tenantId).lean() : null;
  res.json({
    user: { id: user._id, role: user.role, displayLanguage: user.displayLanguage },
    business: business && { id: business._id, name: business.name, language: business.language, onboarded: business.onboarded },
  });
});

businessRouter.use(requireRole('owner'));

const currentBusiness = async () => {
  const b = await Business.findById(getContext()!.tenantId);
  if (!b) throw Errors.notFound('Business');
  return b;
};

// Step 1 of onboarding: language, chosen from a list shown in each language's own script.
businessRouter.put('/language', async (req, res) => {
  const { language } = parse(z.object({ language: z.enum(LANGUAGES) }), req.body);
  const b = await currentBusiness();
  b.language = language;
  await b.save();
  res.json({ language: b.language });
});

// Step 2a: the owner SAYS the business name; the AI service transcribes it (speech-to-text only) in the
// chosen language and script. Nothing is saved yet: the owner sees the text and confirms it (step 2b).
// The audio file is deleted straight after transcription.
businessRouter.post('/name/speech', audioUpload, async (req, res) => {
  const file = req.file;
  if (!file) throw Errors.badRequest('Audio is required');
  try {
    const b = await currentBusiness();
    if (!b.language) throw Errors.badRequest('Choose a language first');
    const client = aiClient();
    if (!client.transcribe) throw new AppError(503, 'AI_UNAVAILABLE', 'Speech recognition is not available');
    const t = await client.transcribe({ language: b.language, audioPath: file.path, mimeType: file.mimetype });
    res.json({ transcript: t.transcript, display: t.transcriptDisplay, confidence: t.sttConfidence });
  } finally {
    await fs.rm(file.path, { force: true });
  }
});

// Step 2: business name. The name arrives as the transcript of the owner's speech
// (from the voice pipeline, or the mock/text-injection path); the owner confirms it on screen.
businessRouter.put('/name', async (req, res) => {
  const { name, transcript } = parse(z.object({ name: z.string().trim().min(1).max(120), transcript: z.string().max(300).optional() }), req.body);
  const b = await currentBusiness();
  if (!b.language) throw Errors.badRequest('Choose a language first');
  b.name = name;
  b.nameTranscript = transcript ?? name;
  b.onboarded = true;
  await b.save();
  res.json({ name: b.name, onboarded: b.onboarded });
});
