import {
  AI_LOAD_POLICY_KEY,
  AI_LOAD_DEFAULT_RETENTION_DAYS,
  PULSE_BATCH_RETRY_DAYS,
  WORKSPACE_DELETION_DEFAULT_GRACE_DAYS,
  WORKSPACE_DELETION_POLICY_KEY,
  type CleanupAction,
  type CleanupCategory,
} from "@shared/cleanup-policies";

/**
 * Декларативный реестр задач уборки (janitor). Источник правды о наборе ресурсов
 * и дефолтах. Override-ы хранятся в БД (`cleanup_policies`) и мёржатся поверх.
 *
 * Реестр сгруппирован по доменам-владельцам (category): при будущем расколе
 * монолита на сервисы каждый домен заберёт свой срез реестра.
 *
 * Модель: на «тяжёлый» домен — ДВЕ политики: «строки запуска» (delete_rows) и
 * «логи запуска». Одна политика может чистить НЕСКОЛЬКО мест хранения лога через
 * extraOperations (напр. у ASR лог лежит и в колонке pipeline_events, и в таблице
 * asr_execution_events). Сроки/включение задаёт администратор; ниже — дефолты.
 */
export interface JanitorOperation {
  /** Минимальное время жизни служебного ключа для безопасного повтора операции. */
  minimumRetentionDays?: number;
  /** Целевая таблица PostgreSQL. */
  table: string;
  /** Колонка-время для отбора по возрасту (cutoff = now - retentionDays). */
  timeColumn: string;
  /** Первичный ключ для батч-отбора. */
  pkColumn: string;
  action: CleanupAction;
  /** Для action=strip_columns — какие тяжёлые колонки обнулять. */
  strippedColumns: string[];
  /** Доп. условие равенства (напр. source='autosave'); иначе null. */
  equalsFilter: { column: string; value: string } | null;
  /**
   * Двухфазный purge: перед удалением корней дренировать их дочерние chat_sessions
   * порциями по batchSize чатов за стейтмент (фаза A), а корни удалять только когда
   * чатов не осталось (фаза B, batchSize = корней за стейтмент). Ограничивает объём
   * каждого стейтмента независимо от размера каскада одного корня.
   */
  drainChildrenFirst?: boolean;
}

export interface JanitorTaskDefinition {
  /** Стабильный ключ политики, напр. "pg.asr_executions.logs". */
  key: string;
  label: string;
  description: string;
  category: CleanupCategory;
  /** Основная операция политики. */
  action: CleanupAction;
  table: string;
  timeColumn: string;
  pkColumn: string;
  strippedColumns: string[];
  equalsFilter: { column: string; value: string } | null;
  /** Дополнительные операции той же политики (другие таблицы/колонки лога). */
  extraOperations: JanitorOperation[];
  defaultRetentionDays: number;
  defaultEnabled: boolean;
  defaultBatchSize: number;
  /** Как часто задача "созревает" для прогона. */
  intervalMinutes: number;
  /** Чувствительный ресурс (требует подтверждения при включении в UI). */
  sensitive: boolean;
  /** Заметка о каскадных удалениях по FK, если применимо. */
  cascadeNote: string | null;
  /** См. JanitorOperation.drainChildrenFirst (двухфазный purge основной операции). */
  drainChildrenFirst?: boolean;
  /**
   * Хранилище-владелец данных: PostgreSQL (по умолчанию), объектное (S3/MinIO) или
   * векторное (Qdrant). Для "s3" оркестратор использует S3-исполнитель (tasks/s3-retention-task),
   * для "qdrant" — GC осиротевших коллекций (tasks/qdrant-orphan-gc-task),
   * для "s3_reconcile" — сверку содержимого бакетов с базой (tasks/storage-orphan-task),
   * для "agent_session_folders" — вызов сервиса агента через монолит (tasks/agent-session-folders-task),
   * для "workspace_purge" — порционную очистку удаляемых пространств силами монолита
   * (tasks/workspace-purge-task): список таблиц пространства и порядок их очистки знает монолит,
   * а не PG-движок.
   */
  storage?: "postgres" | "s3" | "qdrant" | "s3_reconcile" | "agent_session_folders" | "workspace_purge";
  /** S3: префиксы mime для отбора (напр. ["audio/", "video/"]); пусто — без фильтра по типу. */
  mimePrefixes?: string[];
  /** S3: true — отбирать строки, чей mime НЕ из mimePrefixes (включая mime IS NULL). */
  mimePrefixExclude?: boolean;
  /** S3: колонка, которая должна быть NULL для отбора (напр. message_id для неотправленных черновиков). */
  isNullColumn?: string | null;
  /**
   * `table` — синтетический идентификатор набора объектов в хранилище, а НЕ таблица БД.
   * Ставится только для storage-driven задач (`s3_reconcile`), у которых строки-владельца
   * в базе не осталось или отбор идёт целиком по содержимому хранилища: реконсиляция по
   * префиксу сравнивает бакет сам с собой, PG по этому имени не читается и не пишется.
   * Такие имена не участвуют в контракте «реестр ↔ shared/schema»: миграции под них не
   * заводятся, и таблицы с таким именем в схеме быть не должно. Задачи с реальной
   * таблицей-владельцем (напр. s3.chat_attachments.other) флаг НЕ ставят —
   * контракт обязан ловить у них переименование колонок.
   */
  virtualTable?: boolean;
  /**
   * Прогон идёт в фоне: предпросмотр и ручной запуск отвечают сразу, журнал получает строку
   * со статусом running и обновляет отчёт по ходу. Для долгой сверки хранилища, которая не
   * укладывается в синхронный вызов из админки.
   */
  backgroundRun?: boolean;
  /**
   * Ключ родительской политики, дольше которой эта политика хранить данные не может: строки
   * этой таблицы ссылаются на строки родительской без FK, и более длинный срок оставил бы сирот.
   * Инвариант проверяет единственная точка записи политик — updatePolicy (выключенная политика
   * считается бесконечным сроком).
   */
  retentionNotLongerThan?: string;
}

const DEFAULT_BATCH_SIZE = 500;
/** «Лента сессий агента»: дольше неё рабочие папки сессий храниться не могут. */
export const AGENT_SESSIONS_POLICY_KEY = "pg.agent_sessions";
const DEFAULT_INTERVAL_MINUTES = 360;

function task(
  definition: Partial<JanitorTaskDefinition> &
    Pick<JanitorTaskDefinition, "key" | "label" | "description" | "category" | "action" | "table" | "timeColumn">,
): JanitorTaskDefinition {
  return {
    pkColumn: "id",
    strippedColumns: [],
    equalsFilter: null,
    extraOperations: [],
    defaultRetentionDays: 30,
    defaultEnabled: false,
    defaultBatchSize: DEFAULT_BATCH_SIZE,
    intervalMinutes: DEFAULT_INTERVAL_MINUTES,
    sensitive: false,
    cascadeNote: null,
    storage: "postgres",
    mimePrefixes: [],
    mimePrefixExclude: false,
    isNullColumn: null,
    virtualTable: false,
    backgroundRun: false,
    ...definition,
  };
}

