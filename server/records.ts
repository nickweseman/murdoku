import type {
  Changes,
  Kind,
  PullInfo,
  PushInfo,
  PushResult,
  RecordBody,
  StepPart,
} from './wire.ts';

/**
 * Saves and reads records for sync. A change is accepted only if it was made on the revision the
 * server has, so no device can overwrite another's work without having seen it. All statements of
 * one change run as one transaction, and the ones after the first check that it was accepted.
 *
 * Records pass through as text: the free plan allows 10 ms of processing, and each device checks what
 * it receives against the full schemas anyway.
 */

/** The parts of D1 used here, so the tests can run the same statements on SQLite. */
export interface Statement {
  bind(...values: unknown[]): Statement;
}
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<{ results: unknown[] }[]>;
}

interface Table {
  name: string;
  steps?: string;
  /** Columns copied out of the record, as SQL that reads it from `doc`. */
  copies: Record<string, string>;
}

const from = (path: string) => `json_extract(doc, '$.${path}')`;

const TABLES: Record<Kind, Table> = {
  puzzle: {
    name: 'puzzles',
    steps: 'puzzle_steps',
    copies: {
      title: from('title'),
      book: from('source.book'),
      case_number: from('source.caseNumber'),
      difficulty: from('difficulty'),
      status: from('status'),
      archived: from('archived'),
      version: from('version'),
      created_at: from('createdAt'),
      updated_at: from('updatedAt'),
    },
  },
  attempt: {
    name: 'attempts',
    steps: 'attempt_steps',
    copies: {
      puzzle_id: from('puzzleId'),
      status: from('status'),
      created_at: from('createdAt'),
      updated_at: from('updatedAt'),
    },
  },
  object: { name: 'custom_objects', copies: {} },
};

const BUMP = 'UPDATE sync_state SET change = change + 1';
const NOW = '(SELECT change FROM sync_state)';

const rows = <T>(result: { results: unknown[] } | undefined) => (result?.results ?? []) as T[];

export async function pushRecord(
  db: Database,
  kind: Kind,
  id: string,
  info: PushInfo,
  { doc, head, parts }: RecordBody,
): Promise<PushResult | undefined> {
  const { name, steps, copies } = TABLES[kind];
  const { pushId, base, stepCount } = info;
  const statements = [db.prepare(BUMP)];

  const history = steps
    ? { head: '?3', step_count: '?4', ...(base === 0 || info.reset ? { generation: '?5' } : {}) }
    : {};
  const historyValues = steps ? [head, stepCount, pushId] : [];
  const values: Record<string, string> = { ...copies, ...history, doc: 'doc', push_id: '?2' };
  const n = 2 + historyValues.length;

  if (base === 0) {
    const columns = Object.keys(values);
    const board =
      kind === 'attempt'
        ? `AND EXISTS (SELECT 1 FROM puzzles WHERE id = json_extract(?1, '$.puzzleId'))`
        : '';
    statements.push(
      db
        .prepare(
          `INSERT INTO ${name} (id, revision, change, ${columns.join(', ')})
           SELECT ${from('id')},
             1 + COALESCE((SELECT revision FROM deletions WHERE kind = ?${n + 2} AND id = ?${n + 1}), 0),
             ${NOW}, ${columns.map((column) => values[column]).join(', ')}
           FROM (SELECT ?1 AS doc)
           WHERE ${from('id')} = ?${n + 1}
             AND NOT EXISTS (SELECT 1 FROM ${name} WHERE id = ?${n + 1})
             AND (?${n + 3} OR NOT EXISTS
               (SELECT 1 FROM deletions WHERE kind = ?${n + 2} AND id = ?${n + 1}))
             ${board}`,
        )
        .bind(doc, pushId, ...historyValues, id, kind, info.revive ? 1 : 0),
      db
        .prepare(
          `DELETE FROM deletions WHERE kind = ?1 AND id = ?2
             AND EXISTS (SELECT 1 FROM ${name} WHERE id = ?2 AND push_id = ?3)`,
        )
        .bind(kind, id, pushId),
    );
  } else {
    const follows = steps && !info.reset ? `AND step_count = ?${n + 3}` : '';
    // Inside UPDATE, "doc" would be the old record, so read the new one from the parameter.
    const sets = Object.entries(values).map(
      ([column, sql]) => `${column} = ${sql.replace(/\bdoc\b/, '?1')}`,
    );
    statements.push(
      db
        .prepare(
          `UPDATE ${name} SET ${sets.join(', ')}, revision = revision + 1, change = ${NOW}
           WHERE id = ?${n + 1} AND revision = ?${n + 2} AND json_extract(?1, '$.id') = id ${follows}`,
        )
        .bind(
          doc,
          pushId,
          ...historyValues,
          id,
          base,
          ...(follows ? [parts[0]?.start ?? stepCount] : []),
        ),
    );
    if (steps && info.reset) {
      statements.push(
        db
          .prepare(
            `DELETE FROM ${steps} WHERE owner_id = ?1
               AND EXISTS (SELECT 1 FROM ${name} WHERE id = ?1 AND push_id = ?2)`,
          )
          .bind(id, pushId),
      );
    }
  }
  if (steps) {
    for (const part of parts) {
      statements.push(
        db
          .prepare(
            `INSERT INTO ${steps} (owner_id, start, count, steps)
             SELECT ?1, ?2, ?3, ?4
             WHERE EXISTS (SELECT 1 FROM ${name} WHERE id = ?1 AND push_id = ?5)
             ON CONFLICT DO NOTHING`,
          )
          .bind(id, part.start, part.count, part.steps, pushId),
      );
    }
  }
  statements.push(
    db.prepare(`SELECT revision, change, push_id FROM ${name} WHERE id = ?1`).bind(id),
    db.prepare('SELECT 1 FROM deletions WHERE kind = ?1 AND id = ?2').bind(kind, id),
    db
      .prepare(
        `SELECT json_extract(?1, '$.id') = ?2 AS same_id,
           EXISTS (SELECT 1 FROM puzzles WHERE id = json_extract(?1, '$.puzzleId')) AS has_board`,
      )
      .bind(doc, id),
  );

  const results = await db.batch(statements);
  const [saved] = rows<{ revision: number; change: number; push_id: string }>(results.at(-3));
  const [deleted] = rows(results.at(-2));
  const [checks] = rows<{ same_id: number; has_board: number }>(results.at(-1));
  if (!checks?.same_id) return undefined;
  if (saved?.push_id === pushId) {
    return { state: 'saved', revision: saved.revision, change: saved.change };
  }
  if (saved) {
    return saved.revision === base
      ? { state: 'steps-differ' }
      : { state: 'changed', revision: saved.revision, pushId: saved.push_id };
  }
  if (deleted) return { state: 'deleted' };
  if (kind === 'attempt' && !checks.has_board) return { state: 'no-board' };
  return { state: 'missing' };
}

