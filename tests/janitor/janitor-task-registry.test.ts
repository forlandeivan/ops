import { describe, expect, it } from "vitest";

import { JANITOR_TASKS, getJanitorTask, operationsOf } from "../../server/janitor/janitor-task-registry";
import { cleanupActions, cleanupCategories } from "@shared/cleanup-policies";

describe("janitor task registry", () => {
  it("resolves previously saved cleanup keys to the current policy", () => {
    expect(getJanitorTask("pg.assistant_execution_steps.payloads")?.key).toBe("pg.agent_response_execution_steps.payloads");
    expect(getJanitorTask("pg.assistant_executions")?.key).toBe("pg.agent_response_executions");
    expect(getJanitorTask("pg.assistant_workflow_run_events")?.key).toBe("pg.agent_workflow_run_events");
    expect(getJanitorTask("pg.assistants.archived")?.key).toBe("pg.agents.archived");
  });

  it("has at least one task and unique keys", () => {
    expect(JANITOR_TASKS.length).toBeGreaterThan(0);
    const keys = JANITOR_TASKS.map((task) => task.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("every task and its operations are well-formed", () => {
    for (const task of JANITOR_TASKS) {
      expect(cleanupCategories).toContain(task.category);
      expect(task.defaultRetentionDays).toBeGreaterThan(0);
      expect(task.defaultBatchSize).toBeGreaterThan(0);
      expect(task.intervalMinutes).toBeGreaterThan(0);
      for (const op of operationsOf(task)) {
        expect(op.table.length).toBeGreaterThan(0);
        expect(op.timeColumn.length).toBeGreaterThan(0);
        expect(op.pkColumn.length).toBeGreaterThan(0);
        expect(cleanupActions).toContain(op.action);
        if (op.action === "strip_columns") {
          expect(op.strippedColumns.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("enables exactly the expected policies by default; opt-in coverage stays off", () => {
    const enabled = JANITOR_TASKS.filter((task) => task.defaultEnabled).map((task) => task.key).sort();
    expect(enabled).toEqual(
      [
        // поглощённые legacy-джобы — сохраняют прежнее поведение (уже чистили до janitor)
        "pg.agent_response_executions",
        "pg.scheduled_task_runs",
        "pg.scheduled_task_audit",
        // Просмотры переписки администраторами (0473 монолита): след растёт с каждым открытием сессии — 365 дней из коробки.
        "pg.admin_chat_view_audit",
        "pg.document_revisions.autosave",
        "pg.system_notification_logs",
        "s3.chat_attachments.drafts",
        "pg.chat_queued_messages",
        "pg.chat_turn_receipts",
        // C12: рабочие файлы конвейера приёма (ingest/) — новые объекты, чистятся из коробки;
        // оригиналы и canonical/ политика не затрагивает (префикс-гард в ops-сторе).
        "s3.ingest_sources.workdir",
        // E13: кадры видео (frames/) — 30 дней с автоудалением, пересчёт из оригинала
        // по требованию; сверка файлов-сирот остаётся opt-in (sensitive).
        "s3.ingest_frames",
        // журнал запусков агента (eec6aabb): новые таблицы, но включены по умолчанию намеренно —
        // debug-трейс содержит тексты документов пользователей (strip через 7д = privacy-by-default),
        // а строки запуска удаляются через 90д, чтобы журнал не рос неограниченно. summary-логи
        // (pg.agent_execution_events.logs) оставлены opt-in.
        "pg.agent_execution_events.debug_payloads",
        "pg.agent_executions",
        // Сессии агента (SEC-08.2): срок раньше стоял в «Настройках агента» и действовал всегда;
        // теперь он здесь — лента 14 дней, рабочие папки 7 дней.
        "pg.agent_sessions",
        "agent.session_folders",
        "pg.generation_pulse_minutes",
        "pg.generation_pulse_hours",
        "pg.generation_pulse_batches",
        // Пространства, поставленные на удаление (0458): политика касается только пространств,
        // которые человек явно поставил на удаление, поэтому включена из коробки.
        "pg.workspaces.pending_deletion",
        // Следы публичного API: до 1.1.0 их не чистила ни одна политика, поэтому реестр
        // заданий и ключи повтора росли бессрочно. Включены из коробки — удаляются только
        // задания старше 90 дней (вызывающий их уже не опрашивает) и УЖЕ истёкшие ключи
        // повтора вместе с сохранёнными телами ответов.
        "pg.public_api_jobs",
        "pg.public_api_idempotency_keys",
        // Суточные вёдра учёта вызовов (a7bf4731): агрегат, а не сырой лог, поэтому срок
        // длинный — 400 дней закрывают вопрос «кто ходил прошлой осенью» с запасом на год.
        "pg.public_api_usage_day",
        // Проверка достоверности ответов (f97938e5): детализация утверждений — 90 дней, строки
        // проверок — 400 дней под статистику, выполненные задания очереди — 7 дней.
        "pg.chat_answer_quality.claims",
        "pg.chat_answer_quality",
        "pg.chat_answer_quality_jobs",
        // Журнал приёма документов (волна 2): попытки стадий и карантин — append-only таблицы,
        // без уборки росли бы бессрочно; в error_tail лежат машинные хвосты ошибок.
        "pg.ingest_stage_attempts",
        "pg.ingest_dead_letters",
        // Постраничная детализация журнала приёма (волна 3): 30 дней, не дольше попыток.
        "pg.ingest_unit_outcomes",
        // Суточные агрегаты журнала приёма (волна 5): сводные числа, 400 дней, как у учёта публичного API.
        "pg.ingest_stage_stats_day",
        "pg.notification_inbox.archived",
        // Журнал действий участников (0397): строка на действие, без уборки рос бы бессрочно; 400 дней —
        // решение владельца, отчёт за год с запасом.
        "pg.user_action_events",
        // История синхронизации корпоративного каталога — 90 дней.
        "pg.directory_sync_events",
        // Журнал «Защиты данных» (0422) — 180 дней; фрагменты-доказательства (0426) стираются через 30 дней.
        "pg.data_protection_events",
        "pg.data_protection_events.evidence",
        // Прежние «удалённые» чаты (#224): пользователь считал их удалёнными.
        "pg.chat_sessions",
        // Журналы, которые без уборки росли бессрочно (решение владельца 03.12.2026): тяжёлые поля
        // шагов LLM — 30 дней, события сценариев — 90, входы и выходы шагов сценариев — 60,
        // завершённые запуски сценариев — 365, «Спросить ИИ» — 180, завершённые стадии приёма — 30.
        "pg.agent_response_execution_steps.payloads",
        "pg.agent_workflow_run_events",
        "pg.agent_workflow_run_steps.payloads",
        "pg.agent_workflow_runs",
        "pg.knowledge_base_ask_ai_runs",
        // Подробный журнал поиска по базам знаний (находка DevOps 04.12.2026: 135 ГБ на 164 тыс. строк) — 7 дней.
        "pg.knowledge_base_ask_ai_runs.debug",
        "pg.ingest_stage_runs",
        // Устройства и сопряжение приложений: включены в реестре раньше, ожидание теста не было обновлено.
        "pg.device_commands",
        "pg.device_pairings",
        "pg.app_pairings",
      ].sort(),
    );
    // примеры нового покрытия — выключены по умолчанию
    expect(getJanitorTask("pg.asr_executions.logs")?.defaultEnabled).toBe(false);
    expect(getJanitorTask("pg.mcp_execution_logs")?.defaultEnabled).toBe(false);
    // Прежние «удалённые» чаты (#224) стираются из коробки: пользователь считал их удалёнными.
    expect(getJanitorTask("pg.chat_sessions")?.defaultEnabled).toBe(true);
    expect(getJanitorTask("pg.chat_sessions")?.defaultRetentionDays).toBe(1);
    // новые storage-политики по типу — выключены (opt-in)
    expect(getJanitorTask("s3.chat_attachments.audio_video")?.defaultEnabled).toBe(false);
    expect(getJanitorTask("s3.chat_attachments.other")?.defaultEnabled).toBe(false);
  });

  it("enables directory sync event retention for 90 days by occurrence time", () => {
    expect(getJanitorTask("pg.directory_sync_events")).toMatchObject({
      category: "events",
      storage: "postgres",
      action: "delete_rows",
      table: "directory_sync_events",
      timeColumn: "occurred_at",
      defaultEnabled: true,
      defaultRetentionDays: 90,
    });
  });

  it("exposes exactly two policies per heavy domain (logs + run rows)", () => {
    const byCategory = (category: string) => JANITOR_TASKS.filter((task) => task.category === category);
    // В категории llm живут и политики проверки достоверности — домен запусков ассистента считаем по его таблицам.
    expect(byCategory("llm").filter((task) => task.table.startsWith("agent_response_execution"))).toHaveLength(2);
    expect(byCategory("asr")).toHaveLength(2);
  });

  it("registers ingest journal retention policies (knowledge category)", () => {
    for (const [key, table, batchSize, intervalMinutes] of [
      ["pg.ingest_stage_attempts", "ingest_stage_attempts", 2000, 360],
      ["pg.ingest_dead_letters", "ingest_dead_letters", 500, 1440],
    ] as const) {
      const policy = getJanitorTask(key);
      expect(policy, key).toMatchObject({
        category: "knowledge",
        storage: "postgres",
        action: "delete_rows",
        table,
        timeColumn: "created_at",
        defaultRetentionDays: 90,
        defaultEnabled: true,
        sensitive: true,
        defaultBatchSize: batchSize,
        intervalMinutes,
      });
    }
  });

  it("registers the ingest journal daily stats policy (400 days by day)", () => {
    expect(getJanitorTask("pg.ingest_stage_stats_day")).toMatchObject({
      category: "knowledge",
      action: "delete_rows",
      table: "ingest_stage_stats_day",
      timeColumn: "day",
      defaultRetentionDays: 400,
      defaultEnabled: true,
      sensitive: false,
    });
  });

  it("unit outcomes live no longer than stage attempts by default", () => {
    const units = getJanitorTask("pg.ingest_unit_outcomes");
    const attempts = getJanitorTask("pg.ingest_stage_attempts");
    expect(units).toMatchObject({
      category: "knowledge",
      action: "delete_rows",
      table: "ingest_unit_outcomes",
      timeColumn: "created_at",
      defaultRetentionDays: 30,
      defaultEnabled: true,
      sensitive: true,
      defaultBatchSize: 5000,
      intervalMinutes: 60,
      retentionNotLongerThan: "pg.ingest_stage_attempts",
    });
    expect(units!.defaultRetentionDays).toBeLessThanOrEqual(attempts!.defaultRetentionDays);
  });

  it("every retentionNotLongerThan points to an existing policy", () => {
    for (const task of JANITOR_TASKS) {
      if (task.retentionNotLongerThan) {
        expect(getJanitorTask(task.retentionNotLongerThan), task.key).toBeDefined();
      }
    }
  });

  it("merges both ASR log locations into a single log policy", () => {
    const asrLogs = getJanitorTask("pg.asr_executions.logs");
    expect(asrLogs?.action).toBe("strip_columns");
    expect(asrLogs?.strippedColumns).toEqual(["pipeline_events"]);
    const tables = operationsOf(asrLogs!).map((op) => op.table);
    expect(tables).toEqual(["asr_executions", "asr_execution_events"]);
  });

  it("ships the LLM log-stripping policy", () => {
    const llm = getJanitorTask("pg.agent_response_execution_steps.payloads");
    expect(llm?.action).toBe("strip_columns");
    expect(llm?.strippedColumns).toContain("input_payload");
  });

  it("splits run-row deletion into separate, sensitive, cascade-aware policies", () => {
    const llmRows = getJanitorTask("pg.agent_response_executions");
    const asrRows = getJanitorTask("pg.asr_executions");
    for (const policy of [llmRows, asrRows]) {
      expect(policy?.action).toBe("delete_rows");
      expect(policy?.sensitive).toBe(true);
      expect(policy?.cascadeNote).toBeTruthy();
    }
  });

  it("scopes autosave revision cleanup with an equality filter", () => {
    const autosave = getJanitorTask("pg.document_revisions.autosave");
    expect(autosave?.action).toBe("delete_rows");
    expect(autosave?.equalsFilter).toEqual({ column: "source", value: "autosave" });
  });

  it("keeps video frames retention (E13) enabled by default", () => {
    const frames = getJanitorTask("s3.ingest_frames");
    expect(frames?.storage).toBe("s3");
    expect(frames?.table).toBe("ingest_sources");
    expect(frames?.timeColumn).toBe("terminal_at");
    expect(frames?.defaultEnabled).toBe(true);
    expect(frames?.defaultRetentionDays).toBe(30);
  });

  // Одна сверка хранилища с базой заменила четыре сверки по отдельным папкам: карта
  // владения (shared/storage-ownership.ts) описывает все папки бакета пространства.
  it("registers a single storage orphan reconcile instead of per-prefix reconciles", () => {
    for (const legacyKey of [
      "s3.json_imports.stale",
      "s3.legacy_imports.orphans",
      "s3.ingest.orphans",
      "s3.canonical.orphans",
      "s3.chat_feedback_attachments.orphans",
    ]) {
      expect(getJanitorTask(legacyKey)).toBeUndefined();
    }

    const orphans = getJanitorTask("s3.storage.orphans");
    expect(orphans?.category).toBe("storage");
    expect(orphans?.storage).toBe("s3_reconcile");
    expect(orphans?.action).toBe("delete_object");
    expect(orphans?.table).toBe("storage_orphan_objects");
    expect(orphans?.virtualTable).toBe(true);
    expect(orphans?.timeColumn).toBe("last_modified");
    expect(orphans?.defaultEnabled).toBe(false);
    expect(orphans?.sensitive).toBe(true);
    expect(orphans?.defaultRetentionDays).toBe(7);
    expect(orphans?.defaultBatchSize).toBeLessThanOrEqual(1000);
    expect(orphans?.backgroundRun).toBe(true);
    expect(orphans?.cascadeNote).toBeTruthy();

    const reconciles = JANITOR_TASKS.filter((task) => task.storage === "s3_reconcile").map((task) => task.key);
    expect(reconciles).toEqual(["s3.storage.orphans"]);
  });

  it("runs only the storage reconcile in background", () => {
    const background = JANITOR_TASKS.filter((task) => task.backgroundRun).map((task) => task.key);
    expect(background).toEqual(["s3.storage.orphans"]);
  });

  // Флаг synthetic-имени не должен стать лазейкой «пометил и не думаю»: им закрываются
  // только реконсиляции без строки-владельца. У задач с живой таблицей флага нет —
  // иначе контракт «реестр ↔ shared/schema» перестанет ловить у них переименование колонок.
  it("marks a synthetic table only for storage reconcile without an owner row", () => {
    for (const task of JANITOR_TASKS) {
      if (!task.virtualTable) {
        continue;
      }
      expect(task.storage).toBe("s3_reconcile");
    }
    expect(getJanitorTask("s3.chat_attachments.other")?.virtualTable).toBe(false);
    expect(getJanitorTask("qdrant.orphaned_collections")?.virtualTable).toBe(false);
  });

  it("covers knowledge-base indexing history (knowledge category, disabled by default)", () => {
    const history = getJanitorTask("pg.knowledge_base_indexing_actions");
    expect(history?.category).toBe("knowledge");
    expect(history?.action).toBe("delete_rows");
    expect(history?.timeColumn).toBe("created_at");
    expect(history?.defaultEnabled).toBe(false);
    expect(getJanitorTask("pg.knowledge_base_indexing_jobs")).toBeUndefined();
  });

  it("registers superseded chunk sets cleanup: off by default, synchronous, batch counted in chunks", () => {
    // Первую уборку большой установки администратор запускает сам; отбор и пачку ведёт ops.
    expect(getJanitorTask("pg.knowledge_document_chunk_sets.superseded")).toMatchObject({
      category: "knowledge",
      action: "delete_rows",
      table: "knowledge_document_chunk_sets",
      timeColumn: "created_at",
      equalsFilter: { column: "is_latest", value: "false" },
      defaultEnabled: false,
      defaultRetentionDays: 7,
      defaultBatchSize: 10_000,
      intervalMinutes: 30,
      sensitive: true,
      backgroundRun: false,
      storage: "postgres",
    });
  });

  it("registers the Qdrant orphaned-collections GC policy (vector category, opt-in, sensitive)", () => {
    const gc = getJanitorTask("qdrant.orphaned_collections");
    expect(gc?.storage).toBe("qdrant");
    expect(gc?.category).toBe("vector");
    expect(gc?.action).toBe("delete_collection");
    expect(gc?.defaultEnabled).toBe(false);
    expect(gc?.sensitive).toBe(true);
    expect(gc?.defaultRetentionDays).toBeGreaterThan(0);
    expect(cleanupCategories).toContain("vector");
    expect(cleanupActions).toContain("delete_collection");
  });

  it("groups assistant/chat purges under the 'assistants' category", () => {
    expect(cleanupCategories).toContain("agents");
    const keys = JANITOR_TASKS.filter((task) => task.category === "agents")
      .map((task) => task.key)
      .sort();
    expect(keys).toEqual(["pg.agents.archived", "pg.chat_sessions"]);
  });

  it("registers archived-assistant purge (assistants category, opt-in, sensitive, status-filtered)", () => {
    const archived = getJanitorTask("pg.agents.archived");
    expect(archived?.category).toBe("agents");
    expect(archived?.action).toBe("delete_rows");
    expect(archived?.table).toBe("agents");
    expect(archived?.timeColumn).toBe("updated_at");
    expect(archived?.equalsFilter).toEqual({ column: "status", value: "archived" });
    expect(archived?.defaultEnabled).toBe(false);
    expect(archived?.sensitive).toBe(true);
    expect(archived?.cascadeNote).toBeTruthy();
  });

  it("cleans expired tokens and sessions in a single policy with correct keys", () => {
    const policy = getJanitorTask("pg.expired_tokens_sessions");
    expect(policy?.category).toBe("tokens");
    const ops = operationsOf(policy!);
    expect(ops.map((op) => op.table)).toEqual([
      "email_confirmation_tokens",
      "password_reset_tokens",
      "session",
    ]);
    const sessionOp = ops.find((op) => op.table === "session");
    expect(sessionOp?.pkColumn).toBe("sid");
    expect(sessionOp?.timeColumn).toBe("expire");
    expect(getJanitorTask("pg.session")).toBeUndefined();
  });
});
