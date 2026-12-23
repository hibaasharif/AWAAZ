// All configuration comes from environment variables (validated once at start-up).
// Secrets are never hard-coded; .env is git-ignored and .env.example documents every key.
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  MONGO_URL: z.string().default('mongodb://localhost:27017/awaaz?directConnection=true'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  KAFKA_BROKERS: z.string().default('localhost:29092'),
  AI_SERVICE_URL: z.string().default('http://localhost:8000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  OTP_SECRET: z.string().min(32, 'OTP_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().default('awaaz-api'),
  JWT_AUDIENCE: z.string().default('awaaz-clients'),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(7),
  OTP_TTL_SEC: z.coerce.number().default(5 * 60),
  OTP_MAX_ATTEMPTS: z.coerce.number().default(5),
  OTP_MAX_REQUESTS_PER_WINDOW: z.coerce.number().default(3),
  OTP_REQUEST_WINDOW_SEC: z.coerce.number().default(10 * 60),
  LOG_LEVEL: z.string().default('info'),
  // Voice pipeline
  AI_SERVICE_TOKEN: z.string().min(16, 'AI_SERVICE_TOKEN must be at least 16 characters'),
  AI_TIMEOUT_MS: z.coerce.number().default(180_000),
  AUDIO_DIR: z.string().default(path.resolve(__dirname, '../../data/audio')),
  AUDIO_MAX_BYTES: z.coerce.number().default(2 * 1024 * 1024),
  AUDIO_MAX_SECONDS: z.coerce.number().default(30),
  VOICE_TEXT_INPUT: z.enum(['true', 'false']).default('true'),   // text-injection / mock mode
  STT_MIN_CONFIDENCE: z.coerce.number().default(0.45),
  PENDING_ACTION_TTL_SEC: z.coerce.number().default(5 * 60),
  // Events, cache, realtime (Phase 6)
  BUS: z.enum(['kafka', 'memory']).default('kafka'),       // 'memory' = in-process bus (tests, no broker)
  KAFKA_CLIENT_ID: z.string().default('awaaz-api'),
  KAFKA_PARTITIONS: z.coerce.number().int().min(1).default(3),
  BUS_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(3),   // handler attempts before the dead-letter topic
  BUS_RETRY_BASE_MS: z.coerce.number().int().min(0).default(250), // backoff: base * 2^(attempt-1)
  CACHE_TTL_SEC: z.coerce.number().int().min(1).default(300),     // safety net; events invalidate sooner
  RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(300),  // per client IP on /api/v1 (raised only for load tests)
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Fail fast: the API must not start with missing secrets.
  console.error('Invalid configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  kafkaBrokers: parsed.data.KAFKA_BROKERS.split(',').map((s) => s.trim()),
  voiceTextInput: parsed.data.VOICE_TEXT_INPUT === 'true',
  isTest: parsed.data.NODE_ENV === 'test',
  isProd: parsed.data.NODE_ENV === 'production',
};
export type Config = typeof config;
