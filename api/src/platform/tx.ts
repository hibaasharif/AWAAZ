// Multi-document transactions (MongoDB replica set). Used where one business action touches
// several collections, e.g. an invoice that also reduces stock. The callback may be retried by
// the driver on transient errors, so it must only do database work.
import mongoose, { type ClientSession } from 'mongoose';

export async function inTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => { result = await fn(session); });
    return result;
  } finally {
    await session.endSession();
  }
}