/**
 * Deletes only the revision the device has seen. Deleting something already gone is a success.
 * Marks don't change the revision of their board, so with `since` a board also stays when any of its
 * attempts changed after that. Then the answer is `changed` with the same revision and no upload.
 */
export async function deleteRecord(
  db: Database,
  kind: Kind,
  id: string,
  { pushId, base, since }: { pushId: string; base: number; since?: number },
): Promise<PushResult> {
  const { name } = TABLES[kind];
  const isSeen = kind === 'puzzle' && since !== undefined;
  const seen = isSeen
    ? 'AND NOT EXISTS (SELECT 1 FROM attempts WHERE puzzle_id = ?2 AND change > ?5)'
    : '';
  const results = await db.batch([
    db.prepare(BUMP),
    db
      .prepare(
        `INSERT INTO deletions (kind, id, revision, change, push_id)
         SELECT ?1, id, revision, ${NOW}, ?3 FROM ${name} WHERE id = ?2 AND revision = ?4 ${seen}
         ON CONFLICT DO NOTHING`,
      )
      .bind(kind, id, pushId, base, ...(isSeen ? [since] : [])),
    db
      .prepare(
        `DELETE FROM ${name} WHERE id = ?2
           AND EXISTS (SELECT 1 FROM deletions WHERE kind = ?1 AND id = ?2 AND push_id = ?3)`,
      )
      .bind(kind, id, pushId),
    db.prepare(`SELECT revision, push_id FROM ${name} WHERE id = ?1`).bind(id),
    db.prepare(`SELECT ${NOW} AS change`),
  ]);
  const [left] = rows<{ revision: number; push_id: string | null }>(results.at(-2));
  if (left) {
    const { revision, push_id } = left;
    return { state: 'changed', revision, pushId: revision === base ? null : push_id };
  }
  return {
    state: 'saved',
    revision: 0,
    change: rows<{ change: number }>(results.at(-1))[0]!.change,
  };
}

/** Sends only steps the device doesn't have, unless the steps were replaced since it last looked. */
export async function pullRecord(
  db: Database,
  kind: Kind,
  id: string,
  have: { steps: number; generation: string | null },
): Promise<{ info: PullInfo; body: RecordBody } | undefined> {
  const { name, steps } = TABLES[kind];
  const history = steps
    ? 'head, step_count, generation'
    : "'{}' AS head, 0 AS step_count, NULL AS generation";
  const statements = [
    db.prepare(`SELECT revision, change, doc, ${history} FROM ${name} WHERE id = ?1`).bind(id),
  ];
  if (steps) {
    statements.push(
      db
        .prepare(
          `SELECT start, count, steps FROM ${steps} WHERE owner_id = ?1
             AND (start + count > ?2 OR ?3 IS NOT (SELECT generation FROM ${name} WHERE id = ?1))
           ORDER BY start`,
        )
        .bind(id, have.steps, have.generation),
    );
  }
  const [records, parts] = await db.batch(statements);
  const [found] = rows<{
    revision: number;
    change: number;
    doc: string;
    head: string;
    step_count: number;
    generation: string | null;
  }>(records);
  if (!found) return undefined;
  const { revision, change, generation, doc, head } = found;
  return {
    info: { revision, change, stepCount: found.step_count, generation },
    body: { doc, head, parts: rows<StepPart>(parts) },
  };
}

export async function listChanges(db: Database, since: number): Promise<Changes> {
  const kinds = Object.keys(TABLES) as Kind[];
  const results = await db.batch([
    db.prepare('SELECT change, epoch FROM sync_state'),
    db.prepare('SELECT kind, id FROM deletions WHERE change > ?1 ORDER BY change').bind(since),
    ...kinds.map((kind) =>
      db
        .prepare(`SELECT id, revision FROM ${TABLES[kind].name} WHERE change > ?1 ORDER BY change`)
        .bind(since),
    ),
  ]);
  const { change, epoch } = rows<{ change: number; epoch: string }>(results[0])[0]!;
  return {
    epoch,
    change,
    deleted: rows(results[1]),
    records: kinds.flatMap((kind, i) =>
      rows<{ id: string; revision: number }>(results[i + 2]).map((row) => ({ kind, ...row })),
    ),
  };
}
