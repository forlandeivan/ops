import { sql, type SQL } from "drizzle-orm";

import { db } from "../../db";
import type { CleanupAction, CleanupMode } from "@shared/cleanup-policies";
import { FILE_ARTIFACT_CLEANUP_REDRIVE_DELAY_MS } from "../file-artifact-cleanup-job-store";
import type { JanitorOperation } from "../janitor-task-registry";

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_MAX_BATCHES_PER_RUN = 50;

/**
 * Хранилище-исполнитель retention-операций. Инъекция нужна, чтобы движок
 * тестировался детерминированно без живой БД; в проде это createPgRetentionStore.
 */
/** Доп. условие равенства по колонке (напр. source='autosave'). */
export interface ColumnEquals {
  column: string;
  value: string;
}
export interface CountMatchesParams {
  table: string;
  timeColumn: string;
  cutoff: Date;
  requireNonNullAny?: string[];
  equalsFilter?: ColumnEquals;
  cap: number;
}
export interface DeleteBatchParams {
  table: string;
  timeColumn: string;
  pkColumn: string;
  cutoff: Date;
  equalsFilter?: ColumnEquals;
  batchSize: number;
  /** Нижняя граница колонки-времени (включительно): с неё продолжает следующий батч того же прогона. */
  resumeFrom?: string;
}
export interface StripBatchParams {
  table: string;
  timeColumn: string;
  pkColumn: string;
  columns: string[];
  cutoff: Date;
  equalsFilter?: ColumnEquals;
  batchSize: number;
  /** Нижняя граница колонки-времени (включительно): с неё продолжает следующий батч того же прогона. */
  resumeFrom?: string;
}
/**
 * Итог батча с отметкой, докуда он дошёл. resumeFrom — значение колонки-времени последней
 * взятой строки в текстовом виде PostgreSQL: обратно оно уходит без перевода в Date, иначе
 * микросекунды и часовой пояс колонки без зоны сдвинули бы границу и батч пропустил бы строки.
 */
export interface BatchProgress {
  affected: number;
  resumeFrom: string | null;
}
export interface RetentionStore {
  countMatches(params: CountMatchesParams): Promise<number>;
  deleteBatch(params: DeleteBatchParams): Promise<number | BatchProgress>;
  stripBatch(params: StripBatchParams): Promise<number | BatchProgress>;
  /**
   * Фаза A двухфазного purge (target.drainChildrenFirst): один стейтмент дренажа —
   * удаляет до batchSize ДОЧЕРНИХ строк (chat_sessions) у корней-кандидатов, чтобы
   * объём работы каждого стейтмента был ограничен независимо от размера корня.
   * Возвращает число удалённых дочерних строк.
   */
  drainChildrenBatch?(params: DeleteBatchParams): Promise<number>;
}

export interface ResolvedRetention {
  action: CleanupAction;
  mode: CleanupMode;
  retentionDays: number;
  batchSize: number;
}

export interface RetentionOptions {
  now?: Date;
  maxBatchesPerRun?: number;
  dryRunCap?: number;
  pauseBetweenBatchesMs?: number;
  /** Кооперативная остановка (graceful shutdown): true → прерваться перед следующим батчем. */
  shouldAbort?: () => boolean;
}

export interface RetentionResult {
  matched: number;
  deleted: number;
  batches: number;
  /** Дочерние строки (чаты), удалённые дренажными стейтментами фазы A; в deleted не входят. */
  drainedChildren: number;
  /** Прогон прерван shouldAbort до исчерпания кандидатов (хвост доберёт следующий тик). */
  aborted: boolean;
}

