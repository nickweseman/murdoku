import { readFileSync } from 'node:fs';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Database, Statement } from '../server/records.ts';

const sqlite = process.getBuiltinModule('node:sqlite');

/** Runs the real migrations and statements. Like D1, a batch is one transaction. */
export function testDatabase(): Database & { raw: DatabaseSync } {
  const raw = new sqlite.DatabaseSync(':memory:');
  for (const name of ['0001_initial', '0002_sync']) {
    raw.exec(readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  type Bound = Statement & { run: () => unknown[] };
  const prepare = (sql: string, values: unknown[] = []): Bound => ({
    bind: (...next) => prepare(sql, next),
    run: () => raw.prepare(sql).all(...(values as SQLInputValue[])),
  });
  return {
    raw,
    prepare,
    async batch(statements) {
      raw.exec('BEGIN');
      try {
        const results = (statements as Bound[]).map((s) => ({ results: s.run() }));
        raw.exec('COMMIT');
        return results;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
