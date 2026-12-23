import mongoose from 'mongoose';
import { config } from '../config';
import { logger } from './logger';

// NoSQL-injection defence: every request field is parsed by a zod schema into primitive values,
// and Express 5's default "simple" query parser never builds nested objects, so a client cannot
// smuggle `{ $gt: "" }` into a filter. (Mongoose `sanitizeFilter` is not used because it would also
// neutralise the `$regex`/`$in` filters the services build themselves.)
mongoose.set('strictQuery', true);

export async function connectDb(url = config.MONGO_URL) {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 5000 });
  logger.info({ db: mongoose.connection.name }, 'mongo connected');
}

export async function disconnectDb() {
  await mongoose.disconnect();
}

/** Builds every declared index (also used to produce EXPLAIN evidence). */
export async function syncAllIndexes() {
  for (const m of Object.values(mongoose.models)) await m.syncIndexes();
}