export function computeCutoff(now: Date, retentionDays: number): Date {
  return new Date(now.getTime() - retentionDays * DAY_MS);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function progressOf(result: number | BatchProgress): BatchProgress {
  return typeof result === "number" ? { affected: result, resumeFrom: null } : result;
}

/**
 * Прогон одной retention-задачи. В dry_run только считает кандидатов и НИЧЕГО не
 * меняет. В enforce удаляет/обнуляет батчами по первичному ключу до исчерпания или
 * до maxBatchesPerRun (ограничивает один прогон, чтобы не держать БД долго).
 *
 * Для целей с drainChildrenFirst (двухфазный purge) прогон начинается с фазы A:
 * дренажные стейтменты удаляют дочерние chat_sessions кандидатов порциями по
 * batchSize ЧАТОВ, и только когда дренаж исчерпан, фаза B удаляет сами корни
 * порциями по batchSize КОРНЕЙ. Каждый стейтмент обеих фаз — отдельный батч
 * (maxBatchesPerRun, pauseBetweenBatchesMs и shouldAbort действуют между ними);
 * прерванный прогон оставляет консистентное состояние — хвост доберёт следующий тик.
 */
export async function runRetentionTask(
  target: JanitorOperation,
  resolved: ResolvedRetention,
  store: RetentionStore,
  options: RetentionOptions = {},
): Promise<RetentionResult> {
  const now = options.now ?? new Date();
  const cutoff = computeCutoff(now, Math.max(resolved.retentionDays, target.minimumRetentionDays ?? 0));
  const maxBatches = options.maxBatchesPerRun ?? DEFAULT_MAX_BATCHES_PER_RUN;
  const dryRunCap = options.dryRunCap ?? maxBatches * resolved.batchSize;
  const requireNonNullAny = resolved.action === "strip_columns" ? target.strippedColumns : undefined;
  const equalsFilter = target.equalsFilter ?? undefined;

  if (resolved.mode === "dry_run") {
    const matched = await store.countMatches({
      table: target.table,
      timeColumn: target.timeColumn,
      cutoff,
      requireNonNullAny,
      equalsFilter,
      cap: dryRunCap,
    });
    return { matched, deleted: 0, batches: 0, drainedChildren: 0, aborted: false };
  }

  let deleted = 0;
  let drainedChildren = 0;
  let batches = 0;
  let aborted = false;
  // Фаза A активна, пока дренажные стейтменты возвращают полный батч; неполный
  // батч означает «дренировать больше нечего» — переключаемся на фазу B (корни).
  // Батчи идут от старых строк к новым. Обнулённые строки остаются в таблице и старше
  // срока, поэтому без отметки каждый следующий батч заново перебирал бы всё, что обнулили
  // предыдущие. Отметка живёт в пределах прогона: новый прогон начинает с самых старых
  // строк и не пропустит строку, которую предыдущий не взял.
  let resumeFrom: string | undefined;
  let draining =
    resolved.action === "delete_rows" &&
    target.drainChildrenFirst === true &&
    typeof store.drainChildrenBatch === "function";
  while (batches < maxBatches) {
    if (options.shouldAbort?.()) {
      aborted = true;
      break;
    }
    if (draining && store.drainChildrenBatch) {
      const drained = await store.drainChildrenBatch({
        table: target.table,
        timeColumn: target.timeColumn,
        pkColumn: target.pkColumn,
        cutoff,
        equalsFilter,
        batchSize: resolved.batchSize,
      });
      drainedChildren += drained;
      batches += 1;
      if (drained < resolved.batchSize) {
        draining = false;
      }
    } else {
      const progress = progressOf(
        resolved.action === "delete_rows"
          ? await store.deleteBatch({
              table: target.table,
              timeColumn: target.timeColumn,
              pkColumn: target.pkColumn,
              cutoff,
              equalsFilter,
              batchSize: resolved.batchSize,
              resumeFrom,
            })
          : await store.stripBatch({
              table: target.table,
              timeColumn: target.timeColumn,
              pkColumn: target.pkColumn,
              columns: target.strippedColumns,
              cutoff,
              equalsFilter,
              batchSize: resolved.batchSize,
              resumeFrom,
            }),
      );
      const affected = progress.affected;
      resumeFrom = progress.resumeFrom ?? resumeFrom;
      deleted += affected;
      batches += 1;
      if (affected < resolved.batchSize) {
        break;
      }
    }
    if (options.pauseBetweenBatchesMs && options.pauseBetweenBatchesMs > 0) {
      await delay(options.pauseBetweenBatchesMs);
    }
  }
  return { matched: deleted, deleted, batches, drainedChildren, aborted };
}

type RetentionExecutor = { execute(query: SQL): Promise<unknown> };

function firstCount(result: unknown): number {
  const typed = result as { rows?: Array<Record<string, unknown>> };
  const raw = typed.rows?.[0]?.count;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function batchProgress(result: unknown): BatchProgress {
  const row = (result as { rows?: Array<Record<string, unknown>> }).rows?.[0];
  const raw = row?.affected;
  const affected = typeof raw === "number" ? raw : Number(raw);
  const resumeFrom = row?.resume_from;
  return {
    affected: Number.isFinite(affected) ? affected : 0,
    resumeFrom: typeof resumeFrom === "string" && resumeFrom.length > 0 ? resumeFrom : null,
  };
}

function firstAffected(result: unknown): number {
  const typed = result as { rows?: Array<Record<string, unknown>> };
  const raw = typed.rows?.[0]?.affected;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

type CascadeCleanupRoot = "chat_sessions" | "agents";

type ChatReplayRetentionTable = "chat_queued_messages" | "chat_turn_receipts";

function isChatReplayRetentionTable(table: string): table is ChatReplayRetentionTable {
  return table === "chat_queued_messages" || table === "chat_turn_receipts";
}

/** Replay retention is anchored to terminal state, independently of registry metadata. */
function chatReplayRetentionCondition(table: ChatReplayRetentionTable, cutoff: Date): SQL {
  if (table === "chat_queued_messages") {
    return sql`root.status IN ('dispatched', 'canceled') AND root.finished_at < ${cutoff}`;
  }
  return sql`(
    (root.finished = TRUE AND root.finished_at < ${cutoff})
    OR (root.finished = FALSE AND root.finished_at IS NULL AND root.lease_until < ${cutoff})
  ) AND NOT EXISTS (
    SELECT 1 FROM chat_queued_messages AS queued
    WHERE queued.chat_id = root.chat_id
      AND queued.status IN ('queued', 'dispatching', 'failed')
      AND (queued.after_operation_id = root.operation_id OR queued.id = root.operation_id)
  )`;
}

async function countChatReplayRows(
  database: RetentionExecutor,
  table: ChatReplayRetentionTable,
  cutoff: Date,
  cap: number,
): Promise<number> {
  return firstCount(await database.execute(sql`
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM ${sql.identifier(table)} AS root
      WHERE ${chatReplayRetentionCondition(table, cutoff)} LIMIT ${cap}
    ) AS eligible
  `));
}

async function deleteChatReplayRows(
  database: RetentionExecutor,
  table: ChatReplayRetentionTable,
  cutoff: Date,
  batchSize: number,
): Promise<number> {
  const isReceipt = table === "chat_turn_receipts";
  const identity = isReceipt ? sql`root.chat_id, root.operation_id` : sql`root.id`;
  const identityMatch = isReceipt
    ? sql`root.chat_id = picked.chat_id AND root.operation_id = picked.operation_id`
    : sql`root.id = picked.id`;
  const order = isReceipt
    ? sql`COALESCE(root.finished_at, root.lease_until), root.chat_id, root.operation_id`
    : sql`root.finished_at, root.id`;
  return firstAffected(await database.execute(sql`
    WITH picked AS MATERIALIZED (
      SELECT ${identity} FROM ${sql.identifier(table)} AS root
      WHERE ${chatReplayRetentionCondition(table, cutoff)}
      ORDER BY ${order}
      FOR UPDATE OF root SKIP LOCKED LIMIT ${batchSize}
    ), deleted AS (
      DELETE FROM ${sql.identifier(table)} AS root USING picked
      WHERE ${identityMatch} AND ${chatReplayRetentionCondition(table, cutoff)}
      RETURNING 1
    )
    SELECT count(*)::int AS affected FROM deleted
  `));
}

function isCascadeCleanupRoot(table: string): table is CascadeCleanupRoot {
  return table === "chat_sessions" || table === "agents";
}

function rootHasNoActiveAsr(table: CascadeCleanupRoot) {
  if (table === "chat_sessions") {
    return sql`
      NOT EXISTS (
        SELECT 1 FROM asr_completion_jobs AS completion
        WHERE completion.chat_id = root.id
          AND completion.status NOT IN ('success', 'error', 'cancelled')
      )
      AND NOT EXISTS (
        SELECT 1 FROM asr_executions AS execution
        WHERE execution.chat_id::text = root.id
          AND COALESCE(execution.lifecycle_status, execution.status, 'accepted')
              NOT IN ('completed', 'failed', 'cancelled', 'expired')
      )
    `;
  }
  return sql`
    NOT EXISTS (
      SELECT 1 FROM asr_completion_jobs AS completion
      WHERE completion.agent_id = root.id
        AND completion.status NOT IN ('success', 'error', 'cancelled')
    )
    AND NOT EXISTS (
      SELECT 1 FROM asr_executions AS execution
      WHERE execution.agent_id = root.id
        AND COALESCE(execution.lifecycle_status, execution.status, 'accepted')
            NOT IN ('completed', 'failed', 'cancelled', 'expired')
    )
  `;
}

function cascadeRootEqualsFragment(equalsFilter?: ColumnEquals) {
  return equalsFilter
    ? sql` AND root.${sql.identifier(equalsFilter.column)} = ${equalsFilter.value}`
    : sql``;
}

async function countCascadeSafeRoots(
  database: RetentionExecutor,
  params: CountMatchesParams & { table: CascadeCleanupRoot },
): Promise<number> {
  const tableId = sql.identifier(params.table);
  const timeId = sql.identifier(params.timeColumn);
  const equals = cascadeRootEqualsFragment(params.equalsFilter);
  const noActiveAsr = rootHasNoActiveAsr(params.table);
  const query = sql`
    SELECT count(*)::int AS count
    FROM (
      SELECT root.id
      FROM ${tableId} AS root
      WHERE root.${timeId} < ${params.cutoff}${equals}
        AND ${noActiveAsr}
      ORDER BY root.${timeId}, root.id
      LIMIT ${params.cap}
    ) AS eligible
  `;
  return firstCount(await database.execute(query));
}

/**
 * Общий хвост cascade-safe стейтментов: snapshots вложений кандидатов (+ адрес
 * Files-копии) и атомарный enqueue в durable file-cleanup очередь. Барьер
 * enqueue_barrier заставляет DELETE дождаться фиксации snapshots в том же CTE.
 */
function attachmentCleanupCtes(attachmentSource: SQL, reason: string): SQL {
  return sql`snapshots AS MATERIALIZED (
      SELECT
        attachment.id,
        attachment.workspace_id,
        attachment.chat_id,
        attachment.file_id,
        attachment.filename,
        attachment.mime_type,
        attachment.storage_key,
        attachment.document_version,
        attachment.derived_manifest_object_key,
        attachment.preview_object_key,
        files.external_uri
      FROM ${attachmentSource}
      LEFT JOIN files ON files.id = attachment.file_id
    ), enqueued AS (
      INSERT INTO file_artifact_cleanup_jobs (
        idempotency_key, workspace_id, resource_type, resource_id, reason,
        payload_version, payload, status, attempts, created_at, updated_at
      )
      SELECT
        'janitor:' || md5(concat_ws(chr(31),
          snapshots.workspace_id,
          'chat_attachment',
          snapshots.id,
          COALESCE(snapshots.storage_key, ''),
          COALESCE(snapshots.external_uri, ''),
          COALESCE(snapshots.document_version::text, '')
        )),
        snapshots.workspace_id,
        'chat_attachment',
        snapshots.id,
        ${reason},
        1,
        jsonb_build_object(
          'attachmentId', snapshots.id,
          'chatId', snapshots.chat_id,
          'fileId', snapshots.file_id,
          'filename', snapshots.filename,
          'mimeType', snapshots.mime_type,
          'storageKey', snapshots.storage_key,
          'documentVersion', snapshots.document_version,
          'derivedManifestObjectKey', snapshots.derived_manifest_object_key,
          'previewObjectKey', snapshots.preview_object_key,
          'externalUri', snapshots.external_uri
        ),
        'pending', 0, NOW(), NOW()
      FROM snapshots
      ON CONFLICT (idempotency_key) DO UPDATE
      SET status = 'pending',
          worker_id = NULL,
          lease_expires_at = NULL,
          next_retry_at = NOW() + (${FILE_ARTIFACT_CLEANUP_REDRIVE_DELAY_MS} * INTERVAL '1 millisecond'),
          updated_at = NOW()
      WHERE file_artifact_cleanup_jobs.status = 'error'
        AND file_artifact_cleanup_jobs.next_retry_at IS NULL
      RETURNING id
    ), enqueue_barrier AS (
      SELECT count(*) AS inserted FROM enqueued
    )`;
}

/**
 * `chat_sessions` и `assistants` каскадят chat_attachments. Один data-modifying
 * CTE сначала фиксирует immutable snapshots в durable-очереди и только затем
 * удаляет корневые строки. Любая ошибка откатывает и enqueue, и DELETE.
 *
 * Для `assistants` это фаза B двухфазного purge: удаляются только кандидаты,
 * у которых уже НЕ осталось chat_sessions (их порциями снесла фаза A —
 * drainAssistantChatSessions), поэтому snapshots здесь заведомо пустые, а каскад
 * ограничен мелкими конфиг-таблицами самого ассистента.
 */
async function deleteCascadeSafeRoots(
  database: RetentionExecutor,
  params: DeleteBatchParams & { table: CascadeCleanupRoot },
): Promise<number> {
  const tableId = sql.identifier(params.table);
  const timeId = sql.identifier(params.timeColumn);
  const pkId = sql.identifier(params.pkColumn);
  const equals = cascadeRootEqualsFragment(params.equalsFilter);
  const noActiveAsr = rootHasNoActiveAsr(params.table);
  const reason = params.table === "chat_sessions" ? "pg.chat_sessions" : "pg.agents.archived";
  const noRemainingChildren = params.table === "agents"
    ? sql`
        AND NOT EXISTS (
          SELECT 1 FROM chat_sessions AS child
          WHERE child.agent_id = root.id
        )`
    : sql``;
  const attachmentSource = params.table === "chat_sessions"
    ? sql`chat_attachments AS attachment
          JOIN candidates ON candidates.id = attachment.chat_id`
    : sql`chat_attachments AS attachment
          JOIN chat_sessions AS session ON session.id = attachment.chat_id
          JOIN candidates ON candidates.id = session.agent_id`;

  const query = sql`
    WITH candidates AS MATERIALIZED (
      SELECT root.${pkId} AS id
      FROM ${tableId} AS root
      WHERE root.${timeId} < ${params.cutoff}${equals}
        AND ${noActiveAsr}${noRemainingChildren}
      ORDER BY root.${timeId}, root.${pkId}
      FOR UPDATE OF root SKIP LOCKED
      LIMIT ${params.batchSize}
    ), ${attachmentCleanupCtes(attachmentSource, reason)}, deleted AS (
      DELETE FROM ${tableId} AS root
      USING candidates, enqueue_barrier
      WHERE root.${pkId} = candidates.id
      RETURNING root.${pkId}
    )
    SELECT count(*)::int AS affected FROM deleted
  `;
  return firstAffected(await database.execute(query));
}

/**
 * Фаза A двухфазного purge архивных ассистентов: удаляет порцию chat_sessions
 * кандидатов (условия кандидата те же, что в фазе B, но БЕЗ требования «чатов не
 * осталось»; deleted_at чата не учитывается — дренируются ВСЕ его чаты). Порция
 * считается в ЧАТАХ, поэтому объём стейтмента ограничен batchSize независимо от
 * размера ассистента. Snapshots вложений порции атомарно enqueue-ятся, как в
 * политике pg.chat_sessions; idempotency_key делает повтор после отката безопасным.
 */
async function drainAssistantChatSessions(
  database: RetentionExecutor,
  params: DeleteBatchParams,
): Promise<number> {
  const timeId = sql.identifier(params.timeColumn);
  const pkId = sql.identifier(params.pkColumn);
  const equals = cascadeRootEqualsFragment(params.equalsFilter);
  const noActiveAsr = rootHasNoActiveAsr("agents");
  const attachmentSource = sql`chat_attachments AS attachment
          JOIN candidates ON candidates.id = attachment.chat_id`;

  const query = sql`
    WITH candidates AS MATERIALIZED (
      SELECT chat.id AS id
      FROM chat_sessions AS chat
      JOIN agents AS root ON root.id = chat.agent_id
      WHERE root.${timeId} < ${params.cutoff}${equals}
        AND ${noActiveAsr}
      ORDER BY root.${timeId}, root.${pkId}, chat.id
      FOR UPDATE OF chat, root SKIP LOCKED
      LIMIT ${params.batchSize}
    ), ${attachmentCleanupCtes(attachmentSource, "pg.agents.archived")}, deleted AS (
      DELETE FROM chat_sessions AS chat
      USING candidates, enqueue_barrier
      WHERE chat.id = candidates.id
      RETURNING chat.id
    )
    SELECT count(*)::int AS affected FROM deleted
  `;
  return firstAffected(await database.execute(query));
}

/**
 * Наборы фрагментов баз знаний (политика `pg.knowledge_document_chunk_sets.superseded`). Возраст строки
 * не говорит, нужен ли набор, поэтому отбор свой: удаляется набор, который не актуальный, не набор
 * текущей ревизии документа и на который не ссылается состояние индекса. Набор ревизии, которая ещё
 * строится, живёт не меньше двух суток при любом сроке политики. Фрагменты уходят каскадом, ссылки
 * ревизий и состояния индекса на набор обнуляются.
 *
 * Пачка считается во ФРАГМЕНТАХ, а не в наборах: набор тома-скана бывает на десятки тысяч строк, и
 * пачка в наборах не ограничивала бы стейтмент. Стейтмент берёт наборы по возрасту, пока сумма их
 * фрагментов не достигнет batchSize (первый набор — всегда), и возвращает число удалённых фрагментов:
 * неполная пачка, как и у остальных политик, значит «кандидаты кончились».
 */
const CHUNK_SETS_TABLE = "knowledge_document_chunk_sets";
/** Сколько наборов стейтмент блокирует за раз: наборы из пары фрагментов тоже не должны тянуть его без конца. */
const CHUNK_SETS_MAX_LOCKED = 1000;

function supersededChunkSetCondition(cutoff: Date): SQL {
  return sql`
    root.created_at < ${cutoff}
    AND root.is_latest = FALSE
    AND (doc.current_revision_id IS NULL OR root.revision_id IS DISTINCT FROM doc.current_revision_id)
    AND NOT EXISTS (
      SELECT 1 FROM knowledge_document_index_state AS state
      WHERE state.chunk_set_id = root.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM knowledge_document_index_revisions AS revision
      WHERE revision.id = root.revision_id
        AND revision.status = 'processing'
        AND revision.created_at > NOW() - INTERVAL '2 days'
    )
  `;
}

async function countSupersededChunkSets(database: RetentionExecutor, params: CountMatchesParams): Promise<number> {
  const query = sql`
    SELECT LEAST(COALESCE(sum(eligible.chunk_count), 0), ${params.cap})::int AS count
    FROM (
      SELECT root.chunk_count
      FROM knowledge_document_chunk_sets AS root
      JOIN knowledge_documents AS doc ON doc.id = root.document_id
      WHERE ${supersededChunkSetCondition(params.cutoff)}
    ) AS eligible
  `;
  return firstCount(await database.execute(query));
}

async function deleteSupersededChunkSets(database: RetentionExecutor, params: DeleteBatchParams): Promise<number> {
  const query = sql`
    WITH locked AS MATERIALIZED (
      SELECT root.id, root.chunk_count, root.created_at
      FROM knowledge_document_chunk_sets AS root
      JOIN knowledge_documents AS doc ON doc.id = root.document_id
      WHERE ${supersededChunkSetCondition(params.cutoff)}
      ORDER BY root.created_at, root.id
      FOR UPDATE OF root SKIP LOCKED
      LIMIT ${CHUNK_SETS_MAX_LOCKED}
    ), candidates AS MATERIALIZED (
      SELECT ranked.id
      FROM (
        SELECT
          locked.id,
          sum(locked.chunk_count) OVER (ORDER BY locked.created_at, locked.id) - locked.chunk_count AS chunks_before
        FROM locked
      ) AS ranked
      WHERE ranked.chunks_before < ${params.batchSize}
    ), deleted AS (
      DELETE FROM knowledge_document_chunk_sets AS root
      USING candidates
      WHERE root.id = candidates.id
      RETURNING root.chunk_count
    )
    SELECT COALESCE(sum(deleted.chunk_count), 0)::int AS affected FROM deleted
  `;
  return firstAffected(await database.execute(query));
}

/**
 * Запуски сценариев и их шаги: возраст строки ничего не говорит о том, нужна ли она, — ждущий
 * запуск может простоять долго и читает свои шаги. Поэтому отбор идёт только по запускам в
 * конечном статусе и по времени их завершения. Шаги обнуляются в `'{}'`, а не в NULL: колонки
 * входа и выхода у шагов NOT NULL, и читатели ждут объект.
 */
const WORKFLOW_RUNS_TABLE = "agent_workflow_runs";
const WORKFLOW_RUN_STEPS_TABLE = "agent_workflow_run_steps";
/** Конечные статусы запуска сценария (agentWorkflowRunStatuses монолита). */
const finishedWorkflowRun = (alias: string) =>
  sql`${sql.identifier(alias)}.status IN ('success', 'error', 'cancelled')`;

function workflowRunCondition(cutoff: Date, resumeFrom?: string): SQL {
  return sql`
    run.finished_at < ${cutoff}
    AND ${finishedWorkflowRun("run")}${resumeFrom ? sql` AND run.finished_at >= ${resumeFrom}` : sql``}
  `;
}

function filledStepColumns(columns: string[]): SQL {
  return sql.join(
    columns.map((column) => sql`step.${sql.identifier(column)} <> '{}'::jsonb`),
    sql` OR `,
  );
}

async function countFinishedWorkflowRuns(database: RetentionExecutor, params: CountMatchesParams): Promise<number> {
  const query = sql`
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM agent_workflow_runs AS run WHERE ${workflowRunCondition(params.cutoff)} LIMIT ${params.cap}
    ) AS sub
  `;
  return firstCount(await database.execute(query));
}

async function deleteFinishedWorkflowRuns(database: RetentionExecutor, params: DeleteBatchParams): Promise<BatchProgress> {
  const query = sql`
    WITH picked AS MATERIALIZED (
      SELECT run.id AS pk, run.finished_at AS at FROM agent_workflow_runs AS run
      WHERE ${workflowRunCondition(params.cutoff, params.resumeFrom)}
      ORDER BY run.finished_at LIMIT ${params.batchSize}
      FOR UPDATE OF run SKIP LOCKED
    ), affected_rows AS (
      DELETE FROM agent_workflow_runs AS run USING picked
      WHERE run.id = picked.pk AND ${finishedWorkflowRun("run")}
      RETURNING 1
    )
    SELECT (SELECT count(*)::int FROM affected_rows) AS affected, (SELECT max(at)::text FROM picked) AS resume_from
  `;
  return batchProgress(await database.execute(query));
}

async function countFilledWorkflowRunSteps(
  database: RetentionExecutor,
  params: CountMatchesParams & { columns: string[] },
): Promise<number> {
  const query = sql`
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM agent_workflow_runs AS run
      JOIN agent_workflow_run_steps AS step ON step.run_id = run.id
      WHERE ${workflowRunCondition(params.cutoff)} AND (${filledStepColumns(params.columns)})
      LIMIT ${params.cap}
    ) AS sub
  `;
  return firstCount(await database.execute(query));
}

async function stripFinishedWorkflowRunSteps(database: RetentionExecutor, params: StripBatchParams): Promise<BatchProgress> {
  const setList = sql.join(
    params.columns.map((column) => sql`${sql.identifier(column)} = '{}'::jsonb`),
    sql`, `,
  );
  const query = sql`
    WITH picked AS MATERIALIZED (
      SELECT step.id AS pk, run.finished_at AS at
      FROM agent_workflow_runs AS run
      JOIN agent_workflow_run_steps AS step ON step.run_id = run.id
      WHERE ${workflowRunCondition(params.cutoff, params.resumeFrom)} AND (${filledStepColumns(params.columns)})
      ORDER BY run.finished_at LIMIT ${params.batchSize}
    ), affected_rows AS (
      UPDATE agent_workflow_run_steps AS target SET ${setList}
      FROM picked WHERE target.id = picked.pk
      RETURNING 1
    )
    SELECT (SELECT count(*)::int FROM affected_rows) AS affected, (SELECT max(at)::text FROM picked) AS resume_from
  `;
  return batchProgress(await database.execute(query));
}

/**
 * Прогоны стадий приёма — состояние конвейера: следующая стадия читает output_ref предыдущей, повтор
 * документа в «ошибке» или «требует внимания» переоткрывает прежний прогон с чекпойнтом страниц.
 * Удаляются только закончившиеся прогоны документов, обработка которых закончена окончательно.
 */
const INGEST_STAGE_RUNS_TABLE = "ingest_stage_runs";

function finishedIngestStageRunCondition(cutoff: Date, resumeFrom?: string): SQL {
  return sql`
    run.finished_at < ${cutoff}
    AND run.status IN ('succeeded', 'failed', 'canceled')${resumeFrom ? sql` AND run.finished_at >= ${resumeFrom}` : sql``}
    AND EXISTS (
      SELECT 1 FROM ingest_sources AS source
      WHERE source.id = run.source_id
        AND source.status IN ('ready', 'ready_with_quality_notes', 'canceled', 'superseded')
    )
  `;
}

async function countFinishedIngestStageRuns(database: RetentionExecutor, params: CountMatchesParams): Promise<number> {
  const query = sql`
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM ingest_stage_runs AS run WHERE ${finishedIngestStageRunCondition(params.cutoff)} LIMIT ${params.cap}
    ) AS sub
  `;
  return firstCount(await database.execute(query));
}

async function deleteFinishedIngestStageRuns(database: RetentionExecutor, params: DeleteBatchParams): Promise<BatchProgress> {
  const query = sql`
    WITH picked AS MATERIALIZED (
      SELECT run.id AS pk, run.finished_at AS at FROM ingest_stage_runs AS run
      WHERE ${finishedIngestStageRunCondition(params.cutoff, params.resumeFrom)}
      ORDER BY run.finished_at LIMIT ${params.batchSize}
      FOR UPDATE OF run SKIP LOCKED
    ), affected_rows AS (
      DELETE FROM ingest_stage_runs AS run USING picked
      WHERE run.id = picked.pk AND run.status IN ('succeeded', 'failed', 'canceled')
      RETURNING 1
    )
    SELECT (SELECT count(*)::int FROM affected_rows) AS affected, (SELECT max(at)::text FROM picked) AS resume_from
  `;
  return batchProgress(await database.execute(query));
}

/**
 * Боевое хранилище поверх drizzle. Имена таблиц/колонок берутся ТОЛЬКО из реестра
 * в коде, но всё равно квотируются через sql.identifier (никакого пользовательского
 * ввода в идентификаторах).
 */
export function createPgRetentionStore(
  database: RetentionExecutor = db as unknown as RetentionExecutor,
): RetentionStore {
  const equalsFragment = (equalsFilter?: ColumnEquals) =>
    equalsFilter ? sql` AND ${sql.identifier(equalsFilter.column)} = ${equalsFilter.value}` : sql``;
  // Параметр без типа: PostgreSQL выводит его из колонки, поэтому текст отметки сравнивается точно.
  const resumeFragment = (timeId: ReturnType<typeof sql.identifier>, resumeFrom?: string) =>
    resumeFrom ? sql` AND ${timeId} >= ${resumeFrom}` : sql``;

  return {
    async countMatches({ table, timeColumn, cutoff, requireNonNullAny, equalsFilter, cap }) {
      if (isChatReplayRetentionTable(table)) {
        return countChatReplayRows(database, table, cutoff, cap);
      }
      if (table === CHUNK_SETS_TABLE) {
        return countSupersededChunkSets(database, { table, timeColumn, cutoff, cap });
      }
      if (table === WORKFLOW_RUNS_TABLE) {
        return countFinishedWorkflowRuns(database, { table, timeColumn, cutoff, cap });
      }
      if (table === WORKFLOW_RUN_STEPS_TABLE) {
        return countFilledWorkflowRunSteps(database, {
          table,
          timeColumn,
          cutoff,
          cap,
          columns: requireNonNullAny ?? ["input_payload", "output_payload"],
        });
      }
      if (table === INGEST_STAGE_RUNS_TABLE) {
        return countFinishedIngestStageRuns(database, { table, timeColumn, cutoff, cap });
      }
      if (isCascadeCleanupRoot(table)) {
        return countCascadeSafeRoots(database, {
          table,
          timeColumn,
          cutoff,
          requireNonNullAny,
          equalsFilter,
          cap,
        });
      }
      const tableId = sql.identifier(table);
      const timeId = sql.identifier(timeColumn);
      const equals = equalsFragment(equalsFilter);
      const nonNull =
        requireNonNullAny && requireNonNullAny.length > 0
          ? sql` AND (${sql.join(
              requireNonNullAny.map((column) => sql`${sql.identifier(column)} IS NOT NULL`),
              sql` OR `,
            )})`
          : sql``;
      const query = sql`SELECT count(*)::int AS count FROM (SELECT 1 FROM ${tableId} WHERE ${timeId} < ${cutoff}${equals}${nonNull} LIMIT ${cap}) AS sub`;
      return firstCount(await database.execute(query));
    },

    async drainChildrenBatch({ table, timeColumn, pkColumn, cutoff, equalsFilter, batchSize }) {
      if (table !== "agents") {
        throw new Error(`pg retention: drainChildrenBatch поддерживает только assistants, получена таблица "${table}"`);
      }
      return drainAssistantChatSessions(database, {
        table,
        timeColumn,
        pkColumn,
        cutoff,
        equalsFilter,
        batchSize,
      });
    },

    async deleteBatch({ table, timeColumn, pkColumn, cutoff, equalsFilter, batchSize, resumeFrom }) {
      if (isChatReplayRetentionTable(table)) {
        return deleteChatReplayRows(database, table, cutoff, batchSize);
      }
      if (table === CHUNK_SETS_TABLE) {
        return deleteSupersededChunkSets(database, { table, timeColumn, pkColumn, cutoff, batchSize });
      }
      if (table === WORKFLOW_RUNS_TABLE) {
        return deleteFinishedWorkflowRuns(database, { table, timeColumn, pkColumn, cutoff, batchSize, resumeFrom });
      }
      if (table === INGEST_STAGE_RUNS_TABLE) {
        return deleteFinishedIngestStageRuns(database, { table, timeColumn, pkColumn, cutoff, batchSize, resumeFrom });
      }
      if (isCascadeCleanupRoot(table)) {
        return deleteCascadeSafeRoots(database, {
          table,
          timeColumn,
          pkColumn,
          cutoff,
          equalsFilter,
          batchSize,
        });
      }
      const tableId = sql.identifier(table);
      const timeId = sql.identifier(timeColumn);
      const pkId = sql.identifier(pkColumn);
      const equals = equalsFragment(equalsFilter);
      const resume = resumeFragment(timeId, resumeFrom);
      const query = sql`
        WITH picked AS MATERIALIZED (
          SELECT ${pkId} AS pk, ${timeId} AS at FROM ${tableId}
          WHERE ${timeId} < ${cutoff}${equals}${resume}
          ORDER BY ${timeId} LIMIT ${batchSize}
        ), affected_rows AS (
          DELETE FROM ${tableId} USING picked WHERE ${tableId}.${pkId} = picked.pk RETURNING 1
        )
        SELECT (SELECT count(*)::int FROM affected_rows) AS affected, (SELECT max(at)::text FROM picked) AS resume_from
      `;
      return batchProgress(await database.execute(query));
    },

    async stripBatch({ table, timeColumn, pkColumn, columns, cutoff, equalsFilter, batchSize, resumeFrom }) {
      if (table === WORKFLOW_RUN_STEPS_TABLE) {
        return stripFinishedWorkflowRunSteps(database, {
          table,
          timeColumn,
          pkColumn,
          columns,
          cutoff,
          batchSize,
          resumeFrom,
        });
      }
      const tableId = sql.identifier(table);
      const timeId = sql.identifier(timeColumn);
      const pkId = sql.identifier(pkColumn);
      const equals = equalsFragment(equalsFilter);
      const setList = sql.join(
        columns.map((column) => sql`${sql.identifier(column)} = NULL`),
        sql`, `,
      );
      const nonNull = sql.join(
        columns.map((column) => sql`${sql.identifier(column)} IS NOT NULL`),
        sql` OR `,
      );
      const resume = resumeFragment(timeId, resumeFrom);
      const query = sql`
        WITH picked AS MATERIALIZED (
          SELECT ${pkId} AS pk, ${timeId} AS at FROM ${tableId}
          WHERE ${timeId} < ${cutoff}${equals}${resume} AND (${nonNull})
          ORDER BY ${timeId} LIMIT ${batchSize}
        ), affected_rows AS (
          UPDATE ${tableId} SET ${setList} FROM picked WHERE ${tableId}.${pkId} = picked.pk RETURNING 1
        )
        SELECT (SELECT count(*)::int FROM affected_rows) AS affected, (SELECT max(at)::text FROM picked) AS resume_from
      `;
      return batchProgress(await database.execute(query));
    },
  };
}