/** Хранилище-владелец задачи (по умолчанию PostgreSQL). */
export function storageOf(task: JanitorTaskDefinition): NonNullable<JanitorTaskDefinition["storage"]> {
  return task.storage ?? "postgres";
}

/** Полный список операций политики (основная + дополнительные). */
export function operationsOf(task: JanitorTaskDefinition): JanitorOperation[] {
  const primary: JanitorOperation = {
    table: task.table,
    timeColumn: task.timeColumn,
    pkColumn: task.pkColumn,
    action: task.action,
    strippedColumns: task.strippedColumns,
    equalsFilter: task.equalsFilter,
    drainChildrenFirst: task.drainChildrenFirst,
  };
  return [primary, ...task.extraOperations];
}

/**
 * Реестр политик. Политика без `defaultEnabled: true` выключена, пока её не включит администратор;
 * журналы, которые без уборки растут бессрочно, включены из коробки (сроки — решение владельца
 * 03.12.2026). Сроки и включение администратор меняет на экране «Политики очистки»; включённая
 * политика чистит по расписанию.
 */
export const JANITOR_TASKS: readonly JanitorTaskDefinition[] = [
  task({
    key: AI_LOAD_POLICY_KEY,
    // 128 active series generate 187,392 minute/hour rows per day. Six-hour sweeps
    // at 50 batches of 500 would leave an ever-growing tail of expired metrics.
    intervalMinutes: 30,
    label: "Метрики AI-нагрузки",
    description: "Срок хранения минутной и часовой статистики AI-сервисов. Применяется также к опубликованным результатам очереди изображений.",
    category: "llm",
    action: "delete_rows",
    table: "generation_pulse_minutes",
    timeColumn: "period",
    extraOperations: [
      { table: "ai_operation_pulse", timeColumn: "period", pkColumn: "id", action: "delete_rows", strippedColumns: [], equalsFilter: null },
      { table: "generation_pulse_hours", timeColumn: "period", pkColumn: "id", action: "delete_rows", strippedColumns: [], equalsFilter: null },
      { table: "generation_pulse_batches", minimumRetentionDays: PULSE_BATCH_RETRY_DAYS, timeColumn: "period", pkColumn: "id", action: "delete_rows", strippedColumns: [], equalsFilter: null },
      { table: "generation_pulse_image_queue", timeColumn: "published_at", pkColumn: "id", action: "delete_rows", strippedColumns: [], equalsFilter: null },
    ],
    defaultEnabled: true,
    defaultRetentionDays: AI_LOAD_DEFAULT_RETENTION_DAYS,
  }),
  // ── LLM ────────────────────────────────────────────────────────────────
  task({
    key: "pg.agent_response_execution_steps.payloads",
    label: "Логи запуска LLM",
    description:
      "Обнуляет тяжёлые данные лога шагов выполнения агента (input_payload / output_payload / diagnostic_info в agent_response_execution_steps) старше срока хранения. Строка запуска и скелет шагов сохраняются.",
    category: "llm",
    action: "strip_columns",
    table: "agent_response_execution_steps",
    timeColumn: "started_at",
    strippedColumns: ["input_payload", "output_payload", "diagnostic_info"],
    defaultEnabled: true,
    defaultRetentionDays: 30,
    sensitive: true,
  }),
  task({
    key: "pg.agent_response_executions",
    label: "Строки запуска LLM (assistant_executions)",
    description:
      "Полностью удаляет строки запуска агента старше срока хранения (каскадно — шаги). Отдельная политика: можно держать выключенной, чтобы строки запуска не удалялись вовсе.",
    category: "llm",
    action: "delete_rows",
    table: "agent_response_executions",
    timeColumn: "started_at",
    defaultEnabled: true,
    defaultRetentionDays: 30,
    sensitive: true,
    cascadeNote: "Каскадно удаляет шаги выполнения (assistant_execution_steps).",
  }),

  // ── Агент (журнал запусков агента) ────────────────────────────────────
  task({
    key: "pg.agent_execution_events.debug_payloads",
    label: "Debug-трейс запусков агента",
    description:
      "Обнуляет полные debug-данные событий журнала запусков агента (payload / truncation в agent_execution_events: LLM-сообщения раундов, скрипты, stdout) старше срока хранения. Скелет событий и summary сохраняются. Содержит тексты документов пользователей.",
    category: "agent",
    action: "strip_columns",
    table: "agent_execution_events",
    timeColumn: "created_at",
    strippedColumns: ["payload", "truncation"],
    defaultEnabled: true,
    defaultRetentionDays: 7,
    sensitive: true,
  }),
  task({
    key: "pg.agent_execution_events.logs",
    label: "Логи запусков агента",
    description:
      "Обнуляет summary событий журнала запусков агента (agent_execution_events) старше срока хранения. Строка запуска и скелет хронологии сохраняются.",
    category: "agent",
    action: "strip_columns",
    table: "agent_execution_events",
    timeColumn: "created_at",
    strippedColumns: ["summary"],
  }),
  task({
    key: "pg.agent_executions",
    label: "Строки запусков агента (agent_executions)",
    description:
      "Полностью удаляет строки журнала запусков агента старше срока хранения (каскадно — события). Отдельная политика: можно держать выключенной.",
    category: "agent",
    action: "delete_rows",
    table: "agent_executions",
    timeColumn: "started_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
    sensitive: true,
    cascadeNote: "Каскадно удаляет события журнала (agent_execution_events).",
  }),
  // Сессии агента (SEC-08.2). Срок хранения раньше стоял в «Настройках агента» и применялся самим сервисом агента;
  // теперь оба срока — здесь. Точки восстановления сервис агента удаляет сразу после конца сессии, без политики.
  task({
    key: AGENT_SESSIONS_POLICY_KEY,
    label: "Лента сессий агента",
    description:
      "Удаляет закончившиеся сессии агента старше срока хранения: ход работы для ленты ответа, команды и остатки точек восстановления. Живые сессии не трогает. Ответы и файлы, выданные в чат, остаются в чате.",
    category: "agent",
    action: "delete_rows",
    table: "agent_sessions",
    timeColumn: "finished_at",
    defaultEnabled: true,
    defaultRetentionDays: 14,
    defaultBatchSize: 200,
    intervalMinutes: 60,
    cascadeNote:
      "Каскадно удаляет события сессии (agent_session_events) и команды; рабочую папку сессии сервис агента убирает следом.",
  }),
  task({
    key: "agent.session_folders",
    label: "Рабочие папки сессий агента",
    description:
      "Удаляет рабочие папки закончившихся сессий агента старше срока хранения: скрипты, черновики и промежуточные файлы. Запись сессии и лента остаются. Файлы, выданные в чат, хранятся отдельно и не затрагиваются. Папки лежат на томе сервиса агента, удаляет их сервис агента по вызову janitor.",
    category: "agent",
    action: "delete_object",
    storage: "agent_session_folders",
    table: "agent_sessions",
    timeColumn: "finished_at",
    defaultEnabled: true,
    defaultRetentionDays: 7,
    defaultBatchSize: 500,
    intervalMinutes: 60,
    retentionNotLongerThan: AGENT_SESSIONS_POLICY_KEY,
  }),

  // ── Рабочие пространства (0458) ─────────────────────────────────────────────
  // Срок хранения политики — это срок восстановления: столько дней пространство, поставленное
  // на удаление, ждёт и может быть возвращено администратором. Политика включена по умолчанию:
  // она касается только пространств, которые человек явно поставил на удаление.
  task({
    key: WORKSPACE_DELETION_POLICY_KEY,
    label: "Пространства, поставленные на удаление",
    description:
      "Окончательно удаляет рабочие пространства, поставленные на удаление, когда истёк срок восстановления, и пространства, удалённые администратором сразу. До истечения срока администратор может вернуть пространство. Очистка идёт порциями: сначала самые большие таблицы пространства, затем само пространство и его файлы. Архивные пространства политика не трогает.",
    category: "content",
    action: "delete_rows",
    storage: "workspace_purge",
    table: "workspaces",
    timeColumn: "lifecycle_changed_at",
    defaultEnabled: true,
    defaultRetentionDays: WORKSPACE_DELETION_DEFAULT_GRACE_DAYS,
    defaultBatchSize: 2000,
    intervalMinutes: 60,
    sensitive: true,
    cascadeNote:
      "Удаляет всё содержимое пространства: чаты, агентов, базы знаний, файлы, историю агента и настройки. Размер батча — строк одной таблицы за запрос. Очистку выполняет платформа по вызову janitor. Действие необратимо; запись о нём остаётся в журнале архивации и удаления.",
  }),

  // ── Проверка достоверности ответов (docs/rag-answer-quality-metrics-strategy-2026-09.md) ──
  task({
    key: "pg.chat_answer_quality.claims",
    label: "Утверждения проверок достоверности",
    description:
      "Обнуляет детализацию утверждений (claims) в проверках достоверности ответов старше срока хранения. Строка проверки, вердикт и оценки сохраняются для статистики.",
    category: "llm",
    action: "strip_columns",
    table: "chat_answer_quality",
    timeColumn: "created_at",
    strippedColumns: ["claims"],
    defaultEnabled: true,
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.chat_answer_quality",
    label: "Строки проверок достоверности (chat_answer_quality)",
    description:
      "Полностью удаляет проверки достоверности ответов старше срока хранения. Суточные срезы (chat_answer_quality_stats_day) не затрагиваются, отметки в сообщениях чата остаются.",
    category: "llm",
    action: "delete_rows",
    table: "chat_answer_quality",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 400,
  }),
  task({
    key: "pg.chat_answer_quality_jobs",
    label: "Выполненные задания проверок достоверности (chat_answer_quality_jobs)",
    description:
      "Удаляет выполненные задания очереди проверки достоверности старше срока хранения. Ожидающие, выполняющиеся и сбойные задания не трогает — их закрывает сам воркер.",
    category: "llm",
    action: "delete_rows",
    table: "chat_answer_quality_jobs",
    timeColumn: "updated_at",
    equalsFilter: { column: "status", value: "done" },
    defaultEnabled: true,
    defaultRetentionDays: 7,
  }),

  // ── ASR ────────────────────────────────────────────────────────────────
  task({
    key: "pg.asr_executions.logs",
    label: "Логи запуска ASR",
    description:
      "Обнуляет тяжёлые данные лога ASR старше срока хранения сразу в двух местах: колонка pipeline_events в asr_executions и details в событиях asr_execution_events. Строки запуска и скелет событий сохраняются.",
    category: "asr",
    action: "strip_columns",
    table: "asr_executions",
    timeColumn: "created_at",
    strippedColumns: ["pipeline_events"],
    extraOperations: [
      {
        table: "asr_execution_events",
        timeColumn: "occurred_at",
        pkColumn: "id",
        action: "strip_columns",
        strippedColumns: ["details"],
        equalsFilter: null,
      },
    ],
  }),
  task({
    key: "pg.asr_executions",
    label: "Строки запуска ASR (asr_executions)",
    description:
      "Полностью удаляет строки запуска ASR старше срока хранения (каскадно — события). Отдельная политика: можно держать выключенной.",
    category: "asr",
    action: "delete_rows",
    table: "asr_executions",
    timeColumn: "created_at",
    defaultRetentionDays: 180,
    sensitive: true,
    cascadeNote: "Каскадно удаляет события ASR (asr_execution_events).",
  }),

  // ── Знания (индексация) ─────────────────────────────────────────────────────
  task({
    key: "pg.knowledge_base_indexing_actions",
    label: "Журнал индексации БЗ (knowledge_base_indexing_actions)",
    description:
      "Удаляет записи журнала индексации баз знаний (история на странице «История индексации») старше срока хранения. На каждую операцию создаётся запись — таблица растёт неограниченно.",
    category: "knowledge",
    action: "delete_rows",
    table: "knowledge_base_indexing_actions",
    timeColumn: "created_at",
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.knowledge_base_ask_ai_runs",
    label: "История ответов по базам знаний (knowledge_base_ask_ai_runs)",
    description:
      "Удаляет записи ответов с поиском по базам знаний (чаты агентов, сценарии, API, RAG-арена) — вопрос, найденные фрагменты, цитаты и журнал поиска — старше срока хранения. Без уборки записи уходили только вместе с базой знаний. Ссылки на удалённые записи у проверок достоверности ответов и результатов экспериментов RAG-арены обнуляются.",
    category: "knowledge",
    action: "delete_rows",
    table: "knowledge_base_ask_ai_runs",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 180,
    defaultBatchSize: 1000,
    sensitive: true,
  }),
  // Отладка поиска — 3/4 веса строки (замер 04.12.2026 на стенде: 50 КБ журнала поиска и по 18 КБ на каждую
  // из двух промежуточных выдач против 0,3 КБ ответа; у заказчика 135 ГБ на 164 тыс. строк). С 04.12.2026 она
  // пишется только в режиме отладки, в RAG-арене и у прогонов с ошибкой (server/lib/rag-debug-log-policy.ts);
  // нужна для разбора свежих ответов — неделя. Строка, итоговая выдача и цитаты остаются до срока основной
  // политики — по ним работает проверка достоверности.
  task({
    key: "pg.knowledge_base_ask_ai_runs.debug",
    label: "Журнал поиска по базам знаний (knowledge_base_ask_ai_runs)",
    description:
      "Обнуляет подробный журнал поиска по базам знаний — журнал шагов поиска и промежуточные выдачи до и после переранжирования (pipeline_log, combined_results_before_rerank, combined_results_after_rerank) — старше срока хранения. Вопрос, ответ, итоговые фрагменты и цитаты сохраняются до срока политики «История ответов по базам знаний». Подробный журнал пишется только в режиме отладки, в RAG-арене и у прогонов с ошибкой. Освобождённое место переиспользуется таблицей; вернуть его диску — разовой упаковкой таблицы силами администратора базы.",
    category: "knowledge",
    action: "strip_columns",
    table: "knowledge_base_ask_ai_runs",
    timeColumn: "created_at",
    strippedColumns: ["pipeline_log", "combined_results_before_rerank", "combined_results_after_rerank"],
    defaultEnabled: true,
    defaultRetentionDays: 7,
    // Строки тяжёлые (у заказчика ~0,8 МБ): порция меньше, чем у удаления, чтобы стейтмент был коротким.
    defaultBatchSize: 200,
    sensitive: true,
  }),
  // Журнал приёма документов (волна 2 журнала для администратора): история попыток стадий и
  // карантин. Обе таблицы append-only и без уборки росли бы бессрочно; в error_tail лежат
  // машинные хвосты ошибок — поэтому политики чувствительные и включены из коробки.
  task({
    key: "pg.ingest_stage_attempts",
    label: "Журнал приёма: попытки стадий (ingest_stage_attempts)",
    description:
      "Удаляет записи о попытках стадий конвейера приёма документов старше срока хранения. Это история для экрана «Обработка документов»: какая стадия сколько раз запускалась, чем закончилась и сколько длилась. Состояние обработки документов уборка не меняет.",
    category: "knowledge",
    action: "delete_rows",
    table: "ingest_stage_attempts",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
    defaultBatchSize: 2000,
    intervalMinutes: 360,
    sensitive: true,
  }),
  task({
    key: "pg.ingest_unit_outcomes",
    label: "Журнал приёма: исходы страниц (ingest_unit_outcomes)",
    description:
      "Удаляет постраничную детализацию журнала приёма — исходы страниц, изображений и листов книг — старше срока хранения. Это карта страниц на экране «Обработка документов»; после уборки у документа остаётся сводка по стадиям. Срок не может быть больше срока политики «Журнал приёма: попытки стадий».",
    category: "knowledge",
    action: "delete_rows",
    table: "ingest_unit_outcomes",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 30,
    defaultBatchSize: 5000,
    intervalMinutes: 60,
    sensitive: true,
    retentionNotLongerThan: "pg.ingest_stage_attempts",
  }),
  // Прогоны стадий приёма — состояние конвейера, а не только журнал: следующая стадия читает
  // output_ref предыдущей, повтор документа в «ошибке» или «требует внимания» переоткрывает прежний
  // прогон с сохранённым чекпойнтом страниц. Поэтому отбор в ops свой (tasks/pg-retention-task.ts):
  // удаляются только закончившиеся прогоны документов, обработка которых закончена окончательно
  // (готов, готов с замечаниями, отменён, заменён). Попытки стадий ссылаются на прогон без FK и
  // журнал показывает их и без прогона.
  task({
    key: "pg.ingest_stage_runs",
    label: "Журнал приёма: завершённые стадии (ingest_stage_runs)",
    description:
      "Удаляет записи о стадиях обработки документов, которые закончились раньше срока хранения, — только у документов, обработка которых завершена: готов, готов с замечаниями, отменён или заменён новой версией. Документы с ошибкой и требующие внимания не затрагиваются, их можно повторить с сохранённого места. Сами документы, их текст и фрагменты не меняются.",
    category: "knowledge",
    action: "delete_rows",
    table: "ingest_stage_runs",
    timeColumn: "finished_at",
    defaultEnabled: true,
    defaultRetentionDays: 30,
    defaultBatchSize: 2000,
    sensitive: true,
  }),
  task({
    key: "pg.ingest_stage_stats_day",
    label: "Журнал приёма: суточная статистика (ingest_stage_stats_day)",
    description:
      "Удаляет суточные агрегаты журнала приёма — число попыток, единиц, длительности и ожидание по стадиям и движкам — старше срока хранения. На них строится вкладка «Узкие места» за период; это сводные числа, а не записи о документах.",
    category: "knowledge",
    action: "delete_rows",
    table: "ingest_stage_stats_day",
    timeColumn: "day",
    defaultEnabled: true,
    defaultRetentionDays: 400,
    defaultBatchSize: 2000,
    intervalMinutes: 1440,
  }),
  task({
    key: "pg.ingest_dead_letters",
    label: "Журнал приёма: карантин (ingest_dead_letters)",
    description:
      "Удаляет записи карантина конвейера приёма — документы, обработка которых окончательно не удалась, — старше срока хранения. Сами документы и их статус не затрагиваются.",
    category: "knowledge",
    action: "delete_rows",
    table: "ingest_dead_letters",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
    defaultBatchSize: 500,
    intervalMinutes: 1440,
    sensitive: true,
  }),
  // Старые наборы фрагментов: до 23.09.2026 переиндексация оставляла прежний набор в таблице навсегда
  // (на проде судов — 44 % фрагментов). Теперь вытесненные наборы удаляет сама задача индексации, а
  // политика убирает накопленное до обновления и остатки после сбоев. Отбор в ops свой
  // (tasks/pg-retention-task.ts): возраст строки не говорит, нужен ли набор. Пачка — во фрагментах,
  // а не в наборах: набор тома-скана бывает на десятки тысяч строк. Фильтр is_latest описывает то же
  // условие для гейта индексов. Выключена из коробки: первую уборку большой установки запускают вручную.
  task({
    key: "pg.knowledge_document_chunk_sets.superseded",
    label: "Старые версии фрагментов баз знаний",
    description:
      "Удаляет наборы фрагментов, оставшиеся от прежних индексаций документов: поиск и ответы их не читают. Набор текущей индексации и набор индексации, которая идёт сейчас, не удаляются. Размер пачки считается во фрагментах. Освободившееся место база использует заново; чтобы вернуть его на диск, таблицу сжимают отдельно.",
    category: "knowledge",
    action: "delete_rows",
    table: "knowledge_document_chunk_sets",
    timeColumn: "created_at",
    equalsFilter: { column: "is_latest", value: "false" },
    defaultRetentionDays: 7,
    defaultBatchSize: 10_000,
    intervalMinutes: 30,
    sensitive: true,
    cascadeNote: "Фрагменты удаляемых наборов уходят каскадом; векторы в Qdrant не трогаются.",
  }),

  // ── Логи / события ───────────────────────────────────────────────────────
  task({
    key: "pg.mcp_execution_logs",
    label: "Логи выполнения MCP-инструментов",
    description: "Удаляет записи mcp_execution_logs старше срока хранения.",
    category: "logs",
    action: "delete_rows",
    table: "mcp_execution_logs",
    timeColumn: "created_at",
  }),
  task({
    key: "pg.action_executions",
    label: "Выполнения действий (action_executions)",
    description: "Удаляет записи о выполнении действий старше срока хранения.",
    category: "events",
    action: "delete_rows",
    table: "action_executions",
    timeColumn: "started_at",
  }),
  task({
    key: "pg.messenger_inbound_events",
    label: "Входящие события мессенджеров (messenger_inbound_events)",
    description: "Удаляет записи о приёме сообщений ботами мессенджеров старше срока хранения. Текст сообщений здесь не хранится — он в чатах.",
    category: "events",
    action: "delete_rows",
    table: "messenger_inbound_events",
    timeColumn: "created_at",
  }),
  task({
    key: "pg.messenger_outbox",
    label: "Доставки в мессенджеры (messenger_outbox)",
    description: "Удаляет записи об отправке сообщений в мессенджеры старше срока хранения.",
    category: "events",
    action: "delete_rows",
    table: "messenger_outbox",
    timeColumn: "created_at",
  }),
  task({
    key: "pg.messenger_link_codes",
    label: "Коды привязки мессенджеров (messenger_link_codes)",
    description: "Удаляет одноразовые коды привязки аккаунтов мессенджеров: они живут 10 минут.",
    category: "events",
    action: "delete_rows",
    table: "messenger_link_codes",
    timeColumn: "expires_at",
    defaultRetentionDays: 1,
  }),
  task({
    key: "pg.messenger_actions",
    label: "Кнопки сообщений мессенджеров (messenger_actions)",
    description: "Удаляет данные кнопок в сообщениях мессенджеров после истечения их срока.",
    category: "events",
    action: "delete_rows",
    table: "messenger_actions",
    timeColumn: "expires_at",
    defaultRetentionDays: 7,
  }),
  task({
    key: "pg.guard_block_events",
    label: "События блокировок лимитов (guard_block_events)",
    description: "Удаляет события срабатывания лимитов старше срока хранения.",
    category: "events",
    action: "delete_rows",
    table: "guard_block_events",
    timeColumn: "created_at",
  }),
  task({
    key: "pg.agent_workflow_run_events",
    label: "События шагов workflow (assistant_workflow_run_events)",
    description: "Удаляет события выполнения workflow-шагов старше срока хранения.",
    category: "events",
    action: "delete_rows",
    table: "agent_workflow_run_events",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
    defaultBatchSize: 5000,
  }),
  // Шаги и запуски сценариев (агентские workflow). Без уборки шаги уходили только вместе с чатом,
  // агентом или пространством: на стенде шаги — крупнейшая таблица журналов. Отбор в ops свой
  // (tasks/pg-retention-task.ts): трогаются только запуски в конечном статусе (success / error /
  // cancelled) и только по времени их завершения — ждущий или идущий запуск свои шаги читает.
  task({
    key: "pg.agent_workflow_run_steps.payloads",
    label: "Входы и выходы шагов сценариев",
    description:
      "Очищает входные и выходные данные шагов завершённых запусков сценариев (input_payload / output_payload в agent_workflow_run_steps), если запуск закончился раньше срока хранения. Шаги остаются в истории запуска: узел, статус, время и ошибка. Запуски, которые ещё идут или ждут, не затрагиваются.",
    category: "events",
    action: "strip_columns",
    table: "agent_workflow_run_steps",
    timeColumn: "finished_at",
    strippedColumns: ["input_payload", "output_payload"],
    defaultEnabled: true,
    defaultRetentionDays: 60,
    defaultBatchSize: 2000,
    sensitive: true,
  }),
  task({
    key: "pg.agent_workflow_runs",
    label: "Завершённые запуски сценариев",
    description:
      "Удаляет запуски сценариев, закончившиеся (успешно, с ошибкой или отменой) раньше срока хранения. Запуски, которые ещё идут или ждут, не затрагиваются.",
    category: "events",
    action: "delete_rows",
    table: "agent_workflow_runs",
    timeColumn: "finished_at",
    defaultEnabled: true,
    defaultRetentionDays: 365,
    defaultBatchSize: 200,
    sensitive: true,
    cascadeNote:
      "Каскадно удаляет шаги, события и запросы запуска (формы, контекст, согласования) и записи очереди чата, ждавшие этот запуск; ссылки на запуск у событий триггеров, артефактов профиля агента и очереди чата обнуляются.",
  }),
  task({
    key: "pg.user_action_events",
    label: "Журнал действий участников",
    description:
      "Удаляет записи журнала действий участников старше срока хранения. По журналу строятся отчёт владельца пространства об активности участников и счёт действий в «Обзоре» админ-аналитики; суточные витрины «Обзора» уборка не затрагивает. Отчёт за период старше срока хранения станет пустым.",
    category: "events",
    action: "delete_rows",
    table: "user_action_events",
    timeColumn: "occurred_at",
    defaultEnabled: true,
    defaultRetentionDays: 400,
  }),
  task({
    key: "pg.device_commands",
    label: "Журнал команд компьютерам пользователей",
    description:
      "Удаляет записи журнала команд, которые агент отправлял на подключённые компьютеры (Unica Desktop), старше срока хранения: какая папка и файл запрашивались и чем закончилась команда. Содержимого файлов в журнале нет. Подключённые компьютеры и разрешённые папки уборка не трогает.",
    category: "events",
    action: "delete_rows",
    table: "device_commands",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.device_pairings",
    label: "Заявки на подключение компьютеров",
    description:
      "Удаляет заявки на подключение компьютера по коду старше срока хранения. Заявка действует 10 минут; после подключения она больше не нужна. Подключённые компьютеры уборка не трогает.",
    category: "events",
    action: "delete_rows",
    table: "device_pairings",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 1,
  }),
  task({
    key: "pg.app_pairings",
    label: "Заявки на подключение приложений",
    description:
      "Удаляет заявки на подключение внешнего приложения по коду (например, пульта агентов) старше срока хранения. Заявка действует 10 минут; выданные по ним API-токены уборка не трогает — они видны и отзываются в профиле.",
    category: "events",
    action: "delete_rows",
    table: "app_pairings",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 1,
  }),
  task({
    key: "pg.directory_sync_events",
    label: "Журнал событий корпоративного каталога",
    description:
      "Удаляет события синхронизации с корпоративным каталогом старше срока хранения: кто создан, что изменилось, кто заблокирован, где выдан или снят доступ. Сами учётные записи и доступы уборка не трогает, пропадает только история событий.",
    category: "events",
    action: "delete_rows",
    table: "directory_sync_events",
    timeColumn: "occurred_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
  }),

  // ── Аудит ────────────────────────────────────────────────────────────────
  task({
    key: "pg.scheduled_task_runs",
    label: "История задач по расписанию",
    description: "Удаляет завершённые запуски старше срока хранения. Незавершённые запуски и сами задачи сохраняются.",
    category: "events", action: "delete_rows", table: "scheduled_task_runs", timeColumn: "finished_at",
    defaultRetentionDays: 180, defaultEnabled: true,
  }),
  task({
    key: "pg.scheduled_task_audit",
    label: "Аудит задач по расписанию",
    description: "Удаляет события создания, изменения и выполнения задач старше срока хранения.",
    category: "audit", action: "delete_rows", table: "scheduled_task_audit", timeColumn: "created_at",
    defaultRetentionDays: 365, defaultEnabled: true,
  }),
  task({
    key: "pg.admin_chat_view_audit",
    label: "Просмотры переписки администраторами",
    description: "Удаляет записи о том, кто из администраторов платформы открывал или скачивал переписку чата, старше срока хранения.",
    category: "audit", action: "delete_rows", table: "admin_chat_view_audit", timeColumn: "viewed_at",
    defaultRetentionDays: 365, defaultEnabled: true,
  }),
  task({
    key: "pg.workflow_audit_log",
    label: "Аудит workflow (workflow_audit_log)",
    description: "Удаляет аудит-записи изменений workflow старше срока хранения.",
    category: "audit",
    action: "delete_rows",
    table: "workflow_audit_log",
    timeColumn: "created_at",
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.permission_audit_log",
    label: "Аудит прав (permission_audit_log)",
    description: "Удаляет аудит-записи RBAC старше срока хранения.",
    category: "audit",
    action: "delete_rows",
    table: "permission_audit_log",
    timeColumn: "created_at",
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.feature_access_audit_log",
    label: "Аудит доступа к фичам (feature_access_audit_log)",
    description: "Удаляет аудит-записи доступа к фичам старше срока хранения.",
    category: "audit",
    action: "delete_rows",
    table: "feature_access_audit_log",
    timeColumn: "created_at",
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.maintenance_mode_audit_log",
    label: "Аудит режима обслуживания (maintenance_mode_audit_log)",
    description: "Удаляет аудит-записи режима обслуживания старше срока хранения.",
    category: "audit",
    action: "delete_rows",
    table: "maintenance_mode_audit_log",
    timeColumn: "occurred_at",
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.data_protection_events.evidence",
    label: "Фрагменты в журнале защиты данных",
    description:
      "Обнуляет фрагменты-доказательства в записях журнала «Защиты данных» (evidence в data_protection_events) старше срока хранения: отрывки текста вокруг находок, где найденные значения частично скрыты, а нераспознанные могут остаться как есть. Сама запись журнала, классы находок и их происхождение сохраняются.",
    category: "audit",
    action: "strip_columns",
    table: "data_protection_events",
    timeColumn: "occurred_at",
    strippedColumns: ["evidence"],
    defaultEnabled: true,
    defaultRetentionDays: 30,
    defaultBatchSize: 2000,
    intervalMinutes: 360,
    sensitive: true,
  }),
  task({
    key: "pg.data_protection_events",
    label: "Журнал защиты данных (data_protection_events)",
    description:
      "Удаляет записи журнала «Защиты данных» старше срока хранения: срабатывания политики в запросах к моделям и изменения политики и отметок провайдеров. Найденных значений в журнале нет, но есть пространство и человек, поэтому политика чувствительная и включена из коробки.",
    category: "audit",
    action: "delete_rows",
    table: "data_protection_events",
    timeColumn: "occurred_at",
    defaultEnabled: true,
    defaultRetentionDays: 180,
    defaultBatchSize: 2000,
    intervalMinutes: 360,
    sensitive: true,
  }),
  task({
    key: "pg.notification_inbox.archived",
    label: "Архив центра уведомлений (notification_inbox)",
    description: "Удаляет уведомления через заданный срок после архивирования. Исходные задачи и решения сохраняются.",
    category: "logs",
    action: "delete_rows",
    table: "notification_inbox",
    timeColumn: "archived_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.system_notification_logs",
    label: "Логи системных уведомлений (system_notification_logs)",
    description: "Удаляет логи отправленных уведомлений старше срока хранения.",
    category: "logs",
    action: "delete_rows",
    table: "system_notification_logs",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.document_revisions.autosave",
    label: "Автосохранения документов (document_revisions, source=autosave)",
    description:
      "Удаляет автосохранённые ревизии документов старше срока хранения. Пользовательские ревизии не трогаются (фильтр source='autosave').",
    category: "content",
    action: "delete_rows",
    table: "document_revisions",
    timeColumn: "created_at",
    defaultEnabled: true,
    equalsFilter: { column: "source", value: "autosave" },
  }),

  // ── Публичный API ─────────────────────────────────────────────────────────
  // Реестр заданий и ключи повтора росли бессрочно: ни одна политика на эти таблицы
  // не ссылалась. У интегратора с постоянной нагрузкой рост линейный и ничем не
  // ограниченный, а в ключах лежат ещё и сохранённые тела ответов.
  task({
    key: "pg.public_api_jobs",
    label: "Задания публичного API (public_api_jobs)",
    description:
      "Удаляет записи реестра заданий публичного API старше срока хранения. Задание нужно вызывающему, пока он опрашивает его состояние; дальше это след вызова.",
    category: "logs",
    action: "delete_rows",
    table: "public_api_jobs",
    timeColumn: "created_at",
    defaultEnabled: true,
    defaultRetentionDays: 90,
  }),
  task({
    key: "pg.public_api_usage_day",
    label: "Учёт активности публичного API (public_api_usage_day)",
    description:
      "Удаляет суточные вёдра учёта вызовов публичного API старше срока хранения. Год с запасом закрывает вопрос «кто ходил прошлой осенью»; дальше это балласт, восстановить его неоткуда и незачем.",
    category: "logs",
    action: "delete_rows",
    table: "public_api_usage_day",
    timeColumn: "day",
    defaultEnabled: true,
    defaultRetentionDays: 400,
  }),
  task({
    key: "pg.chat_queued_messages",
    label: "Завершённая очередь сообщений",
    description: "Удаляет доставленные и отменённые элементы очереди после окончания срока хранения.",
    category: "events", action: "delete_rows", table: "chat_queued_messages", timeColumn: "finished_at",
    defaultRetentionDays: 7, defaultEnabled: true,
  }),
  task({
    key: "pg.chat_turn_receipts",
    label: "Квитанции отправки сообщений",
    description: "Удаляет завершённые квитанции и давно истёкшие аренды. Квитанции, которые нужны активной очереди, сохраняются.",
    category: "events", action: "delete_rows", table: "chat_turn_receipts", timeColumn: "finished_at", pkColumn: "operation_id",
    defaultRetentionDays: 7, defaultEnabled: true,
  }),
  task({
    key: "pg.public_api_idempotency_keys",
    label: "Ключи идемпотентности публичного API (public_api_idempotency_keys)",
    description:
      "Удаляет истёкшие ключи повтора вместе с сохранёнными телами ответов — отбор по сроку годности, старше N дней после истечения.",
    category: "tokens",
    action: "delete_rows",
    table: "public_api_idempotency_keys",
    timeColumn: "expires_at",
    defaultEnabled: true,
    defaultRetentionDays: 7,
  }),

  // ── Токены / сессии (отбор по сроку годности) ──────────────────────────────
  task({
    key: "pg.expired_tokens_sessions",
    label: "Токены и сессии (истёкшие)",
    description:
      "Удаляет истёкшие токены подтверждения email, токены сброса пароля и HTTP-сессии (отбор по сроку годности — старше N дней после истечения). Одна политика на все три таблицы.",
    category: "tokens",
    action: "delete_rows",
    table: "email_confirmation_tokens",
    timeColumn: "expires_at",
    defaultRetentionDays: 7,
    extraOperations: [
      {
        table: "password_reset_tokens",
        timeColumn: "expires_at",
        pkColumn: "id",
        action: "delete_rows",
        strippedColumns: [],
        equalsFilter: null,
      },
      {
        table: "session",
        timeColumn: "expire",
        pkColumn: "sid",
        action: "delete_rows",
        strippedColumns: [],
        equalsFilter: null,
      },
    ],
  }),

  // ── Служебное ──────────────────────────────────────────────────────────────
  task({
    key: "pg.cleanup_run_log",
    label: "Журнал прогонов уборщика (cleanup_run_log)",
    description: "Удаляет старые записи журнала прогонов janitor старше срока хранения.",
    category: "meta",
    action: "delete_rows",
    table: "cleanup_run_log",
    timeColumn: "started_at",
    defaultRetentionDays: 90,
  }),

  // ── Хранилище (вложения чата в MinIO/S3) ────────────────────────────────────
  // Политики удаляют тяжёлый файл из объектного хранилища, обнуляют адрес в строке
  // chat_attachments (storage_key и производные), но строку и транскрипт сохраняют.
  task({
    key: "s3.chat_attachments.drafts",
    label: "Неотправленные черновики вложений чата",
    description:
      "Удаляет файлы вложений, которые загрузили в чат, но так и не отправили в сообщении (message_id пуст), старше срока хранения. Поглощает прежний фоновый джоб уборки черновиков. Адрес в строке обнуляется, строка сохраняется.",
    category: "storage",
    storage: "s3",
    action: "delete_object",
    table: "chat_attachments",
    timeColumn: "created_at",
    strippedColumns: ["storage_key", "preview_object_key", "derived_manifest_object_key"],
    isNullColumn: "message_id",
    defaultEnabled: true,
    defaultRetentionDays: 1,
    defaultBatchSize: 100,
    intervalMinutes: 360,
  }),
  task({
    key: "s3.chat_attachments.audio_video",
    label: "Аудио/видео чата",
    description:
      "Ставит в durable-очередь удаление канонического объекта MinIO, производных и Files-копии для audio/video старше срока. Активные ASR-задачи пропускаются; транскрипт, текст и история сохраняются.",
    category: "storage",
    storage: "s3",
    action: "delete_object",
    table: "chat_attachments",
    timeColumn: "created_at",
    strippedColumns: ["storage_key", "preview_object_key", "derived_manifest_object_key"],
    mimePrefixes: ["audio/", "video/"],
    defaultEnabled: false,
    defaultRetentionDays: 30,
    defaultBatchSize: 100,
    intervalMinutes: 360,
  }),
  task({
    key: "s3.chat_attachments.other",
    label: "Прочие вложения чата",
    description:
      "Удаляет прочие вложения чата (документы, изображения и т.п. — всё, кроме audio/* и video/*) старше срока хранения. Извлечённый текст сохраняется. Срок задаёт администратор.",
    category: "storage",
    storage: "s3",
    action: "delete_object",
    table: "chat_attachments",
    timeColumn: "created_at",
    strippedColumns: ["storage_key", "preview_object_key", "derived_manifest_object_key"],
    mimePrefixes: ["audio/", "video/"],
    mimePrefixExclude: true,
    defaultRetentionDays: 90,
    defaultBatchSize: 100,
    intervalMinutes: 360,
  }),
  task({
    key: "s3.chat_feedback_attachments.drafts",
    label: "Неотправленные скриншоты отзывов",
    description:
      "Удаляет скриншоты, которые загрузили к отзыву (лайк/дизлайк или «Оставить отзыв»), но так и не отправили (feedback_id пуст), старше срока хранения. Адрес в строке обнуляется, строка сохраняется.",
    category: "storage",
    storage: "s3",
    action: "delete_object",
    table: "chat_feedback_attachments",
    timeColumn: "created_at",
    strippedColumns: ["storage_key"],
    isNullColumn: "feedback_id",
    defaultRetentionDays: 7,
    defaultBatchSize: 100,
    intervalMinutes: 360,
  }),
  task({
    key: "s3.ingest_sources.workdir",
    label: "Рабочие файлы конвейера приёма (ingest/)",
    description:
      "Удаляет промежуточные рабочие файлы конвейера приёма (префикс ingest/) для источников в терминальном статусе старше срока хранения (отсчёт от terminal_at). Удаляются ТОЛЬКО объекты под ingest/ — оригиналы файлов и кэш разбора canonical/ этой политикой не затрагиваются: кэш адресуется содержимым, по возрасту не удаляется (иначе каждый реиндекс возвращает повторный OCR) и живёт до удаления пространства.",
    category: "storage",
    storage: "s3",
    action: "delete_object",
    table: "ingest_sources",
    timeColumn: "terminal_at",
    strippedColumns: ["blob_key"],
    defaultEnabled: true,
    defaultRetentionDays: 7,
    defaultBatchSize: 100,
    intervalMinutes: 360,
  }),
  // ── Файлы-сироты: единая сверка хранилища с базой ─────────────────────────────
  // Заменила четыре сверки по отдельным папкам (скриншоты отзывов, ingest/, canonical/,
  // старые импорты). Какие колонки базы владеют файлами каждой папки, описывает
  // shared/storage-ownership.ts; исполнитель в ops сравнивает с этой картой все бакеты
  // пространств. Прогон идёт в фоне: сверка терабайтного хранилища занимает минуты.
  task({
    key: "s3.storage.orphans",
    label: "Файлы-сироты в хранилище",
    description:
      "Сравнивает содержимое бакетов всех пространств с базой и удаляет файлы, на которые не ссылается ни одна запись, если они старше срока (поле «Срок, дней» — возраст файла). Бакеты удалённых пространств очищаются целиком. Незнакомые и защищённые папки попадают только в отчёт. Проверка идёт в фоне и собирает отчёт по категориям.",
    category: "storage",
    storage: "s3_reconcile",
    action: "delete_object",
    table: "storage_orphan_objects", // синтетический идентификатор набора объектов: сирота — объект без строки-владельца
    virtualTable: true,
    timeColumn: "last_modified",
    defaultEnabled: false,
    defaultRetentionDays: 7, // возраст файла: свежий объект мог ещё не получить свою строку в базе
    defaultBatchSize: 500, // ключей в одном задании удаления; больше 1000 исполнитель не принимает
    intervalMinutes: 1440,
    sensitive: true,
    backgroundRun: true,
    cascadeNote:
      "Удаляет файлы безвозвратно. Файлы моложе срока, незнакомые папки, кэш разбора canonical/ и шаблоны workflow не удаляются никогда.",
  }),

  // ── Артефакты конвейера приёма (волна 4/E13) ────────────────────────────────
  task({
    key: "s3.ingest_frames",
    label: "Ключевые кадры видео (frames/)",
    description:
      "Удаляет ключевые кадры видео под frames/ для источников в терминальном статусе старше срока хранения (отсчёт от terminal_at). Кадры нужны в первые дни работы с материалом; после удаления пересчитываются из сохранённого оригинала по требованию.",
    category: "storage",
    storage: "s3",
    action: "delete_object",
    table: "ingest_sources",
    timeColumn: "terminal_at",
    defaultEnabled: true,
    defaultRetentionDays: 30,
    defaultBatchSize: 100,
    intervalMinutes: 1440,
    cascadeNote:
      "Цитата по видео после удаления кадра показывает кадр не мгновенно, а после пересчёта из оригинала.",
  }),

  // ── Векторное хранилище (Qdrant) ────────────────────────────────────────────
  // GC осиротевших коллекций Qdrant: удаляет коллекции, не связанные ни с одной БЗ/
  // агентом в БД (после неудачных удалений БЗ, каскадов при удалении пространства,
  // сбоев уборки арены). Удаляется только то, что числится сиротой дольше grace-периода
  // (поле «Срок, дней»). В конце прогона оживляется reconcile usage. См.
  // server/janitor/tasks/qdrant-orphan-gc-task.ts.
  task({
    key: "qdrant.orphaned_collections",
    label: "Осиротевшие коллекции Qdrant",
    description:
      "Удаляет коллекции Qdrant, не связанные ни с одной базой знаний или агентом в БД (остаются после неудачных удалений БЗ, удаления пространств и сбоев индексации). Удаляется только то, что непрерывно числится сиротой дольше grace-периода (поле «Срок, дней»). Топология коллекций не меняется, векторы не перекладываются.",
    category: "vector",
    storage: "qdrant",
    action: "delete_collection",
    table: "qdrant_orphan_candidates", // для валидации реестра; PG-движок для этой задачи не вызывается
    timeColumn: "first_seen_at",
    defaultEnabled: false,
    defaultRetentionDays: 3, // grace, дней
    defaultBatchSize: 25, // максимум коллекций к удалению за прогон
    intervalMinutes: 1440, // 1×/сутки
    sensitive: true,
    cascadeNote: "Удаляет данные из Qdrant безвозвратно. Первый прод-прогон рекомендуется делать через «Предпросмотр».",
  }),

  // ── Агенты и чаты ───────────────────────────────────────────────────────
  // Доменная группа «Агенты и чаты»: физическое удаление агентов из архива
  // и purge мягко-удалённых чатов. Обе задачи чувствительные и по умолчанию выключены —
  // архив служит «корзиной» (есть restore), удаление необратимо.
  task({
    key: "pg.agents.archived",
    label: "Архивные агенты (physical purge)",
    description:
      "Физически удаляет агентов из архива (status='archived') старше срока хранения — в два шага: сначала чаты кандидата дренируются порциями (вложения каждой порции атомарно ставятся в durable file-cleanup очередь), затем удаляется сам агент, когда чатов не осталось. Активные и системные агенты не трогаются; агент с активной ASR откладывается. Выключена по умолчанию.",
    category: "agents",
    action: "delete_rows",
    table: "agents",
    timeColumn: "updated_at",
    equalsFilter: { column: "status", value: "archived" },
    drainChildrenFirst: true,
    defaultEnabled: false,
    defaultRetentionDays: 90,
    defaultBatchSize: 50,
    intervalMinutes: 1440,
    sensitive: true,
    cascadeNote:
      "Двухфазный purge: сначала порциями удаляются ВСЕ чаты агента (размер батча = чатов за стейтмент; их вложения фиксируются в durable cleanup-очереди), затем каскадно удаляется сам агент, оставшийся без чатов (размер батча = агентов за стейтмент). Активная ASR блокирует purge кандидата. Коллекция Qdrant остаётся до профильного GC. Действие необратимо.",
  }),
  task({
    key: "pg.chat_sessions",
    label: "Удалённые чаты (прежняя логика)",
    description:
      "Стирает чаты, которые пользователи удалили до перехода на удаление навсегда (#224): тогда чат только помечался удалённым (deleted_at) и оставался в базе. Сейчас «Удалить» стирает чат сразу, новые такие строки не появляются. Перед каскадом snapshots вложений атомарно ставятся в durable file-cleanup очередь. Чаты с активной ASR откладываются.",
    category: "agents",
    action: "delete_rows",
    table: "chat_sessions",
    timeColumn: "deleted_at",
    // Включено из коробки: пользователь нажимал «Удалить» и считал чат удалённым. Своя настройка администратора сохраняется.
    defaultEnabled: true,
    defaultRetentionDays: 1,
    sensitive: true,
    cascadeNote:
      "Каскадно удаляет сообщения, карточки, вложения и транскрипты; MinIO/Files очищает durable worker по сохранённым snapshots.",
  }),
] as const;

const previousTaskKeys = new Map<string, string>([
  ["pg.assistant_execution_steps.payloads", "pg.agent_response_execution_steps.payloads"],
  ["pg.assistant_executions", "pg.agent_response_executions"],
  ["pg.assistant_workflow_run_events", "pg.agent_workflow_run_events"],
  ["pg.assistants.archived", "pg.agents.archived"],
]);

export function canonicalCleanupKey(key: string): string {
  return previousTaskKeys.get(key) ?? key;
}

export function getJanitorTask(key: string): JanitorTaskDefinition | undefined {
  const resourceKey = canonicalCleanupKey(key);
  return JANITOR_TASKS.find((item) => item.key === resourceKey);
}
