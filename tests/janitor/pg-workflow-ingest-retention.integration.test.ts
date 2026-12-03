import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { getJanitorTask, operationsOf } from "../../server/janitor/janitor-task-registry";
import { createPgRetentionStore, runRetentionTask } from "../../server/janitor/tasks/pg-retention-task";

// Opt in explicitly. All tables are connection-local TEMP tables, and the transaction rolls back.
const connectionString = process.env.JANITOR_PG_RETENTION_TEST_DATABASE_URL;

const now = new Date("2026-12-03T00:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

async function withTempDatabase(ddl: string, body: (client: Client, store: ReturnType<typeof createPgRetentionStore>) => Promise<void>) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = pg_temp");
    await client.query(ddl);
    const dialect = new PgDialect();
    const store = createPgRetentionStore({
      execute: async (query: unknown) => {
        const compiled = dialect.sqlToQuery(query as SQL);
        return client.query(compiled.sql, compiled.params);
      },
    });
    await body(client, store);
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    await client.end();
  }
}

function policy(key: string) {
  const task = getJanitorTask(key);
  if (!task) throw new Error(`нет политики ${key}`);
  return {
    target: operationsOf(task)[0],
    resolved: { action: task.action, mode: "enforce" as const, retentionDays: task.defaultRetentionDays, batchSize: 2 },
  };
}

const WORKFLOW_DDL = `
  CREATE TEMP TABLE agent_workflow_runs (
    id uuid PRIMARY KEY, status varchar(32) NOT NULL, finished_at timestamptz
  );
  CREATE TEMP TABLE agent_workflow_run_steps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id uuid NOT NULL REFERENCES agent_workflow_runs(id) ON DELETE CASCADE,
    sequence_no int NOT NULL,
    input_payload jsonb NOT NULL DEFAULT '{}', output_payload jsonb NOT NULL DEFAULT '{}',
    finished_at timestamptz
  );
`;

