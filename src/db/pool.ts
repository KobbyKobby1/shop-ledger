import { AsyncLocalStorage } from 'async_hooks';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // SSL on, server certificate verified. SSL settings in the URL override this:
  //   ?sslmode=disable                        local Postgres without SSL
  //   ?sslmode=verify-full&sslrootcert=<file> provider with its own CA (Supabase)
  ssl: true,
});

pool.on('error', (err) => {
  // Idle client errors shouldn't crash the whole process.
  console.error('Unexpected Postgres pool error', err);
});

// The transaction for the code currently running inside withTransaction. A
// client runs one query at a time, so `queue` chains them in order (code like
// Promise.all([...queries]) would otherwise overlap on the one client).
interface Transaction {
  client: PoolClient;
  queue: Promise<unknown>;
}
const currentTransaction = new AsyncLocalStorage<Transaction>();

/**
 * Runs `fn` in one database transaction: everything it saves is kept
 * together or not at all. Queries made through `db` anywhere inside `fn`
 * use the transaction automatically; a nested call joins the outer one.
 */
export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (currentTransaction.getStore()) return fn();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await currentTransaction.run({ client, queue: Promise.resolve() }, fn);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Use for all app queries: joins the current transaction if there is one, else uses the pool. */
export const db = {
  query<R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<QueryResult<R>> {
    const tx = currentTransaction.getStore();
    if (!tx) return pool.query<R>(text, values);
    const run = tx.queue.then(() => tx.client.query<R>(text, values));
    tx.queue = run.catch(() => {}); // a failed query mustn't block the ones queued after it
    return run;
  },
};
