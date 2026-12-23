import { beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { connectDb, disconnectDb, syncAllIndexes } from '../src/platform/db';
import '../src/app'; // registers every model before indexes are built

beforeAll(async () => {
  if (mongoose.connection.readyState !== 1) await connectDb();
  await mongoose.connection.dropDatabase();
  await syncAllIndexes();
});

afterAll(async () => {
  await disconnectDb();
});