describe.skipIf(!connectionString)("workflow and ingest retention PostgreSQL integration", () => {
  it("strips step payloads only for runs finished before the cutoff, keeping the step skeleton", { timeout: 30_000 }, async () => {
    await withTempDatabase(WORKFLOW_DDL, async (client, store) => {
      const oldDone = randomUUID();
      const oldError = randomUUID();
      const waiting = randomUUID();
      const recentDone = randomUUID();
      await client.query(
        `INSERT INTO agent_workflow_runs VALUES ($1, 'success', $5), ($2, 'error', $5), ($3, 'waiting_approval', NULL), ($4, 'success', $6)`,
        [oldDone, oldError, waiting, recentDone, daysAgo(90), daysAgo(10)],
      );
      for (const runId of [oldDone, oldError, waiting, recentDone]) {
        for (let seq = 1; seq <= 3; seq += 1) {
          await client.query(
            `INSERT INTO agent_workflow_run_steps (run_id, sequence_no, input_payload, output_payload, finished_at)
             VALUES ($1, $2, '{"text":"тело"}', '{"answer":"ответ"}', $3)`,
            [runId, seq, daysAgo(200)],
          );
        }
      }

      const { target, resolved } = policy("pg.agent_workflow_run_steps.payloads");
      expect(await runRetentionTask(target, { ...resolved, mode: "dry_run" }, store, { now })).toMatchObject({ matched: 6 });
      const result = await runRetentionTask(target, resolved, store, { now });
      expect(result.deleted).toBe(6);

      const rows = await client.query(
        `SELECT run_id, count(*)::int AS steps,
                count(*) FILTER (WHERE input_payload = '{}' AND output_payload = '{}')::int AS stripped
         FROM agent_workflow_run_steps GROUP BY run_id`,
      );
      const byRun = new Map(rows.rows.map((row) => [row.run_id, row]));
      expect(byRun.get(oldDone)).toMatchObject({ steps: 3, stripped: 3 });
      expect(byRun.get(oldError)).toMatchObject({ steps: 3, stripped: 3 });
      expect(byRun.get(waiting)).toMatchObject({ steps: 3, stripped: 0 });
      expect(byRun.get(recentDone)).toMatchObject({ steps: 3, stripped: 0 });

      // Повторный прогон ничего не находит: обнулённые шаги не перебираются заново.
      expect((await runRetentionTask(target, resolved, store, { now })).deleted).toBe(0);
    });
  });

  it("deletes only runs finished before the cutoff, with their steps", { timeout: 30_000 }, async () => {
    await withTempDatabase(WORKFLOW_DDL, async (client, store) => {
      const ids = { old: randomUUID(), oldCancelled: randomUUID(), queued: randomUUID(), recent: randomUUID() };
      await client.query(
        `INSERT INTO agent_workflow_runs VALUES ($1, 'success', $5), ($2, 'cancelled', $5), ($3, 'queued', $5), ($4, 'error', $6)`,
        [ids.old, ids.oldCancelled, ids.queued, ids.recent, daysAgo(400), daysAgo(30)],
      );
      await client.query(`INSERT INTO agent_workflow_run_steps (run_id, sequence_no) VALUES ($1, 1), ($2, 1)`, [ids.old, ids.queued]);

      const { target, resolved } = policy("pg.agent_workflow_runs");
      const result = await runRetentionTask(target, resolved, store, { now });
      expect(result.deleted).toBe(2);

      const left = await client.query(`SELECT id FROM agent_workflow_runs ORDER BY id`);
      expect(left.rows.map((row) => row.id).sort()).toEqual([ids.queued, ids.recent].sort());
      const steps = await client.query(`SELECT run_id FROM agent_workflow_run_steps`);
      expect(steps.rows.map((row) => row.run_id)).toEqual([ids.queued]);
    });
  });

  it("deletes finished stage runs only of sources whose processing is over for good", { timeout: 30_000 }, async () => {
    await withTempDatabase(
      `
        CREATE TEMP TABLE ingest_sources (id uuid PRIMARY KEY, status text NOT NULL);
        CREATE TEMP TABLE ingest_stage_runs (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          source_id uuid NOT NULL REFERENCES ingest_sources(id) ON DELETE CASCADE,
          stage text NOT NULL, status text NOT NULL, finished_at timestamptz
        );
      `,
      async (client, store) => {
        const sources = {
          ready: randomUUID(),
          superseded: randomUUID(),
          failed: randomUUID(),
          attention: randomUUID(),
          recentReady: randomUUID(),
        };
        await client.query(
          `INSERT INTO ingest_sources VALUES ($1, 'ready'), ($2, 'superseded'), ($3, 'failed'), ($4, 'needs_attention'), ($5, 'ready')`,
          [sources.ready, sources.superseded, sources.failed, sources.attention, sources.recentReady],
        );
        const insertRun = (sourceId: string, stage: string, status: string, finishedAt: Date | null) =>
          client.query(`INSERT INTO ingest_stage_runs (source_id, stage, status, finished_at) VALUES ($1, $2, $3, $4)`, [
            sourceId,
            stage,
            status,
            finishedAt,
          ]);
        await insertRun(sources.ready, "detect", "succeeded", daysAgo(60));
        await insertRun(sources.ready, "index", "succeeded", daysAgo(60));
        await insertRun(sources.superseded, "extract", "canceled", daysAgo(45));
        await insertRun(sources.failed, "extract.ocr", "failed", daysAgo(60));
        await insertRun(sources.attention, "index", "failed", daysAgo(60));
        await insertRun(sources.recentReady, "index", "succeeded", daysAgo(5));

        const { target, resolved } = policy("pg.ingest_stage_runs");
        expect(await runRetentionTask(target, { ...resolved, mode: "dry_run" }, store, { now })).toMatchObject({ matched: 3 });
        const result = await runRetentionTask(target, resolved, store, { now });
        expect(result.deleted).toBe(3);

        const left = await client.query(`SELECT source_id FROM ingest_stage_runs`);
        expect(left.rows.map((row) => row.source_id).sort()).toEqual(
          [sources.failed, sources.attention, sources.recentReady].sort(),
        );
      },
    );
  });
});
