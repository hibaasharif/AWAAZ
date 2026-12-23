// Client for the Python AI service. Swappable so tests (and the API without the AI service) can use a fake.
import fs from 'node:fs/promises';
import { config } from '../../config';
import { AppError } from '../../platform/errors';

export interface InterpretRequest {
  language: string;
  audioPath?: string;
  mimeType?: string;
  text?: string;
  english?: string;
  context?: { actions: unknown[]; missing: string[]; question: string };
}
export interface InterpretResponse {
  language: string;
  input: 'audio' | 'text' | 'english';
  transcript: string | null;
  transcriptDisplay: string | null;
  english: string | null;
  sttConfidence: number | null;
  audioSeconds: number | null;
  intent: unknown;
  models: Record<string, string>;
  timingsMs: Record<string, number>;
  engine: string;
}
export interface TranscribeResponse { transcript: string; transcriptDisplay: string; sttConfidence: number; audioSeconds: number }
export interface AiClient {
  interpret(req: InterpretRequest): Promise<InterpretResponse>;
  transcribe?(req: { language: string; audioPath: string; mimeType?: string }): Promise<TranscribeResponse>;
}

async function post(pathname: string, form: FormData) {
  let res: Response;
  try {
    res = await fetch(`${config.AI_SERVICE_URL}${pathname}`, {
      method: 'POST', body: form, headers: { 'x-internal-token': config.AI_SERVICE_TOKEN },
      signal: AbortSignal.timeout(config.AI_TIMEOUT_MS),
    });
  } catch (err) {
    throw new AppError(503, 'AI_UNAVAILABLE', 'The voice service is not reachable', { reason: (err as Error).name });
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = body?.error ?? body?.detail ?? {};
    throw new AppError(res.status >= 500 ? 502 : 422, e.code ?? 'AI_ERROR', e.message ?? 'The voice service could not process the command');
  }
  return body;
}

export const httpAiClient: AiClient = {
  async interpret(req) {
    const form = new FormData();
    form.set('language', req.language);
    if (req.english !== undefined) form.set('english', req.english);
    else if (req.text !== undefined) form.set('text', req.text);
    if (req.audioPath) {
      const data = await fs.readFile(req.audioPath);
      form.set('audio', new Blob([data], { type: req.mimeType ?? 'application/octet-stream' }), 'command');
    }
    if (req.context) form.set('context', JSON.stringify(req.context));
    return (await post('/v1/interpret', form)) as InterpretResponse;
  },
  async transcribe(req) {
    const form = new FormData();
    form.set('language', req.language);
    const data = await fs.readFile(req.audioPath);
    form.set('audio', new Blob([data], { type: req.mimeType ?? 'application/octet-stream' }), 'name');
    return (await post('/v1/transcribe', form)) as TranscribeResponse;
  },
};

let client: AiClient = httpAiClient;
export const setAiClient = (c: AiClient) => { client = c; };
export const aiClient = () => client;
