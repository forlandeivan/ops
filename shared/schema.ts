import { sql } from "drizzle-orm";
import type { ValidatedNotificationEvent, NotificationPreferences } from "./notifications";
import type { AnnouncementDto } from "./notification-announcements";
import type { PublicJobKind, PublicJobStatus } from "./public-api-jobs";
import type { PublicApiUsageOutcome } from "./public-api-usage";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  date,
  integer,
  boolean,
  json,
  jsonb,
  customType,
  primaryKey,
  foreignKey,
  uniqueIndex,
  index,
  check,
  doublePrecision,
  real,
  uuid,
  bigint,
  bigserial,
  pgEnum,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import {
  workflowAuditActions,
  workflowDefinitionKinds,
  workflowDefinitionScopeKinds,
  workflowDefinitionStatuses,
  workflowTemplateSources,
} from "./workflows";
import { PROMPT_TEXT_MAX, promptLengthErrorParams } from "./prompt-limits";
import { workflowNodeKinds } from "./workflow-compiler";
import type { GlobalVariableValueType } from "./global-variables";
import type { ReasoningProgressItem } from "./reasoning-progress";
import type {
  ReferenceSetActorType,
  ReferenceSetAuditAction,
  ReferenceSetCheckOutcome,
  ReferenceSetCreatedByType,
  ReferenceSetDiffSummary,
  ReferenceSetSourceDoc,
  ReferenceSetVersionStatus,
} from "./reference-sets";
import type {
  MessengerActionKind,
  MessengerBotAvailability,
  MessengerBotStatus,
  MessengerInboundStatus,
  MessengerNotifyPreferences,
  MessengerOutboxKind,
  MessengerOutboxStatus,
  MessengerProvider,
  MessengerReceiveMode,
  MessengerReleaseMode,
  MessengerTopicState,
} from "./messenger-channels";
import type {
  IndexingArenaCleanupStatus,
  IndexingArenaConfigDto,
  IndexingArenaMetricsDto,
  IndexingArenaRunErrorDto,
  IndexingArenaRunStatus,
  IndexingArenaStageTimingsDto,
} from "./indexing-arena";
import type {
  RagArenaExperimentSnapshotConfig,
  RagArenaExperimentStatus,
  RagArenaExperimentSummaryMetrics,
  RagArenaResultMetrics,
  RagArenaResultStatus,
  RagArenaReview,
  RagArenaJudgeDetails,
} from "./rag-arena";
import type {
  AnswerQualityCheckStatus,
  AnswerQualityClaim,
  AnswerQualityJobStatus,
  AnswerQualityMode,
  AnswerQualitySkipReason,
  AnswerQualitySource,
  AnswerQualityVerdict,
  AnswerQualityVisibility,
  ChatMessageAnswerQuality,
} from "./answer-quality";
import type {
  DocumentClaimLedgerEntry,
  DocumentDraftSection,
  DocumentResultPackageStatus,
  DocumentReviewCheckpoint,
  DocumentSourceMap,
  DocumentSourceRef,
  DocumentSourceRole,
  DocumentSourceType,
  DocumentValidationResult,
  DocumentWorkingSetStatus,
} from "./document-agent";
import type { WorkflowStatusTemplateAllowedNodeKind } from "./workflow-status-templates";
import type {
  CustomNodeDefinitionStatus,
  CustomNodeLibraryStatus,
  CustomNodeRuntimeConfig,
} from "./custom-nodes";
import type {
  ConfirmationPolicy,
  PackageBuildRunStatus,
  PackageDraftSourceKind,
  PackageDraftStatus,
  PackageKind,
  PackageValidationStatus,
  ConnectionStatus,
  EventSource,
  InstallLogAction,
  InstallLogStatus,
  InstallStatus,
  JsonObject,
  PackageIntegrityStatus,
  OperationPermissionLevel,
  OperationType,
  PackageSource,
  PackageStatus,
  PackageVisibility,
  PluginTrustLevel,
} from "./plugin-system";
import type {
  BuildCategorySelection,
  BuildVisibility,
  BuildStatus,
  BuildInstallStatus,
  InstallMode,
  BuildUpdatePolicy,
  BuildUpdateEvent,
} from "./builds";
import type {
  McpInstallationStatus,
  McpIntegrationAvailability,
  McpIntegrationCredentialMode,
  McpIntegrationSyncJobStatus,
  McpCredentialSource,
  McpServerOrigin,
  McpServerRegistryStatus,
  McpServerTrustTier,
  McpToolHealthStatus,
  McpToolConfirmationPolicy,
  McpToolPermissionLevel,
  McpTransport,
  McpUserConnectionStatus,
} from "./mcp";
import type { RagPipelineErrorDetails, RagPipelineExecutionSource } from "./rag-errors";
import type { ComposerPart, ContextRef, ResolvedContextRef, WorkflowContextRequestChatMetadata } from "./context-refs";
import type {
  FeatureAccessTargetKind,
  PlatformFeatureAccessRuleValue,
  PlatformFeatureKey,
} from "./feature-access";
import type { KnowledgeBaseIndexingOverride } from "./knowledge-base-indexing";
import type { ChatRequestMode } from "./chat-mode";
import type {
  ChatFeedbackKind,
  ChatFeedbackReasonCode,
  ChatFeedbackVote,
  GeneralFeedbackCategory,
} from "./chat-feedback";

const ltree = customType<{ data: string; driverData: string }>({
  dataType() {
    return "ltree";
  },
});
/**
 * Секретная колонка: в базе лежит шифротекст, в коде — открытое значение. Шифрует сервер: он регистрирует
 * кодек (server/secret-columns.ts) поверх механизма секретов интеграций. Без кодека (клиент, зеркала схемы в
 * сервисах) значение идёт как есть. Пустая строка не шифруется.
 */
export type SecretColumnCodec = { seal(value: string): string; open(value: string): string };
let secretColumnCodec: SecretColumnCodec | null = null;
export function registerSecretColumnCodec(codec: SecretColumnCodec | null): void {
  secretColumnCodec = codec;
}
const secretText = customType<{ data: string; driverData: string }>({
  dataType() {
    return "text";
  },
  toDriver(value) {
    return value && secretColumnCodec ? secretColumnCodec.seal(value) : value;
  },
  fromDriver(value) {
    return value && secretColumnCodec ? secretColumnCodec.open(value) : value;
  },
});

// Users table for platform authentication
export const userRoles = ["admin", "user"] as const;
export type UserRole = (typeof userRoles)[number];
export const userAvatarSources = ["custom", "yandex", "initials"] as const;
export type UserAvatarSource = (typeof userAvatarSources)[number];

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email", { length: 255 }).notNull().unique(),
  fullName: varchar("full_name", { length: 255 }).notNull(),
  firstName: text("first_name").notNull().default(""),
  lastName: text("last_name").notNull().default(""),
  phone: text("phone").notNull().default(""),
  passwordHash: text("password_hash"),
  role: text("role").$type<UserRole>().notNull().default("user"),
  lastActiveAt: timestamp("last_active_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  isEmailConfirmed: boolean("is_email_confirmed").notNull().default(false),
  emailConfirmedAt: timestamp("email_confirmed_at", { withTimezone: true }),
  status: varchar("status", { length: 64 }).notNull().default("active"),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  // Когда задан текущий пароль (0505): плановая смена и «не чаще раза в N суток». Пусто — отсчёт
  // начнётся с ближайшего входа.
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  disablePersonalWorkspaceAutoCreate: boolean("disable_personal_workspace_auto_create").notNull().default(false),
  // «Моя память» (shared/agent-memory.ts): один выключатель на человека во всех пространствах — его решение о приватности.
  personalMemoryEnabled: boolean("personal_memory_enabled").notNull().default(true),
  personalApiTokenHash: text("personal_api_token_hash"),
  personalApiTokenLastFour: text("personal_api_token_last_four"),
  personalApiTokenGeneratedAt: timestamp("personal_api_token_generated_at"),
  yandexId: text("yandex_id").unique(),
  yandexAvatar: text("yandex_avatar").notNull().default(""),
  yandexEmailVerified: boolean("yandex_email_verified").notNull().default(false),
  avatarKey: text("avatar_key"),
  avatarUpdatedAt: timestamp("avatar_updated_at", { withTimezone: true }),
  // Запрос на удаление (0462): учётная запись отключена и ждёт, пока решится судьба её пространств
  // (workspaces.owner_id каскадом снёс бы их вместе со строкой). Статус остаётся `disabled`; «удаляется» —
  // это непустая отметка. Внешнего ключа на исполнителя нет: отметка переживает его учётную запись.
  deletionRequestedAt: timestamp("deletion_requested_at", { withTimezone: true }),
  deletionRequestedBy: varchar("deletion_requested_by"),
  // Блокировка входа (0504, политика «Защита от подбора пароля»). Пустой locked_at — вход открыт;
  // locked_until пуст при заполненном locked_at — до разблокировки администратором. Отдельно от
  // status: `disabled` остаётся ручной деактивацией администратором.
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lockReason: varchar("lock_reason", { length: 32 }).$type<"failed_logins" | "inactive">(),
  // Сколько блокировок подряд в пределах суток: срок временной блокировки удваивается.
  lockStreak: integer("lock_streak").notNull().default(0),
  // Когда отправлено предупреждение о блокировке за неактивность (0506). Новое предупреждение уходит,
  // только если после прошлого человек снова был активен.
  inactivityWarnedAt: timestamp("inactivity_warned_at", { withTimezone: true }),
  // Облако (0515): сеансы, выпущенные раньше отметки, недействительны — команда кабинета users.revoke_sessions.
  sessionsRevokedAt: timestamp("sessions_revoked_at", { withTimezone: true }),
}, (table) => ({
  createdAtIdx: index("users_created_at_idx").on(table.createdAt),
}));

/**
 * Облако (0515): учётка Уники ↔ человек личного кабинета (`sub` из id_token). Связь только по `sub`, никогда
 * по почте. Один `sub` — одна учётка; у учётки не больше одной связи с провайдером.
 */
export const userExternalIdentities = pgTable(
  "user_external_identities",
  {
    provider: varchar("provider", { length: 64 }).notNull(),
    subject: varchar("subject", { length: 255 }).notNull(),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  },
  (table) => ({
    pk: primaryKey({ name: "user_external_identities_pk", columns: [table.provider, table.subject] }),
    providerUserUnique: uniqueIndex("user_external_identities_provider_user_uq").on(table.provider, table.userId),
    userIdx: index("user_external_identities_user_idx").on(table.userId),
  }),
);

/**
 * Облако (0516): одноразовые ссылки аварийного входа администратора платформы, когда личный кабинет лежит.
 * Выпускает только команда на сервере (`npm run cloud:emergency-login`), срок — 10 минут, в базе — SHA-256
 * токена. Строка — запись журнала: кто и зачем выпустил, когда и откуда ссылкой вошли.
 */
export const emergencyLoginLinks = pgTable(
  "emergency_login_links",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    issuedBy: varchar("issued_by", { length: 255 }).notNull(),
    reason: text("reason"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    consumedIp: varchar("consumed_ip", { length: 64 }),
    consumedUserAgent: text("consumed_user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    tokenHashUnique: uniqueIndex("emergency_login_links_token_hash_uq").on(table.tokenHash),
    userIdx: index("emergency_login_links_user_idx").on(table.userId),
  }),
);

export type EmergencyLoginLink = typeof emergencyLoginLinks.$inferSelect;
export type UserExternalIdentity = typeof userExternalIdentities.$inferSelect;

export const externalAggregateTypes = ["workspace", "user"] as const;
export type ExternalAggregateType = (typeof externalAggregateTypes)[number];

/**
 * Облако (0515): ревизии агрегатов кабинета — пространство по external_ref, человек по `sub`. Команда со старой
 * ревизией отвергается. pending_state — запомненное для ещё неизвестного `sub`; учётка создаётся уже с ним.
 */
export const externalAggregates = pgTable(
  "external_aggregates",
  {
    aggregateType: varchar("aggregate_type", { length: 16 }).$type<ExternalAggregateType>().notNull(),
    aggregateKey: varchar("aggregate_key", { length: 255 }).notNull(),
    revision: bigint("revision", { mode: "number" }).notNull(),
    pendingState: jsonb("pending_state").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ name: "external_aggregates_pk", columns: [table.aggregateType, table.aggregateKey] }),
    typeCheck: check("external_aggregates_type_check", sql`${table.aggregateType} IN ('workspace', 'user')`),
    revisionCheck: check("external_aggregates_revision_check", sql`${table.revision} > 0`),
  }),
);

export const externalCommandStatuses = ["applied", "rejected"] as const;
export type ExternalCommandStatus = (typeof externalCommandStatuses)[number];

/**
 * Облако (0515): журнал команд кабинета — ответ на повтор того же command_id, окончательные отказы,
 * `GET /api/internal/cloud/commands/:id`. Без внешних ключей: журнал переживает пространство и учётку.
 */
export const externalCommands = pgTable(
  "external_commands",
  {
    commandId: uuid("command_id").primaryKey(),
    kind: varchar("kind", { length: 64 }).notNull(),
    aggregateType: varchar("aggregate_type", { length: 16 }).$type<ExternalAggregateType>().notNull(),
    aggregateKey: varchar("aggregate_key", { length: 255 }).notNull(),
    revision: bigint("revision", { mode: "number" }).notNull(),
    bodyHash: varchar("body_hash", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).$type<ExternalCommandStatus>().notNull(),
    httpStatus: integer("http_status").notNull(),
    result: jsonb("result"),
    error: jsonb("error"),
    initiatorSub: varchar("initiator_sub", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    aggregateIdx: index("external_commands_aggregate_idx").on(table.aggregateType, table.aggregateKey, table.revision),
    createdIdx: index("external_commands_created_idx").on(table.createdAt),
    statusCheck: check("external_commands_status_check", sql`${table.status} IN ('applied', 'rejected')`),
    aggregateTypeCheck: check("external_commands_aggregate_type_check", sql`${table.aggregateType} IN ('workspace', 'user')`),
  }),
);
export type ExternalCommand = typeof externalCommands.$inferSelect;

export const docsArticleProgress = pgTable(
  "docs_article_progress",
  {
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    trackId: varchar("track_id", { length: 128 }).notNull(),
    articleSlug: varchar("article_slug", { length: 255 }).notNull(),
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.trackId, table.articleSlug] }),
    userTrackUpdatedIdx: index("docs_article_progress_user_track_updated_idx").on(
      table.userId,
      table.trackId,
      table.updatedAt,
    ),
  }),
);

export const emailConfirmationTokens = pgTable("email_confirmation_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  expiresAtIdx: index("email_confirmation_tokens_expires_at_idx").on(table.expiresAt),
  userIdx: index("email_confirmation_tokens_user_idx").on(table.userId),
  activeIdx: index("email_confirmation_tokens_active_idx").on(table.userId, table.expiresAt),
}));

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  expiresAtIdx: index("password_reset_tokens_expires_at_idx").on(table.expiresAt),
  userIdx: index("password_reset_tokens_user_idx").on(table.userId),
  activeIdx: index("password_reset_tokens_active_idx").on(table.userId, table.expiresAt),
}));

export const systemNotificationLogs = pgTable(
  "system_notification_logs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    type: varchar("type", { length: 255 }).notNull(),
    toEmail: varchar("to_email", { length: 255 }).notNull(),
    subject: varchar("subject", { length: 255 }).notNull(),
    bodyPreview: varchar("body_preview", { length: 500 }),
    body: text("body"),
    status: varchar("status", { length: 255 }).notNull().default("queued"),
    errorMessage: text("error_message"),
    smtpResponse: text("smtp_response"),
    correlationId: varchar("correlation_id", { length: 255 }),
    triggeredByUserId: varchar("triggered_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    createdAtIdx: index("system_notification_logs_created_at_idx").on(table.createdAt),
    toEmailIdx: index("system_notification_logs_to_email_idx").on(table.toEmail),
    typeIdx: index("system_notification_logs_type_idx").on(table.type),
    statusIdx: index("system_notification_logs_status_idx").on(table.status),
  }),
);

const workspacePlans = ["free", "team"] as const;
type WorkspacePlan = (typeof workspacePlans)[number];
const workspacePlanEnum = pgEnum("workspace_plan", workspacePlans);

// WEB — платные обращения агента к интернету (web.search, web.fetch) с ценой «за запрос»; в выбор моделей не попадают.
// IMAGE — модели генерации изображений: цена за картинку (REQUESTS); карточку ведёт раздел «Провайдеры изображений».
// RERANK — модели-реранкеры (кросс-энкодеры) поиска по базам знаний: цена за входные токены (TOKENS_1M);
// модели ведёт раздел «Провайдеры реранка», выбираются только в профиле поиска.
export const modelTypes = ["LLM", "EMBEDDINGS", "ASR", "WEB", "IMAGE", "RERANK"] as const;
export type ModelType = (typeof modelTypes)[number];
const modelTypeEnum = pgEnum("model_type", modelTypes);

const modelConsumptionUnits = ["TOKENS_1K", "TOKENS_1M", "MINUTES", "REQUESTS"] as const;
export type ModelConsumptionUnit = (typeof modelConsumptionUnits)[number];
const modelConsumptionUnitEnum = pgEnum("model_consumption_unit", modelConsumptionUnits);

const modelCostLevels = ["FREE", "LOW", "MEDIUM", "HIGH", "VERY_HIGH"] as const;
export type ModelCostLevel = (typeof modelCostLevels)[number];
const modelCostLevelEnum = pgEnum("model_cost_level", modelCostLevels);

export const models = pgTable(
  "models",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    modelKey: text("model_key").notNull().unique(),
    displayName: text("display_name").notNull(),
    description: text("description"),
    modelType: modelTypeEnum("model_type").notNull(),
    consumptionUnit: modelConsumptionUnitEnum("consumption_unit").notNull(),
    costLevel: modelCostLevelEnum("cost_level").notNull().default("MEDIUM"),
    creditsPerUnit: integer("credits_per_unit").notNull().default(0),
    // Раздельные ставки для TOKENS_1M (центы кредита за 1 000 000 токенов):
    // input — за prompt-токены, output — за completion-токены. EMBEDDINGS используют только input.
    // ASR продолжает использовать creditsPerUnit (центы за минуту). См. price-calculator.ts.
    creditsPerMillionInput: integer("credits_per_million_input").notNull().default(0),
    creditsPerMillionOutput: integer("credits_per_million_output").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    sortOrder: integer("sort_order").notNull().default(0),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    maxCompletionTokens: integer("max_completion_tokens"),
    maxPromptTokensBudget: integer("max_prompt_tokens_budget"),
    providerId: text("provider_id"),
    providerType: text("provider_type"),
    providerModelKey: text("provider_model_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    typeActiveIdx: index("models_type_active_idx").on(table.modelType, table.isActive, table.sortOrder),
    providerUniqueIdx: uniqueIndex("models_provider_unique_idx").on(table.providerId, table.providerModelKey),
  }),
);

type FileStorageAuthType = "none" | "bearer";

/** @deprecated Release-A compatibility only; runtime uses the fixed Files service. */
export const fileStorageProviders = pgTable(
  "file_storage_providers",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    baseUrl: text("base_url").notNull(),
    description: text("description"),
    authType: text("auth_type").$type<FileStorageAuthType>().notNull().default("none"),
    isActive: boolean("is_active").notNull().default(true),
    config: jsonb("config").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    nameUniqueIdx: uniqueIndex("file_storage_providers_name_idx").on(sql`lower(${table.name})`),
    activeIdx: index("file_storage_providers_active_idx").on(table.isActive, table.updatedAt),
  }),
);

const fileKinds = ["attachment", "audio", "agent_doc"] as const;
const fileKindsEnum = pgEnum("file_kind", fileKinds);

export const fileStorageTypes = ["standard_minio", "external_provider"] as const;
export type FileStorageType = (typeof fileStorageTypes)[number];
const fileStorageTypeEnum = pgEnum("file_storage_type", fileStorageTypes);

const fileStatuses = ["uploading", "ready", "failed"] as const;
const fileStatusEnum = pgEnum("file_status", fileStatuses);

export const files = pgTable(
  "files",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id"),
    chatId: varchar("chat_id"),
    messageId: varchar("message_id"),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: fileKindsEnum("kind").notNull(),
    name: text("name").notNull(),
    mimeType: text("mime_type"),
    sizeBytes: bigint("size_bytes", { mode: "bigint" }),
    storageType: fileStorageTypeEnum("storage_type").notNull(),
    bucket: text("bucket"),
    objectKey: text("object_key"),
    objectVersion: text("object_version"),
    externalUri: text("external_uri"),
    /** @deprecated Release-A compatibility; new writes use externalUri. */
    providerId: varchar("provider_id").references(() => fileStorageProviders.id, { onDelete: "set null" }),
    /** @deprecated Release-A compatibility; new writes use externalUri. */
    providerFileId: text("provider_file_id"),
    status: fileStatusEnum("status").notNull().default("ready"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("files_workspace_idx").on(table.workspaceId, table.createdAt),
    agentIdx: index("files_agent_idx").on(table.agentId),
    chatIdx: index("files_chat_idx").on(table.chatId),
    messageIdx: index("files_message_idx").on(table.messageId),
  }),
);

export const fileArtifactCleanupJobStatuses = ["pending", "processing", "success", "error"] as const;
export type FileArtifactCleanupJobStatus = (typeof fileArtifactCleanupJobStatuses)[number];
export type FileArtifactCleanupPayload = {
  attachmentId?: string | null;
  chatId?: string | null;
  fileId?: string | null;
  filename?: string | null;
  mimeType?: string | null;
  storageKey?: string | null;
  documentVersion?: number | null;
  derivedManifestObjectKey?: string | null;
  previewObjectKey?: string | null;
  externalUri?: string | null;
};

export const fileArtifactCleanupJobs = pgTable(
  "file_artifact_cleanup_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    idempotencyKey: text("idempotency_key").notNull(),
    workspaceId: varchar("workspace_id").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    reason: text("reason").notNull(),
    payloadVersion: integer("payload_version").notNull().default(1),
    payload: jsonb("payload").$type<FileArtifactCleanupPayload>().notNull(),
    status: text("status").$type<FileArtifactCleanupJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    workerId: text("worker_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    idempotencyUniqueIdx: uniqueIndex("file_artifact_cleanup_jobs_idempotency_unique_idx").on(table.idempotencyKey),
    statusRetryIdx: index("file_artifact_cleanup_jobs_status_retry_idx").on(table.status, table.nextRetryAt, table.createdAt),
    leaseIdx: index("file_artifact_cleanup_jobs_lease_idx").on(table.status, table.leaseExpiresAt),
    workspaceIdx: index("file_artifact_cleanup_jobs_workspace_idx").on(table.workspaceId, table.createdAt),
    statusCheck: check(
      "file_artifact_cleanup_jobs_status_check",
      sql`${table.status} IN ('pending', 'processing', 'success', 'error')`,
    ),
  }),
);

export type FileArtifactCleanupJob = typeof fileArtifactCleanupJobs.$inferSelect;
export type FileArtifactCleanupJobInsert = typeof fileArtifactCleanupJobs.$inferInsert;

// TODO(usage): workspace_usage_month will become the single usage aggregate keyed by workspace_id + period_code (see docs/workspace-usage-foundation.md)
export const workspaceLifecycleStatuses = ["active", "archived", "pending_deletion", "purging"] as const;
export type WorkspaceLifecycleStatus = (typeof workspaceLifecycleStatuses)[number];

export const workspaces = pgTable("workspaces", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  ownerId: varchar("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  plan: workspacePlanEnum("plan").$type<WorkspacePlan>().notNull().default("free"),
  tariffPlanId: varchar("tariff_plan_id")
    .references(() => tariffPlans.id),
  settings: jsonb("settings")
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  iconUrl: text("icon_url").default(""),
  iconKey: varchar("icon_key", { length: 255 }),
  storageBucket: varchar("storage_bucket", { length: 255 }),
  qdrantCollectionsCount: integer("qdrant_collections_count").notNull().default(0),
  qdrantPointsCount: bigint("qdrant_points_count", { mode: "bigint" }).notNull().default(0n),
  qdrantStorageBytes: bigint("qdrant_storage_bytes", { mode: "bigint" }).notNull().default(0n),
  /** @deprecated Release-A compatibility; runtime uses UNICA_FILES_API_URL. */
  defaultFileStorageProviderId: varchar("default_file_storage_provider_id").references(() => fileStorageProviders.id, {
    onDelete: "set null",
  }),
  /**
   * Служебное пространство инстанса «Системные базы знаний» (0361): одно на инсталляцию (partial
   * unique index). Его базы — системные: их создаёт и ведёт администратор платформы классическим
   * экраном «Базы знаний», читает вся инсталляция через Уника AI (волна С2). Видно только
   * администраторам, не выбирается активным по умолчанию, не удаляется обычными путями.
   * Резолв — server/system-knowledge/system-workspace-lookup.ts.
   */
  isSystem: boolean("is_system").notNull().default(false),
  // Память агента в пространстве (shared/agent-memory.ts): выключает владелец пространства — тогда ни один уровень
  // памяти (пространство, ассистент, личная) здесь не читается и не пишется.
  memoryEnabled: boolean("memory_enabled").notNull().default(true),
  /**
   * Жизненный цикл пространства (0458). Всё, кроме `active`, недоступно пользователям и не выполняет
   * фоновой работы: `archived` — бессрочно, вернуть может только администратор инстанса;
   * `pending_deletion` — то же плюс срок `purge_after`; `purging` — идёт физическая очистка, возврата нет.
   * Менять только через server/workspace-lifecycle: там же журнал, сброс кэшей и остановка фоновой работы.
   */
  lifecycleStatus: varchar("lifecycle_status", { length: 32 })
    .$type<WorkspaceLifecycleStatus>()
    .notNull()
    .default("active"),
  lifecycleChangedAt: timestamp("lifecycle_changed_at"),
  // Без внешнего ключа: отметка переживает удаление учётной записи того, кто менял состояние.
  lifecycleChangedBy: varchar("lifecycle_changed_by"),
  purgeAfter: timestamp("purge_after"),
  // Облако (0515): `cloud_workspace.id` личного кабинета. Команды кабинета действуют только на такие пространства.
  externalRef: varchar("external_ref", { length: 255 }),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
    createdAtIdx: index("workspaces_created_at_idx").on(table.createdAt),
    externalRefUnique: uniqueIndex("workspaces_external_ref_uq").on(table.externalRef).where(sql`"external_ref" IS NOT NULL`),
  // 0458: уборщик и админский список выбирают немногие неактивные пространства, не читая всю таблицу.
  lifecycleIdx: index("workspaces_lifecycle_idx")
    .on(table.lifecycleStatus, table.purgeAfter)
    .where(sql`${table.lifecycleStatus} <> 'active'`),
  // 0261: hot WHERE owner_id=$1 (листинг/счётчики пространств владельца, ACL break-glass) + FK→users CASCADE.
  ownerIdx: index("workspaces_owner_id_idx").on(table.ownerId),
  singleSystemIdx: uniqueIndex("workspaces_single_system_idx")
    .on(table.isSystem)
    .where(sql`${table.isSystem}`),
}));

export const workspaceMemberRoles = ["owner", "manager", "user"] as const;
export type WorkspaceMemberRole = (typeof workspaceMemberRoles)[number];
const workspaceMemberRoleEnum = pgEnum("workspace_member_role", workspaceMemberRoles);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: workspaceMemberRoleEnum("role").$type<WorkspaceMemberRole>().notNull().default("user"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.userId] }),
    // 0339: обратный поиск «все пространства пользователя» — префикс PK его не покрывает.
    userIdx: index("workspace_members_user_id_idx").on(table.userId),
  }),
);

export const workspaceInvitations = pgTable(
  "workspace_invitations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 255 }).notNull(),
    role: workspaceMemberRoleEnum("role").$type<WorkspaceMemberRole>().notNull().default("user"),
    token: varchar("token", { length: 255 }).notNull().unique(),
    invitedByUserId: varchar("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("workspace_invitations_workspace_idx").on(table.workspaceId),
    emailIdx: index("workspace_invitations_email_idx").on(table.email),
    expiresIdx: index("workspace_invitations_expires_idx").on(table.expiresAt),
  }),
);

export const workspaceUsageMonth = pgTable(
  "workspace_usage_month",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    periodYear: integer("period_year").notNull(),
    periodMonth: integer("period_month").notNull(),
    periodCode: varchar("period_code", { length: 7 }).notNull(),
    llmTokensTotal: bigint("llm_tokens_total", { mode: "bigint" }).notNull().default(0n),
    embeddingsTokensTotal: bigint("embeddings_tokens_total", { mode: "bigint" }).notNull().default(0n),
    asrMinutesTotal: doublePrecision("asr_minutes_total").notNull().default(0),
    storageBytesTotal: bigint("storage_bytes_total", { mode: "bigint" }).notNull().default(0n),
    assistantsCount: integer("agents_count").notNull().default(0),
    actionsCount: integer("actions_count").notNull().default(0),
    knowledgeBasesCount: integer("knowledge_bases_count").notNull().default(0),
    membersCount: integer("members_count").notNull().default(0),
    extraMetrics: jsonb("extra_metrics")
      .$type<{ metric: string; value: number }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    isClosed: boolean("is_closed").notNull().default(false),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    uniqueWorkspacePeriod: uniqueIndex("workspace_usage_month_workspace_period_idx").on(
      table.workspaceId,
      table.periodCode,
    ),
  }),
);

type AdminAnalyticsInstallationType = "cloud" | "onprem";

export const adminAnalyticsFeatureAreas = [
  "chat",
  "rag",
  "asr",
  "knowledge_base",
  "documents",
  "assistants",
  "actions",
  "imports",
  "storage",
  "vector",
] as const;
export type AdminAnalyticsFeatureArea = (typeof adminAnalyticsFeatureAreas)[number];

export const adminAnalyticsEntityTypes = [
  "knowledge_base",
  "knowledge_document",
  "canvas_document",
  "transcript",
] as const;
export type AdminAnalyticsEntityType = (typeof adminAnalyticsEntityTypes)[number];

/**
 * Сутки, для которых ролл-апы действительно построены.
 *
 * Отдельная таблица, а не пара границ в `admin_analytics_rollup_state`: границы описывают
 * отрезок, а реальное покрытие — множество. Пересобрали январь, потом свежую неделю — между
 * ними дыра, которую отрезок «январь…сегодня» скрывает, и экран отдаёт по этим дням нули,
 * не пытаясь их досчитать.
 */
export const adminAnalyticsRollupDay = pgTable("admin_analytics_rollup_day", {
  day: date("day").primaryKey(),
  builtAt: timestamp("built_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  /** NULL, пока фоновая пересборка не рассчитала продуктовые показатели за сутки. */
  productBuiltAt: timestamp("product_built_at", { withTimezone: true }),
  /** Дата проверки источников. Не повторять досборку пустой истории при каждой итерации. */
  productCheckedAt: timestamp("product_checked_at", { withTimezone: true }),
});

export const adminAnalyticsRollupState = pgTable(
  "admin_analytics_rollup_state",
  {
    pipelineKey: text("pipeline_key").primaryKey(),
    lastProcessedDay: date("last_processed_day"),
    lastRepairFrom: date("last_repair_from"),
    lastRepairTo: date("last_repair_to"),
    lastSuccessfulAt: timestamp("last_successful_at", { withTimezone: true }),
    lastError: text("last_error"),
    /** С этих суток (UTC) действия считаются по журналу `user_action_events`; раньше — по прежним источникам. */
    actionJournalSince: date("action_journal_since"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    updatedIdx: index("admin_analytics_rollup_state_updated_idx").on(table.updatedAt),
  }),
);

export const adminAnalyticsUserActivityDay = pgTable(
  "admin_analytics_user_activity_day",
  {
    day: date("day").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    installationType: text("installation_type")
      .$type<AdminAnalyticsInstallationType>()
      .notNull()
      .default("cloud"),
    meaningfulActionsCount: integer("meaningful_actions_count").notNull().default(0),
    /** По одному флагу на функцию. При объединении суток или пространств используем bit_or. */
    productMask: integer("product_mask"),
    featureBreadth: integer("feature_breadth").notNull().default(0),
    featureAreas: text("feature_areas")
      .array()
      .$type<AdminAnalyticsFeatureArea[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    isNewUser: boolean("is_new_user").notNull().default(false),
    isReturningUser: boolean("is_returning_user").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.day, table.workspaceId, table.userId] }),
    workspaceDayIdx: index("admin_analytics_user_activity_day_workspace_idx").on(table.workspaceId, table.day),
    userDayIdx: index("admin_analytics_user_activity_day_user_idx").on(table.userId, table.day),
    installationDayIdx: index("admin_analytics_user_activity_day_installation_idx").on(
      table.installationType,
      table.day,
    ),
  }),
);

export const adminAnalyticsWorkspaceActivityDay = pgTable(
  "admin_analytics_workspace_activity_day",
  {
    day: date("day").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationType: text("installation_type")
      .$type<AdminAnalyticsInstallationType>()
      .notNull()
      .default("cloud"),
    activeUsersCount: integer("active_users_count").notNull().default(0),
    meaningfulActionsCount: integer("meaningful_actions_count").notNull().default(0),
    /** Суточные счётчики в стабильном порядке server/admin-product-analytics.ts. */
    productTotals: integer("product_totals").array(),
    featureBreadth: integer("feature_breadth").notNull().default(0),
    featureAreas: text("feature_areas")
      .array()
      .$type<AdminAnalyticsFeatureArea[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    isNewWorkspace: boolean("is_new_workspace").notNull().default(false),
    isReturningWorkspace: boolean("is_returning_workspace").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.day, table.workspaceId] }),
    dayIdx: index("admin_analytics_workspace_activity_day_day_idx").on(table.day),
    installationDayIdx: index("admin_analytics_workspace_activity_day_installation_idx").on(
      table.installationType,
      table.day,
    ),
    // 0517: (workspace_id, day) — под max(day) по пространству («Неактивные пространства») и под каскад
    // удаления пространства (в PK workspace_id 2-й после day). Заменил одиночный индекс 0260.
    workspaceDayIdx: index("admin_analytics_workspace_activity_day_workspace_idx").on(table.workspaceId, table.day),
  }),
);

export const adminAnalyticsFeatureUsageDay = pgTable(
  "admin_analytics_feature_usage_day",
  {
    day: date("day").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationType: text("installation_type")
      .$type<AdminAnalyticsInstallationType>()
      .notNull()
      .default("cloud"),
    featureArea: text("feature_area").$type<AdminAnalyticsFeatureArea>().notNull(),
    provider: text("provider").notNull().default(""),
    model: text("model").notNull().default(""),
    uniqueUsersCount: integer("unique_users_count").notNull().default(0),
    uniqueWorkspacesCount: integer("unique_workspaces_count").notNull().default(1),
    createdCount: integer("created_count").notNull().default(0),
    usedCount: integer("used_count").notNull().default(0),
    reusedCount: integer("reused_count").notNull().default(0),
    successCount: integer("success_count").notNull().default(0),
    errorCount: integer("error_count").notNull().default(0),
    blockedCount: integer("blocked_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.day, table.workspaceId, table.featureArea, table.provider, table.model] }),
    featureDayIdx: index("admin_analytics_feature_usage_day_feature_idx").on(table.featureArea, table.day),
    workspaceDayIdx: index("admin_analytics_feature_usage_day_workspace_idx").on(table.workspaceId, table.day),
    providerModelIdx: index("admin_analytics_feature_usage_day_provider_model_idx").on(
      table.provider,
      table.model,
      table.day,
    ),
  }),
);

export const adminAnalyticsEntityLifecycleDay = pgTable(
  "admin_analytics_entity_lifecycle_day",
  {
    day: date("day").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationType: text("installation_type")
      .$type<AdminAnalyticsInstallationType>()
      .notNull()
      .default("cloud"),
    entityType: text("entity_type").$type<AdminAnalyticsEntityType>().notNull(),
    createdCount: integer("created_count").notNull().default(0),
    usedCount: integer("used_count").notNull().default(0),
    reusedCount: integer("reused_count").notNull().default(0),
    uniqueCreators: integer("unique_creators").notNull().default(0),
    uniqueUsers: integer("unique_users").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.day, table.workspaceId, table.entityType] }),
    entityDayIdx: index("admin_analytics_entity_lifecycle_day_entity_idx").on(table.entityType, table.day),
    workspaceDayIdx: index("admin_analytics_entity_lifecycle_day_workspace_idx").on(table.workspaceId, table.day),
  }),
);

/** Виды действий журнала участников. Подписи и подвиды — `shared/user-actions.ts`. */
export const userActionKinds = [
  "chat_message",
  "transcription",
  "transcript_correction",
  "action_run",
  "document_created",
  "document_edited",
  "knowledge_base_created",
  "knowledge_document_saved",
  "knowledge_upload",
  "agent_installed",
] as const;
export type UserActionKind = (typeof userActionKinds)[number];

/**
 * Кто совершил действие или потратил ресурс: человек сам или автоматика от его имени.
 * Передаётся явно в точке записи, не угадывается по косвенным признакам.
 */
export const userActionOrigins = ["human", "agent", "workflow", "scheduled", "api", "external", "auto"] as const;
export type UserActionOrigin = (typeof userActionOrigins)[number];

/**
 * Журнал действий участников (docs/user-action-journal-design.md): строка на действие в момент
 * совершения. `id` — uuid v5 от ключа события (`<вид>:<id сущности>`), повторная запись того же
 * события не удваивает счёт. Содержимого нет: только коды, ссылки на сущности и числа.
 */
export const userActionEvents = pgTable(
  "user_action_events",
  {
    id: uuid("id").primaryKey(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: varchar("kind", { length: 48 }).$type<UserActionKind>().notNull(),
    detail: varchar("detail", { length: 32 }),
    origin: varchar("origin", { length: 24 }).$type<UserActionOrigin>().notNull(),
    entityId: varchar("entity_id", { length: 64 }),
    actionId: varchar("action_id"),
    quantity: bigint("quantity", { mode: "number" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    workspaceOccurredIdx: index("user_action_events_workspace_occurred_idx").on(table.workspaceId, table.occurredAt),
    userOccurredIdx: index("user_action_events_user_occurred_idx").on(table.userId, table.occurredAt),
    occurredAtIdx: index("user_action_events_occurred_at_idx").on(table.occurredAt),
  }),
);

export type UserActionEvent = typeof userActionEvents.$inferSelect;

export const workspaceLlmUsageLedger = pgTable(
  "workspace_llm_usage_ledger",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    periodYear: integer("period_year").notNull(),
    periodMonth: integer("period_month").notNull(),
    periodCode: varchar("period_code", { length: 7 }).notNull(),
    executionId: varchar("execution_id").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    modelId: varchar("model_id").references(() => models.id, { onDelete: "set null" }),
    tokensTotal: integer("tokens_total").notNull().default(0),
    tokensPrompt: integer("tokens_prompt"),
    tokensCompletion: integer("tokens_completion"),
    appliedCreditsPerUnit: integer("applied_credits_per_unit").notNull().default(0),
    creditsCharged: integer("credits_charged").notNull().default(0),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    // 0397: участник и происхождение расхода, id запуска — для отчёта владельца пространства. Без FK:
    // журнал большой, индекс под ключ в миграции не строим; удалённый участник остаётся id без строки.
    userId: varchar("user_id"),
    origin: varchar("origin", { length: 24 }).$type<UserActionOrigin>(),
    runRef: varchar("run_ref", { length: 64 }),
  },
  (table) => ({
    uniqueExecution: uniqueIndex("workspace_llm_usage_ledger_execution_idx").on(
      table.workspaceId,
      table.executionId,
    ),
    periodIdx: index("workspace_llm_usage_ledger_period_idx").on(table.workspaceId, table.periodCode),
    occurredIdx: index("workspace_llm_usage_ledger_occurred_idx").on(table.workspaceId, table.occurredAt),
    // 0261: одиночный occurred_at под ГЛОБАЛЬНУЮ admin-аналитику (WHERE occurred_at BETWEEN, без workspace_id).
    occurredAtIdx: index("workspace_llm_usage_ledger_occurred_at_idx").on(table.occurredAt),
    modelIdx: index("workspace_llm_usage_ledger_model_idx").on(
      table.workspaceId,
      table.periodCode,
      table.provider,
      table.model,
    ),
    modelIdIdx: index("workspace_llm_usage_ledger_model_id_idx").on(
      table.workspaceId,
      table.periodCode,
      table.modelId,
    ),
  }),
);

export const workspaceEmbeddingUsageLedger = pgTable(
  "workspace_embedding_usage_ledger",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    periodYear: integer("period_year").notNull(),
    periodMonth: integer("period_month").notNull(),
    periodCode: varchar("period_code", { length: 7 }).notNull(),
    operationId: varchar("operation_id").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    modelId: varchar("model_id").references(() => models.id, { onDelete: "set null" }),
    tokensTotal: integer("tokens_total").notNull().default(0),
    contentBytes: bigint("content_bytes", { mode: "bigint" }),
    appliedCreditsPerUnit: integer("applied_credits_per_unit").notNull().default(0),
    creditsCharged: integer("credits_charged").notNull().default(0),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    // 0397: участник и происхождение расхода, id запуска — для отчёта владельца пространства. Без FK:
    // журнал большой, индекс под ключ в миграции не строим; удалённый участник остаётся id без строки.
    userId: varchar("user_id"),
    origin: varchar("origin", { length: 24 }).$type<UserActionOrigin>(),
    runRef: varchar("run_ref", { length: 64 }),
  },
  (table) => ({
    uniqueOperation: uniqueIndex("workspace_embedding_usage_ledger_operation_idx").on(
      table.workspaceId,
      table.operationId,
    ),
    periodIdx: index("workspace_embedding_usage_ledger_period_idx").on(table.workspaceId, table.periodCode),
    occurredIdx: index("workspace_embedding_usage_ledger_occurred_idx").on(table.workspaceId, table.occurredAt),
    // 0261: одиночный occurred_at под ГЛОБАЛЬНУЮ admin-аналитику (WHERE occurred_at BETWEEN, без workspace_id).
    occurredAtIdx: index("workspace_embedding_usage_ledger_occurred_at_idx").on(table.occurredAt),
    modelIdx: index("workspace_embedding_usage_ledger_model_idx").on(
      table.workspaceId,
      table.periodCode,
      table.provider,
      table.model,
    ),
    modelIdIdx: index("workspace_embedding_usage_ledger_model_id_idx").on(
      table.workspaceId,
      table.periodCode,
      table.modelId,
    ),
  }),
);

export const workspaceAsrUsageLedger = pgTable(
  "workspace_asr_usage_ledger",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    periodYear: integer("period_year").notNull(),
    periodMonth: integer("period_month").notNull(),
    periodCode: varchar("period_code", { length: 7 }).notNull(),
    asrJobId: varchar("asr_job_id").notNull(),
    provider: text("provider"),
    model: text("model"),
    modelId: varchar("model_id").references(() => models.id, { onDelete: "set null" }),
    durationSeconds: integer("duration_seconds").notNull(),
    appliedCreditsPerUnit: integer("applied_credits_per_unit").notNull().default(0),
    creditsCharged: integer("credits_charged").notNull().default(0),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    // 0397: участник и происхождение расхода, id запуска — для отчёта владельца пространства. Без FK:
    // журнал большой, индекс под ключ в миграции не строим; удалённый участник остаётся id без строки.
    userId: varchar("user_id"),
    origin: varchar("origin", { length: 24 }).$type<UserActionOrigin>(),
    runRef: varchar("run_ref", { length: 64 }),
  },
  (table) => ({
    occurredAtIdx: index("workspace_asr_usage_ledger_occurred_at_idx").on(table.occurredAt),
    uniqueJob: uniqueIndex("workspace_asr_usage_ledger_job_idx").on(table.workspaceId, table.asrJobId),
    periodIdx: index("workspace_asr_usage_ledger_period_idx").on(table.workspaceId, table.periodCode),
    occurredIdx: index("workspace_asr_usage_ledger_occurred_idx").on(table.workspaceId, table.occurredAt),
    providerModelIdx: index("workspace_asr_usage_ledger_provider_model_idx").on(
      table.workspaceId,
      table.periodCode,
      table.provider,
      table.model,
    ),
    modelIdIdx: index("workspace_asr_usage_ledger_model_id_idx").on(
      table.workspaceId,
      table.periodCode,
      table.modelId,
    ),
  }),
);

export const workspaceVectorCollections = pgTable("workspace_vector_collections", {
  collectionName: text("collection_name").primaryKey(),
  workspaceId: varchar("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// Журнал «первого обнаружения» осиротевших коллекций Qdrant для janitor-задачи
// `qdrant.orphaned_collections`. Qdrant API не отдаёт надёжный created_at коллекции,
// поэтому grace-период отсчитывается от first_seen_at: коллекция удаляется, только если
// непрерывно числится сиротой дольше срока политики. См. server/janitor/tasks/qdrant-orphan-gc-task.ts.
export const qdrantOrphanCandidates = pgTable("qdrant_orphan_candidates", {
  collectionName: text("collection_name").primaryKey(),
  firstSeenAt: timestamp("first_seen_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  lastSeenAt: timestamp("last_seen_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const workspaceEmbedKeys = pgTable(
  "workspace_embed_keys",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    knowledgeBaseId: varchar("knowledge_base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    collection: text("collection").notNull(),
    publicKey: text("public_key")
      .notNull()
      .unique()
      .default(sql`encode(gen_random_bytes(32), 'hex')`),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceCollectionUnique: uniqueIndex("workspace_embed_keys_workspace_collection_idx").on(
      table.workspaceId,
      table.collection,
    ),
    // 0260: FK-индекс под каскад удаления БЗ (knowledge_base_id).
    knowledgeBaseIdx: index("workspace_embed_keys_knowledge_base_id_idx").on(table.knowledgeBaseId),
  }),
);

export const workspaceEmbedKeyDomains = pgTable(
  "workspace_embed_key_domains",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    embedKeyId: varchar("embed_key_id")
      .notNull()
      .references(() => workspaceEmbedKeys.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    domainUnique: uniqueIndex("workspace_embed_key_domains_unique_idx").on(
      table.embedKeyId,
      table.domain,
    ),
  }),
);

/**
 * Личные API-токены. Имя обязательно — иначе в списке из пяти токенов нельзя понять,
 * какой отзывать. Срок необязателен: токены, выпущенные до К1, остались бессрочными,
 * потому что обрывать работающую интеграцию обновлением версии нельзя.
 */
/**
 * Реестр заданий публичного API (К3). Даёт вызывающему один идентификатор и одну модель
 * состояния поверх четырёх разных подсистем. Состояние источника остаётся у подсистемы —
 * здесь хранится ссылка и последнее известное отображение, иначе два состояния разойдутся.
 */
export const publicApiJobs = pgTable(
  "public_api_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdByUserId: varchar("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<PublicJobKind>().notNull(),
    sourceId: uuid("source_id").notNull(),
    status: text("status").$type<PublicJobStatus>().notNull().default("queued"),
    stage: text("stage"),
    result: jsonb("result").$type<Record<string, unknown> | null>(),
    error: jsonb("error").$type<{ code: string; message: string } | null>(),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceCreatedIdx: index("public_api_jobs_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    kindSourceIdx: uniqueIndex("public_api_jobs_kind_source_idx").on(table.kind, table.sourceId),
    // 0355: уборка janitor отбирает кандидатов по одному created_at, без пространства, и
    // составной индекс её не обслуживает — ведущая колонка там workspace_id.
    createdAtIdx: index("public_api_jobs_created_at_idx").on(table.createdAt),
  }),
);

/**
 * Ключи идемпотентности публичного API (К4). Хранят ответ первого выполнения и отпечаток
 * запроса: повтор с тем же ключом получает тот же ответ, повтор с изменёнными параметрами —
 * отказ. Молча вернуть чужой ответ хуже, чем отказать.
 */
export const publicApiIdempotencyKeys = pgTable(
  "public_api_idempotency_keys",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdByUserId: varchar("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    requestHash: text("request_hash").notNull(),
    status: text("status").$type<"in_progress" | "completed">().notNull().default("in_progress"),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body").$type<unknown>(),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    completedAt: timestamp("completed_at"),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => ({
    workspaceKeyIdx: uniqueIndex("public_api_idempotency_workspace_key_idx").on(
      table.workspaceId,
      table.idempotencyKey,
    ),
    expiresIdx: index("public_api_idempotency_expires_idx").on(table.expiresAt),
  }),
);

export type PublicApiIdempotencyKey = typeof publicApiIdempotencyKeys.$inferSelect;


/** Очередь приёма и доставки публичных заданий agent_run (видны только автору). Исполняет рантайм агента. */
export const publicApiAgentRuns = pgTable("public_api_agent_runs", {
  id: uuid("id").primaryKey().references(() => publicApiJobs.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull(),
  agentId: varchar("agent_id").notNull(),
  requestKey: text("request_key").notNull(),
  requestHash: text("request_hash").notNull(),
  responseSchema: jsonb("response_schema").$type<Record<string, unknown>>(),
  clientReference: text("client_reference"),
  /** Лимит задания в сотых кредита; NULL — ограничено только балансом пространства. */
  maxCreditsCents: bigint("max_credits_cents", { mode: "number" }),
  /** Сколько списано по заданию (сотые кредита): копит проход биллинга агента. */
  chargedCreditsCents: bigint("charged_credits_cents", { mode: "number" }).notNull().default(0),
  /** Когда проход биллинга остановил задание по лимиту (мягкий лимит: остановка в пределах ~минуты). */
  limitReachedAt: timestamp("limit_reached_at", { withTimezone: true }),
  input: text("input").notNull(),
  fileIds: jsonb("file_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  chatId: varchar("chat_id").notNull(),
  messageId: varchar("message_id").notNull(),
  enqueuePayload: jsonb("enqueue_payload").$type<Record<string, unknown>>(),
  runId: uuid("run_id"),
  cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  requestUnique: uniqueIndex("public_api_agent_runs_request_unique").on(table.workspaceId, table.userId, table.requestKey),
  pendingIdx: index("public_api_agent_runs_pending_idx").on(table.nextAttemptAt),
  runIdx: index("public_api_agent_runs_run_idx").on(table.runId),
  workspaceIdx: index("public_api_agent_runs_workspace_idx").on(table.workspaceId),
  maxCreditsCheck: check("public_api_agent_runs_max_credits_check", sql`${table.maxCreditsCents} IS NULL OR ${table.maxCreditsCents} > 0`),
}));
export type PublicApiAgentRun = typeof publicApiAgentRuns.$inferSelect;

export type PublicApiJob = typeof publicApiJobs.$inferSelect;
export type InsertPublicApiJob = typeof publicApiJobs.$inferInsert;

export const personalApiTokens = pgTable("personal_api_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull(),
  lastFour: text("last_four").notNull(),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  expiresAt: timestamp("expires_at"),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
});

export const authProviders = pgTable("auth_providers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  provider: text("provider").$type<AuthProviderType>().notNull().unique(),
  isEnabled: boolean("is_enabled").notNull().default(false),
  clientId: text("client_id").notNull().default(""),
  clientSecret: text("client_secret").notNull().default(""),
  // Пустое значение = путь по умолчанию `/api/auth/<provider>/callback` (auth-provider-settings).
  callbackUrl: text("callback_url").notNull().default(""),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
// mirror-drift-allow:begin(auth-appearance-settings) — auth UI и публичные auth-роуты живут только в монолите
/**
 * Глобальное оформление публичного auth-контура. Singleton принадлежит всей
 * инсталляции, а не отдельному workspace: экран входа показывается до выбора
 * рабочего пространства.
 */
export const authAppearanceSettings = pgTable("auth_appearance_settings", {
  id: varchar("id").primaryKey().default("auth_appearance_settings_singleton"),
  useNeutralLayout: boolean("use_neutral_layout").notNull().default(false),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type AuthAppearanceSettings = typeof authAppearanceSettings.$inferSelect;
export type AuthAppearanceSettingsInsert = typeof authAppearanceSettings.$inferInsert;
// mirror-drift-allow:end
// mirror-drift-allow:begin(feedback-settings) — меню обратной связи и его администрирование принадлежат монолиту
export const feedbackSettings = pgTable("feedback_settings", {
  menuLabel: text("menu_label").notNull().default("Обратная связь"),
  communityLinks: jsonb("community_links").$type<import("./feedback-settings").CommunityLink[]>().notNull().default(sql`'[]'::jsonb`),
  id: varchar("id").primaryKey().default("feedback_settings_singleton"),
  generalFeedbackEnabled: boolean("general_feedback_enabled").notNull().default(true),
  maxEnabled: boolean("max_enabled").notNull().default(true),
  maxLabel: text("max_label").notNull(),
  maxUrl: text("max_url").notNull(),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
// mirror-drift-allow:end

export const smtpSettings = pgTable("smtp_settings", {
  id: varchar("id").primaryKey().default("smtp_singleton"),
  host: varchar("host", { length: 255 }).notNull(),
  port: integer("port").notNull(),
  useTls: boolean("use_tls").notNull().default(false),
  useSsl: boolean("use_ssl").notNull().default(false),
  username: varchar("username", { length: 255 }),
  password: secretText("password"),
  fromEmail: varchar("from_email", { length: 255 }).notNull(),
  fromName: varchar("from_name", { length: 255 }),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type SmtpSettings = typeof smtpSettings.$inferSelect;
export type SmtpSettingsInsert = typeof smtpSettings.$inferInsert;

export const maintenanceModeSettings = pgTable("maintenance_mode_settings", {
  id: varchar("id").primaryKey().default("maintenance_mode_singleton"),
  scheduledStartAt: timestamp("scheduled_start_at"),
  scheduledEndAt: timestamp("scheduled_end_at"),
  forceEnabled: boolean("force_enabled").notNull().default(false),
  messageTitle: varchar("message_title", { length: 120 }).notNull().default(""),
  messageBody: text("message_body").notNull().default(""),
  publicEta: text("public_eta"),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type MaintenanceModeSettings = typeof maintenanceModeSettings.$inferSelect;
export type MaintenanceModeSettingsInsert = typeof maintenanceModeSettings.$inferInsert;

export const maintenanceModeSchedules = pgTable(
  "maintenance_mode_schedules",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    scheduledStartAt: timestamp("scheduled_start_at").notNull(),
    scheduledEndAt: timestamp("scheduled_end_at").notNull(),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    messageTitle: varchar("message_title", { length: 120 }).notNull().default(""),
    messageBody: text("message_body").notNull().default(""),
    publicEta: text("public_eta"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    scheduledStartIdx: index("maintenance_mode_schedules_start_idx").on(table.scheduledStartAt),
    scheduledEndIdx: index("maintenance_mode_schedules_end_idx").on(table.scheduledEndAt),
  }),
);
export type MaintenanceModeSchedule = typeof maintenanceModeSchedules.$inferSelect;
export type MaintenanceModeScheduleInsert = typeof maintenanceModeSchedules.$inferInsert;

export const maintenanceModeForceSessions = pgTable(
  "maintenance_mode_force_sessions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    startedAt: timestamp("started_at").notNull(),
    endedAt: timestamp("ended_at"),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    endedByAdminId: varchar("ended_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    messageTitle: varchar("message_title", { length: 120 }).notNull().default(""),
    messageBody: text("message_body").notNull().default(""),
    publicEta: text("public_eta"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    startedIdx: index("maintenance_mode_force_sessions_started_idx").on(table.startedAt),
    endedIdx: index("maintenance_mode_force_sessions_ended_idx").on(table.endedAt),
  }),
);
export type MaintenanceModeForceSession = typeof maintenanceModeForceSessions.$inferSelect;
export type MaintenanceModeForceSessionInsert = typeof maintenanceModeForceSessions.$inferInsert;

export const maintenanceModeAuditLog = pgTable(
  "maintenance_mode_audit_log",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    eventType: varchar("event_type", { length: 64 }).notNull(),
    actorAdminId: varchar("actor_admin_id").references(() => users.id, { onDelete: "set null" }),
    occurredAt: timestamp("occurred_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
  },
  (table) => ({
    occurredAtIdx: index("maintenance_mode_audit_log_occurred_at_idx").on(table.occurredAt),
    eventTypeIdx: index("maintenance_mode_audit_log_event_type_idx").on(table.eventType),
  }),
);
export type MaintenanceModeAuditLog = typeof maintenanceModeAuditLog.$inferSelect;
export type MaintenanceModeAuditLogInsert = typeof maintenanceModeAuditLog.$inferInsert;

export const indexingRules = pgTable("indexing_rules", {
  id: varchar("id").primaryKey().default("indexing_rules_singleton"),
  embeddingsProvider: varchar("embeddings_provider", { length: 255 }).notNull(),
  embeddingsModel: varchar("embeddings_model", { length: 255 }).notNull(),
  chunkSize: integer("chunk_size").notNull(),
  chunkOverlap: integer("chunk_overlap").notNull(),
  topK: integer("top_k").notNull(),
  bm25Weight: doublePrecision("bm25_weight").notNull().default(0.5),
  bm25Limit: integer("bm25_limit").notNull().default(6),
  vectorWeight: doublePrecision("vector_weight").notNull().default(0.5),
  vectorLimit: integer("vector_limit").notNull().default(8),
  relevanceThreshold: doublePrecision("relevance_threshold").notNull(),
  maxContextTokens: integer("max_context_tokens").default(3000),
  contextInputLimit: integer("context_input_limit"),
  llmMaxCompletionTokens: integer("llm_max_completion_tokens").default(4096),
  citationsEnabled: boolean("citations_enabled").notNull().default(false),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type IndexingRules = typeof indexingRules.$inferSelect;
export type IndexingRulesInsert = typeof indexingRules.$inferInsert;

export const indexingProfiles = pgTable(
  "indexing_profiles",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(false),
    isSystem: boolean("is_system").notNull().default(false),
    version: integer("version").notNull().default(1),
    embeddingsProvider: varchar("embeddings_provider", { length: 255 }).notNull(),
    embeddingsModel: varchar("embeddings_model", { length: 255 }).notNull(),
    chunkSize: integer("chunk_size").notNull(),
    chunkOverlap: integer("chunk_overlap").notNull(),
    workerConcurrency: integer("worker_concurrency").notNull().default(4),
    /** Какую часть мест пула (в %) одно пространство может занять, пока ждут другие (shared/fair-share.ts). */
    workspaceSharePercent: integer("workspace_share_percent").notNull().default(50),
    embeddingBatchMaxChunks: integer("embedding_batch_max_chunks").notNull().default(8),
    embeddingBatchMaxTokens: integer("embedding_batch_max_tokens").notNull().default(4000),
    qdrantUpsertMaxPoints: integer("qdrant_upsert_max_points").notNull().default(8),
    qdrantUpsertMaxBytes: integer("qdrant_upsert_max_bytes").notNull().default(5000000),
    defaultSchema: jsonb("default_schema").notNull().default(sql`'[]'::jsonb`),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    activeIdx: index("indexing_profiles_active_idx").on(table.isActive, table.updatedAt),
    nameUniqueIdx: uniqueIndex("indexing_profiles_name_unique_idx").on(sql`lower(${table.name})`),
  }),
);
export type IndexingProfile = typeof indexingProfiles.$inferSelect;
export type IndexingProfileInsert = typeof indexingProfiles.$inferInsert;

export type SearchProfileStrategy = "rrf" | "weighted_thresholded" | "union";

export const searchProfiles = pgTable(
  "search_profiles",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(false),
    isSystem: boolean("is_system").notNull().default(false),
    version: integer("version").notNull().default(1),
    strategy: text("strategy").$type<SearchProfileStrategy>().notNull().default("rrf"),
    topK: integer("top_k").notNull(),
    maxContextTokens: integer("max_context_tokens"),
    bm25Limit: integer("bm25_limit").notNull().default(6),
    vectorLimit: integer("vector_limit").notNull().default(8),
    bm25Weight: doublePrecision("bm25_weight").notNull().default(0.5),
    vectorWeight: doublePrecision("vector_weight").notNull().default(0.5),
    bm25Threshold: doublePrecision("bm25_threshold"),
    vectorThreshold: doublePrecision("vector_threshold"),
    rrfK: integer("rrf_k").notNull().default(60),
    // Лимит времени поиска по словам на один вопрос, общий на все его слои (0388).
    bm25TimeBudgetMs: integer("bm25_time_budget_ms").notNull().default(20000),
    queryRewriteEnabled: boolean("query_rewrite_enabled").notNull().default(true),
    queryRewriteModel: text("query_rewrite_model"),
    // Провайдер модели переписывания (пара с queryRewriteModel); null — провайдер LLM ассистента.
    queryRewriteProviderId: varchar("query_rewrite_provider_id").references(() => llmProviders.id, {
      onDelete: "set null",
    }),
    queryRewritePrompt: text("query_rewrite_prompt"),
    rerankEnabled: boolean("rerank_enabled").notNull().default(false),
    // Реранкер (кросс-энкодер) из раздела «Провайдеры реранка»; модель — ключ модели этого провайдера (0515).
    rerankProviderId: varchar("rerank_provider_id").references(() => rerankProviders.id, { onDelete: "set null" }),
    rerankModel: text("rerank_model"),
    rerankCandidateCount: integer("rerank_candidate_count").notNull().default(40),
    // Выбор баз знаний под вопрос («RAG перед RAG», docs/system-knowledge-catalog-routing-strategy-2026-09.md §5.3):
    // единственный переключатель и потолки стадии kb_routing; число тематических центров портрета читает
    // сборщик портретов. Значения по умолчанию — рабочие для инсталляции.
    routingEnabled: boolean("routing_enabled").notNull().default(true),
    routingCandidates: integer("routing_candidates").notNull().default(15),
    routingMaxBases: integer("routing_max_bases").notNull().default(8),
    routingFallbackMaxBases: integer("routing_fallback_max_bases").notNull().default(20),
    routingCentroidsPerBase: integer("routing_centroids_per_base").notNull().default(16),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    activeIdx: index("search_profiles_active_idx").on(table.isActive, table.updatedAt),
    strategyIdx: index("search_profiles_strategy_idx").on(table.strategy, table.isActive),
    nameUniqueIdx: uniqueIndex("search_profiles_name_unique_idx").on(sql`lower(${table.name})`),
  }),
);
export type SearchProfile = typeof searchProfiles.$inferSelect;
export type SearchProfileInsert = typeof searchProfiles.$inferInsert;

export const globalProfileAssignments = pgTable("global_profile_assignments", {
  id: varchar("id").primaryKey().default("global_profile_assignments_singleton"),
  activeIndexingProfileId: varchar("active_indexing_profile_id")
    .notNull()
    .references(() => indexingProfiles.id, { onDelete: "restrict" }),
  activeSearchProfileId: varchar("active_search_profile_id")
    .notNull()
    .references(() => searchProfiles.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type GlobalProfileAssignment = typeof globalProfileAssignments.$inferSelect;
export type GlobalProfileAssignmentInsert = typeof globalProfileAssignments.$inferInsert;

export const ragGlobalSettings = pgTable("rag_global_settings", {
  id: varchar("id").primaryKey().default("rag_global_settings_singleton"),
  contextInputLimit: integer("context_input_limit"),
  citationsEnabled: boolean("citations_enabled").notNull().default(true),
  embeddingProviderId: varchar("embedding_provider_id", { length: 255 }).references(() => embeddingProviders.id, {
    onDelete: "set null",
  }),
  embeddingModel: text("embedding_model"),
  // Размерность вектора глобальной embedding-модели (см. shared/rag-global-settings.ts).
  embeddingVectorSize: integer("embedding_vector_size"),
  // Инструкция к вопросу для модели эмбеддингов (задача 5.2): добавляется только к вектору вопроса,
  // документы не трогаются. NULL — выключено (см. shared/rag-global-settings.ts).
  embeddingQueryInstruction: text("embedding_query_instruction"),
  // Small-to-big retrieval (№26): режим ретривала и его пороги (см. shared/rag-global-settings.ts).
  retrieveMode: text("retrieve_mode").notNull().default("auto"),
  parentMaxTokens: integer("parent_max_tokens").notNull().default(32000),
  neighborWindow: integer("neighbor_window").notNull().default(1),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type RagGlobalSettings = typeof ragGlobalSettings.$inferSelect;
export type RagGlobalSettingsInsert = typeof ragGlobalSettings.$inferInsert;

export const knowledgeDocumentImportSettings = pgTable("knowledge_document_import_settings", {
  id: varchar("id").primaryKey().default("knowledge_document_import_settings_singleton"),
  doclingTimeoutMs: integer("docling_timeout_ms").notNull().default(30 * 60_000),
  // Параллелизм OCR-импорта БЗ (выносится из env). NULL = «не задано админом» → fallback env → дефолт.
  // См. shared/knowledge-document-import-settings.ts и server/ocr-concurrency-config.ts.
  aiOcrPageConcurrency: integer("ai_ocr_page_concurrency"),
  documentImportWorkerConcurrency: integer("document_import_worker_concurrency"),
  visionOcrMaxConcurrency: integer("vision_ocr_max_concurrency"),
  ocrRequestTimeoutMs: integer("ocr_request_timeout_ms"),
  chatDocumentOcrTimeoutMs: integer("chat_document_ocr_timeout_ms"),
  // Потолок одновременных job-ов индексации на пространство (fair claim, S16). NULL = env/дефолт.
  /** @deprecated С 19.11.2026 не читается: долю пространства задаёт профиль индексации (workspace_share_percent). */
  kbIndexingPerWorkspaceLimit: integer("kb_indexing_per_workspace_limit"),
  // Сколько записей одного пользователя и одного пространства одновременно у сервиса распознавания
  // при приёме в базы знаний (0395). NULL = дефолт кода; потолка на установку нет.
  ingestAsrPerUserLimit: integer("ingest_asr_per_user_limit"),
  ingestAsrPerWorkspaceLimit: integer("ingest_asr_per_workspace_limit"),
  // Сколько документов одного пространства одновременно у Docling при приёме (0396). NULL = дефолт кода.
  ingestDoclingPerWorkspaceLimit: integer("ingest_docling_per_workspace_limit"),
  // Структуризатор импортируемых документов (rule-based): включён по умолчанию; пороги правил —
  // jsonb, NULL = дефолты кода. См. shared/knowledge-document-structure-enhancement.ts.
  structureEnhancementEnabled: boolean("structure_enhancement_enabled").notNull().default(true),
  structureEnhancementRules: jsonb("structure_enhancement_rules"),
  // Аварийный переключатель журнала приёма: full | attempts | off (0381). Значения валидирует zod
  // на границе API, CHECK не заводим. См. shared/knowledge-document-import-settings.ts.
  ingestJournalMode: text("ingest_journal_mode").notNull().default("full"),
  // Платформенный админ может открыть распознанный текст страницы в журнале приёма (0382). Только
  // on-prem; каждое чтение пишет аудит. Участник пространства видит текст своего документа всегда.
  ingestJournalTextReadEnabled: boolean("ingest_journal_text_read_enabled").notNull().default(false),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type KnowledgeDocumentImportSettings = typeof knowledgeDocumentImportSettings.$inferSelect;
export type KnowledgeDocumentImportSettingsInsert = typeof knowledgeDocumentImportSettings.$inferInsert;

// Платформенные настройки ASR (singleton). Не свойства модели, а политика распознавания:
// сколько платформа готова ждать стенограмму. Вынесено из ENV решением владельца 17.08.2026 —
// deployment-контракт остаётся топологией (адреса и токены), а продуктовые пороги живут в админке.
// NULL = «админ не переопределял» → дефолт кода (ROSPARTNER_SERVICE_POLICY_DEFAULTS).
export const asrPlatformSettings = pgTable("asr_platform_settings", {
  id: varchar("id").primaryKey().default("asr_platform_settings_singleton"),
  // Абсолютный дедлайн операции от принятого dispatch до terminal state, мс.
  // Согласован со StageTimeoutSeconds принимающего SpeechRecognition (86400 с).
  operationTimeoutMs: integer("operation_timeout_ms"),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type AsrPlatformSettings = typeof asrPlatformSettings.$inferSelect;
export type AsrPlatformSettingsInsert = typeof asrPlatformSettings.$inferInsert;

// Настройки маскирования персональных данных (действие «Убрать ПДн»). Singleton, каждая
// колонка nullable: NULL = «админ не переопределял» → код-дефолт из shared/pii-mask-settings.ts.
// Новых ENV для сервиса не заводится, base_url по умолчанию — DNS-имя сервиса в compose/кластере.
/**
 * «Защита данных» (0421, 0422): настройки инсталляции. Одна строка на установку.
 *
 * Этап 1 — переключатель единой точки выхода к моделям: при включённом агент и сервис сценариев
 * получают пропуск и адрес внутреннего шлюза монолита вместо ключа и адреса провайдера.
 * Этап 2 — политика: режим (`off` — выключено, `observe` — наблюдение, `protect` — защита), действие
 * для секретов и стоп-слов (`observe` — только записывать, `block` — останавливать запрос) и стоп-лист.
 * Этап 3 (0423) — маскирование: `mask` у персональных данных и секретов, распознавание для IDE
 * (`fast` — только правила, `full` — с разбором языка).
 * `policyVersion` растёт при каждой смене политики — по нему сбрасывается кэш проверок.
 * Всё выключено по умолчанию: обновление ничего не меняет само.
 */
export const dataProtectionSettings = pgTable("data_protection_settings", {
  id: varchar("id").primaryKey().default("data_protection_settings_singleton"),
  egressEnabled: boolean("egress_enabled").notNull().default(false),
  mode: varchar("mode", { length: 16 }).$type<"off" | "observe" | "protect">().notNull().default("off"),
  secretsAction: varchar("secrets_action", { length: 16 }).$type<"observe" | "block" | "mask">().notNull().default("mask"),
  piiAction: varchar("pii_action", { length: 16 }).$type<"observe" | "block" | "mask">().notNull().default("mask"),
  ideDetection: varchar("ide_detection", { length: 16 }).$type<"fast" | "full">().notNull().default("fast"),
  denyTermsAction: varchar("deny_terms_action", { length: 16 }).$type<"observe" | "block">().notNull().default("block"),
  denyTerms: jsonb("deny_terms").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  policyVersion: integer("policy_version").notNull().default(1),
  /** Сколько секунд запрос к модели ждёт недоступный сервис защиты данных (0429, #206). */
  unavailableWaitSeconds: integer("unavailable_wait_seconds").notNull().default(30),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type DataProtectionSettingsRow = typeof dataProtectionSettings.$inferSelect;

/**
 * Журнал «Защиты данных» (0422): срабатывания политики в точке выхода к моделям (`detection`) и
 * изменения политики и отметок провайдеров (`config_change`). Найденные значения и их хеши не хранятся —
 * классы и количество в `findings`, происхождение в `origins`; в `evidence` — отрывки вокруг находок с
 * частично скрытыми значениями (уборщик `pg.data_protection_events.evidence`, 30 дней). Без внешних ключей:
 * журнал живёт своим сроком (уборщик `pg.data_protection_events`).
 */
export const dataProtectionEvents = pgTable(
  "data_protection_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    occurredAt: timestamp("occurred_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    eventType: varchar("event_type", { length: 32 }).$type<"detection" | "config_change">().notNull(),
    /** `observed`, `blocked`, `check_failed` у срабатываний; `changed` у изменений. */
    action: varchar("action", { length: 32 }).notNull(),
    mode: varchar("mode", { length: 16 }),
    source: varchar("source", { length: 32 }),
    requestKind: varchar("request_kind", { length: 16 }),
    workspaceId: varchar("workspace_id"),
    userId: varchar("user_id"),
    providerId: varchar("provider_id"),
    runRef: varchar("run_ref", { length: 80 }),
    findings: jsonb("findings").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
    actorAdminId: varchar("actor_admin_id"),
    change: jsonb("change").$type<Record<string, unknown> | null>(),
    /** Сводная строка: сколько запросов в неё вошло. У происшествий — 1. */
    requests: integer("requests").notNull().default(1),
    lastSeenAt: timestamp("last_seen_at"),
    /** Ключ сводной строки (действие, источник, пространство, человек, провайдер, прогон, час). */
    dedupeKey: varchar("dedupe_key", { length: 64 }),
    /** Очередь выгрузки в SIEM; пусто — строка не выгружается. */
    siemState: varchar("siem_state", { length: 16 }).$type<"pending" | "sending" | "sent" | null>(),
    siemAttempts: integer("siem_attempts").notNull().default(0),
    siemNextAttemptAt: timestamp("siem_next_attempt_at"),
    siemLeaseUntil: timestamp("siem_lease_until"),
    /** Строка записана в лог приложения (`data_protection.event`); пусто — сводка ещё не записана. */
    loggedAt: timestamp("logged_at"),
    /** Откуда находки: происхождение (`user`, `system`, `assistant`, `tool:<имя>`…) → число находок. */
    origins: jsonb("origins").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
    /** Фрагменты-доказательства: отрывки вокруг находок со скрытыми значениями. Только для карточки события. */
    evidence: jsonb("evidence").$type<{ class: string; type: string; origin: string; fragment: string }[] | null>(),
  },
  (table) => ({
    occurredAtIdx: index("data_protection_events_occurred_at_idx").on(table.occurredAt),
    typeOccurredIdx: index("data_protection_events_type_occurred_idx").on(table.eventType, table.occurredAt),
    actionOccurredIdx: index("data_protection_events_action_occurred_idx").on(table.action, table.occurredAt),
    dedupeKeyUq: uniqueIndex("data_protection_events_dedupe_key_uq")
      .on(table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL`),
    siemDueIdx: index("data_protection_events_siem_due_idx")
      .on(table.siemNextAttemptAt)
      .where(sql`${table.siemState} IN ('pending', 'sending')`),
    userOccurredIdx: index("data_protection_events_user_occurred_idx").on(table.userId, table.occurredAt),
    workspaceOccurredIdx: index("data_protection_events_workspace_occurred_idx").on(table.workspaceId, table.occurredAt),
    logDueIdx: index("data_protection_events_log_due_idx")
      .on(table.occurredAt)
      .where(sql`${table.loggedAt} IS NULL AND ${table.dedupeKey} IS NOT NULL`),
    siemStateCheck: check("data_protection_events_siem_state_check", sql`${table.siemState} IN ('pending', 'sending', 'sent')`),
  }),
);
export type DataProtectionEventRow = typeof dataProtectionEvents.$inferSelect;
export type DataProtectionEventInsert = typeof dataProtectionEvents.$inferInsert;

/** Выгрузка событий «Защиты данных» в SIEM: настройки и состояние доставки. Одна строка на инсталляцию. */
export const dataProtectionSiem = pgTable(
  "data_protection_siem",
  {
    id: varchar("id").primaryKey().default("data_protection_siem_singleton"),
    enabled: boolean("enabled").notNull().default(false),
    transport: varchar("transport", { length: 16 }).$type<"syslog" | "webhook">().notNull().default("syslog"),
    includeSummaries: boolean("include_summaries").notNull().default(false),
    syslogHost: varchar("syslog_host", { length: 255 }),
    syslogPort: integer("syslog_port").notNull().default(6514),
    syslogFormat: varchar("syslog_format", { length: 8 }).$type<"cef" | "json">().notNull().default("cef"),
    caPem: text("ca_pem"),
    clientCertPem: text("client_cert_pem"),
    /** Ключ клиентского сертификата, зашифрован. */
    clientKeySecret: text("client_key_secret"),
    webhookUrl: text("webhook_url"),
    /** Секрет подписи вебхука, зашифрован. */
    webhookSecret: text("webhook_secret"),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedByAdminId: varchar("updated_by_admin_id"),
    lastSuccessAt: timestamp("last_success_at"),
    lastError: text("last_error"),
    lastErrorAt: timestamp("last_error_at"),
    failingSince: timestamp("failing_since"),
    /** До какого момента происшествия уже разобраны для оповещений. */
    alertsCursorAt: timestamp("alerts_cursor_at"),
  },
  (table) => ({
    transportCheck: check("data_protection_siem_transport_check", sql`${table.transport} IN ('syslog', 'webhook')`),
    formatCheck: check("data_protection_siem_syslog_format_check", sql`${table.syslogFormat} IN ('cef', 'json')`),
    portCheck: check("data_protection_siem_syslog_port_check", sql`${table.syslogPort} BETWEEN 1 AND 65535`),
  }),
);
export type DataProtectionSiemRow = typeof dataProtectionSiem.$inferSelect;

export const piiMaskSettings = pgTable("pii_mask_settings", {
  id: varchar("id").primaryKey().default("pii_mask_settings_singleton"),
  baseUrl: text("base_url"),
  syncMaxChars: integer("sync_max_chars"),
  chunkChars: integer("chunk_chars"),
  maxInputChars: integer("max_input_chars"),
  maxConcurrentRuns: integer("max_concurrent_runs"),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type PiiMaskSettingsRow = typeof piiMaskSettings.$inferSelect;
export type PiiMaskSettingsInsert = typeof piiMaskSettings.$inferInsert;

// Настраиваемые лимиты загрузки файлов (Tier-1): размеры на файл и счётчики по всем контурам
// (чат, файлы ассистента, фидбэк, База знаний). Singleton. Каждая колонка nullable:
// NULL = «админ не переопределял» → fallback env → код-дефолт. Единицы: *_mb — в МБ, счётчики — целые.
// Реестр ручек и дефолты — shared/file-upload-limits.ts; резолвер — server/file-upload-limits.ts.
export const fileUploadLimits = pgTable("file_upload_limits", {
  id: varchar("id").primaryKey().default("file_upload_limits_singleton"),
  // Чат
  chatAttachmentMaxSizeMb: integer("chat_attachment_max_size_mb"),
  chatMediaMaxSizeMb: integer("chat_media_max_size_mb"),
  chatAttachmentsTotalMaxMb: integer("chat_attachments_total_max_mb"),
  chatMaxFilesPerMessage: integer("chat_max_files_per_message"),
  // Файлы ассистента
  agentFileMaxSizeMb: integer("agent_file_max_size_mb"),
  agentFilesPerRequest: integer("agent_files_per_request"),
  agentMaterialsPerAgent: integer("agent_materials_per_agent"),
  // Фидбэк
  feedbackAttachmentMaxSizeMb: integer("feedback_attachment_max_size_mb"),
  feedbackAttachmentsMaxCount: integer("feedback_attachments_max_count"),
  // База знаний
  kbDocumentUploadMaxMb: integer("kb_document_upload_max_mb"),
  kbArchiveMaxSizeMb: integer("kb_archive_max_size_mb"),
  kbArchiveMaxEntries: integer("kb_archive_max_entries"),
  kbAiOcrMaxPagesPerFile: integer("kb_ai_ocr_max_pages_per_file"),
  // Волна 3/N3: порог суммы страниц сканов в пакете до запроса подтверждения (U15).
  kbIngestOcrConfirmPages: integer("kb_ingest_ocr_confirm_pages"),
  // Волна 6 (Э3/M2): лимиты медиа при импорте в БЗ (размер и длительность).
  kbMediaMaxSizeMb: integer("kb_media_max_size_mb"),
  kbMediaMaxDurationMinutes: integer("kb_media_max_duration_minutes"),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type FileUploadLimits = typeof fileUploadLimits.$inferSelect;
export type FileUploadLimitsInsert = typeof fileUploadLimits.$inferInsert;

/**
 * Политики публичного API (0354): потолки, которыми администратор защищает экземпляр от
 * того, чтобы его положили неаккуратным обращением к `/api/public/v1`.
 *
 * Одна строка на установку, все колонки nullable: `NULL` = «админ не переопределял», берётся
 * код-дефолт из `shared/public-api-policies.ts`. Ноль в числовой ручке — «ограничение
 * выключено», а не «запретить всё».
 */
export const publicApiPolicies = pgTable("public_api_policies", {
  id: varchar("id").primaryKey().default("public_api_policies_singleton"),
  // Параллельные операции
  expensiveConcurrencyPerUser: integer("expensive_concurrency_per_user"),
  expensiveConcurrencyPerWorkspace: integer("expensive_concurrency_per_workspace"),
  eventStreamsPerUser: integer("event_streams_per_user"),
  // Загрузка файлов
  fileUploadsPerMinutePerUser: integer("file_uploads_per_minute_per_user"),
  fileUploadConcurrencyPerWorkspace: integer("file_upload_concurrency_per_workspace"),
  fileUploadConcurrencyTotal: integer("file_upload_concurrency_total"),
  fileUploadBufferCeilingMb: integer("file_upload_buffer_ceiling_mb"),
  // Суточная квота
  dailyRequestsPerWorkspace: integer("daily_requests_per_workspace"),
  dailyRequestsPerUser: integer("daily_requests_per_user"),
  // Модели для IDE и программ (0420): адрес, совместимый с OpenAI, и потолки на человека.
  modelRequestsConcurrencyPerUser: integer("model_requests_concurrency_per_user"),
  modelRequestsPerMinutePerUser: integer("model_requests_per_minute_per_user"),
  modelTokensPerDayPerUser: integer("model_tokens_per_day_per_user"),
  // Режим наблюдения: потолки считаются и попадают в метрику, но не отказывают.
  observationMode: boolean("observation_mode").notNull().default(false),
  // Выключено по умолчанию: обновление не открывает доступ к моделям само.
  modelAccessEnabled: boolean("model_access_enabled").notNull().default(false),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type PublicApiPolicies = typeof publicApiPolicies.$inferSelect;
export type PublicApiPoliciesInsert = typeof publicApiPolicies.$inferInsert;

/**
 * Суточный учёт вызовов публичного API.
 *
 * Ведро — «сутки × пространство × токен × маршрут × исход». Ключ включает токен, а не
 * только пользователя: администратора интересует не человек, а интеграция, и у одного
 * человека их бывает несколько. Пользователь хранится рядом отдельной колонкой, потому
 * что токен его однозначно определяет, а сводка по людям не должна ходить в join.
 *
 * Ссылки на токен намеренно нет. Строка описывает случившийся факт, а не действующую
 * запись: отзыв или удаление токена не должны стирать историю его обращений — это
 * ровно та история, ради которой таблица заведена. Пространство и пользователь
 * ссылаются как во всех остальных суточных агрегатах: их удаление обесценивает срез.
 *
 * Суррогатный `id` нужен уборщику: он отбирает кандидатов пачками по одной колонке
 * первичного ключа, и составной ключ его контракт не обслуживает. Настоящая
 * уникальность держится отдельным индексом — он же цель `ON CONFLICT`.
 */
export const publicApiUsageDay = pgTable(
  "public_api_usage_day",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    day: date("day").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenId: varchar("token_id").notNull(),
    route: text("route").notNull(),
    outcome: text("outcome").$type<PublicApiUsageOutcome>().notNull(),
    calls: integer("calls").notNull().default(0),
    // Сумма, а не среднее: средние по вёдрам нельзя складывать, суммы можно.
    durationMsTotal: bigint("duration_ms_total", { mode: "number" }).notNull().default(0),
    lastCalledAt: timestamp("last_called_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    bucketIdx: uniqueIndex("public_api_usage_day_bucket_idx").on(
      table.day,
      table.workspaceId,
      table.tokenId,
      table.route,
      table.outcome,
    ),
    dayIdx: index("public_api_usage_day_day_idx").on(table.day),
    workspaceDayIdx: index("public_api_usage_day_workspace_day_idx").on(table.workspaceId, table.day),
    tokenDayIdx: index("public_api_usage_day_token_day_idx").on(table.tokenId, table.day),
  }),
);
export type PublicApiUsageDayRow = typeof publicApiUsageDay.$inferSelect;
export type PublicApiUsageDayInsert = typeof publicApiUsageDay.$inferInsert;

export const indexingArenaRuns = pgTable(
  "indexing_arena_runs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    sourceProfileId: varchar("source_profile_id").references(() => indexingProfiles.id, { onDelete: "set null" }),
    status: text("status").$type<IndexingArenaRunStatus>().notNull().default("pending"),
    cleanupStatus: text("cleanup_status").$type<IndexingArenaCleanupStatus>().notNull().default("pending"),
    cleanupError: text("cleanup_error"),
    configSnapshot: jsonb("config_snapshot").$type<IndexingArenaConfigDto>().notNull(),
    metrics: jsonb("metrics").$type<IndexingArenaMetricsDto>().notNull().default(sql`'{}'::jsonb`),
    stageTimings: jsonb("stage_timings").$type<IndexingArenaStageTimingsDto>().notNull().default(sql`'{}'::jsonb`),
    errors: jsonb("errors").$type<IndexingArenaRunErrorDto[]>().notNull().default(sql`'[]'::jsonb`),
    tempCollectionName: text("temp_collection_name"),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    baseStatusIdx: index("indexing_arena_runs_base_status_idx").on(table.baseId, table.status, table.createdAt),
    workspaceIdx: index("indexing_arena_runs_workspace_idx").on(table.workspaceId, table.createdAt),
    sourceProfileIdx: index("indexing_arena_runs_source_profile_idx").on(table.sourceProfileId, table.createdAt),
  }),
);
export type IndexingArenaRun = typeof indexingArenaRuns.$inferSelect;
export type IndexingArenaRunInsert = typeof indexingArenaRuns.$inferInsert;

export const ragArenaBenchmarks = pgTable(
  "rag_arena_benchmarks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
    targetEdition: varchar("target_edition", { length: 255 }),
    indexRevision: text("index_revision"),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    baseIdx: index("rag_arena_benchmarks_base_idx").on(table.baseId, table.createdAt),
    workspaceIdx: index("rag_arena_benchmarks_workspace_idx").on(table.workspaceId, table.createdAt),
  }),
);
export type RagArenaBenchmark = typeof ragArenaBenchmarks.$inferSelect;
export type RagArenaBenchmarkInsert = typeof ragArenaBenchmarks.$inferInsert;

export const ragArenaCases = pgTable(
  "rag_arena_cases",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    benchmarkId: varchar("benchmark_id")
      .notNull()
      .references(() => ragArenaBenchmarks.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    bucket: varchar("bucket", { length: 120 }).notNull(),
    question: text("question").notNull(),
    targetEdition: varchar("target_edition", { length: 255 }),
    expectedAbstention: boolean("expected_abstention").notNull().default(false),
    goldRefs: jsonb("gold_refs").notNull().default(sql`'[]'::jsonb`),
    mustHaveFacts: jsonb("must_have_facts").notNull().default(sql`'[]'::jsonb`),
    acceptableParaphrases: jsonb("acceptable_paraphrases").notNull().default(sql`'[]'::jsonb`),
    criticalFailures: jsonb("critical_failures").notNull().default(sql`'[]'::jsonb`),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    benchmarkOrderIdx: index("rag_arena_cases_benchmark_order_idx").on(table.benchmarkId, table.sortOrder, table.createdAt),
  }),
);
export type RagArenaCase = typeof ragArenaCases.$inferSelect;
export type RagArenaCaseInsert = typeof ragArenaCases.$inferInsert;

export const ragArenaExperiments = pgTable(
  "rag_arena_experiments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    benchmarkId: varchar("benchmark_id")
      .notNull()
      .references(() => ragArenaBenchmarks.id, { onDelete: "cascade" }),
    sourceSearchProfileId: varchar("source_search_profile_id").references(() => searchProfiles.id, {
      onDelete: "set null",
    }),
    name: varchar("name", { length: 120 }).notNull(),
    status: text("status").$type<RagArenaExperimentStatus>().notNull().default("pending"),
    configSnapshot: jsonb("config_snapshot").$type<RagArenaExperimentSnapshotConfig>().notNull(),
    summaryMetrics: jsonb("summary_metrics")
      .$type<RagArenaExperimentSummaryMetrics>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    errors: jsonb("errors").notNull().default(sql`'[]'::jsonb`),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    benchmarkIdx: index("rag_arena_experiments_benchmark_idx").on(table.benchmarkId, table.createdAt),
    baseStatusIdx: index("rag_arena_experiments_base_status_idx").on(table.baseId, table.status, table.createdAt),
    workspaceIdx: index("rag_arena_experiments_workspace_idx").on(table.workspaceId, table.createdAt),
  }),
);
export type RagArenaExperiment = typeof ragArenaExperiments.$inferSelect;
export type RagArenaExperimentInsert = typeof ragArenaExperiments.$inferInsert;

export const knowledgeBaseIndexingPolicy = pgTable("knowledge_base_indexing_policy", {
  id: varchar("id").primaryKey().default("kb_indexing_policy_singleton"),
  embeddingsProvider: varchar("embeddings_provider", { length: 255 }).notNull(),
  embeddingsModel: varchar("embeddings_model", { length: 255 }).notNull(),
  chunkSize: integer("chunk_size").notNull(),
  chunkOverlap: integer("chunk_overlap").notNull(),
  workerConcurrency: integer("worker_concurrency").notNull().default(4),
  embeddingBatchMaxChunks: integer("embedding_batch_max_chunks").notNull().default(8),
  embeddingBatchMaxTokens: integer("embedding_batch_max_tokens").notNull().default(4000),
  qdrantUpsertMaxPoints: integer("qdrant_upsert_max_points").notNull().default(8),
  qdrantUpsertMaxBytes: integer("qdrant_upsert_max_bytes").notNull().default(5000000),
  defaultSchema: jsonb("default_schema").notNull().default(sql`'[]'::jsonb`),
  policyHash: text("policy_hash"),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
export type KnowledgeBaseIndexingPolicy = typeof knowledgeBaseIndexingPolicy.$inferSelect;
export type KnowledgeBaseIndexingPolicyInsert = typeof knowledgeBaseIndexingPolicy.$inferInsert;

export const knowledgeBaseIndexingJobStatuses = ["pending", "processing", "completed", "failed", "paused", "canceled"] as const;
export type KnowledgeBaseIndexingJobStatus = (typeof knowledgeBaseIndexingJobStatuses)[number];

// Кто инициировал индексацию. `user` — работа пространства (загрузка документов, ручной запуск
// индексации, автоиндексация): расход эмбеддингов тарифицируется пространству. `platform_admin` —
// служебная операция платформы (миграция/переиндексация KB-коллекций из админки при смене
// глобального embedding-провайдера): расход пишется в usage-леджер, но кредиты пространства не
// списываются и нехватка баланса такую операцию не блокирует.
export const knowledgeBaseIndexingJobOrigins = ["user", "platform_admin"] as const;
export type KnowledgeBaseIndexingJobOrigin = (typeof knowledgeBaseIndexingJobOrigins)[number];

export const archiveImportConflictPolicies = ["skip", "replace", "new_version"] as const;
export type ArchiveImportConflictPolicy = (typeof archiveImportConflictPolicies)[number];

export const knowledgeDocumentImportJobStatuses = [
  "pending",
  "processing",
  "completed",
  "completed_with_warnings",
  "canceled",
  "failed",
] as const;
export type KnowledgeDocumentImportJobStatus = (typeof knowledgeDocumentImportJobStatuses)[number];

export const knowledgeDocumentImportJobPhases = [
  "queued",
  "xlsx_parsing",
  "persisting_workbook",
  "ai_ocr_preparing",
  "ai_ocr_rendering",
  "ai_ocr_extracting",
  "ai_ocr_finalizing",
  "docling_submitted",
  "docling_waiting",
  "docling_fetching_result",
  "fallback_pdfjs",
  "storing_images",
  "finalizing",
  "completed",
  "failed",
  "canceled",
] as const;
export type KnowledgeDocumentImportJobPhase = (typeof knowledgeDocumentImportJobPhases)[number];

export const knowledgeDocumentImportSourceKinds = ["pdf", "docx", "xlsx", "image"] as const;
export type KnowledgeDocumentImportSourceKind = (typeof knowledgeDocumentImportSourceKinds)[number];

export const knowledgeDocumentImportPipelines = ["docling", "pdfjs", "excel_workbook", "vision_ocr"] as const;
export type KnowledgeDocumentImportPipeline = (typeof knowledgeDocumentImportPipelines)[number];

export const knowledgeDocumentImportModes = ["standard", "ai_ocr"] as const;
export type KnowledgeDocumentImportMode = (typeof knowledgeDocumentImportModes)[number];

export const knowledgeDocumentImportOcrDecisions = ["off", "on", "unsure"] as const;
export type KnowledgeDocumentImportOcrDecision = (typeof knowledgeDocumentImportOcrDecisions)[number];

export const knowledgeUploadSourceKinds = [
  "regular_batch",
  "folder_batch",
  "archive_legacy",
  "json_legacy",
  "document_legacy",
  // Волна 3/U2: единая зона загрузки без клиентского выбора типа импорта.
  "unified",
] as const;
export type KnowledgeUploadSourceKind = (typeof knowledgeUploadSourceKinds)[number];

/**
 * Физические `knowledge_upload_*` таблицы обслуживают транспорт загрузки и для БЗ,
 * и для постоянных файлов ассистента. Имя сохраняем ради rolling compatibility;
 * целевой домен задаётся явной парой scope + ссылкой на ровно один агрегат.
 */
export type KnowledgeUploadSessionScope = Extract<IngestScope, "kb" | "agent" | "chat">;

export const knowledgeUploadSessionStatuses = [
  "pending",
  "uploading",
  "processing",
  "completed",
  "completed_with_errors",
  "failed",
  "canceled",
] as const;
export type KnowledgeUploadSessionStatus = (typeof knowledgeUploadSessionStatuses)[number];

export const knowledgeUploadImportKinds = [
  "document_file",
  "archive",
  "json_dataset",
  // Волна 3/U2: файл единой зоны — тип определяет серверный detect, не клиент.
  "ingest_source",
] as const;
export type KnowledgeUploadImportKind = (typeof knowledgeUploadImportKinds)[number];

export const knowledgeUploadStrategies = ["multipart"] as const;
export type KnowledgeUploadStrategy = (typeof knowledgeUploadStrategies)[number];

export const knowledgeUploadItemUploadStatuses = [
  "pending",
  "uploading",
  "uploaded",
  "failed",
  "canceled",
] as const;
export type KnowledgeUploadItemUploadStatus = (typeof knowledgeUploadItemUploadStatuses)[number];

export const knowledgeUploadItemProcessingStatuses = [
  "pending",
  "ready",
  "needs_config",
  "queued",
  "processing",
  "paused",
  "completed",
  "completed_with_errors",
  "failed",
  "canceled",
] as const;
export type KnowledgeUploadItemProcessingStatus = (typeof knowledgeUploadItemProcessingStatuses)[number];

export type KnowledgeUploadSessionUploadedPart = {
  partNumber: number;
  etag: string;
  size: number;
  checksumSha256?: string | null;
  uploadedAt: string;
};

export const knowledgeUploadSessions = pgTable(
  "knowledge_upload_sessions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    scope: text("scope").$type<KnowledgeUploadSessionScope>().notNull().default("kb"),
    baseId: varchar("base_id")
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "cascade" }),
    // Назначение "chat" (0358): медиа чата грузится тем же транспортом частями.
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "cascade" }),
    parentId: varchar("parent_id"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    clientSessionKey: text("client_session_key").notNull(),
    sourceKind: text("source_kind").$type<KnowledgeUploadSourceKind>().notNull(),
    status: text("status").$type<KnowledgeUploadSessionStatus>().notNull().default("pending"),
    totalItems: integer("total_items").notNull().default(0),
    uploadingItems: integer("uploading_items").notNull().default(0),
    uploadedItems: integer("uploaded_items").notNull().default(0),
    processingItems: integer("processing_items").notNull().default(0),
    completedItems: integer("completed_items").notNull().default(0),
    failedItems: integer("failed_items").notNull().default(0),
    canceledItems: integer("canceled_items").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceBaseIdx: index("knowledge_upload_sessions_workspace_base_idx").on(
      table.workspaceId,
      table.baseId,
      table.updatedAt,
    ),
    workspaceAgentIdx: index("knowledge_upload_sessions_workspace_agent_idx").on(
      table.workspaceId,
      table.agentId,
      table.updatedAt,
    ),
    statusIdx: index("knowledge_upload_sessions_status_idx").on(table.status, table.updatedAt),
    // 0351: FK-индекс под каскад purge архивных ассистентов; частичный — NULL каскаду не нужен.
    agentIdx: index("knowledge_upload_sessions_agent_idx")
      .on(table.agentId)
      .where(sql`${table.agentId} IS NOT NULL`),
    // 0358: то же для каскада удаления чата.
    chatIdx: index("knowledge_upload_sessions_chat_idx")
      .on(table.chatId)
      .where(sql`${table.chatId} IS NOT NULL`),
    workspaceChatIdx: index("knowledge_upload_sessions_workspace_chat_idx")
      .on(table.workspaceId, table.chatId, table.updatedAt)
      .where(sql`${table.chatId} IS NOT NULL`),
    clientSessionIdx: index("knowledge_upload_sessions_client_session_idx").on(
      table.workspaceId,
      table.clientSessionKey,
    ),
    agentClientSessionUniqueIdx: uniqueIndex("knowledge_upload_sessions_agent_client_session_unique_idx")
      .on(table.workspaceId, table.agentId, table.clientSessionKey)
      .where(sql`${table.scope} = 'agent'`),
    // 0358: та же идемпотентность создания сессии, что у ассистента, — по чату.
    chatClientSessionUniqueIdx: uniqueIndex("knowledge_upload_sessions_chat_client_session_unique_idx")
      .on(table.workspaceId, table.chatId, table.clientSessionKey)
      .where(sql`${table.scope} = 'chat'`),
    targetCheck: check(
      "knowledge_upload_sessions_target_check",
      sql`(${table.scope} = 'kb' AND ${table.baseId} IS NOT NULL AND ${table.agentId} IS NULL AND ${table.chatId} IS NULL)
          OR (${table.scope} = 'agent' AND ${table.baseId} IS NULL AND ${table.agentId} IS NOT NULL AND ${table.chatId} IS NULL)
          OR (${table.scope} = 'chat' AND ${table.baseId} IS NULL AND ${table.chatId} IS NOT NULL)`,
    ),
  }),
);
export type KnowledgeUploadSession = typeof knowledgeUploadSessions.$inferSelect;
export type KnowledgeUploadSessionInsert = typeof knowledgeUploadSessions.$inferInsert;

export const knowledgeUploadSessionItems = pgTable(
  "knowledge_upload_session_items",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => knowledgeUploadSessions.id, { onDelete: "cascade" }),
    clientFileKey: text("client_file_key").notNull(),
    relativePath: text("relative_path"),
    fileName: text("file_name").notNull(),
    fileSize: bigint("file_size", { mode: "number" }).notNull().default(0),
    mimeType: text("mime_type"),
    importKind: text("import_kind").$type<KnowledgeUploadImportKind>().notNull(),
    uploadStrategy: text("upload_strategy").$type<KnowledgeUploadStrategy>().notNull().default("multipart"),
    storageKey: text("storage_key"),
    multipartUploadId: text("multipart_upload_id"),
    chunkSize: integer("chunk_size"),
    totalParts: integer("total_parts"),
    uploadedParts: jsonb("uploaded_parts")
      .$type<KnowledgeUploadSessionUploadedPart[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    uploadedBytes: bigint("uploaded_bytes", { mode: "number" }).notNull().default(0),
    uploadStatus: text("upload_status")
      .$type<KnowledgeUploadItemUploadStatus>()
      .notNull()
      .default("pending"),
    processingStatus: text("processing_status")
      .$type<KnowledgeUploadItemProcessingStatus>()
      .notNull()
      .default("pending"),
    importOptions: jsonb("import_options").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    executorJobId: text("executor_job_id"),
    checksumSha256: text("checksum_sha256"),
    // Потоковый sha256 всего файла при приёме (конвейер приёма, C11): собирается из
    // per-part хэшей на финализации; algo фиксирует алгоритм на будущее.
    contentSha256: varchar("content_sha256", { length: 64 }),
    contentDigestAlgo: text("content_digest_algo"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    uploadStartedAt: timestamp("upload_started_at", { withTimezone: true }),
    uploadCompletedAt: timestamp("upload_completed_at", { withTimezone: true }),
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    processingCompletedAt: timestamp("processing_completed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    sessionIdx: index("knowledge_upload_session_items_session_idx").on(table.sessionId, table.createdAt),
    clientFileIdx: index("knowledge_upload_session_items_client_file_idx").on(table.sessionId, table.clientFileKey),
    uploadStatusIdx: index("knowledge_upload_session_items_upload_status_idx").on(table.uploadStatus, table.updatedAt),
    processingStatusIdx: index("knowledge_upload_session_items_processing_status_idx").on(
      table.processingStatus,
      table.updatedAt,
    ),
    executorJobIdx: index("knowledge_upload_session_items_executor_job_idx").on(table.executorJobId),
  }),
);
export type KnowledgeUploadSessionItem = typeof knowledgeUploadSessionItems.$inferSelect;
export type KnowledgeUploadSessionItemInsert = typeof knowledgeUploadSessionItems.$inferInsert;

export type KnowledgeDocumentImportPreflightPageSummary = {
  pageNumber: number;
  textChars: number;
  alphaNumChars: number;
  alphaRatio: number;
  hasUsefulText: boolean;
};

export type KnowledgeDocumentImportPreflightSummary = {
  sampledPageNumbers: number[];
  sampledPageCount: number;
  usefulPageCount: number;
  usefulPageRatio: number;
  totalSampleTextChars: number;
  recommendation: KnowledgeDocumentImportOcrDecision;
  pages: KnowledgeDocumentImportPreflightPageSummary[];
};

export const knowledgeBaseIndexingJobs = pgTable(
  "knowledge_base_indexing_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    jobType: text("job_type").notNull().default("knowledge_base_indexing"),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    versionId: varchar("version_id")
      .notNull()
      .references(() => knowledgeDocumentVersions.id, { onDelete: "cascade" }),
    status: text("status").$type<KnowledgeBaseIndexingJobStatus>().notNull().default("pending"),
    // Инициатор работы: определяет, тарифицировать ли расход эмбеддингов пространству.
    origin: text("origin").$type<KnowledgeBaseIndexingJobOrigin>().notNull().default("user"),
    attempts: integer("attempts").notNull().default(0),
    // Холостые переносы на занятом advisory-локе документа: не ошибка (в last_error не пишем)
    // и не попытка (attempts восстанавливается) — отдельный счётчик для диагностики (S16).
    lockBusyCount: integer("lock_busy_count").notNull().default(0),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    lastError: text("last_error"),
    chunkCount: integer("chunk_count"),
    totalChars: integer("total_chars"),
    totalTokens: integer("total_tokens"),
    // Сквозная ссылка «стадия index конвейера приёма → задача индексации» (0383). Без FK: задача
    // переживает источник, а журнал приёма находит свою задачу по идентификатору, а не по времени.
    ingestSourceId: uuid("ingest_source_id"),
    ingestStageRunId: uuid("ingest_stage_run_id"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    uniqueJobIdx: uniqueIndex("knowledge_base_indexing_jobs_unique_job_idx").on(
      table.jobType,
      table.documentId,
      table.versionId,
    ),
    workspaceIdx: index("knowledge_base_indexing_jobs_workspace_idx").on(
      table.workspaceId,
      table.status,
      table.nextRetryAt,
    ),
    baseIdx: index("knowledge_base_indexing_jobs_base_idx").on(table.baseId, table.status, table.nextRetryAt),
    // 0260: FK-индексы под каскад удаления документа/версии (document_id/version_id — оба лишь внутри
    // составного unique-индекса, не ведущие → seq-scan дочерней таблицы при DELETE documents/versions).
    versionIdx: index("knowledge_base_indexing_jobs_version_id_idx").on(table.versionId),
    documentIdx: index("knowledge_base_indexing_jobs_document_id_idx").on(table.documentId),
    ingestSourceIdx: index("knowledge_base_indexing_jobs_ingest_source_idx")
      .on(table.ingestSourceId)
      .where(sql`${table.ingestSourceId} IS NOT NULL`),
  }),
);
export type KnowledgeBaseIndexingJob = typeof knowledgeBaseIndexingJobs.$inferSelect;
export type KnowledgeBaseIndexingJobInsert = typeof knowledgeBaseIndexingJobs.$inferInsert;

export type KnowledgeDeleteJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "canceled";
export type KnowledgeDeleteJobType = "delete_base" | "delete_node";

export const knowledgeDeleteJobs = pgTable(
  "knowledge_delete_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    jobType: text("job_type").$type<KnowledgeDeleteJobType>().notNull(),
    workspaceId: varchar("workspace_id").notNull(),
    baseId: varchar("base_id").notNull(),
    nodeId: varchar("node_id"),
    status: text("status").$type<KnowledgeDeleteJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    requestedByUserId: varchar("requested_by_user_id"),
    payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
    error: text("error"),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIdx: index("knowledge_delete_jobs_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.nextRetryAt,
    ),
    baseStatusIdx: index("knowledge_delete_jobs_base_status_idx").on(
      table.baseId,
      table.status,
      table.nextRetryAt,
    ),
    scopeIdx: index("knowledge_delete_jobs_scope_idx").on(
      table.workspaceId,
      table.baseId,
      table.nodeId,
      table.status,
      table.createdAt,
    ),
    createdAtIdx: index("knowledge_delete_jobs_created_at_idx").on(table.createdAt),
    activeNodeUniqueIdx: uniqueIndex("knowledge_delete_jobs_active_node_idx")
      .on(table.workspaceId, table.baseId, table.nodeId)
      .where(sql`job_type = 'delete_node' AND status IN ('pending', 'processing')`),
    activeBaseDeleteUniqueIdx: uniqueIndex("knowledge_delete_jobs_active_base_delete_idx")
      .on(table.workspaceId, table.baseId)
      .where(sql`job_type = 'delete_base' AND status IN ('pending', 'processing')`),
  }),
);
export type KnowledgeDeleteJob = typeof knowledgeDeleteJobs.$inferSelect;
export type KnowledgeDeleteJobInsert = typeof knowledgeDeleteJobs.$inferInsert;

export const knowledgeBaseTransferJobTypes = [
  "export_base",
  "import_base",
  "update_base_preview",
  "update_base_apply",
] as const;
export type KnowledgeBaseTransferJobTypeRow = (typeof knowledgeBaseTransferJobTypes)[number];

export const knowledgeBaseTransferJobStatuses = [
  "pending",
  "processing",
  "completed",
  "failed",
  "canceled",
] as const;
export type KnowledgeBaseTransferJobStatusRow =
  (typeof knowledgeBaseTransferJobStatuses)[number];

/**
 * Перенос базы знаний архивом между инстансами: задание на выгрузку базы в zip и задание на
 * загрузку базы из zip. Формат пакета и границы v1 — shared/knowledge-base-transfer.ts,
 * дизайн — docs/features/knowledge-base/base-archive-transfer.md.
 *
 * Почему отдельная таблица, а не knowledge_delete_jobs: у переноса есть числовой прогресс
 * (`processed_units`/`total_units`), отчёт (`report`) и произведённый артефакт в объектном
 * хранилище (`archive_object_key`), которого у удаления нет вовсе.
 *
 * `base_id` без FK намеренно: у импорта базы ещё нет в момент постановки, а после удаления
 * базы задание остаётся в журнале как след операции.
 */
export const knowledgeBaseTransferJobs = pgTable(
  "knowledge_base_transfer_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    jobType: text("job_type").$type<KnowledgeBaseTransferJobTypeRow>().notNull(),
    workspaceId: varchar("workspace_id").notNull(),
    /** Экспорт: база-источник. Импорт: созданная база (NULL, пока не создана). */
    baseId: varchar("base_id"),
    baseName: text("base_name"),
    status: text("status")
      .$type<KnowledgeBaseTransferJobStatusRow>()
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    requestedByUserId: varchar("requested_by_user_id"),
    formatVersion: integer("format_version").notNull().default(1),
    /** Импорт: загруженный архив в бакете пространства (`kb-transfer/imports/...`). */
    sourceObjectKey: text("source_object_key"),
    /** Экспорт: собранный архив (`kb-transfer/exports/...`). Пусто после уборки по сроку. */
    archiveObjectKey: text("archive_object_key"),
    archiveSizeBytes: bigint("archive_size_bytes", { mode: "number" }),
    /** Архив завершённого экспорта удалён свипом ретенции: задание есть, файла уже нет. */
    archiveExpired: boolean("archive_expired").notNull().default(false),
    totalUnits: integer("total_units").notNull().default(0),
    processedUnits: integer("processed_units").notNull().default(0),
    payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
    report: jsonb("report"),
    error: text("error"),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => ({
    claimIdx: index("knowledge_base_transfer_jobs_claim_idx").on(
      table.status,
      table.nextRetryAt,
      table.createdAt,
    ),
    workspaceIdx: index("knowledge_base_transfer_jobs_workspace_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
    // Ретенция архивов: свип ищет завершённые задания с ещё живым объектом.
    retentionIdx: index("knowledge_base_transfer_jobs_retention_idx")
      .on(table.finishedAt)
      .where(sql`archive_object_key IS NOT NULL AND archive_expired = false`),
    // Одна активная выгрузка на базу: повтор возвращает существующее задание.
    activeExportUniqueIdx: uniqueIndex("knowledge_base_transfer_jobs_active_export_idx")
      .on(table.workspaceId, table.baseId)
      .where(sql`job_type = 'export_base' AND status IN ('pending', 'processing')`),
    // Одно активное «Обновить из архива» на базу (предпросмотр или применение): два обновления
    // одной базы не должны сравнивать и писать её одновременно.
    activeUpdateUniqueIdx: uniqueIndex("knowledge_base_transfer_jobs_active_update_idx")
      .on(table.workspaceId, table.baseId)
      .where(sql`job_type IN ('update_base_preview', 'update_base_apply') AND status IN ('pending', 'processing')`),
    // Уборка архивов обновлений по сроку: только строки, у которых архив ещё лежит.
    updateSourceExpiryIdx: index("knowledge_base_transfer_jobs_update_source_expiry_idx")
      .on(table.finishedAt)
      .where(sql`job_type IN ('update_base_preview', 'update_base_apply') AND source_object_key IS NOT NULL`),
  }),
);
export type KnowledgeBaseTransferJobRow = typeof knowledgeBaseTransferJobs.$inferSelect;
export type KnowledgeBaseTransferJobInsert = typeof knowledgeBaseTransferJobs.$inferInsert;

/**
 * Диагностическая выгрузка платформы: обезличенный архив «как работала система» за период
 * (shared/platform-diagnostics.ts, server/platform-diagnostics). Задание уровня инстанса: без
 * workspace_id, запускает и скачивает только администратор платформы. Очередь — как у переноса баз
 * знаний: pending → processing → completed | failed, повтор с задержкой, архив живёт ограниченный срок.
 * Скачивания считаются в самой строке — это и есть след «кто и когда забрал архив».
 */
export const platformDiagnosticExports = pgTable(
  "platform_diagnostic_exports",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    requestedByUserId: varchar("requested_by_user_id").notNull(),
    /** «ГГГГ-ММ-ДД» — сутки UTC включительно; ISO-время в UTC — точная граница (server/platform-diagnostics/diagnostics-range.ts). */
    rangeFrom: varchar("range_from", { length: 40 }).notNull(),
    rangeTo: varchar("range_to", { length: 40 }).notNull(),
    sections: jsonb("sections").notNull().default(sql`'[]'::jsonb`),
    archiveObjectKey: text("archive_object_key"),
    archiveSizeBytes: bigint("archive_size_bytes", { mode: "number" }),
    archiveExpired: boolean("archive_expired").notNull().default(false),
    totalUnits: integer("total_units").notNull().default(0),
    processedUnits: integer("processed_units").notNull().default(0),
    report: jsonb("report"),
    error: text("error"),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    /** Администратор попросил отменить идущую сборку: сборщик проверяет отметку вместе с прогрессом. */
    cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
    downloadCount: integer("download_count").notNull().default(0),
    lastDownloadedAt: timestamp("last_downloaded_at", { withTimezone: true }),
    lastDownloadedByUserId: varchar("last_downloaded_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => ({
    claimIdx: index("platform_diagnostic_exports_claim_idx").on(table.status, table.nextRetryAt, table.createdAt),
    // Ретенция архивов: свип ищет завершённые задания с ещё живым объектом.
    retentionIdx: index("platform_diagnostic_exports_retention_idx")
      .on(table.finishedAt)
      .where(sql`archive_object_key IS NOT NULL AND archive_expired = false`),
  }),
);
export type PlatformDiagnosticExportRow = typeof platformDiagnosticExports.$inferSelect;
export type PlatformDiagnosticExportInsert = typeof platformDiagnosticExports.$inferInsert;

/**
 * Просмотры переписки администраторами платформы (журнал сессий, 0473). Только дописывается; без внешних ключей,
 * чтобы запись пережила удаление чата и учётной записи. Срок хранения — правило очистки pg.admin_chat_view_audit.
 */
export const adminChatViewAudit = pgTable(
  "admin_chat_view_audit",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    chatId: varchar("chat_id").notNull(),
    workspaceId: varchar("workspace_id"),
    chatOwnerUserId: varchar("chat_owner_user_id"),
    viewerUserId: varchar("viewer_user_id").notNull(),
    // «view» — открыл карточку сессии, «export» — скачал чат архивом (H-159).
    action: varchar("action", { length: 16 }).$type<"view" | "export">().notNull().default("view"),
    viewedAt: timestamp("viewed_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    viewedAtIdx: index("admin_chat_view_audit_viewed_at_idx").on(table.viewedAt),
    chatIdx: index("admin_chat_view_audit_chat_idx").on(table.chatId, table.viewedAt),
  }),
);
export type AdminChatViewAuditRow = typeof adminChatViewAudit.$inferSelect;

export const knowledgeDocumentIndexRevisionStatuses = [
  "processing",
  "ready",
  "failed",
  "canceled",
] as const;
export type KnowledgeDocumentIndexRevisionStatus =
  (typeof knowledgeDocumentIndexRevisionStatuses)[number];

export const knowledgeDocumentIndexRevisions = pgTable(
  "knowledge_document_index_revisions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    versionId: varchar("version_id").references(() => knowledgeDocumentVersions.id, {
      onDelete: "set null",
    }),
    chunkSetId: varchar("chunk_set_id").references(() => knowledgeDocumentChunkSets.id, {
      onDelete: "set null",
    }),
    policyHash: text("policy_hash"),
    embeddingProviderId: varchar("embedding_provider_id", { length: 255 }),
    embeddingModel: text("embedding_model"),
    status: text("status")
      .$type<KnowledgeDocumentIndexRevisionStatus>()
      .notNull()
      .default("processing"),
    error: text("error"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    chunkCount: integer("chunk_count").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    totalChars: integer("total_chars").notNull().default(0),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    documentIdx: index("knowledge_document_index_revisions_document_idx").on(
      table.documentId,
      table.createdAt,
    ),
    workspaceBaseStatusIdx: index(
      "knowledge_document_index_revisions_workspace_base_status_idx",
    ).on(table.workspaceId, table.baseId, table.status),
    // FK-индексы под SET NULL при каскаде удаления версий/чанк-сетов.
    versionIdx: index("knowledge_document_index_revisions_version_id_idx").on(table.versionId),
    chunkSetIdx: index("knowledge_document_index_revisions_chunk_set_id_idx").on(table.chunkSetId),
    // 0260: FK-индекс под каскад удаления БЗ (base_id; в составном он лишь 2-й после workspace_id).
    baseIdx: index("knowledge_document_index_revisions_base_id_idx").on(table.baseId),
  }),
);

export const knowledgeDocumentIndexStatuses = [
  "not_indexed",
  "outdated",
  "indexing",
  "up_to_date",
  "skipped",
  "error",
] as const;
export type KnowledgeDocumentIndexStatus = (typeof knowledgeDocumentIndexStatuses)[number];

export const knowledgeBaseIndexStatuses = [
  "not_indexed",
  "outdated",
  "indexing",
  "up_to_date",
  "partial",
  "error",
] as const;
export type KnowledgeBaseIndexStatus = (typeof knowledgeBaseIndexStatuses)[number];

export const knowledgeDocumentIndexState = pgTable(
  "knowledge_document_index_state",
  {
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    indexedVersionId: varchar("indexed_version_id").references(() => knowledgeDocumentVersions.id, {
      onDelete: "set null",
    }),
    chunkSetId: varchar("chunk_set_id").references(() => knowledgeDocumentChunkSets.id, {
      onDelete: "set null",
    }),
    policyHash: text("policy_hash"),
    embeddingProviderId: varchar("embedding_provider_id", { length: 255 }),
    embeddingModel: text("embedding_model"),
    status: text("status")
      .$type<KnowledgeDocumentIndexStatus>()
      .notNull()
      .default("not_indexed"),
    error: text("error"),
    indexedAt: timestamp("indexed_at"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.baseId, table.documentId] }),
    baseStatusIdx: index("knowledge_document_index_state_base_status_idx").on(
      table.baseId,
      table.status,
    ),
    workspaceBaseIdx: index("knowledge_document_index_state_workspace_base_idx").on(
      table.workspaceId,
      table.baseId,
    ),
    documentIdx: index("knowledge_document_index_state_document_idx").on(table.documentId),
    // FK-индексы под SET NULL при каскаде удаления версий/чанк-сетов.
    indexedVersionIdx: index("knowledge_document_index_state_indexed_version_id_idx").on(
      table.indexedVersionId,
    ),
    chunkSetIdx: index("knowledge_document_index_state_chunk_set_id_idx").on(table.chunkSetId),
  }),
);
export type KnowledgeDocumentIndexStateRecord = typeof knowledgeDocumentIndexState.$inferSelect;
export type KnowledgeDocumentIndexStateInsert = typeof knowledgeDocumentIndexState.$inferInsert;

export const knowledgeBaseIndexState = pgTable(
  "knowledge_base_index_state",
  {
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<KnowledgeBaseIndexStatus>()
      .notNull()
      .default("not_indexed"),
    totalDocuments: integer("total_documents").notNull().default(0),
    outdatedDocuments: integer("outdated_documents").notNull().default(0),
    indexingDocuments: integer("indexing_documents").notNull().default(0),
    errorDocuments: integer("error_documents").notNull().default(0),
    upToDateDocuments: integer("up_to_date_documents").notNull().default(0),
    policyHash: text("policy_hash"),
    embeddingProviderId: varchar("embedding_provider_id", { length: 255 }),
    embeddingModel: text("embedding_model"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.baseId] }),
    statusIdx: index("knowledge_base_index_state_status_idx").on(table.workspaceId, table.status),
    // 0260: FK-индекс под каскад удаления БЗ (base_id; в PK он 2-й после workspace_id).
    baseIdx: index("knowledge_base_index_state_base_id_idx").on(table.baseId),
  }),
);
export type KnowledgeBaseIndexStateRecord = typeof knowledgeBaseIndexState.$inferSelect;
export type KnowledgeBaseIndexStateInsert = typeof knowledgeBaseIndexState.$inferInsert;

/**
 * Статусы портрета базы знаний: `pending` — ждёт сборки (новая база, событие изменения, сев
 * миграции), `ready` — портрет построен, `error` — сборка упала (повтор по `next_attempt_at`),
 * `empty` — в базе нет проиндексированных документов, портрет появится по событию индексации.
 */
export const knowledgeBaseCardStatuses = ["pending", "ready", "error", "empty"] as const;
export type KnowledgeBaseCardStatus = (typeof knowledgeBaseCardStatuses)[number];

/**
 * Портрет базы знаний («RAG перед RAG», docs/system-knowledge-catalog-routing-strategy-2026-09.md §5.2):
 * описание моделью по содержимому (summary/answers/not_included/also_known_as/topics), текст для
 * эмбеддинга и учёт тематических центров, лежащих точками в коллекции каталога Qdrant
 * `ws_<ws>__proj_kbcard__coll_<provider>_d<dim>`. 1:1 к базе, для любой базы без порогов. Строка
 * создаётся вместе с базой (`pending`), события изменения базы возвращают её в `pending`, воркер
 * `kb-card-refresh` читает только эту очередь. Каскад: база удалена → карточка удалена.
 */
export const knowledgeBaseCards = pgTable(
  "knowledge_base_cards",
  {
    baseId: varchar("base_id")
      .primaryKey()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    summary: text("summary").notNull().default(""),
    answers: text("answers").notNull().default(""),
    notIncluded: text("not_included").notNull().default(""),
    alsoKnownAs: text("also_known_as").array().notNull().default(sql`'{}'::text[]`),
    topics: text("topics").array().notNull().default(sql`'{}'::text[]`),
    cardText: text("card_text").notNull().default(""),
    cardVectorId: text("card_vector_id"),
    centroidCount: integer("centroid_count").notNull().default(0),
    embeddingProviderId: varchar("embedding_provider_id", { length: 255 }),
    embeddingModel: text("embedding_model"),
    contentFingerprint: text("content_fingerprint"),
    computedAt: timestamp("computed_at"),
    computedStatus: text("computed_status").$type<KnowledgeBaseCardStatus>().notNull().default("pending"),
    pendingReason: text("pending_reason"),
    errorMessage: text("error_message"),
    cardVersion: integer("card_version").notNull().default(0),
    modelId: varchar("model_id", { length: 255 }),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    // Очередь воркера: только строки, ждущие сборки.
    pendingIdx: index("knowledge_base_cards_pending_idx")
      .on(table.updatedAt)
      .where(sql`${table.computedStatus} = 'pending'`),
    // Повтор после ошибки — по наступлению next_attempt_at.
    errorRetryIdx: index("knowledge_base_cards_error_retry_idx")
      .on(table.nextAttemptAt)
      .where(sql`${table.computedStatus} = 'error'`),
    workspaceIdx: index("knowledge_base_cards_workspace_idx").on(table.workspaceId, table.computedStatus),
  }),
);
export type KnowledgeBaseCardRecord = typeof knowledgeBaseCards.$inferSelect;
export type KnowledgeBaseCardInsert = typeof knowledgeBaseCards.$inferInsert;

export const indexingStages = [
  "initializing",
  "creating_collection",
  "chunking",
  "vectorizing",
  "uploading",
  "verifying",
  "completed",
  "error",
] as const;
export type IndexingStage = (typeof indexingStages)[number];

export const knowledgeBaseIndexingActionStatuses = ["processing", "paused", "canceled", "done", "error"] as const;
export type KnowledgeBaseIndexingActionStatus = (typeof knowledgeBaseIndexingActionStatuses)[number];

export type KnowledgeBaseIndexingAction = {
  workspaceId: string;
  baseId: string;
  actionId: string;
  status: KnowledgeBaseIndexingActionStatus;
  stage: IndexingStage;
  displayText?: string | null;
  payload?: Record<string, unknown> | null;
  userId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export const knowledgeBaseIndexingActionSchema = z.object({
  workspaceId: z.string().min(1),
  baseId: z.string().min(1),
  actionId: z.string().min(1),
  status: z.enum(knowledgeBaseIndexingActionStatuses),
  stage: z.enum(indexingStages),
  displayText: z.string().nullable().optional(),
  payload: z.record(z.string(), z.any()).nullable().optional(),
  userId: z.string().nullable().optional(),
  createdAt: z.string().datetime().nullable().optional(),
  updatedAt: z.string().datetime().nullable().optional(),
});

export type IndexingHistoryItem = {
  actionId: string;
  status: KnowledgeBaseIndexingActionStatus;
  stage: IndexingStage;
  displayText: string | null;
  startedAt: string;
  finishedAt: string | null;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  totalDocuments: number;
  processedDocuments: number;
  failedDocuments: number;
  totalChunks: number;
};

export type IndexingHistoryResponse = {
  items: IndexingHistoryItem[];
  total: number;
};

export type IndexingLogResponse = {
  config?: Record<string, unknown> | null;
  events?: Array<{
    timestamp: string;
    stage: string;
    message: string;
    error?: string;
    metadata?: Record<string, unknown>;
  }> | null;
  errors?: Array<{
    documentId: string;
    documentTitle: string;
    error: string;
    stage: string;
    timestamp: string;
  }> | null;
  actionId: string;
  summary: {
    status: KnowledgeBaseIndexingActionStatus;
    stage: IndexingStage;
    displayText: string | null;
    startedAt: string;
    finishedAt: string | null;
    userId: string | null;
    userName: string | null;
    userEmail: string | null;
    totalDocuments: number;
    processedDocuments: number;
    failedDocuments: number;
    totalChunks: number;
  };
  jobs: Array<{
    jobId: string;
    documentId: string;
    documentTitle: string;
    versionId: string;
    status: "pending" | "processing" | "completed" | "failed";
    chunkCount: number | null;
    totalChars: number | null;
    totalTokens: number | null;
    error: string | null;
    attempts: number;
    startedAt: string | null;
    finishedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
};

export const knowledgeBaseIndexingActions = pgTable(
  "knowledge_base_indexing_actions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    actionId: text("action_id").notNull(),
    status: text("status").$type<KnowledgeBaseIndexingActionStatus>().notNull().default("processing"),
    stage: text("stage").$type<IndexingStage>().notNull(),
    displayText: text("display_text"),
    payload: jsonb("payload").$type<Record<string, unknown> | null>().default(sql`'{}'::jsonb`),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    createdAtIdx: index("knowledge_base_indexing_actions_created_at_idx").on(table.createdAt),
    baseIdx: index("knowledge_base_indexing_actions_base_idx").on(table.workspaceId, table.baseId, table.updatedAt),
    statusIdx: index("knowledge_base_indexing_actions_status_idx").on(
      table.workspaceId,
      table.baseId,
      table.status,
    ),
    userIdx: index("knowledge_base_indexing_actions_user_idx").on(table.workspaceId, table.baseId, table.userId),
    uniqueAction: uniqueIndex("knowledge_base_indexing_actions_unique_idx").on(
      table.workspaceId,
      table.baseId,
      table.actionId,
    ),
    // 0260: FK-индекс под каскад удаления БЗ (base_id ведущим; в существующих индексах он 2-й).
    baseFkIdx: index("knowledge_base_indexing_actions_base_id_idx").on(table.baseId),
  }),
);
export type KnowledgeBaseIndexingActionRecord = typeof knowledgeBaseIndexingActions.$inferSelect;
export type KnowledgeBaseIndexingActionInsert = typeof knowledgeBaseIndexingActions.$inferInsert;

export const knowledgeBaseNodeTypes = ["folder", "document"] as const;
export type KnowledgeBaseNodeType = (typeof knowledgeBaseNodeTypes)[number];

export const knowledgeNodeSourceTypes = ["manual", "import", "crawl", "json_import"] as const;
export type KnowledgeNodeSourceType = (typeof knowledgeNodeSourceTypes)[number];

export const knowledgeBases = pgTable("knowledge_bases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull().default("База знаний"),
  description: text("description").notNull().default(""),
  /** Whether this KB has any resource_access_rules — used for fast pre-filter */
  hasAccessRules: boolean("has_access_rules").notNull().default(false),
  /**
   * Whether this KB has at least one active cross-workspace grant (knowledge_base_grants).
   * Денорм-флаг (по образцу hasAccessRules) для быстрого pre-filter листинга, чтобы не JOIN-ить
   * грант-таблицу на каждый листинг собственных KB. Источник истины — knowledge_base_grants;
   * поддерживается приложением при выдаче/отзыве гранта. Только on-prem (см. server/acl/kb-share-grants.ts).
   */
  isShared: boolean("is_shared").notNull().default(false),
  /**
   * Расшарена ли KB ВСЕМ пространствам инстанса (on-prem). Один флаг вместо N грантов: доступ
   * получают все текущие И будущие пространства. Источник истины для instance-уровня шаринга
   * (per-workspace гранты — в knowledge_base_grants). Только on-prem (server/acl/kb-share-grants.ts).
   */
  instanceShared: boolean("instance_shared").notNull().default(false),
  indexingConfigOverride: jsonb("indexing_config_override").$type<KnowledgeBaseIndexingOverride | null>(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  createdAtIdx: index("knowledge_bases_created_at_idx").on(table.createdAt),
}));

export const knowledgeNodeTypeEnum = pgEnum("knowledge_node_type", ["folder", "document"]);
export const knowledgeNodes = pgTable(
  "knowledge_nodes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    parentId: varchar("parent_id"),
    title: text("title").notNull().default("Без названия"),
    type: knowledgeNodeTypeEnum("type").$type<KnowledgeBaseNodeType>().notNull().default("document"),
    content: text("content"),
    slug: text("slug").notNull().default(""),
    path: ltree("path").notNull(),
    sourceType: text("source_type")
      .$type<KnowledgeNodeSourceType>()
      .notNull()
      .default("manual"),
    sourceConfig: jsonb("source_config")
      .$type<Record<string, unknown> | null>(),
    importFileName: text("import_file_name"),
    position: doublePrecision("position").notNull().default(0),
    /** Whether this node has any resource_access_rules — used for fast pre-filter */
    hasAccessRules: boolean("has_access_rules").notNull().default(false),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    parentReference: foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
      name: "knowledge_nodes_parent_id_fkey",
    }).onDelete("cascade"),
    baseSlugUnique: uniqueIndex("knowledge_nodes_base_slug_idx").on(
      table.baseId,
      table.slug,
    ),
  }),
);

export const knowledgeDocumentStatuses = ["draft", "published", "archived"] as const;
export type KnowledgeDocumentStatus = (typeof knowledgeDocumentStatuses)[number];

export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    nodeId: varchar("node_id")
      .notNull()
      .references(() => knowledgeNodes.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<KnowledgeDocumentStatus>()
      .notNull()
      .default("draft"),
    currentVersionId: varchar("current_version_id"),
    currentRevisionId: varchar("current_revision_id"),
    sourceUrl: text("source_url"),
    contentHash: text("content_hash"),
    language: text("language"),
    // Метки качества импорта (волна 3/N7): переживают исчезновение карточки источника.
    // Элемент: { code, severity: 'info'|'warning', stage?, detail?, at } — см. shared/ingestion.ts.
    qualityFlags: jsonb("quality_flags").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    // Волна 4/E14: сохранён ли исходный файл (null = импортирован до появления признака).
    // Точечная плашка «оригинал не сохранён — перепарсинг недоступен» вместо баннера на базу.
    hasOriginal: boolean("has_original"),
    versionTag: text("version_tag"),
    crawledAt: timestamp("crawled_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    // 0352 (Ц5 публичного API): ключ документа в системе интегратора. Синхронизация ведётся
    // по нему без таблицы соответствий на стороне вызывающего; уникален в пределах базы.
    externalId: varchar("external_id", { length: 255 }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    createdAtIdx: index("knowledge_documents_created_at_idx").on(table.createdAt),
    nodeUnique: uniqueIndex("knowledge_documents_node_id_key").on(table.nodeId),
    externalIdPerBaseUnique: uniqueIndex("knowledge_documents_base_external_id_uq")
      .on(table.baseId, table.externalId)
      .where(sql`${table.externalId} IS NOT NULL`),
    currentRevisionIdx: index("knowledge_documents_current_revision_idx").on(
      table.currentRevisionId,
    ),
    // 0260: FK-индекс под SET NULL при удалении версии + JOIN по текущей версии (current_version_id).
    currentVersionIdx: index("knowledge_documents_current_version_id_idx").on(
      table.currentVersionId,
    ),
  }),
);

export const knowledgeDocumentVersions = pgTable(
  "knowledge_document_versions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    authorId: varchar("author_id").references(() => users.id, { onDelete: "set null" }),
    contentJson: jsonb("content_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    contentText: text("content_text").notNull().default(""),
    hash: text("hash"),
    wordCount: integer("word_count").notNull().default(0),
    /**
     * Отпечаток содержимого архива (`contentSha256` записи documents.ndjson), из которого создана версия:
     * пишут импорт и «Обновить из архива». По нему обновление узнаёт неизменённый документ, не читая
     * содержимое версии; версия, созданная правкой в Унике, — NULL.
     */
    archiveContentSha256: text("archive_content_sha256"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    createdAtIdx: index("knowledge_document_versions_created_at_idx").on(table.createdAt),
    documentVersionUnique: uniqueIndex(
      "knowledge_document_versions_document_version_idx",
    ).on(table.documentId, table.versionNo),
    archiveContentShaIdx: index("knowledge_document_versions_archive_sha_idx")
      .on(table.documentId)
      .where(sql`${table.archiveContentSha256} IS NOT NULL`),
  }),
);

export const knowledgeDocumentRenderSegments = pgTable(
  "knowledge_document_render_segments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    versionId: varchar("version_id")
      .notNull()
      .references(() => knowledgeDocumentVersions.id, { onDelete: "cascade" }),
    blockIndex: integer("block_index").notNull(),
    blockId: text("block_id"),
    blockType: text("block_type").notNull(),
    html: text("html").notNull(),
    plainText: text("plain_text").notNull().default(""),
    charCount: integer("char_count").notNull().default(0),
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    versionIndexUnique: uniqueIndex(
      "knowledge_document_render_segments_version_index_idx",
    ).on(table.versionId, table.blockIndex),
    documentVersionIndex: index("knowledge_document_render_segments_document_version_idx").on(
      table.documentId,
      table.versionId,
    ),
    workspaceIndex: index("knowledge_document_render_segments_workspace_idx").on(table.workspaceId),
  }),
);

export interface KnowledgeExcelRangeBounds {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface KnowledgeExcelImportWarning {
  code: string;
  message: string;
  meta?: Record<string, unknown>;
}

export interface KnowledgeExcelPreviewRow {
  rowIndex: number;
  values: string[];
}

export const knowledgeExcelWorkbooks = pgTable(
  "knowledge_excel_workbooks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    nodeId: varchar("node_id")
      .notNull()
      .references(() => knowledgeNodes.id, { onDelete: "cascade" }),
    sourceFileName: text("source_file_name"),
    sourceFileHash: varchar("source_file_hash", { length: 64 }),
    format: varchar("format", { length: 16 }).notNull().default("xlsx"),
    sheetCount: integer("sheet_count").notNull().default(0),
    processedSheetCount: integer("processed_sheet_count").notNull().default(0),
    totalRowCount: integer("total_row_count").notNull().default(0),
    maxColumnCount: integer("max_column_count").notNull().default(0),
    totalCellCount: integer("total_cell_count").notNull().default(0),
    warnings: jsonb("warnings")
      .$type<KnowledgeExcelImportWarning[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    documentUnique: uniqueIndex("knowledge_excel_workbooks_document_id_key").on(table.documentId),
    baseIdx: index("knowledge_excel_workbooks_base_idx").on(table.baseId, table.createdAt),
    workspaceIdx: index("knowledge_excel_workbooks_workspace_idx").on(table.workspaceId, table.createdAt),
  }),
);

export const knowledgeExcelSheets = pgTable(
  "knowledge_excel_sheets",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workbookId: varchar("workbook_id")
      .notNull()
      .references(() => knowledgeExcelWorkbooks.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    sheetIndex: integer("sheet_index").notNull(),
    title: text("title").notNull(),
    usedRange: jsonb("used_range").$type<KnowledgeExcelRangeBounds | null>(),
    rowCount: integer("row_count").notNull().default(0),
    columnCount: integer("column_count").notNull().default(0),
    cellCount: integer("cell_count").notNull().default(0),
    headerValues: jsonb("header_values")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    previewRows: jsonb("preview_rows")
      .$type<KnowledgeExcelPreviewRow[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    warnings: jsonb("warnings")
      .$type<KnowledgeExcelImportWarning[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workbookSheetUnique: uniqueIndex("knowledge_excel_sheets_workbook_sheet_idx").on(
      table.workbookId,
      table.sheetIndex,
    ),
    documentIdx: index("knowledge_excel_sheets_document_idx").on(table.documentId, table.sheetIndex),
    workbookIdx: index("knowledge_excel_sheets_workbook_idx").on(table.workbookId, table.sheetIndex),
  }),
);

export const knowledgeExcelSheetChunks = pgTable(
  "knowledge_excel_sheet_chunks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workbookId: varchar("workbook_id")
      .notNull()
      .references(() => knowledgeExcelWorkbooks.id, { onDelete: "cascade" }),
    sheetId: varchar("sheet_id")
      .notNull()
      .references(() => knowledgeExcelSheets.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    rowStart: integer("row_start").notNull(),
    rowEnd: integer("row_end").notNull(),
    rowCount: integer("row_count").notNull().default(0),
    columnCount: integer("column_count").notNull().default(0),
    headerValues: jsonb("header_values")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    rows: jsonb("rows")
      .$type<string[][]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    textContent: text("text_content").notNull().default(""),
    contentHash: varchar("content_hash", { length: 64 }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    sheetChunkUnique: uniqueIndex("knowledge_excel_sheet_chunks_sheet_chunk_idx").on(
      table.sheetId,
      table.chunkIndex,
    ),
    sheetRowIdx: index("knowledge_excel_sheet_chunks_sheet_row_idx").on(table.sheetId, table.rowStart),
    documentIdx: index("knowledge_excel_sheet_chunks_document_idx").on(table.documentId, table.sheetId),
  }),
);

export type KnowledgeExcelWorkbook = typeof knowledgeExcelWorkbooks.$inferSelect;
export type KnowledgeExcelWorkbookInsert = typeof knowledgeExcelWorkbooks.$inferInsert;
export type KnowledgeExcelSheet = typeof knowledgeExcelSheets.$inferSelect;
export type KnowledgeExcelSheetInsert = typeof knowledgeExcelSheets.$inferInsert;
export type KnowledgeExcelSheetChunk = typeof knowledgeExcelSheetChunks.$inferSelect;
export type KnowledgeExcelSheetChunkInsert = typeof knowledgeExcelSheetChunks.$inferInsert;

export const knowledgeDocumentChunkSets = pgTable(
  "knowledge_document_chunk_sets",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    versionId: varchar("version_id")
      .notNull()
      .references(() => knowledgeDocumentVersions.id, { onDelete: "cascade" }),
    revisionId: varchar("revision_id"),
    documentHash: text("document_hash"),
    maxTokens: integer("max_tokens"),
    maxChars: integer("max_chars"),
    overlapTokens: integer("overlap_tokens"),
    overlapChars: integer("overlap_chars"),
    splitByPages: boolean("split_by_pages").notNull().default(false),
    respectHeadings: boolean("respect_headings").notNull().default(true),
    chunkCount: integer("chunk_count").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    totalChars: integer("total_chars").notNull().default(0),
    isLatest: boolean("is_latest").notNull().default(true),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    documentLatestIndex: index("knowledge_document_chunk_sets_document_latest_idx").on(
      table.documentId,
      table.isLatest,
    ),
    documentCreatedIndex: index("knowledge_document_chunk_sets_document_idx").on(
      table.documentId,
      table.createdAt,
    ),
    documentRevisionIndex: index("knowledge_document_chunk_sets_document_revision_idx").on(
      table.documentId,
      table.revisionId,
    ),
    // FK-индекс под каскад удаления (DELETE versions → проверка chunk_sets.version_id).
    versionIndex: index("knowledge_document_chunk_sets_version_id_idx").on(table.versionId),
    // 0260: FK-индекс под каскад удаления пространства (workspace_id).
    workspaceIndex: index("knowledge_document_chunk_sets_workspace_id_idx").on(table.workspaceId),
    // 0391: отбор политики уборки старых наборов — неактуальные наборы по возрасту.
    latestCreatedIndex: index("knowledge_document_chunk_sets_latest_created_idx").on(
      table.isLatest,
      table.createdAt,
    ),
  }),
);

export interface ImageRef {
  imageId: string;
  url: string;
  pageNumber?: number;
  width: number;
  height: number;
  caption?: string;
}

/**
 * Д-58 (миграция 0368): хранимый полнотекстовый образ чанка. PostgreSQL считает его при вставке из
 * заголовка, первого предложения и текста функцией public.knowledge_chunk_search_vector; ранжирование
 * и предикат `@@` читают колонку. Функции создаёт миграция; для db:push их заранее создаёт
 * server/scripts/prepare-drizzle-push.ts.
 */
const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return "tsvector";
  },
});

export const knowledgeDocumentChunkItems = pgTable(
  "knowledge_document_chunks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chunkSetId: varchar("chunk_set_id")
      .notNull()
      .references(() => knowledgeDocumentChunkSets.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    versionId: varchar("version_id")
      .notNull()
      .references(() => knowledgeDocumentVersions.id, { onDelete: "cascade" }),
    revisionId: varchar("revision_id").references(() => knowledgeDocumentIndexRevisions.id, {
      onDelete: "set null",
    }),
    chunkIndex: integer("chunk_index").notNull(),
    text: text("text").notNull(),
    charStart: integer("char_start").notNull(),
    charEnd: integer("char_end").notNull(),
    tokenCount: integer("token_count").notNull(),
    pageNumber: integer("page_number"),
    sectionPath: text("section_path").array(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    contentHash: text("content_hash").notNull(),
    chunkOrdinal: integer("chunk_ordinal"),
    vectorId: text("vector_id"),
    vectorRecordId: text("vector_record_id"),
    imageRefs: jsonb("image_refs").$type<ImageRef[]>().default(sql`'[]'::jsonb`),
    // Д-58 (0368): поисковый образ считается один раз при вставке; выражение — зеркало миграции.
    searchVector: tsvector("search_vector").generatedAlwaysAs(sql`
      public.knowledge_chunk_search_vector(
        (CASE WHEN "metadata"->>'heading' IS NULL THEN '' ELSE "metadata"->>'heading' END) ||
        E'\\x1F' ||
        (CASE WHEN "metadata"->>'firstSentence' IS NULL THEN '' ELSE "metadata"->>'firstSentence' END) ||
        E'\\x1F' ||
        (CASE WHEN "text" IS NULL THEN '' ELSE "text" END)
      )
    `),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    chunkSetIndex: uniqueIndex("knowledge_document_chunks_set_index_idx").on(
      table.chunkSetId,
      table.chunkIndex,
    ),
    documentIndex: index("knowledge_document_chunks_document_idx").on(
      table.documentId,
      table.chunkIndex,
    ),
    textSearchIndex: index("knowledge_document_chunks_search_vector_idx").using("gin", table.searchVector),
    vectorIdIndex: index("knowledge_document_chunks_vector_id_idx").on(table.vectorId),
    revisionHashOrdinalIndex: uniqueIndex("knowledge_document_chunks_revision_hash_ordinal_idx").on(
      table.documentId,
      table.revisionId,
      table.contentHash,
      table.chunkOrdinal,
    ),
    documentRevisionIndex: index("knowledge_document_chunks_document_revision_idx").on(
      table.documentId,
      table.revisionId,
    ),
    // FK-индексы под каскад удаления: version_id (CASCADE) и revision_id (SET NULL).
    versionIndex: index("knowledge_document_chunks_version_id_idx").on(table.versionId),
    revisionIndex: index("knowledge_document_chunks_revision_id_idx").on(table.revisionId),
    // 0260: FK-индекс под каскад удаления пространства (workspace_id).
    workspaceIndex: index("knowledge_document_chunks_workspace_id_idx").on(table.workspaceId),
  }),
);

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  role: true,
  createdAt: true,
  updatedAt: true,
  lastActiveAt: true,
  isEmailConfirmed: true,
  emailConfirmedAt: true,
  status: true,
  mustChangePassword: true,
  passwordChangedAt: true,
  disablePersonalWorkspaceAutoCreate: true,
  personalApiTokenHash: true,
  personalApiTokenLastFour: true,
  personalApiTokenGeneratedAt: true,
  yandexAvatar: true,
  yandexEmailVerified: true,
  avatarKey: true,
  avatarUpdatedAt: true,
  // Блокировку входа ставит только политика или администратор, не создание учётной записи.
  failedLoginCount: true,
  lockedAt: true,
  lockedUntil: true,
  lockReason: true,
  lockStreak: true,
  inactivityWarnedAt: true,
});

export const embeddingProviderTypes = ["gigachat", "custom", "aitunnel", "unica"] as const;
export type EmbeddingProviderType = (typeof embeddingProviderTypes)[number];

export const llmProviderTypes = ["gigachat", "custom", "aitunnel", "unica"] as const;
export type LlmProviderType = (typeof llmProviderTypes)[number];
export const DEFAULT_LLM_PROVIDER_TYPE: LlmProviderType = "custom";

export const providerAdapterKinds = ["openai_compatible", "generic_http", "legacy_unica"] as const;
export type ProviderAdapterKind = (typeof providerAdapterKinds)[number];

export const providerAuthModes = ["oauth_client_credentials", "bearer", "none"] as const;
export type ProviderAuthMode = (typeof providerAuthModes)[number];

export const llmStreamModes = ["openai_sse", "disabled", "legacy"] as const;
export type LlmStreamMode = (typeof llmStreamModes)[number];

const providerAdapterKindSet = new Set<string>(providerAdapterKinds);
const providerAuthModeSet = new Set<string>(providerAuthModes);
const llmStreamModeSet = new Set<string>(llmStreamModes);

type ProviderAdapterResolutionInput = {
  providerType?: string | null;
  adapterKind?: string | null;
  authMode?: string | null;
  streamMode?: string | null;
  tokenUrl?: string | null;
  authorizationKey?: string | null;
};

function hasNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isLegacyUnicaProviderType(providerType?: string | null): boolean {
  return providerType === "unica";
}

export function isGigachatProviderType(providerType?: string | null): boolean {
  return providerType === "gigachat";
}

export function isAitunnelProviderType(providerType?: string | null): boolean {
  return providerType === "aitunnel";
}

function resolveLegacyAdapterKind(providerType?: string | null): ProviderAdapterKind {
  return isLegacyUnicaProviderType(providerType) ? "legacy_unica" : "openai_compatible";
}

export function normalizePersistedLlmProviderType(_providerType?: string | null): LlmProviderType {
  return DEFAULT_LLM_PROVIDER_TYPE;
}

export function resolveEmbeddingProviderAdapterKind(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind">,
): ProviderAdapterKind {
  if (input.adapterKind && providerAdapterKindSet.has(input.adapterKind)) {
    return input.adapterKind as ProviderAdapterKind;
  }

  return resolveLegacyAdapterKind(input.providerType);
}

export function resolveLlmProviderAdapterKind(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind">,
): ProviderAdapterKind {
  if (input.adapterKind && providerAdapterKindSet.has(input.adapterKind)) {
    return input.adapterKind as ProviderAdapterKind;
  }

  return "openai_compatible";
}

export function resolveProviderAuthMode(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind" | "authMode" | "tokenUrl" | "authorizationKey">,
): ProviderAuthMode {
  const adapterKind = resolveLegacyAdapterKind(input.providerType);
  const resolvedAdapterKind =
    input.adapterKind && providerAdapterKindSet.has(input.adapterKind)
      ? (input.adapterKind as ProviderAdapterKind)
      : adapterKind;

  // Legacy Unica providers run inside the same contour and do not require
  // an Authorization header, even if stale data still stores auth_mode=bearer.
  if (isLegacyUnicaProviderType(input.providerType) || resolvedAdapterKind === "legacy_unica") {
    return "none";
  }

  if (input.authMode && providerAuthModeSet.has(input.authMode)) {
    return input.authMode as ProviderAuthMode;
  }

  if (isGigachatProviderType(input.providerType)) {
    return "oauth_client_credentials";
  }

  if (isAitunnelProviderType(input.providerType)) {
    return "bearer";
  }

  if (hasNonEmptyString(input.tokenUrl)) {
    return "oauth_client_credentials";
  }

  if (hasNonEmptyString(input.authorizationKey)) {
    return "bearer";
  }

  return "none";
}

export function resolveStoredProviderAuthMode(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind" | "authMode" | "tokenUrl" | "authorizationKey">,
): ProviderAuthMode {
  const explicitAdapterKind =
    input.adapterKind && providerAdapterKindSet.has(input.adapterKind)
      ? (input.adapterKind as ProviderAdapterKind)
      : null;

  if (explicitAdapterKind === "legacy_unica") {
    return "none";
  }

  if (input.authMode && providerAuthModeSet.has(input.authMode)) {
    return input.authMode as ProviderAuthMode;
  }

  return resolveProviderAuthMode(input);
}

export function resolveLlmProviderAuthMode(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind" | "authMode" | "tokenUrl" | "authorizationKey">,
): ProviderAuthMode {
  const adapterKind = resolveLlmProviderAdapterKind(input);

  if (adapterKind === "legacy_unica") {
    return "none";
  }

  if (input.authMode && providerAuthModeSet.has(input.authMode)) {
    return input.authMode as ProviderAuthMode;
  }

  if (hasNonEmptyString(input.tokenUrl)) {
    return "oauth_client_credentials";
  }

  if (hasNonEmptyString(input.authorizationKey)) {
    return "bearer";
  }

  return "none";
}

export function resolveStoredLlmProviderAuthMode(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind" | "authMode" | "tokenUrl" | "authorizationKey">,
): ProviderAuthMode {
  const explicitAdapterKind =
    input.adapterKind && providerAdapterKindSet.has(input.adapterKind)
      ? (input.adapterKind as ProviderAdapterKind)
      : null;

  if (explicitAdapterKind === "legacy_unica") {
    return "none";
  }

  if (input.authMode && providerAuthModeSet.has(input.authMode)) {
    return input.authMode as ProviderAuthMode;
  }

  return resolveLlmProviderAuthMode(input);
}

export function resolveLlmProviderStreamMode(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind" | "streamMode">,
): LlmStreamMode {
  if (input.streamMode && llmStreamModeSet.has(input.streamMode)) {
    return input.streamMode as LlmStreamMode;
  }

  const adapterKind = resolveLlmProviderAdapterKind(input);
  if (adapterKind === "legacy_unica") {
    return "legacy";
  }

  if (adapterKind === "generic_http") {
    return "disabled";
  }

  return "openai_sse";
}

export function resolveStoredLlmProviderStreamMode(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind" | "streamMode">,
): LlmStreamMode {
  const explicitAdapterKind =
    input.adapterKind && providerAdapterKindSet.has(input.adapterKind)
      ? (input.adapterKind as ProviderAdapterKind)
      : null;

  if (explicitAdapterKind === "legacy_unica") {
    return "legacy";
  }

  if (input.streamMode && llmStreamModeSet.has(input.streamMode)) {
    return input.streamMode as LlmStreamMode;
  }

  return resolveLlmProviderStreamMode(input);
}

export function canEmbeddingProviderOmitModel(
  input: Pick<ProviderAdapterResolutionInput, "providerType" | "adapterKind">,
): boolean {
  return resolveEmbeddingProviderAdapterKind(input) === "legacy_unica" || isAitunnelProviderType(input.providerType);
}

/** `unica-account` — личный кабинет облака (OIDC, server/cloud/account-login.ts); адрес — только `UNICA_ACCOUNT_URL`. */
export const authProviderTypes = ["yandex", "unica-account"] as const;
export type AuthProviderType = (typeof authProviderTypes)[number];

export const embeddingRequestConfigSchema = z
  .object({
    inputField: z.string().trim().min(1, "Укажите ключ поля с текстом"),
    modelField: z.string().trim().min(1, "Укажите ключ модели").default("model"),
    batchField: z.string().trim().min(1).optional(),
    additionalBodyFields: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.any()), z.record(z.string(), z.any())]))
      .default({}),
  })
  .default({ inputField: "input", modelField: "model", additionalBodyFields: {} });

export const embeddingResponseConfigSchema = z
  .object({
    vectorPath: z
      .string()
      .trim()
      .min(1, "Укажите JSON-путь до вектора в ответе"),
    idPath: z.string().trim().min(1).optional(),
    usageTokensPath: z.string().trim().min(1).optional(),
    rawVectorType: z.enum(["float32", "float64"]).default("float32"),
  })
  .default({ vectorPath: "data[0].embedding", rawVectorType: "float32" });

export const qdrantIntegrationConfigSchema = z.object({
  collectionName: z
    .string()
    .trim()
    .min(1, "Укажите коллекцию Qdrant")
    .optional(),
  vectorFieldName: z.string().trim().min(1).optional(),
  payloadFields: z.record(z.string(), z.string()).default({}),
  vectorSize: z
    .union([z.number().int().positive(), z.string().trim().min(1)])
    .optional(),
  upsertMode: z
    .union([z.enum(["replace", "append"]), z.string().trim().min(1)])
    .default("replace"),
});

export type EmbeddingRequestConfig = z.infer<typeof embeddingRequestConfigSchema>;
export type EmbeddingResponseConfig = z.infer<typeof embeddingResponseConfigSchema>;
export type QdrantIntegrationConfig = z.infer<typeof qdrantIntegrationConfigSchema>;
export type LlmRequestConfig = z.infer<typeof llmRequestConfigSchema>;
export type LlmResponseConfig = z.infer<typeof llmResponseConfigSchema>;

export interface LlmModelOption {
  label: string;
  value: string;
}

export const reasoningModes = ["off", "none", "minimal", "low", "medium", "high", "xhigh"] as const;
export type ReasoningMode = (typeof reasoningModes)[number];

export const reasoningFieldMappingTypes = [
  "openai_reasoning_effort",
  "aitunnel_reasoning",
  "boolean_field",
  "disabled",
] as const;

export const reasoningFieldMappingSchema = z
  .object({
    type: z.enum(reasoningFieldMappingTypes).default("openai_reasoning_effort"),
    field: z.string().trim().min(1).optional(),
    exclude: z.boolean().optional(),
  })
  .default({ type: "openai_reasoning_effort" });

export const reasoningMappingSchema = z
  .object({
    request: z
      .object({
        mode: z
          .object({
            path: z.string().trim().min(1),
          })
          .optional(),
        defaults: z.record(z.string(), z.unknown()).optional(),
        off: z
          .object({
            fields: z.record(z.string(), z.unknown()).optional(),
          })
          .optional(),
      })
      .optional(),
    response: z
      .object({
        reasoningText: z
          .object({
            path: z.string().trim().min(1).optional(),
            streamPath: z.string().trim().min(1).optional(),
          })
          .optional(),
      })
      .optional(),
  })
  .default({});

export const llmRequestConfigSchema = z
  .object({
    modelField: z.string().trim().min(1, "Укажите ключ модели").default("model"),
    messagesField: z.string().trim().min(1, "Укажите ключ массива сообщений").default("messages"),
    systemPrompt: z
      .string()
      .trim()
      .max(PROMPT_TEXT_MAX, promptLengthErrorParams("Системный промпт", PROMPT_TEXT_MAX))
      .optional()
      .nullable(),
    temperature: z.number().min(0).max(2).optional(),
    maxCompletionTokens: z.number().int().positive().optional(),
    maxCompletionTokensField: z.string().trim().min(1).optional(),
    topP: z.number().min(0).max(1).optional(),
    topK: z.number().int().min(1).max(200).optional(),
    repeatPenalty: z.number().min(0).max(2).optional(),
    seed: z.number().int().min(0).optional(),
    presencePenalty: z.number().min(-2).max(2).optional(),
    frequencyPenalty: z.number().min(-2).max(2).optional(),
    reasoningMapping: reasoningMappingSchema.optional(),
    reasoningFieldMapping: reasoningFieldMappingSchema.optional(),
    additionalBodyFields: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.any()), z.record(z.string(), z.any())]))
      .default({}),
    /**
     * Протокол API провайдера. `responses` — точка выхода переводит запросы генерации из формата
     * chat/completions в Responses API и ответы обратно (`server/llm-egress/responses-adapter.ts`);
     * `anthropic_messages` — так же в Anthropic Messages с кэшем промптов
     * (`server/llm-egress/anthropic-messages-adapter.ts`). Не задан — chat/completions.
     */
    apiProtocol: z.enum(["chat_completions", "responses", "anthropic_messages"]).optional(),
  })
  .default({ messagesField: "messages", modelField: "model", additionalBodyFields: {} });

function addDeprecatedNumCtxIssues(value: unknown, ctx: z.RefinementCtx): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return;
  }

  const config = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(config, "numCtx")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Параметр numCtx больше не поддерживается после перехода на vLLM",
      path: ["numCtx"],
    });
  }

  const additionalBodyFields = config.additionalBodyFields;
  if (
    additionalBodyFields &&
    typeof additionalBodyFields === "object" &&
    !Array.isArray(additionalBodyFields) &&
    Object.prototype.hasOwnProperty.call(additionalBodyFields, "num_ctx")
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Параметр additionalBodyFields.num_ctx больше не поддерживается после перехода на vLLM",
      path: ["additionalBodyFields", "num_ctx"],
    });
  }
}

export const llmResponseConfigSchema = z
  .object({
    messagePath: z
      .string()
      .trim()
      .min(1, "Укажите JSON-путь до текста ответа"),
    usageTokensPath: z.string().trim().min(1).optional(),
    promptTokensPath: z.string().trim().min(1).optional(),
    completionTokensPath: z.string().trim().min(1).optional(),
  })
  .default({ messagePath: "choices[0].message.content" });

export const DEFAULT_EMBEDDING_REQUEST_CONFIG: EmbeddingRequestConfig = {
  inputField: "input",
  modelField: "model",
  additionalBodyFields: {
    encoding_format: "float",
  },
};

export const DEFAULT_EMBEDDING_RESPONSE_CONFIG: EmbeddingResponseConfig = {
  vectorPath: "data[0].embedding",
  usageTokensPath: "usage.total_tokens",
  rawVectorType: "float32",
};

export const DEFAULT_QDRANT_CONFIG: QdrantIntegrationConfig = {
  payloadFields: {},
  upsertMode: "replace",
};

export const UNICA_EMBEDDING_REQUEST_CONFIG: EmbeddingRequestConfig = {
  inputField: "input",
  modelField: "model",
  additionalBodyFields: {
    workspace_id: "GENERAL",
    encoding_format: "float",
  },
};

export const UNICA_EMBEDDING_RESPONSE_CONFIG: EmbeddingResponseConfig = {
  vectorPath: "data[0].embedding",
  usageTokensPath: "usage.total_tokens",
  rawVectorType: "float32",
};

/**
 * Дефолт поля «Системный промпт» в карточке провайдера: подложка, когда своего нет,
 * и предзаполнение формы в админке.
 *
 * Это пользовательский текст, поэтому разметки под наш рендер в нём нет. LaTeX-контракт задаёт
 * платформенная директива `math_latex` (`packages/llm-client-core/src/platform-directives.ts`) и только там,
 * где ответ рендерим мы сами. Дублировать её сюда нельзя: во внешних каналах и текстовых
 * ответах RAG формулы уехали бы сырыми долларами, а в чат пришли бы дважды.
 *
 * Про фрагменты базы знаний здесь тоже ни слова: промпт провайдера уходит и в обычный чат, где
 * фрагментов нет. Инструкцию к ним ставит блок «Контекст» (`RETRIEVED_CONTEXT_INSTRUCTION`).
 */
export const DEFAULT_LLM_REQUEST_CONFIG = {
  modelField: "model",
  messagesField: "messages",
  systemPrompt:
    "Ты — полезный ассистент. Отвечай точно и по существу. Если не знаешь ответа или не уверен в нём, честно скажи об этом.",
  additionalBodyFields: {
    stream: false,
  },
} as const satisfies z.infer<typeof llmRequestConfigSchema>;

export const DEFAULT_LLM_RESPONSE_CONFIG = {
  messagePath: "choices[0].message.content",
  usageTokensPath: "usage.total_tokens",
  promptTokensPath: "usage.prompt_tokens",
  completionTokensPath: "usage.completion_tokens",
} as const satisfies z.infer<typeof llmResponseConfigSchema>;

export const registerUserSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .max(255, "Слишком длинное имя")
      .optional()
      .default(""),
    email: z
      .string()
      .trim()
      .max(255, "Слишком длинный email")
      .email("Введите корректный email"),
    password: z
      .string()
      .min(8, "Минимум 8 символов")
      .max(100, "Слишком длинный пароль")
      .refine((value) => /[A-Za-z]/.test(value) && /[0-9]/.test(value), {
        message: "Должен содержать буквы и цифры",
      }),
  })
  .strict();

// Sites table for storing crawl configurations
export const sites = pgTable("sites", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().default("Новый проект"),
  url: text("url").notNull().unique(),
  startUrls: jsonb("start_urls").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  crawlDepth: integer("crawl_depth").notNull().default(3),
  maxChunkSize: integer("max_chunk_size").notNull().default(1200),
  chunkOverlap: boolean("chunk_overlap").notNull().default(false),
  chunkOverlapSize: integer("chunk_overlap_size").notNull().default(0),
  followExternalLinks: boolean("follow_external_links").notNull().default(false),
  crawlFrequency: text("crawl_frequency").notNull().default("manual"), // "manual" | "hourly" | "daily" | "weekly"
  excludePatterns: jsonb("exclude_patterns").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  status: text("status").notNull().default("idle"), // "idle" | "crawling" | "completed" | "failed"
  lastCrawled: timestamp("last_crawled"),
  nextCrawl: timestamp("next_crawl"),
  error: text("error"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  workspaceId: varchar("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  ownerId: varchar("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  publicId: varchar("public_id")
    .notNull()
    .unique()
    .default(sql`gen_random_uuid()`),
  publicApiKey: text("public_api_key")
    .notNull()
    .default(sql`encode(gen_random_bytes(32), 'hex')`),
  publicApiKeyGeneratedAt: timestamp("public_api_key_generated_at")
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
});

export const embeddingProviders = pgTable("embedding_providers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  providerType: text("provider_type").$type<EmbeddingProviderType>().notNull().default("gigachat"),
  adapterKind: text("adapter_kind").$type<ProviderAdapterKind>(),
  authMode: text("auth_mode").$type<ProviderAuthMode>(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  isGlobal: boolean("is_global").notNull().default(false),
  tokenUrl: text("token_url").notNull(),
  embeddingsUrl: text("embeddings_url").notNull(),
  authorizationKey: secretText("authorization_key").notNull(),
  scope: text("scope").notNull(),
  // DEPRECATED: «Модель по умолчанию» провайдера больше НЕ источник истины для рантайма —
  // модель эмбеддинга берётся строго из глобальных RAG-настроек (rag_global_settings).
  // Колонка nullable и оставлена временно; физический DROP — отдельной миграцией позже.
  model: text("model"),
  availableModels: jsonb("available_models")
    .$type<LlmModelOption[] | null>()
    .default(sql`'[]'::jsonb`),
  maxTokensPerVectorization: integer("max_tokens_per_vectorization"),
  allowSelfSignedCertificate: boolean("allow_self_signed_certificate").notNull().default(false),
  /** «Защита данных»: проверять запросы к этому провайдеру (0422). По умолчанию да — никому не доверяем. */
  inspectRequests: boolean("inspect_requests").notNull().default(true),
  requestHeaders: jsonb("request_headers").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  requestConfig: jsonb("request_config").$type<EmbeddingRequestConfig>().notNull().default(sql`'{}'::jsonb`),
  responseConfig: jsonb("response_config").$type<EmbeddingResponseConfig>().notNull().default(sql`'{}'::jsonb`),
  qdrantConfig: jsonb("qdrant_config").$type<QdrantIntegrationConfig>().notNull().default(sql`'{}'::jsonb`),
  unicaWorkspaceId: text("unica_workspace_id"),
  // См. одноимённые поля llmProviders и migrations/0319.
  discoveryUrl: text("discovery_url"),
  isSystem: boolean("is_system").notNull().default(false),
  workspaceId: varchar("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  singleSystemIdx: uniqueIndex("embedding_providers_single_system_idx")
    .on(table.isSystem)
    .where(sql`${table.isSystem}`),
}));

export const knowledgeBaseRagRequests = pgTable("knowledge_base_rag_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
  workspaceId: varchar("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  knowledgeBaseId: varchar("knowledge_base_id")
    .notNull()
    .references(() => knowledgeBases.id, { onDelete: "cascade" }),
  /** «RAG перед RAG» (0366): весь набор баз, по которому шёл поиск; knowledge_base_id — первая из них. */
  knowledgeBaseIds: text("knowledge_base_ids").array(),
  topK: integer("top_k"),
  bm25Weight: doublePrecision("bm25_weight"),
  bm25Limit: integer("bm25_limit"),
  vectorWeight: doublePrecision("vector_weight"),
  vectorLimit: integer("vector_limit"),
  embeddingProviderId: varchar("embedding_provider_id").references(() => embeddingProviders.id, {
    onDelete: "set null",
  }),
  collection: text("collection"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  // 0260: FK-индекс под каскад удаления БЗ (knowledge_base_id).
  knowledgeBaseIdx: index("knowledge_base_rag_requests_knowledge_base_id_idx").on(table.knowledgeBaseId),
}));

export type KnowledgeBaseAskAiPipelineStepLog = {
  key: string;
  title?: string | null;
  /**
   * `partial` — шаг вернул результат без части работы (например, один из слоёв поиска упал),
   * `timeout` — шаг упёрся в лимит времени и вернул то, что успел найти.
   */
  status: "success" | "skipped" | "error" | "partial" | "timeout";
  startedAt?: string | null;
  finishedAt?: string | null;
  durationMs?: number | null;
  input?: Record<string, unknown> | null;
  output?: Record<string, unknown> | null;
  error?: string | RagPipelineErrorDetails | null;
};

export type KnowledgeBaseChunkSearchSettings = {
  topK?: number | null;
  bm25Weight?: number | null;
  synonyms?: string[];
  includeDrafts?: boolean;
  highlightResults?: boolean;
  filters?: string | null;
};

export type KnowledgeBaseRagSearchSettings = {
  topK?: number | null;
  bm25Weight?: number | null;
  bm25Limit?: number | null;
  vectorWeight?: number | null;
  vectorLimit?: number | null;
  collection?: string | null;
  llmProviderId?: string | null;
  llmModel?: string | null;
  temperature?: number | null;
  maxCompletionTokens?: number | null;
  systemPrompt?: string | null;
  responseFormat?: "text" | "markdown" | "html" | null;
};

export const knowledgeBaseSearchSettings = pgTable(
  "knowledge_base_search_settings",
  {
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    knowledgeBaseId: varchar("knowledge_base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    chunkSettings: jsonb("chunk_settings").$type<KnowledgeBaseChunkSearchSettings | null>(),
    ragSettings: jsonb("rag_settings").$type<KnowledgeBaseRagSearchSettings | null>(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.knowledgeBaseId] }),
  }),
);

export const speechProviderTypes = ["stt", "tts"] as const;
export type SpeechProviderType = (typeof speechProviderTypes)[number];
export const speechProviderDirections = ["audio_to_text", "text_to_speech"] as const;
export type SpeechProviderDirection = (typeof speechProviderDirections)[number];
export const speechProviderStatuses = ["Disabled", "Enabled", "Error"] as const;
export type SpeechProviderStatus = (typeof speechProviderStatuses)[number];
export const asrProviderTypes = ["unica", "unica_v2"] as const;
export type AsrProviderType = (typeof asrProviderTypes)[number];

/** @deprecated Release-A compatibility; runtime ASR selection is fixed by environment. */
export const speechProviders = pgTable("speech_providers", {
  id: text("id").primaryKey(),
  displayName: text("display_name").notNull(),
  providerType: text("provider_type").$type<SpeechProviderType>().notNull().default("stt"),
  asrProviderType: text("asr_provider_type").$type<AsrProviderType>(),
  direction: text("direction").$type<SpeechProviderDirection>().notNull().default("audio_to_text"),
  isEnabled: boolean("is_enabled").notNull().default(false),
  isDefaultAsr: boolean("is_default_asr").notNull().default(false),
  status: text("status").$type<SpeechProviderStatus>().notNull().default("Disabled"),
  lastStatusChangedAt: timestamp("last_status_changed_at"),
  lastValidationAt: timestamp("last_validation_at"),
  lastErrorCode: text("last_error_code"),
  lastErrorMessage: text("last_error_message"),
  configJson: jsonb("config_json").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  isBuiltIn: boolean("is_built_in").notNull().default(false),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

/** @deprecated Release-A compatibility; fixed service credentials are environment-owned. */
export const speechProviderSecrets = pgTable(
  "speech_provider_secrets",
  {
    providerId: text("provider_id").notNull().references(() => speechProviders.id, { onDelete: "cascade" }),
    secretKey: text("secret_key").notNull(),
    secretValue: text("secret_value").notNull().default(""),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.providerId, table.secretKey], name: "speech_provider_secrets_pk" }),
  }),
);

/**
 * Каким рабочим пространствам доступен провайдер установки (LLM, изображения): всем, только выбранным
 * или всем, кроме перечисленных. Пространства режима — в таблице связей `*_workspace_access`.
 * Собственный (неглобальный) провайдер пространства этой настройкой не ограничивается.
 * Решает администратор установки.
 */
export const providerWorkspaceAvailabilities = ["all", "selected", "all_except"] as const;
export type ProviderWorkspaceAvailability = (typeof providerWorkspaceAvailabilities)[number];

export const llmProviders = pgTable("llm_providers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
  name: text("name").notNull(),
  providerType: text("provider_type").$type<LlmProviderType>().notNull().default(DEFAULT_LLM_PROVIDER_TYPE),
  adapterKind: text("adapter_kind").$type<ProviderAdapterKind>(),
  authMode: text("auth_mode").$type<ProviderAuthMode>(),
  streamMode: text("stream_mode").$type<LlmStreamMode>(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  isGlobal: boolean("is_global").notNull().default(false),
  tokenUrl: text("token_url").notNull(),
  completionUrl: text("completion_url").notNull(),
  authorizationKey: secretText("authorization_key").notNull(),
  scope: text("scope").notNull(),
  model: text("model").notNull(),
  availableModels: jsonb("available_models")
    .$type<LlmModelOption[] | null>()
    .default(sql`'[]'::jsonb`),
  allowSelfSignedCertificate: boolean("allow_self_signed_certificate").notNull().default(false),
  /** «Защита данных»: проверять запросы к этому провайдеру (0422). По умолчанию да — никому не доверяем. */
  inspectRequests: boolean("inspect_requests").notNull().default(true),
  requestHeaders: jsonb("request_headers").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  requestConfig: jsonb("request_config").$type<LlmRequestConfig>().notNull().default(sql`'{}'::jsonb`),
  responseConfig: jsonb("response_config").$type<LlmResponseConfig>().notNull().default(sql`'{}'::jsonb`),
  // Адрес каталога моделей шлюза. Держится отдельно от адреса инференса, чтобы каталог
  // можно было увести на другой хост, не трогая рабочий трафик (см. migrations/0319).
  discoveryUrl: text("discovery_url"),
  // Провайдер создан платформой из переменных окружения. Автодискаверинг работает ТОЛЬКО
  // на таких строках; провайдеры, заведённые администратором, не читаются и не меняются.
  isSystem: boolean("is_system").notNull().default(false),
  workspaceId: varchar("workspace_id")
    .references(() => workspaces.id, { onDelete: "cascade" }),
  // Провайдер установки: всем, выбранным или всем, кроме (llm_provider_workspace_access), 0497/0498.
  availability: varchar("availability", { length: 32 })
    .$type<ProviderWorkspaceAvailability>()
    .notNull()
    .default("all"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  singleSystemIdx: uniqueIndex("llm_providers_single_system_idx")
    .on(table.isSystem)
    .where(sql`${table.isSystem}`),
}));

/** Пространства режима LLM-провайдера: открытые (availability = selected) или закрытые (all_except). */
export const llmProviderWorkspaceAccess = pgTable(
  "llm_provider_workspace_access",
  {
    providerId: varchar("provider_id")
      .notNull()
      .references(() => llmProviders.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.providerId, table.workspaceId] }),
    workspaceIdx: index("llm_provider_workspace_access_workspace_idx").on(table.workspaceId),
  }),
);

const ocrImageTransports = ["local_url", "base64"] as const;
type OcrImageTransport = (typeof ocrImageTransports)[number];

const ocrImageDetails = ["auto", "low", "high"] as const;
type OcrImageDetail = (typeof ocrImageDetails)[number];

export const ocrProviders = pgTable(
  "ocr_providers",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    name: text("name").notNull(),
    llmProviderConfigId: varchar("llm_provider_config_id")
      .notNull()
      .references(() => llmProviders.id, { onDelete: "restrict" }),
    model: text("model").notNull(),
    imageTransport: text("image_transport").$type<OcrImageTransport>().notNull().default("base64"),
    /** @deprecated Release-A compatibility; local_url uploads use the fixed Files service. */
    fileStorageProviderId: varchar("file_storage_provider_id").references(() => fileStorageProviders.id, {
      onDelete: "set null",
    }),
    imageDetail: text("image_detail").$type<OcrImageDetail>().notNull().default("auto"),
    // CV-препроцессинг изображений перед vision-OCR (детектор качества + upscale/sharpen на sharp).
    // Пер-провайдерный выключатель для сравнения «до/после»; env VISION_OCR_ENHANCEMENT_ENABLED=false
    // остаётся глобальным аварийным kill-switch поверх. Миграция 0299.
    imageEnhancementEnabled: boolean("image_enhancement_enabled").notNull().default(true),
    additionalBodyFields: jsonb("additional_body_fields")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    isDefault: boolean("is_default").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    llmProviderIdx: index("ocr_providers_llm_provider_idx").on(table.llmProviderConfigId),
    activeDefaultIdx: index("ocr_providers_active_default_idx").on(table.isActive, table.isDefault),
    // Гарантия единственного дефолтного OCR-провайдера на уровне БД (как у tariff_plans). Снимает
    // недетерминизм резолвера getActiveDefaultOcrProvider при нескольких is_default=true. Миграция 0255.
    defaultUnique: uniqueIndex("ocr_providers_default_unique")
      .on(table.isDefault)
      .where(sql`is_default = true`),
  }),
);

/**
 * Провайдеры генерации изображений — свой раздел админки, не LLM: адрес сервиса, авторизация, таймаут.
 * Протокол `openai_images` — стандарт Images API (`/images/generations`, `/images/edits`): его отдают
 * vLLM-Omni и облачные шлюзы. Протокол `imagegen_jobs` — сервис изображений Уники (ImageGen): задача в очереди
 * (`/jobs`), опрос статуса, картинка в Files API. Ключ хранится зашифрованным (`secret-storage`).
 */
export const imageGenerationProtocols = ["openai_images", "imagegen_jobs"] as const;
export type ImageGenerationProtocol = (typeof imageGenerationProtocols)[number];
export const imageGenerationAuthModes = ["bearer", "none"] as const;
export type ImageGenerationAuthMode = (typeof imageGenerationAuthModes)[number];
export const imageOutputFormats = ["png", "webp", "jpeg"] as const;
export type ImageOutputFormat = (typeof imageOutputFormats)[number];

/**
 * Вариант модели — размер (и качество, если модель его различает) с ценой за одну картинку в центах кредита.
 * `editCents` — цена правки картинки; `null` — правка стоит как генерация.
 */
export type ImageModelVariant = {
  size: string;
  quality: string | null;
  generateCents: number;
  editCents: number | null;
};

export const imageGenerationProviders = pgTable("image_generation_providers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
  name: text("name").notNull(),
  protocol: text("protocol").$type<ImageGenerationProtocol>().notNull().default("openai_images"),
  baseUrl: text("base_url").notNull(),
  authMode: text("auth_mode").$type<ImageGenerationAuthMode>().notNull().default("bearer"),
  apiKeyEncrypted: text("api_key_encrypted"),
  requestHeaders: jsonb("request_headers").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  timeoutMs: integer("timeout_ms").notNull().default(150000),
  allowSelfSignedCertificate: boolean("allow_self_signed_certificate").notNull().default(false),
  inspectRequests: boolean("inspect_requests").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  isSystem: boolean("is_system").notNull().default(false),
  // Всем, выбранным или всем, кроме (image_generation_provider_workspace_access), 0497/0498.
  availability: varchar("availability", { length: 32 })
    .$type<ProviderWorkspaceAvailability>()
    .notNull()
    .default("all"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
});

/** Пространства режима провайдера изображений: открытые (selected) или закрытые (all_except). */
export const imageGenerationProviderWorkspaceAccess = pgTable(
  "image_generation_provider_workspace_access",
  {
    providerId: varchar("provider_id")
      .notNull()
      .references(() => imageGenerationProviders.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.providerId, table.workspaceId] }),
    workspaceIdx: index("image_generation_provider_workspace_access_workspace_idx").on(table.workspaceId),
  }),
);

export const imageGenerationModels = pgTable(
  "image_generation_models",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    providerId: varchar("provider_id")
      .notNull()
      .references(() => imageGenerationProviders.id, { onDelete: "cascade" }),
    providerModelKey: text("provider_model_key").notNull(),
    displayName: text("display_name").notNull(),
    // Чем модель хороша — агент выбирает модель по этому описанию, если пользователь не назвал её сам.
    agentDescription: text("agent_description").notNull().default(""),
    variants: jsonb("variants").$type<ImageModelVariant[]>().notNull().default(sql`'[]'::jsonb`),
    outputFormat: text("output_format").$type<ImageOutputFormat>().notNull().default("png"),
    maxImagesPerCall: integer("max_images_per_call").notNull().default(1),
    supportsEdit: boolean("supports_edit").notNull().default(false),
    // Доп. поля тела запроса по умолчанию: seed, negative_prompt, num_inference_steps, guidance_scale.
    defaultParams: jsonb("default_params").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    // Карточка в общем каталоге «Модели» — для учёта расхода и отчётов; цену ведут варианты.
    catalogModelId: varchar("catalog_model_id").references(() => models.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    providerModelUnique: uniqueIndex("image_generation_models_provider_model_unique").on(
      table.providerId,
      table.providerModelKey,
    ),
    activeOrderIdx: index("image_generation_models_active_order_idx").on(table.isActive, table.sortOrder),
    catalogModelIdx: index("image_generation_models_catalog_model_idx").on(table.catalogModelId),
  }),
);

export const rerankProviderAuthModes = ["none", "bearer"] as const;
export type RerankProviderAuthMode = (typeof rerankProviderAuthModes)[number];

/**
 * Сервис реранка (формат vLLM / Jina / Cohere: POST `rerankUrl` с `{model, query, documents, top_n}` →
 * `results[{index, relevance_score}]`). Системный провайдер заводит платформа от шлюза эмбеддингов (0515),
 * его модели ведутся по каталогу шлюза. Модели провайдера — `availableModels`, цена и учёт — карточки RERANK
 * в общем каталоге «Модели». Реранкер выбирается только в профиле поиска, доступность по пространствам не нужна.
 */
export const rerankProviders = pgTable("rerank_providers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
  name: text("name").notNull(),
  rerankUrl: text("rerank_url").notNull(),
  discoveryUrl: text("discovery_url"),
  authMode: text("auth_mode").$type<RerankProviderAuthMode>().notNull().default("bearer"),
  apiKeyEncrypted: text("api_key_encrypted"),
  requestHeaders: jsonb("request_headers").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  timeoutMs: integer("timeout_ms").notNull().default(5000),
  allowSelfSignedCertificate: boolean("allow_self_signed_certificate").notNull().default(false),
  // «Защита данных»: проверять ли тексты, уходящие провайдеру (вопрос и фрагменты баз знаний).
  inspectRequests: boolean("inspect_requests").notNull().default(true),
  availableModels: jsonb("available_models").$type<LlmModelOption[]>().notNull().default(sql`'[]'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
});

export type RerankProviderRecord = typeof rerankProviders.$inferSelect;

export type ImageGenerationProviderRecord = typeof imageGenerationProviders.$inferSelect;
export type ImageGenerationModelRecord = typeof imageGenerationModels.$inferSelect;

export const unicaChatConfig = pgTable("unica_chat_config", {
  scheduledTaskSettings: jsonb("scheduled_task_settings").$type<Record<string, unknown>>().notNull().default({}),
  id: varchar("id").primaryKey().default("singleton"),
  /** @deprecated Модель Unica Chat берётся из общего дефолта assistant_llm_policy; поле не читается,
   * колонка ждёт отдельной миграции удаления в будущем релизе. */
  llmProviderConfigId: varchar("llm_provider_config_id").references(() => llmProviders.id, {
    onDelete: "set null",
  }),
  /** @deprecated См. llmProviderConfigId — пара упразднена вместе. */
  modelId: text("model_id"),
  agentDefaultModelId: text("agent_model_id"),
  agentFastPathModelId: text("agent_fast_path_model_id"),
  // --- Каскадный fallback LLM-моделей: ОБЩИЙ пул запасных моделей для обеих ролей (fast-path
  // классификатор и основная модель агента). Ступени пробуются по порядку ПОСЛЕ основной модели роли
  // (tier1 → tier2). Мягкие ссылки на models.id БЕЗ FK — битую/удалённую модель каскад просто
  // пропускает (ensureModelAvailable → следующий кандидат), как agentDefaultModelId/agentFastPathModelId.
  agentModelPool: jsonb("agent_model_pool")
    .$type<{ tier1: string[]; tier2: string[] }>()
    .notNull()
    .default(sql`'{"tier1":[],"tier2":[]}'::jsonb`),
  // Новый агент (сервис сессий): группа «Новый агент» в «Настройках агента». Форму и значения по умолчанию задаёт
  // shared/agent-settings.ts; пустой объект — всё по умолчанию. Тип здесь намеренно общий: схема зеркалится в сервисы.
  agentSessionSettings: jsonb("agent_session_settings")
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  // Веб агента (стратегия v2, этап 1): карточка «Доступ в интернет» в «Настройках агента». Форму, значения по
  // умолчанию и хранение ключа провайдера задаёт shared/agent-settings.ts; пустой объект — всё по умолчанию.
  agentWebAccessSettings: jsonb("agent_web_access_settings")
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  // Список сайтов, на которые платформе можно ходить наружу (веб агента, внешние MCP, обход сайтов для БЗ), — страница
  // «Интеграции → Сайты и сеть». Форму значения задаёт shared/site-access.ts; пустой объект — ограничений нет.
  siteAccessSettings: jsonb("site_access_settings")
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  // MCP-интеграции (0417): allowWorkspaceUrlConnections — можно ли пространствам подключать MCP по адресу.
  mcpSettings: jsonb("mcp_settings").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  // Срок шага ИИ в сценариях без своего срока. Остальные лимиты прежнего агента удалены миграцией 0402.
  agentTimeoutSec: integer("agent_timeout_sec").notNull().default(600),
  // Лимит промптов инстанса (Фаза 3 библиотеки промптов): суммарно scope instance + workspace + personal, системный
  // сид и starters ассистентов не учитываются. NULL = «Авто» (env PROMPTS_INSTANCE_LIMIT → fallback 1000); 0 = запрет
  // создания новых. Превышение → 409.
  promptsInstanceLimit: integer("prompts_instance_limit"),
  // --- Слой инструкций (docs/assistant-context-and-skills-design.md): «Уника.md» инсталляции, документы пространств,
  // личные пожелания и память — в чат и агента. Выключен по умолчанию: включает администратор во вкладке «Инструкции»
  // «Настроек агента»; выключен — работает только инструкция ассистента, как до слоя. Предел слоя в символах:
  // NULL = «Авто» (shared/instruction-layer.ts). ---
  instructionLayerEnabled: boolean("instruction_layer_enabled").notNull().default(false),
  instructionLayerMaxChars: integer("instruction_layer_max_chars"),
  // Потолок режима самостоятельности агента в чате (shared/agent-approval-mode.ts): ask | auto | bypass.
  // NULL = «Авто» = значение по умолчанию из кода.
  agentMaxApprovalMode: text("agent_max_approval_mode"),
  // --- W2 Code Node: лимиты code runner'а узла «Код (JavaScript)». NULL = «Авто» (дефолт кода workflow-сервиса). Память
  // в external-режиме задаёт развёртывание раннера — админ-значение применяется к internal-пулу. ---
  workflowCodeExecTimeoutMs: integer("workflow_code_exec_timeout_ms"),
  workflowCodeExecMemoryMb: integer("workflow_code_exec_memory_mb"),
  // W3.1: рубильник делегации правки кода в пространства. NULL/true = разрешено (умолчание), false = только
  // платформенный админ. Шов под будущую лицензионную проверку.
  workflowCodeExecDelegationEnabled: boolean("workflow_code_exec_delegation_enabled"),
  // --- Гейт честности ответов чата (docs/system-knowledge-bases-auto-route-strategy-2026-09.md §7). NULL = дефолт кода.
  // Режим «Авто» снят 11.11.2026: его порог уверенности удалён миграцией 0441, модель роутера, выключатель, таймаут и
  // пауза — ещё миграцией 0402. ---
  chatAnswerGroundingGateEnabled: boolean("chat_answer_grounding_gate_enabled"),
  // Режим «Чат» сам передаёт ход агенту (метка в начале ответа, shared/chat-mode.ts `chatHandoffReasons`).
  // NULL/true = включено (умолчание), false = чат всегда отвечает сам — для инсталляций со слабой моделью.
  chatAgentHandoffEnabled: boolean("chat_agent_handoff_enabled"),
  // --- Проверка ответов (docs/rag-answer-quality-metrics-strategy-2026-09.md): одна ручка из четырёх положений хранится
  // в режиме и видимости (shared/answer-quality.ts, `answerQualityLevelToStored`). NULL = «Авто» = отметка для всех. ---
  answerQualityMode: text("answer_quality_mode").$type<AnswerQualityMode>(),
  answerQualityVisibility: text("answer_quality_visibility").$type<AnswerQualityVisibility>(),
  agentSmalltalkPhrases: text("agent_smalltalk_phrases").notNull().default(""),
  systemPrompt: text("system_prompt").notNull().default(""),
  temperature: doublePrecision("temperature").default(0.7),
  topP: doublePrecision("top_p").default(1),
  chatTitleEnabled: boolean("chat_title_enabled").notNull().default(true),
  chatTitleLlmProviderConfigId: varchar("chat_title_llm_provider_config_id").references(() => llmProviders.id, {
    onDelete: "set null",
  }),
  chatTitleModelId: text("chat_title_model_id"),
  chatTitleSystemPrompt: text("chat_title_system_prompt"),
  chatTitleUserPromptTemplate: text("chat_title_user_prompt_template"),
  chatTitleTemperature: doublePrecision("chat_title_temperature"),
  chatTitleTopP: doublePrecision("chat_title_top_p"),
  chatTitleInputMaxWords: integer("chat_title_input_max_words"),
  chatTitleInputMaxChars: integer("chat_title_input_max_chars"),
  chatTitleOutputMaxWords: integer("chat_title_output_max_words"),
  chatTitleOutputMaxChars: integer("chat_title_output_max_chars"),
  chatTitleFallbackTitle: text("chat_title_fallback_title"),
  // --- AI-улучшайзер инструкций ассистента (POST /api/assistants/improve-prompt, миграция 0277). Один
  // нестримовый LLM-вызов «перепиши черновик инструкции», тарифицируется (как обычный LLM-вызов чата).
  // enabled по умолчанию вкл; остальные поля — опциональный override. Пусто = наследовать провайдера/
  // модель/семплинг главного системного чата Unica (resolveUnicaChatProvider). Singleton-конфиг инстанса. ---
  promptImprovementEnabled: boolean("prompt_improvement_enabled").notNull().default(true),
  promptImprovementLlmProviderConfigId: varchar("prompt_improvement_llm_provider_config_id").references(() => llmProviders.id, {
    onDelete: "set null",
  }),
  promptImprovementModelId: text("prompt_improvement_model_id"),
  promptImprovementSystemPrompt: text("prompt_improvement_system_prompt"),
  promptImprovementUserPromptTemplate: text("prompt_improvement_user_prompt_template"),
  promptImprovementTemperature: doublePrecision("prompt_improvement_temperature"),
  promptImprovementTopP: doublePrecision("prompt_improvement_top_p"),
  promptImprovementMaxOutputTokens: integer("prompt_improvement_max_output_tokens"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// --- Блок 8, задача 8.1: Tool-RAG (поиск по инструментам), Phase A ---
// Источник истины векторов инструментов агента. Хранилище — Postgres (СЫРЫЕ real[] + метаданные); сравнение
// (brute-force cosine) и sparse-FTS делает Node/PG над коротким срезом воркспейса (сотни элементов) — БЕЗ
// pgvector и БЕЗ Qdrant (Qdrant остаётся для RAG КБ). Кэш-лестница поверх — getCache (L1 ← Redis ← Postgres).
//
// Раскладка прав без копий по воркспейсам (дизайн §2.5): scope='workspace' — уникальный хвост воркспейса
// (одна строка на (воркспейс, инструмент)); scope='global' зарезервирован под общие/админские капабилити
// (Phase B). embedModelVer неймспейсит индекс по модели/версии эмбеддингов: смена RAG-модели даёт новый
// keyspace, старые вектора не матчатся как «свои». status поддерживает degrade-first: pending/failed элемент
// не исчезает из снимка (находится sparse-половиной), сверщик (reconciler) досчитает вектор позже.
export const agentToolEmbeddingScopes = ["global", "workspace"] as const;
export type AgentToolEmbeddingScope = (typeof agentToolEmbeddingScopes)[number];

export const agentToolEmbeddingKinds = ["mcp_tool", "action", "operation", "skill"] as const;
export type AgentToolEmbeddingKind = (typeof agentToolEmbeddingKinds)[number];

export const agentToolEmbeddingStatuses = ["indexed", "pending", "stale", "failed"] as const;
export type AgentToolEmbeddingStatus = (typeof agentToolEmbeddingStatuses)[number];

export const agentToolEmbeddings = pgTable(
  "agent_tool_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // 'workspace' — хвост воркспейса; 'global' — общие/админские (Phase B).
    scope: text("scope").notNull(),
    // NULL для scope='global'; для 'workspace' — id воркспейса (каскадная чистка при удалении пространства).
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    // 'mcp_tool' | 'action' | 'operation' | 'skill'.
    toolKind: text("tool_kind").notNull(),
    // Стабильный идентификатор инструмента в снимке (members[].id) — по нему пересекаем с allowed-set.
    toolRef: text("tool_ref").notNull(),
    // Неймспейс индекса по модели/версии эмбеддингов (hash(providerId|model)) — index обязан совпадать с query.
    embedModelVer: text("embed_model_ver").notNull(),
    // Хэш текста документа ретривала — триггер инкрементальной переиндексации (изменился doc → переэмбеддить).
    docHash: text("doc_hash").notNull(),
    // Текст «документа ретривала» (name+description+examples+...): нужен sparse-FTS и пересборке вектора.
    docText: text("doc_text").notNull(),
    // СЫРОЙ dense-вектор (real[]). NULL, пока вектора нет (pending/failed) — degrade-first.
    embedding: real("embedding").array(),
    // Размерность вектора (sanity-проверка dim-mismatch при смене модели).
    embedDim: integer("embed_dim"),
    // 'indexed' | 'pending' | 'stale' | 'failed'.
    status: text("status").notNull().default("pending"),
    // Причина последней неудачи эмбеддинга (провайдер недоступен/dim-mismatch) — для индикатора статуса.
    lastError: text("last_error"),
    // Время успешной индексации вектора (для индикатора «обновлено N мин назад» и сверки stale).
    indexedAt: timestamp("indexed_at"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    // Один эмбеддинг на (scope, воркспейс, вид, ref, модель). В SQL-миграции — null-safe COALESCE по workspace_id.
    toolUnique: uniqueIndex("agent_tool_embeddings_tool_unique").on(
      table.scope,
      table.workspaceId,
      table.toolKind,
      table.toolRef,
      table.embedModelVer,
    ),
    // Срез воркспейса под модель (горячий путь ретривала + агрегат индикатора).
    workspaceScopeIndex: index("agent_tool_embeddings_workspace_scope_idx").on(
      table.workspaceId,
      table.embedModelVer,
    ),
    // Скан сверщика (reconciler) по статусу/свежести.
    statusIndex: index("agent_tool_embeddings_status_idx").on(table.status, table.updatedAt),
  }),
);

export type AgentToolEmbeddingRow = typeof agentToolEmbeddings.$inferSelect;
export type AgentToolEmbeddingInsert = typeof agentToolEmbeddings.$inferInsert;

export const agentLlmModelSelections = ["explicit", "default"] as const;
export type AgentLlmModelSelection = (typeof agentLlmModelSelections)[number];

export const agentLlmPolicy = pgTable("agent_llm_policy", {
  id: varchar("id").primaryKey().default("singleton"),
  defaultModelId: varchar("default_model_id").references(() => models.id, {
    onDelete: "set null",
  }),
  disabledModelIds: jsonb("disabled_model_ids")
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const llmRuntimePolicy = pgTable("llm_runtime_policy", {
  id: varchar("id").primaryKey().default("singleton"),
  llmCompletionRequestTimeoutMs: integer("llm_completion_request_timeout_ms").notNull(),
  agentActionWorkerConcurrency: integer("agent_action_worker_concurrency").notNull(),
  agentActionLeaseTtlMs: integer("agent_action_lease_ttl_ms").notNull(),
  agentActionHeartbeatIntervalMs: integer("agent_action_heartbeat_interval_ms").notNull(),
  agentActionMaxConcurrentPerWorkspace: integer("agent_action_max_concurrent_per_workspace").notNull(),
  agentActionMaxConcurrentPerAgent: integer("agent_action_max_concurrent_per_agent").notNull(),
  agentActionMaxConcurrentPerUser: integer("agent_action_max_concurrent_per_user").notNull(),
  agentActionSchedulerMode: text("agent_action_scheduler_mode").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const agents = pgTable(
  "agents",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name"),
    description: text("description"),
    systemPrompt: text("system_prompt"),
    modelId: varchar("model_id"),
    llmProviderConfigId: varchar("llm_provider_config_id")
      .references(() => llmProviders.id, { onDelete: "set null" }),
    llmModelSelection: text("llm_model_selection")
      .$type<AgentLlmModelSelection>()
      .notNull()
      .default("explicit"),
    collectionName: text("collection_name")
      .references(() => workspaceVectorCollections.collectionName, { onDelete: "set null" }),
    isSystem: boolean("is_system").notNull().default(false),
      systemKey: text("system_key"),
      // «Запоминать в этом ассистенте» (shared/agent-memory.ts): личная память пользователей внутри ассистента. Общая
      // память ассистента от флага не зависит. У системных ассистентов уровня нет. В манифест сборок не входит.
      memoryEnabled: boolean("memory_enabled").notNull().default(true),
      executionMode: text("execution_mode").$type<AgentExecutionMode>().notNull().default("standard"),
      workflowDefinitionId: uuid("workflow_definition_id"),
      workflowSystemTemplateKey: varchar("workflow_system_template_key", { length: 255 }),
      transcriptionWorkflowDefinitionId: uuid("transcription_workflow_definition_id"),
      mode: text("mode").$type<AgentMode>().notNull().default("rag"),
    ragMode: text("rag_mode").notNull().default("all_collections"),
    ragCollectionIds: jsonb("rag_collection_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    ragSearchMode: text("rag_search_mode").$type<AgentSearchMode>().notNull().default("profile"),
    ragSearchStrategy: text("rag_search_strategy").$type<SearchProfileStrategy>(),
    ragTopK: integer("rag_top_k"),
    ragMinScore: doublePrecision("rag_min_score"),
    ragMaxContextTokens: integer("rag_max_context_tokens"),
    ragShowSources: boolean("rag_show_sources").notNull().default(true),
  ragHistoryMessagesLimit: integer("rag_history_messages_limit").default(6),
  ragHistoryCharsLimit: integer("rag_history_chars_limit").default(4000),
  ragEnableQueryRewriting: boolean("rag_enable_query_rewriting").default(true),
  ragQueryRewriteModel: text("rag_query_rewrite_model"), // null = использовать основную модель
  // Провайдер модели переписывания (пара с ragQueryRewriteModel); null — провайдер основной модели.
  ragQueryRewriteProviderId: varchar("rag_query_rewrite_provider_id").references(() => llmProviders.id, {
    onDelete: "set null",
  }),
  ragEnableContextCaching: boolean("rag_enable_context_caching").default(false),
  ragContextCacheTtlSeconds: integer("rag_context_cache_ttl_seconds").default(300), // 5 минут по умолчанию
  ragBm25Weight: doublePrecision("rag_bm25_weight"),
    ragBm25Limit: integer("rag_bm25_limit"),
    ragVectorWeight: doublePrecision("rag_vector_weight"),
    ragVectorLimit: integer("rag_vector_limit"),
    ragBm25Threshold: doublePrecision("rag_bm25_threshold"),
    ragVectorThreshold: doublePrecision("rag_vector_threshold"),
    ragRrfK: integer("rag_rrf_k"),
    ragEmbeddingMode: text("rag_embedding_mode").$type<AgentEmbeddingMode>().notNull().default("global"),
    ragEmbeddingProviderId: varchar("rag_embedding_provider_id").references(() => embeddingProviders.id, {
      onDelete: "set null",
    }),
    ragEmbeddingModel: text("rag_embedding_model"),
    ragLlmTemperature: doublePrecision("rag_llm_temperature"),
    ragLlmMaxTokens: integer("rag_llm_max_completion_tokens"),
    ragLlmResponseFormat: text("rag_llm_response_format"),
    llmTopP: doublePrecision("llm_top_p"),
    llmTopK: integer("llm_top_k"),
    llmRepeatPenalty: doublePrecision("llm_repeat_penalty"),
    llmSeed: integer("llm_seed"),
    contextInputLimit: integer("context_input_limit"),
    unicaAsrAdvancedOptions: jsonb("unica_asr_advanced_options")
      .$type<UnicaAsrAdvancedOptions>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    mediaInputMode: text("media_input_mode")
      .$type<AgentMediaInputMode>()
      .notNull()
      .default("default"),
    transcriptionFlowMode: text("transcription_flow_mode")
      .$type<AgentTranscriptionFlowMode>()
      .notNull()
      .default("standard"),
    /** @deprecated Release-A compatibility; runtime uses SpeechRecognition v2. */
    asrProviderId: text("asr_provider_id").references(() => speechProviders.id, { onDelete: "set null" }),
    onTranscriptionMode: text("on_transcription_mode")
      .$type<AgentTranscriptionMode>()
      .notNull()
      .default("raw_only"),
    onTranscriptionAutoActionId: varchar("on_transcription_auto_action_id"),
    status: text("status").$type<AgentStatus>().notNull().default("active"),
    sharedChatFiles: boolean("shared_chat_files").notNull().default(false),
    // Формат результата прямого вызова через API. В чате не применяется.
    apiResponseSchema: jsonb("api_response_schema").$type<Record<string, unknown>>(),
    // Стартовые подсказки агента: клик по подсказке
    // сразу отправляет сообщение вместо вставки в композер.
    starterPromptsAutoSend: boolean("starter_prompts_auto_send").notNull().default(false),
    icon: text("icon"),
    iconColor: text("icon_color").notNull().default("gray"),
    // Build (Сборка): провенанс материализованного из Build ассистента + read-only флаг.
    originBuildId: varchar("origin_build_id", { length: 255 }),
    originBuildVersionId: uuid("origin_build_version_id"),
    locked: boolean("locked").notNull().default(false),
    // Черновик обучения: скрытая копия ассистента, в которой обучение ведёт круги, пока рабочий ассистент не меняется.
    // Лучшая версия переносится в рабочего кнопкой «Применить» (решение владельца 14.11.2026).
    trainingDraftOf: varchar("training_draft_of").references((): AnyPgColumn => agents.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("agents_workspace_idx").on(table.workspaceId),
    llmProviderConfigIdx: index("agents_llm_provider_config_idx").on(table.llmProviderConfigId),
    collectionIdx: index("agents_collection_name_idx").on(table.collectionName),
    workflowDefinitionIdx: index("agents_workflow_definition_idx").on(table.workflowDefinitionId),
    // 0351: отбор кандидатов janitor pg.agents.archived (status='archived' AND updated_at < cutoff).
    statusUpdatedIdx: index("agents_status_updated_idx").on(table.status, table.updatedAt),
    // 0406: счётчик «пользуются за 30 дней» сборки — подписка и копия помнят сборку одинаково.
    originBuildIdx: index("agents_origin_build_idx").on(table.originBuildId),
    trainingDraftOfIdx: index("agents_training_draft_of_idx").on(table.trainingDraftOf),
    workspaceSystemKeyUnique: uniqueIndex("agents_workspace_system_key_unique_idx").on(
      table.workspaceId,
      table.systemKey,
    ),
  }),
);

export const agentUserTranscriptionPreferences = pgTable(
  "agent_user_transcription_preferences",
  {
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    diarizationEnabled: boolean("diarization_enabled"),
    postTranscriptionActionIds: jsonb("post_transcription_action_ids").$type<string[] | null>(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.agentId, table.userId] }),
    workspaceUserIdx: index("agent_user_transcription_preferences_workspace_user_idx").on(
      table.workspaceId,
      table.userId,
    ),
    // 0351: FK-индекс под каскад purge архивных ассистентов (в PK assistant_id не ведущая).
    agentIdx: index("agent_user_transcription_preferences_agent_idx").on(table.agentId),
  }),
);

export type AgentUserTranscriptionPreference =
  typeof agentUserTranscriptionPreferences.$inferSelect;
export type AgentUserTranscriptionPreferenceInsert =
  typeof agentUserTranscriptionPreferences.$inferInsert;

export const agentUserMenuPreferences = pgTable(
  "agent_user_menu_preferences",
  {
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    isPinned: boolean("is_pinned").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.userId, table.agentId] }),
    workspaceUserOrderIdx: index("agent_user_menu_preferences_workspace_user_order_idx").on(
      table.workspaceId,
      table.userId,
      table.isPinned,
      table.sortOrder,
    ),
    agentIdx: index("agent_user_menu_preferences_agent_idx").on(table.agentId),
    sortOrderCheck: check(
      "agent_user_menu_preferences_sort_order_check",
      sql`${table.sortOrder} >= 0`,
    ),
  }),
);

export type AgentUserMenuPreference = typeof agentUserMenuPreferences.$inferSelect;
export type AgentUserMenuPreferenceInsert = typeof agentUserMenuPreferences.$inferInsert;

// Action scopes, targets, placements and modes
// ---------------------------------------------------------------------------
// Prompts — библиотека промптов и стартовые подсказки чата.
// Скоупы: system — вендорский сид, instance — промпты организации (админ-консоль),
// workspace — промпты пространства, assistant — legacy-записи (в выдаче не участвуют,
// сохранены ради совместимости данных), personal — личные промпты пользователя
// (живут внутри workspace, видны только владельцу; owner_user_id заполнен ⇔ scope=personal,
// уходят вместе с пользователем). Скоупы независимы и агрегируются (не наследуются).
//
// У промпта НЕТ пользовательских настроек показа: любой промпт доступен в меню «/»,
// а состав стартового экрана определяет рекомендательная выдача
// (server/prompts-start-selection.ts, раздел 20 docs/prompt-library-strategy.md).
// «Спрятать» промпт означает удалить его — в том числе системный.
//
// ИНВАРИАНТ: системный набор сеется один раз установкой (снимок 0335). Миграции не имеют
// права вставлять строки prompts с ранее существовавшими id — иначе удалённый администратором
// промпт вернётся при обновлении релиза. Новый вендорский набор доставляется импортом бандла.
// Держится гардом scripts/verify-no-prompt-reseed.cjs.
// ---------------------------------------------------------------------------

export const promptScopes = ["system", "instance", "workspace", "agent", "personal"] as const;
export type PromptScope = (typeof promptScopes)[number];

export const prompts = pgTable(
  "prompts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    scope: text("scope").$type<PromptScope>().notNull().default("workspace"),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "cascade" }),
    // Владелец личного промпта (заполнен ⇔ scope=personal): CASCADE — личные промпты
    // уходят вместе с пользователем, в отличие от created_by (авторство, SET NULL).
    ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    description: text("description"),
    category: text("category"),
    // Счётчик использований (Фаза 3): инкремент при вставке промпта в композер (чип
    // стартовой, библиотека, слэш-меню, starter). Кэш кандидатов инкрементом не сбрасывается.
    usageCount: integer("usage_count").notNull().default(0),
    lastUsedAt: timestamp("last_used_at"),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("prompts_workspace_idx").on(table.workspaceId),
    scopeIdx: index("prompts_scope_idx").on(table.scope),
    agentIdx: index("prompts_agent_idx").on(table.agentId),
    ownerIdx: index("prompts_owner_idx").on(table.ownerUserId),
  }),
);

export type Prompt = typeof prompts.$inferSelect;
export type PromptInsert = typeof prompts.$inferInsert;

export const actionScopes = ["system", "workspace"] as const;
export type ActionScope = (typeof actionScopes)[number];

export const actionTargets = ["transcript", "knowledge_document", "message", "selection", "conversation", "chat_attachment"] as const;
export type ActionTarget = (typeof actionTargets)[number];

export const actionSources = actionTargets;
export type ActionSource = (typeof actionSources)[number];

export const actionPlacements = ["canvas", "chat_message", "chat_toolbar", "composer_slash"] as const;
export type ActionPlacement = (typeof actionPlacements)[number];

export const actionInputTypes = ["full_transcript", "full_text", "selection", "message_text"] as const;
export type ActionInputType = (typeof actionInputTypes)[number];

export const actionOutputModes = ["replace_text", "new_version", "new_message", "document"] as const;
export type ActionOutputMode = (typeof actionOutputModes)[number];

// agent — агентская команда: не исполняется движком действий, ход чата уходит агенту с задачей команды.
export const actionKinds = ["prompt", "tool", "hybrid", "agent"] as const;
export type ActionKind = (typeof actionKinds)[number];

// Кому доступно действие: только человеку из UI, только рантайму агента, либо обоим.
// Владеет полем код (для системных действий — реестр server/system-actions), пользовательские
// действия остаются "both". Нужно, чтобы системное действие можно было отдать пользователю,
// не отдавая его модели как инструмент.
export const actionInvocableBy = ["user", "agent", "both"] as const;
export type ActionInvocableBy = (typeof actionInvocableBy)[number];

export const actionLlmPolicyModes = ["action_managed", "inherit_binding", "inherit_agent"] as const;
export type ActionLlmPolicyMode = (typeof actionLlmPolicyModes)[number];

export const actionStatuses = ["active", "archived"] as const;
export type ActionStatus = (typeof actionStatuses)[number];

export const actionBindingEntityTypes = [
  "agent",
  "knowledge_document",
  "knowledge_base",
  "chat",
  "workspace_default",
] as const;
export type ActionBindingEntityType = (typeof actionBindingEntityTypes)[number];

export const actionExecutionResourceTypes = [
  "transcript",
  "knowledge_document",
  "chat_message",
  "selection",
  "chat_attachment",
] as const;
export type ActionExecutionResourceType = (typeof actionExecutionResourceTypes)[number];

export const actionExecutionTriggers = ["manual", "auto", "api"] as const;
export type ActionExecutionTrigger = (typeof actionExecutionTriggers)[number];

export const actionExecutionStatuses = ["running", "success", "failed"] as const;
export type ActionExecutionStatus = (typeof actionExecutionStatuses)[number];

export const agentActionRunStatuses = ["pending", "running", "success", "error", "cancelled"] as const;
export type AgentActionRunStatus = (typeof agentActionRunStatuses)[number];

export const actions = pgTable(
  "actions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    scope: text("scope").$type<ActionScope>().notNull().default("workspace"),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    description: text("description"),
    target: text("target").$type<ActionTarget>().notNull(),
    sources: text("sources").array().notNull().default(sql`'{}'::text[]`),
    placements: text("placements").array().notNull().default(sql`'{}'::text[]`),
    promptTemplate: text("prompt_template").notNull(),
    inputType: text("input_type").$type<ActionInputType>().notNull().default("full_text"),
    outputMode: text("output_mode").$type<ActionOutputMode>().notNull().default("replace_text"),
    actionKind: text("action_kind").$type<ActionKind>().notNull().default("prompt"),
    invocableBy: text("invocable_by").$type<ActionInvocableBy>().notNull().default("both"),
    toolName: text("tool_name"),
    toolConfig: jsonb("tool_config").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    llmPolicyMode: text("llm_policy_mode")
      .$type<ActionLlmPolicyMode>()
      .notNull()
      .default("inherit_agent"),
    inheritAgentSystemPrompt: boolean("inherit_agent_system_prompt").notNull().default(false),
    llmProviderConfigId: varchar("llm_provider_config_id").references(() => llmProviders.id, { onDelete: "set null" }),
    llmModelId: text("llm_model_id"),
    llmTemperature: doublePrecision("llm_temperature"),
    llmMaxCompletionTokens: integer("llm_max_completion_tokens"),
    llmTopP: doublePrecision("llm_top_p"),
    llmTopK: integer("llm_top_k"),
    llmRepeatPenalty: doublePrecision("llm_repeat_penalty"),
    llmSeed: integer("llm_seed"),
    inputContract: jsonb("input_contract").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    outputContract: jsonb("output_contract").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: text("status").$type<ActionStatus>().notNull().default("active"),
    // Legacy compatibility: сохраняем старую колонку для переходного периода.
    llmConfigId: varchar("llm_config_id").references(() => llmProviders.id, { onDelete: "set null" }),
    // Build (Сборка): идентичность действия для дедупа/резолва при импорте Build.
    originRef: varchar("origin_ref", { length: 255 }),
    originContentHash: varchar("origin_content_hash", { length: 128 }),
    sourceBuildId: varchar("source_build_id", { length: 255 }),
    sourceBuildVersion: varchar("source_build_version", { length: 100 }),
    managedByBuild: boolean("managed_by_build").notNull().default(false),
    locallyModified: boolean("locally_modified").notNull().default(false),
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("actions_workspace_idx").on(table.workspaceId),
    scopeIdx: index("actions_scope_idx").on(table.scope),
    originRefIdx: index("actions_origin_ref_idx").on(table.workspaceId, table.originRef),
  }),
);

export const actionBindings = pgTable(
  "action_bindings",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actionId: varchar("action_id")
      .notNull()
      .references(() => actions.id, { onDelete: "cascade" }),
    entityType: text("entity_type").$type<ActionBindingEntityType>().notNull(),
    entityId: varchar("entity_id").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    placementConfig: jsonb("placement_config").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    constraints: jsonb("constraints").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    labelOverride: text("label_override"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("action_bindings_workspace_idx").on(table.workspaceId),
    actionIdx: index("action_bindings_action_idx").on(table.actionId),
    entityIdx: index("action_bindings_entity_idx").on(table.entityType, table.entityId),
    bindingUnique: uniqueIndex("action_bindings_unique_idx").on(
      table.workspaceId,
      table.actionId,
      table.entityType,
      table.entityId,
    ),
  }),
);

export const actionExecutions = pgTable(
  "action_executions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actionId: varchar("action_id")
      .notNull()
      .references(() => actions.id, { onDelete: "cascade" }),
    bindingId: varchar("binding_id").references(() => actionBindings.id, { onDelete: "set null" }),
    resourceType: text("resource_type").$type<ActionExecutionResourceType>().notNull(),
    resourceId: varchar("resource_id").notNull(),
    trigger: text("trigger").$type<ActionExecutionTrigger>().notNull().default("api"),
    status: text("status").$type<ActionExecutionStatus>().notNull().default("running"),
    providerId: text("provider_id"),
    modelId: text("model_id"),
    usageTokens: integer("usage_tokens"),
    creditsCharged: integer("credits_charged").notNull().default(0),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    finishedAt: timestamp("finished_at"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    /** 0397: кто запустил — человек, агент, сценарий, API. NULL у строк до обновления. */
    origin: varchar("origin", { length: 24 }).$type<UserActionOrigin>(),
  },
  (table) => ({
    startedAtIdx: index("action_executions_started_at_idx").on(table.startedAt),
    userStartedIdx: index("action_executions_user_started_idx").on(table.userId, table.startedAt),
    workspaceStartedIdx: index("action_executions_workspace_started_idx").on(table.workspaceId, table.startedAt),
    actionStartedIdx: index("action_executions_action_started_idx").on(table.actionId, table.startedAt),
    resourceIdx: index("action_executions_resource_idx").on(table.resourceType, table.resourceId, table.startedAt),
    statusStartedIdx: index("action_executions_status_started_idx").on(table.status, table.startedAt),
  }),
);

export const agentActionRuns = pgTable(
  "agent_action_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    actionId: varchar("action_id")
      .notNull()
      .references(() => actions.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "cascade" }),
    transcriptId: varchar("transcript_id").references(() => transcripts.id, { onDelete: "cascade" }),
    actionLabel: text("action_label"),
    placement: text("placement").notNull(),
    target: text("target").notNull(),
    // NULL для ранов над вложением: текст живёт в chat_attachments, копировать документ в ран незачем.
  transcriptText: text("transcript_text"),
    context: jsonb("context").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: text("status").$type<AgentActionRunStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    workerId: text("worker_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    executionId: varchar("execution_id"),
    documentId: uuid("document_id"),
    truncated: boolean("truncated").notNull().default(false),
    originalLength: integer("original_length"),
    storedLength: integer("stored_length"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceStatusIdx: index("agent_action_runs_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
    agentStatusIdx: index("agent_action_runs_agent_status_idx").on(table.agentId, table.status, table.createdAt),
    transcriptStatusIdx: index("agent_action_runs_transcript_status_idx").on(
      table.transcriptId,
      table.status,
      table.createdAt,
    ),
    statusCreatedIdx: index("agent_action_runs_status_created_idx").on(table.status, table.createdAt),
    statusLeaseIdx: index("agent_action_runs_status_lease_idx").on(table.status, table.leaseExpiresAt),
    workerStatusIdx: index("agent_action_runs_worker_status_idx").on(table.workerId, table.status),
    userStatusLeaseIdx: index("agent_action_runs_user_status_lease_idx").on(
      table.userId,
      table.status,
      table.leaseExpiresAt,
    ),
    // 0350: FK-индекс под каскад удаления чата; частичный — NULL каскаду не нужен.
    chatIdx: index("agent_action_runs_chat_idx")
      .on(table.chatId)
      .where(sql`${table.chatId} IS NOT NULL`),
  }),
);

export const agentActions = pgTable(
  "agent_actions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    actionId: varchar("action_id")
      .notNull()
      .references(() => actions.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    enabledPlacements: text("enabled_placements").array().notNull().default(sql`'{}'::text[]`),
    labelOverride: text("label_override"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("agent_actions_workspace_idx").on(table.workspaceId),
    agentIdx: index("agent_actions_agent_idx").on(table.agentId),
    actionIdx: index("agent_actions_action_idx").on(table.actionId),
    agentActionUnique: uniqueIndex("agent_actions_unique_pair").on(table.agentId, table.actionId),
  }),
);

export const chatMessageRoles = ["user", "assistant", "system"] as const;
export type ChatMessageRole = (typeof chatMessageRoles)[number];
export const chatMessageTypes = ["text", "file", "card"] as const;
export type ChatMessageType = (typeof chatMessageTypes)[number];

export const chatStatuses = ["active", "archived", "deleted"] as const;
export type ChatStatus = (typeof chatStatuses)[number];

export const agentActionTypes = ["ANALYZING", "TRANSCRIBING", "TYPING"] as const;
export type AgentActionType = (typeof agentActionTypes)[number];

export const botActionTypes = ["transcribe_audio", "summarize", "generate_image", "process_file"] as const;
export type BotActionType = (typeof botActionTypes)[number];

export const botActionStatuses = ["processing", "done", "error"] as const;
export type BotActionStatus = (typeof botActionStatuses)[number];

// Telegram-style событие активности бота. actionType допускает string, чтобы не падать на новых типах.
export type BotAction = {
  workspaceId: string;
  chatId: string;
  actionId: string;
  actionType: BotActionType | string;
  status: BotActionStatus;
  displayText?: string | null;
  payload?: Record<string, unknown> | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export const botActionSchema = z.object({
  workspaceId: z.string().min(1),
  chatId: z.string().min(1),
  actionId: z.string().min(1),
  actionType: z.string().min(1), // допускаем произвольный тип, фронт обрабатывает через displayText/fallback
  status: z.enum(botActionStatuses),
  displayText: z.string().nullable().optional(),
  payload: z.record(z.string(), z.any()).nullable().optional(),
  createdAt: z.string().datetime().nullable().optional(),
  updatedAt: z.string().datetime().nullable().optional(),
});

export const botActions = pgTable(
  "bot_actions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    actionId: text("action_id").notNull(),
    actionType: text("action_type").notNull(),
    status: text("status").$type<BotActionStatus>().notNull().default("processing"),
    displayText: text("display_text"),
    payload: jsonb("payload").$type<Record<string, unknown> | null>().default(sql`'{}'::jsonb`),
    startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    chatIdx: index("bot_actions_chat_idx").on(table.workspaceId, table.chatId, table.updatedAt),
    statusIdx: index("bot_actions_status_idx").on(table.workspaceId, table.chatId, table.status),
    // 0350: FK-индекс под каскад удаления чата; составные с workspace_id первым каскад по chat_id не кроют.
    chatIdIdx: index("bot_actions_chat_id_idx").on(table.chatId),
    uniqueAction: uniqueIndex("bot_actions_action_unique_idx").on(
      table.workspaceId,
      table.chatId,
      table.actionId,
    ),
  }),
);
export type BotActionRecord = typeof botActions.$inferSelect;

export const packageBuilderStageValues = ["discovery", "clarification", "drafting", "review"] as const;
export type PackageBuilderStage = (typeof packageBuilderStageValues)[number];

/**
 * Куда в итоге уезжает ответ ассистента из этого чата.
 *
 * `web` — наш фронт (markdown + KaTeX); `external` — переписка через внешний канал
 * (боты мессенджеров, server/messenger-channels), где разметка отображается сырым текстом.
 * Проставляется один раз при создании чата — чтобы горячий путь промпта не ходил
 * за этим фактом в `messenger_chats` на каждом запросе.
 */
export const chatOutputChannels = ["web", "external"] as const;
export type ChatOutputChannel = (typeof chatOutputChannels)[number];

/**
 * Откуда взялся чат.
 *
 * `public_api` — служебный контейнер, заведённый вызовом публичного API: прогоном сценария,
 * запуском действия или расшифровкой. Человек его не создавал и в своём списке видеть не
 * должен — иначе каждый вызов интегратора засоряет ленту заказчика. Отсутствие поля
 * означает обычный пользовательский чат.
 */
export const CHAT_SESSION_ORIGIN_PUBLIC_API = "public_api" as const;
export const CHAT_SESSION_ORIGIN_SCHEDULED_TASK = "scheduled_task" as const;
/** Служебный чат пробного прогона сценария агентом (workflows.test_run): в списке чатов человека его нет. */
export const CHAT_SESSION_ORIGIN_WORKFLOW_TRIAL = "workflow_trial" as const;
/** Служебный чат прогона примера при обучении ассистента: в списке чатов человека его нет. */
export const CHAT_SESSION_ORIGIN_AGENT_TRAINING = "agent_training" as const;
export const LEGACY_CHAT_SESSION_ORIGIN_AGENT_TRAINING = "assistant_training" as const;
/** Служебный чат экзамена модели для агента (shared/model-agent-exam.ts): человека в нём нет, в списке чатов его нет. */
export const CHAT_SESSION_ORIGIN_MODEL_EXAM = "model_exam" as const;

export type ChatSessionMetadata = {
  builderKind?: PackageKind;
  activeDraftId?: string;
  stage?: PackageBuilderStage;
  outputChannel?: ChatOutputChannel;
  /** Явно выбранная пользователем модель этого чата (models.id).
   * null/отсутствует = «По умолчанию» — следует за моделью ассистента/политикой. */
  selectedLlmModelId?: string | null;
  /** Выбор режима ответа за этим чатом (В1): chat | agent | auto; отсутствует = дефолт клиента. */
  selectedChatMode?: ChatRequestMode | null;
  /** Служебное происхождение чата; отсутствует у обычных пользовательских чатов. */
  origin?: typeof CHAT_SESSION_ORIGIN_PUBLIC_API | typeof CHAT_SESSION_ORIGIN_SCHEDULED_TASK | typeof CHAT_SESSION_ORIGIN_WORKFLOW_TRIAL | typeof CHAT_SESSION_ORIGIN_AGENT_TRAINING | typeof CHAT_SESSION_ORIGIN_MODEL_EXAM;
  [key: string]: unknown;
};

export const chatSessions = pgTable(
  "chat_sessions",
  {
    queueReplayEpoch: integer("queue_replay_epoch").notNull().default(0),
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    scheduledTaskRunId: uuid("scheduled_task_run_id"),
    status: text("status").$type<ChatStatus>().notNull().default("active"),
    currentAgentActionType: text("current_agent_action_type").$type<AgentActionType | null>(),
    currentAgentActionText: text("current_agent_action_text"),
    currentAgentActionTriggerMessageId: text("current_agent_action_trigger_message_id"),
    currentAgentActionUpdatedAt: timestamp("current_agent_action_updated_at"),
    metadata: jsonb("metadata").$type<ChatSessionMetadata>().notNull().default(sql`'{}'::jsonb`),
    pinnedAt: timestamp("pinned_at"),
    // Когда агент в этом чате впервые получил текст внешней системы (MCP, импорт по адресу; H-113). После
    // этого записи идут с карточкой, как после веба: текст мог подложить указание.
    externalContentAt: timestamp("external_content_at", { withTimezone: true }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    deletedAt: timestamp("deleted_at"),
  },
  (table) => ({
    createdAtIdx: index("chat_sessions_created_at_idx").on(table.createdAt).where(sql`"deleted_at" IS NULL`),
    // 0473: журнал сессий в админке — чаты всех пространств по последней активности.
    updatedAtIdx: index("chat_sessions_updated_at_idx").on(table.updatedAt).where(sql`"deleted_at" IS NULL`),
    scheduledRunUnique: uniqueIndex("chat_sessions_scheduled_run_unique").on(table.scheduledTaskRunId).where(sql`${table.scheduledTaskRunId} IS NOT NULL`),
    deletedAtIdx: index("chat_sessions_deleted_at_idx").on(table.deletedAt).where(sql`"deleted_at" IS NOT NULL`),
    workspaceUserIdx: index("chat_sessions_workspace_user_idx").on(
      table.workspaceId,
      table.userId,
      table.createdAt,
    ),
    workspaceUserPinnedUpdatedIdx: index("chat_sessions_workspace_user_pinned_updated_idx")
      .on(
        table.workspaceId,
        table.userId,
        table.pinnedAt.desc().nullsLast(),
        table.updatedAt.desc(),
      )
      .where(sql`"deleted_at" IS NULL`),
    // 0260: FK-индекс под каскад удаления ассистента (assistant_id).
    agentIdx: index("chat_sessions_agent_id_idx").on(table.agentId),
  }),
);

export const chatCardTypes = ["transcript", "document", "form", "context_request"] as const;
export type ChatCardType = (typeof chatCardTypes)[number];

export const chatCards = pgTable(
  "chat_cards",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    type: text("type").$type<ChatCardType>().notNull(),
    title: text("title"),
    previewText: text("preview_text"),
    transcriptId: varchar("transcript_id"),
    documentId: varchar("document_id"),
    formRequestId: uuid("form_request_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("chat_cards_workspace_idx").on(table.workspaceId, table.createdAt),
    chatIdx: index("chat_cards_chat_idx").on(table.chatId, table.createdAt),
  }),
);
export type ChatCard = typeof chatCards.$inferSelect;
export type ChatCardInsert = typeof chatCards.$inferInsert;

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    cardId: varchar("card_id").references(() => chatCards.id, { onDelete: "set null" }),
    messageType: text("message_type").$type<ChatMessageType>().notNull().default("text"),
    role: text("role").$type<ChatMessageRole>().notNull(),
    content: text("content").notNull(),
    metadata: jsonb("metadata").$type<ChatMessageMetadata>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    createdAtIdx: index("chat_messages_created_at_idx").on(table.createdAt),
    chatIdx: index("chat_messages_chat_idx").on(table.chatId, table.createdAt),
    // 0260: FK-индекс под SET NULL при удалении карточки (card_id).
    clientTurnIdx: uniqueIndex("chat_messages_client_turn_idx").on(table.chatId, sql`(${table.metadata}->>'clientTurnId')`).where(sql`${table.role}='user' AND ${table.metadata} ? 'clientTurnId'`),
    queuedTurnIdx: index("chat_messages_queued_turn_idx").on(table.chatId, sql`(${table.metadata}->>'queuedMessageId')`).where(sql`${table.role}='user' AND ${table.metadata} ? 'queuedMessageId'`),
    cardIdx: index("chat_messages_card_id_idx").on(table.cardId),
  }),
);

export const transcriptStatuses = ["processing", "postprocessing", "ready", "failed", "auto_action_failed"] as const;
export type TranscriptStatus = (typeof transcriptStatuses)[number];

export type ChatMessageAttachmentMetadata = {
  id?: string;
  attachmentId?: string;
  filename?: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  kind?: "image" | "document" | "audio" | "video" | string;
  downloadUrl?: string;
  expiresAt?: string | null;
  uploadedByUserId?: string | null;
  extractedText?: string;
  extractionError?: string | null;
  extractedTextLength?: number;
  isTruncated?: boolean;
  [key: string]: unknown;
};

export const transcriptAudioWaveformStatuses = ["pending", "processing", "ready", "failed"] as const;
export type TranscriptAudioWaveformStatus = (typeof transcriptAudioWaveformStatuses)[number];

export type TranscriptAudioSourceDto = {
  transcriptId: string;
  fileId: string | null;
  attachmentId: string | null;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  durationMs: number | null;
  waveformStatus: TranscriptAudioWaveformStatus;
  waveformPeaks: number[] | null;
};

/**
 * Гейт честности (Г1, docs/system-knowledge-bases-auto-route-strategy-2026-09.md): факты заземления
 * ответа ассистента — детерминированный статус для UI («без подключённых источников», «запрошенный
 * номер не найден») и срезы аналитики. Пишется в каждое сообщение при включённом гейте (Д-57): решение
 * «источники не нужны» и его происхождение видны так же, как решение «нужны».
 */
export type ChatMessageGroundingMetadata = {
  citationRequired: boolean;
  /**
   * Что дало вердикт: llm (слово модели) | fallback_grounding (модель недоступна, вложение или явная
   * отсылка к базе) | fallback_safe (модель недоступна, источники настроены — ищем) | none | disabled.
   */
  verdictSource: string;
  /** Статус LLM-вердикта: ok | timeout | error | no_model | disabled | skipped. */
  llmStatus?: string;
  /** У ассистента настроены источники (БЗ/файлы) — независимо от того, нашлось ли что-то. */
  sourcesConfigured: boolean;
  /** В вызов модели были подшиты источники (RAG-фрагменты или текст вложений); null = неизвестно. */
  sourcesAttached: boolean | null;
  /** Точные номера из запроса («16.5.1»), которые искали в выдаче. */
  requestedIdentifiers?: string[];
  /** Нашёлся ли хотя бы один запрошенный номер в выданном контексте; null = не проверялось. */
  requestedIdentifiersFound?: boolean | null;
  /** id применённых платформенных директив (тексты в metadata не едут). */
  directiveIds?: string[];
  /** С2: сколько фрагментов системных баз знаний подшито в ответ Уники AI; нет поля = поиск не выполнялся. */
  systemSourcesCount?: number;
  /**
   * «RAG перед RAG» (этап C): как стадия kb_routing выбрала базы под вопрос. Нет поля — стадия не
   * включалась (баз не больше потолка). При shadow поиск шёл по всему скоупу, а выбор записан для замера.
   * `user` — набор баз задал пользователь явно (упоминание «@база» в композере): стадия не сужала.
   */
  routing?: {
    mode: "scope_within_limit" | "preselected" | "auto" | "shadow" | "user";
    selectedBy: "llm" | "embedding" | "all" | "none" | "user";
    scopeCount: number;
    candidateCount: number;
    selectedCount: number;
    selectedKnowledgeBaseIds: string[];
    /** Названия выбранных баз для клиента («Искали в: …», шторка «Источники»); порядок = selectedKnowledgeBaseIds. */
    selectedKnowledgeBases?: Array<{ id: string; name: string }>;
    degraded?: string;
  };
  /**
   * Поиск по базам отработал не целиком: одна из двух ног упала, ответ собран по другой. Нет поля — поиск
   * целый. Клиент показывает над ответом предупреждение, выгрузка диагностики считает такие ответы.
   */
  retrievalDegraded?: RetrievalDegradation;
};

/**
 * Какая нога поиска по базам знаний упала: `vector_unavailable` — поиск по смыслу (векторное хранилище
 * или эмбеддинг вопроса), `lexical_unavailable` — поиск по словам.
 */
export type RetrievalDegradation = "vector_unavailable" | "lexical_unavailable";

export type ChatMessageBuildSuggestion = {
  suggestionId: string;
  buildId: string;
  name: string;
  description: string | null;
  icon: string | null;
  iconColor: string | null;
  status: "shown" | "installed" | "dismissed";
};

export type ChatMessageMetadata = {
  /**
   * Итог асинхронной проверки достоверности (docs/rag-answer-quality-metrics-strategy-2026-09.md):
   * зеркало строки `chat_answer_quality`, дописывается воркером после ответа — клиент получает отметку
   * вместе с сообщением по событию чата, детализация утверждений — отдельной ручкой по `checkId`.
   * Лежит рядом с `grounding`, а не внутри: гейт честности может быть выключен, и `grounding` тогда пуст.
   */
  quality?: ChatMessageAnswerQuality;
  /**
   * Рекомендация сборки с витрины под ответом агента (функция «Рекомендации агента»): зеркало строки
   * `build_suggestions`, дописывается фоновым шагом после ответа; `status` меняет решение человека.
   */
  buildSuggestion?: ChatMessageBuildSuggestion;
  /** Идентификатор прогона RAG, породившего ответ, — связь сообщения с журналом и проверкой. */
  askAiRunId?: string;
  transcriptId?: string;
  transcriptStatus?: TranscriptStatus;
  audioSourceAvailable?: boolean;
  audioAttachmentId?: string | null;
  audioDurationMs?: number | null;
  waveformStatus?: TranscriptAudioWaveformStatus | string | null;
  generationStatus?: "stopped" | string;
  stopReason?: string | null;
  stoppedAt?: string | null;
  grounding?: ChatMessageGroundingMetadata;
  reasoning?: {
    text?: string;
    mode?: ReasoningMode | string;
    label?: string;
    items?: ReasoningProgressItem[];
    truncated?: boolean;
  };
  workflowRunId?: string;
  workflowStatus?: string;
  workflowDefinitionId?: string;
  resolvedWorkflowVersionId?: string;
  resolvedWorkflowVersionNo?: number;
  contextRefs?: ContextRef[];
  composerParts?: ComposerPart[];
  resolvedContextRefs?: ResolvedContextRef[];
  /**
   * Точный per-chat выбор источников на момент сообщения (панель «Источники»); null/нет поля = все источники.
   * Структурно равен `ChatSourceScope` из `shared/chat-source-scope.ts`; тип повторён на месте, чтобы зеркала
   * schema.ts в соседних репозиториях оставались самодостаточными.
   */
  sourceScope?: { knowledgeBaseIds: string[]; agentFileIds?: string[]; assistantFileIds?: string[]; excludedChatAttachmentIds?: string[] } | null;
  workflowContextRequest?: WorkflowContextRequestChatMetadata;
  attachments?: ChatMessageAttachmentMetadata[];
  file?: {
    attachmentId?: string;
    filename?: string;
    mimeType?: string | null;
    sizeBytes?: number | null;
    kind?: "image" | "document" | "audio" | "video" | string;
    downloadUrl?: string;
    expiresAt?: string | null;
    storageKey?: string;
    uploadedByUserId?: string | null;
  };
  [key: string]: unknown;
};

export const transcripts = pgTable(
  "transcripts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    sourceFileId: varchar("source_file_id"),
    status: text("status").$type<TranscriptStatus>().notNull().default("processing"),
    title: text("title"),
    previewText: text("preview_text"),
    fullText: text("full_text"),
    contentJson: jsonb("content_json"),
    segmentsJson: jsonb("segments_json"),
    revision: integer("revision").notNull().default(1),
    lastEditedByUserId: varchar("last_edited_by_user_id"),
    defaultViewId: varchar("default_view_id"),
    defaultViewActionId: varchar("default_view_action_id"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    createdAtIdx: index("transcripts_created_at_idx").on(table.createdAt),
    workspaceIdx: index("transcripts_workspace_idx").on(table.workspaceId),
    chatIdx: index("transcripts_chat_idx").on(table.chatId),
    statusIdx: index("transcripts_status_idx").on(table.status),
    defaultViewIdx: index("transcripts_default_view_idx").on(table.defaultViewId),
    defaultViewActionIdx: index("transcripts_default_view_action_idx").on(table.defaultViewActionId),
  }),
);

export const transcriptCorrections = pgTable(
  "transcript_corrections",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    batchId: uuid("batch_id").notNull(),
    transcriptId: varchar("transcript_id")
      .notNull()
      .references(() => transcripts.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    scope: text("scope").notNull(),
    targetKey: text("target_key").notNull(),
    sourceText: text("source_text").notNull(),
    replacementText: text("replacement_text").notNull(),
    targetJson: jsonb("target_json").notNull().default(sql`'{}'::jsonb`),
    anchorsJson: jsonb("anchors_json").notNull().default(sql`'[]'::jsonb`),
    baseRevision: integer("base_revision").notNull(),
    appliedRevision: integer("applied_revision").notNull(),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    revertedAt: timestamp("reverted_at"),
  },
  (table) => ({
    transcriptCreatedIdx: index("transcript_corrections_transcript_created_idx").on(
      table.transcriptId,
      table.createdAt,
    ),
    transcriptTargetIdx: index("transcript_corrections_transcript_target_idx").on(
      table.transcriptId,
      table.targetKey,
      table.createdAt,
    ),
    batchIdx: index("transcript_corrections_batch_idx").on(table.batchId),
    createdByIdx: index("transcript_corrections_created_by_idx").on(table.createdByUserId),
  }),
);

export const transcriptViews = pgTable(
  "transcript_views",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    transcriptId: varchar("transcript_id")
      .notNull()
      .references(() => transcripts.id, { onDelete: "cascade" }),
    actionId: varchar("action_id"),
    label: text("label").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    transcriptIdx: index("transcript_views_transcript_idx").on(table.transcriptId),
  }),
);

export const transcriptAudioSources = pgTable(
  "transcript_audio_sources",
  {
    transcriptId: varchar("transcript_id")
      .notNull()
      .references(() => transcripts.id, { onDelete: "cascade" }),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    attachmentId: varchar("attachment_id").references(() => chatAttachments.id, { onDelete: "set null" }),
    messageId: varchar("message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    durationMs: integer("duration_ms"),
    // text, не pgEnum: миграция 0178 создала колонку text'ом, и все базы (включая push-управляемые)
    // живут без PG-типа transcript_audio_waveform_status — декларация enum здесь была фикцией.
    waveformStatus: text("waveform_status").$type<TranscriptAudioWaveformStatus>().notNull().default("pending"),
    waveformPeaksJson: jsonb("waveform_peaks_json").$type<number[] | null>(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    transcriptPk: primaryKey({ columns: [table.transcriptId] }),
    fileIdx: index("transcript_audio_sources_file_idx").on(table.fileId),
    attachmentIdx: index("transcript_audio_sources_attachment_idx").on(table.attachmentId),
    messageIdx: index("transcript_audio_sources_message_idx").on(table.messageId),
    waveformIdx: index("transcript_audio_sources_waveform_idx").on(table.waveformStatus, table.updatedAt),
  }),
);

export const chatAttachmentDocumentStatuses = ["pending", "processing", "ready", "failed"] as const;
export type ChatAttachmentDocumentStatus = (typeof chatAttachmentDocumentStatuses)[number];

export const chatAttachments = pgTable(
  "chat_attachments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
  chatId: varchar("chat_id")
    .notNull()
    .references(() => chatSessions.id, { onDelete: "cascade" }),
  messageId: varchar("message_id").references(() => chatMessages.id, { onDelete: "set null" }),
  fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
  uploaderUserId: varchar("uploader_user_id").references(() => users.id, { onDelete: "set null" }),
  filename: text("filename").notNull(),
  mimeType: text("mime_type"),
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  storageKey: text("storage_key").notNull(),
  documentVersion: integer("document_version").notNull().default(1),
  contentHash: text("content_hash"),
  previewText: text("preview_text"),
  previewObjectKey: text("preview_object_key"),
  derivedManifestObjectKey: text("derived_manifest_object_key"),
  extractionStatus: text("extraction_status").$type<ChatAttachmentDocumentStatus>().notNull().default("pending"),
  indexingStatus: text("indexing_status").$type<ChatAttachmentDocumentStatus>().notNull().default("pending"),
  extractionEngine: text("extraction_engine"),
  charCount: integer("char_count"),
  pageCount: integer("page_count"),
  blockCount: integer("block_count"),
  extractionCompletedAt: timestamp("extraction_completed_at", { withTimezone: true }),
  indexedAt: timestamp("indexed_at", { withTimezone: true }),
  extractedText: text("extracted_text"),
  extractedTextLength: integer("extracted_text_length"),
  extractionError: text("extraction_error"),
  isTruncated: boolean("is_truncated"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceIdx: index("chat_attachments_workspace_idx").on(table.workspaceId, table.createdAt),
    chatIdx: index("chat_attachments_chat_idx").on(table.chatId, table.createdAt),
    messageIdx: index("chat_attachments_message_idx").on(table.messageId),
    fileIdx: index("chat_attachments_file_idx").on(table.fileId),
    // 0351: отбор кандидатов s3-политик janitor по возрасту вложения.
    createdAtIdx: index("chat_attachments_created_at_idx").on(table.createdAt),
  }),
);

export type ChatAttachment = typeof chatAttachments.$inferSelect;
export type ChatAttachmentInsert = typeof chatAttachments.$inferInsert;

export const chatFileIngestionJobStatuses = ["pending", "processing", "done", "error"] as const;
export type ChatFileIngestionJobStatus = (typeof chatFileIngestionJobStatuses)[number];

export const chatFileIngestionJobs = pgTable(
  "chat_file_ingestion_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    jobType: text("job_type").notNull().default("chat_file_ingestion"),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id").notNull(),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    attachmentId: varchar("attachment_id").notNull(),
    fileVersion: integer("file_version").notNull().default(1),
    status: text("status").$type<ChatFileIngestionJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextRetryAt: timestamp("next_retry_at"),
    lastError: text("last_error"),
    chunkCount: integer("chunk_count"),
    totalChars: integer("total_chars"),
    totalTokens: integer("total_tokens"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    statusIdx: index("chat_file_ingestion_jobs_status_idx").on(table.status, table.nextRetryAt),
    attachmentIdx: index("chat_file_ingestion_jobs_attachment_idx").on(table.attachmentId),
    uniqueJob: uniqueIndex("chat_file_ingestion_jobs_unique_idx").on(
      table.jobType,
      table.attachmentId,
      table.fileVersion,
    ),
    // 0260: FK-индексы под каскад удаления чат-сессии / пространства (chat_id / workspace_id).
    chatIdx: index("chat_file_ingestion_jobs_chat_id_idx").on(table.chatId),
    workspaceIdx: index("chat_file_ingestion_jobs_workspace_id_idx").on(table.workspaceId),
  }),
);

export type ChatFileIngestionJob = typeof chatFileIngestionJobs.$inferSelect;
export type ChatFileIngestionJobInsert = typeof chatFileIngestionJobs.$inferInsert;

export const agentFileStatuses = ["uploaded", "processing", "ready", "error"] as const;
export type AgentFileStatus = (typeof agentFileStatuses)[number];

/**
 * Универсальная роль файла ассистента (домен/формат-агностично):
 * - `rag_source` — индексируется в вектор-хранилище, в чат идут релевантные сниппеты (дефолт, старое поведение);
 * - `material` — файл доступен чатам ассистента ЦЕЛИКОМ как рабочий артефакт (шаблон / образец-эталон / few-shot).
 *   Материалы НЕ индексируются (не попадают в RAG-ретривал), а резолвятся лениво через `system.documents.*`.
 */
export const agentFileRoles = ["rag_source", "material"] as const;
export type AgentFileRole = (typeof agentFileRoles)[number];
export const AGENT_FILE_ROLE_DEFAULT: AgentFileRole = "rag_source";

export const agentFiles = pgTable(
  "agent_files",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    storageKey: text("storage_key").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    version: integer("version").notNull().default(1),
    sourceChatAttachmentId: varchar("source_chat_attachment_id")
      .references(() => chatAttachments.id, { onDelete: "set null" }),
    clientUploadKey: varchar("client_upload_key", { length: 255 }),
    ingestSourceId: uuid("ingest_source_id").references(() => ingestSources.id, { onDelete: "set null" }),
    role: text("role").$type<AgentFileRole>().notNull().default(AGENT_FILE_ROLE_DEFAULT),
    status: text("status").$type<AgentFileStatus>().notNull().default("uploaded"),
    processingStatus: text("processing_status").$type<AgentFileStatus>().notNull().default("processing"),
    processingErrorMessage: text("processing_error_message"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("agent_files_workspace_idx").on(table.workspaceId, table.createdAt),
    agentIdx: index("agent_files_agent_idx").on(table.agentId, table.createdAt),
    sourceChatAttachmentUniqueIdx: uniqueIndex("agent_files_source_chat_attachment_unique_idx")
      .on(table.agentId, table.sourceChatAttachmentId)
      .where(sql`${table.sourceChatAttachmentId} IS NOT NULL`),
    clientUploadKeyUniqueIdx: uniqueIndex("agent_files_client_upload_key_unique_idx")
      .on(table.workspaceId, table.agentId, table.clientUploadKey)
      .where(sql`${table.clientUploadKey} IS NOT NULL`),
    ingestSourceUniqueIdx: uniqueIndex("agent_files_ingest_source_id_unique_idx")
      .on(table.ingestSourceId)
      .where(sql`${table.ingestSourceId} IS NOT NULL`),
    // 0351: FK-индекс под SET NULL при уборке вложений чата (в unique выше колонка не ведущая).
    sourceChatAttachmentIdx: index("agent_files_source_chat_attachment_idx")
      .on(table.sourceChatAttachmentId)
      .where(sql`${table.sourceChatAttachmentId} IS NOT NULL`),
  }),
);

export type AgentFile = typeof agentFiles.$inferSelect;
export type AgentFileInsert = typeof agentFiles.$inferInsert;

export const agentFileIngestionJobStatuses = ["pending", "running", "done", "error"] as const;
export type AgentFileIngestionJobStatus = (typeof agentFileIngestionJobStatuses)[number];

export const agentFileIngestionJobs = pgTable(
  "agent_file_ingestion_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    jobType: text("job_type").notNull().default("agent_file_ingestion"),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => agentFiles.id, { onDelete: "cascade" }),
    fileVersion: integer("file_version").notNull(),
    status: text("status").$type<AgentFileIngestionJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextRetryAt: timestamp("next_retry_at"),
    lastError: text("last_error"),
    workerId: text("worker_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    chunkCount: integer("chunk_count"),
    totalChars: integer("total_chars"),
    totalTokens: integer("total_tokens"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    uniqueJob: uniqueIndex("agent_file_ingestion_jobs_unique_job_idx").on(
      table.jobType,
      table.fileId,
      table.fileVersion,
    ),
    workspaceIdx: index("agent_file_ingestion_jobs_workspace_idx").on(
      table.workspaceId,
      table.status,
      table.nextRetryAt,
    ),
    agentIdx: index("agent_file_ingestion_jobs_agent_idx").on(table.agentId, table.status, table.nextRetryAt),
    leaseIdx: index("agent_file_ingestion_jobs_lease_idx").on(table.status, table.leaseExpiresAt),
    // 0351: FK-индекс под каскад удаления assistant_files (в unique выше file_id не ведущая).
    fileIdx: index("agent_file_ingestion_jobs_file_idx").on(table.fileId),
  }),
);

export type AgentFileIngestionJob = typeof agentFileIngestionJobs.$inferSelect;
export type AgentFileIngestionJobInsert = typeof agentFileIngestionJobs.$inferInsert;

export const canvasDocumentTypes = ["source", "derived", "summary", "cleaned", "custom"] as const;
export type CanvasDocumentType = (typeof canvasDocumentTypes)[number];

export const canvasDocuments = pgTable(
  "canvas_documents",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    transcriptId: varchar("transcript_id").references(() => transcripts.id, { onDelete: "cascade" }),
    sourceMessageId: varchar("source_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "set null" }),
    actionId: varchar("action_id").references(() => actions.id, { onDelete: "set null" }),
    agentActionRunId: uuid("agent_action_run_id").references(() => agentActionRuns.id, {
      onDelete: "set null",
    }),
    type: text("type").$type<CanvasDocumentType>().notNull().default("derived"),
    title: text("title").notNull(),
    content: text("content").notNull(),
    contentJson: jsonb("content_json"),
    revision: integer("revision").notNull().default(1),
    isDefault: boolean("is_default").notNull().default(false),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    deletedAt: timestamp("deleted_at"),
  },
  (table) => ({
    createdAtIdx: index("canvas_documents_created_at_idx").on(table.createdAt).where(sql`"deleted_at" IS NULL`),
    workspaceIdx: index("canvas_documents_workspace_idx").on(table.workspaceId),
    chatIdx: index("canvas_documents_chat_idx").on(table.chatId),
    chatSourceMessageIdx: index("canvas_documents_chat_source_message_idx").on(table.chatId, table.sourceMessageId),
    transcriptIdx: index("canvas_documents_transcript_idx").on(table.transcriptId),
    agentIdx: index("canvas_documents_agent_idx").on(table.agentId),
    actionIdx: index("canvas_documents_action_idx").on(table.actionId),
    agentActionRunIdx: index("canvas_documents_agent_action_run_idx").on(table.agentActionRunId),
    // 0351: SET NULL от chat_messages стреляет на каждое сообщение каскада чата; в композите выше колонка не ведущая.
    sourceMessageIdx: index("canvas_documents_source_message_idx")
      .on(table.sourceMessageId)
      .where(sql`${table.sourceMessageId} IS NOT NULL`),
  }),
);

export const documentTargetTypes = ["transcript", "canvas_document"] as const;
export type DocumentTargetType = (typeof documentTargetTypes)[number];

export const documentTabTypes = ["original", "canvas_document"] as const;
export type DocumentTabType = (typeof documentTabTypes)[number];

export const documentBindingModes = ["bound", "unbound"] as const;
export type DocumentBindingMode = (typeof documentBindingModes)[number];

export const documentRevisionSources = [
  "manual_save",
  "autosave",
  "ai_apply",
  "revert",
  "migration",
] as const;
export type DocumentRevisionSource = (typeof documentRevisionSources)[number];

export const documentProposalStatuses = [
  "pending",
  "applied",
  "rejected",
  "stale",
  "failed",
] as const;
export type DocumentProposalStatus = (typeof documentProposalStatuses)[number];

export const documentRevisions = pgTable(
  "document_revisions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    transcriptId: varchar("transcript_id").references(() => transcripts.id, {
      onDelete: "cascade",
    }),
    targetType: text("target_type").$type<DocumentTargetType>().notNull(),
    targetId: text("target_id").notNull(),
    revision: integer("revision").notNull(),
    contentJson: jsonb("content_json"),
    contentText: text("content_text").notNull().default(""),
    source: text("source").$type<DocumentRevisionSource>().notNull(),
    proposalId: uuid("proposal_id"),
    authorUserId: varchar("author_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    canvasCreatedAtIdx: index("document_revisions_canvas_created_at_idx").on(table.createdAt).where(sql`"target_type" = 'canvas_document'`),
    workspaceIdx: index("document_revisions_workspace_idx").on(table.workspaceId),
    chatIdx: index("document_revisions_chat_idx").on(table.chatId),
    transcriptIdx: index("document_revisions_transcript_idx").on(table.transcriptId),
    targetIdx: index("document_revisions_target_idx").on(table.targetType, table.targetId),
    sourceIdx: index("document_revisions_source_idx").on(table.source, table.createdAt),
    targetRevisionUniqueIdx: uniqueIndex("document_revisions_target_revision_uq").on(
      table.targetType,
      table.targetId,
      table.revision,
    ),
  }),
);

export const documentEditProposals = pgTable(
  "document_edit_proposals",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    transcriptId: varchar("transcript_id").references(() => transcripts.id, {
      onDelete: "cascade",
    }),
    tabType: text("tab_type").$type<DocumentTabType>().notNull(),
    tabId: text("tab_id").notNull(),
    targetType: text("target_type").$type<DocumentTargetType>().notNull(),
    targetId: text("target_id").notNull(),
    bindingMode: text("binding_mode").$type<DocumentBindingMode>().notNull(),
    baseRevision: integer("base_revision").notNull(),
    baseHash: text("base_hash").notNull(),
    proposedContentJson: jsonb("proposed_content_json"),
    proposedContentText: text("proposed_content_text").notNull().default(""),
    diffPayload: jsonb("diff_payload"),
    status: text("status")
      .$type<DocumentProposalStatus>()
      .notNull()
      .default("pending"),
    agentMessageId: varchar("agent_message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    userMessageId: varchar("user_message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedByUserId: varchar("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    rejectReason: text("reject_reason"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => ({
    workspaceIdx: index("document_edit_proposals_workspace_idx").on(table.workspaceId),
    chatIdx: index("document_edit_proposals_chat_idx").on(table.chatId),
    transcriptIdx: index("document_edit_proposals_transcript_idx").on(table.transcriptId),
    statusIdx: index("document_edit_proposals_status_idx").on(table.status, table.createdAt),
    targetIdx: index("document_edit_proposals_target_idx").on(table.targetType, table.targetId),
    tabIdx: index("document_edit_proposals_tab_idx").on(table.tabType, table.tabId),
    // 0351: SET NULL от chat_messages стреляет на каждое сообщение каскада чата.
    userMessageIdx: index("document_edit_proposals_user_message_idx")
      .on(table.userMessageId)
      .where(sql`${table.userMessageId} IS NOT NULL`),
    agentMessageIdx: index("document_edit_proposals_agent_message_idx")
      .on(table.agentMessageId)
      .where(sql`${table.agentMessageId} IS NOT NULL`),
  }),
);

export const documentWorkingSets = pgTable(
  "document_working_sets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    goal: text("goal"),
    status: text("status").$type<DocumentWorkingSetStatus>().notNull().default("draft"),
    sourceCount: integer("source_count").notNull().default(0),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    frozenAt: timestamp("frozen_at"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("document_working_sets_workspace_idx").on(table.workspaceId, table.createdAt),
    chatIdx: index("document_working_sets_chat_idx").on(table.chatId, table.createdAt),
    statusIdx: index("document_working_sets_status_idx").on(table.chatId, table.status, table.createdAt),
  }),
);

export const documentWorkingSetItems = pgTable(
  "document_working_set_items",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workingSetId: uuid("working_set_id")
      .notNull()
      .references(() => documentWorkingSets.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    role: text("role").$type<DocumentSourceRole>().notNull().default("primary"),
    sourceType: text("source_type").$type<DocumentSourceType>().notNull(),
    sourceId: text("source_id").notNull(),
    sourceVersion: text("source_version"),
    title: text("title").notNull(),
    contentText: text("content_text").notNull().default(""),
    sourceRef: jsonb("source_ref").$type<DocumentSourceRef>().notNull(),
    sourceMap: jsonb("source_map").$type<DocumentSourceMap>().notNull().default({
      pageBoundaries: [],
      blocks: [],
    } satisfies DocumentSourceMap),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workingSetOrderIdx: index("document_working_set_items_working_set_order_idx").on(
      table.workingSetId,
      table.sortOrder,
      table.createdAt,
    ),
    sourceLookupIdx: index("document_working_set_items_source_lookup_idx").on(table.sourceType, table.sourceId),
    uniqueSourceIdx: uniqueIndex("document_working_set_items_working_set_source_uq").on(
      table.workingSetId,
      table.sourceType,
      table.sourceId,
    ),
  }),
);

export const documentResultPackages = pgTable(
  "document_result_packages",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    workingSetId: uuid("working_set_id")
      .notNull()
      .references(() => documentWorkingSets.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").$type<DocumentResultPackageStatus>().notNull().default("draft"),
    finalDocumentId: uuid("final_document_id").references(() => canvasDocuments.id, { onDelete: "set null" }),
    finalContent: text("final_content").notNull().default(""),
    sections: jsonb("sections").$type<DocumentDraftSection[]>().notNull().default([]),
    claimLedger: jsonb("claim_ledger").$type<DocumentClaimLedgerEntry[]>().notNull().default([]),
    validations: jsonb("validations").$type<DocumentValidationResult[]>().notNull().default([]),
    reviewCheckpoint: jsonb("review_checkpoint").$type<DocumentReviewCheckpoint | null>(),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workingSetIdx: index("document_result_packages_working_set_idx").on(table.workingSetId, table.createdAt),
    chatIdx: index("document_result_packages_chat_idx").on(table.chatId, table.createdAt),
    statusIdx: index("document_result_packages_status_idx").on(table.chatId, table.status, table.createdAt),
    finalDocumentIdx: index("document_result_packages_final_document_idx").on(table.finalDocumentId),
  }),
);

export type UnicaAsrAdvancedOptionValue = string | number | boolean;
export type UnicaAsrAdvancedOptionRecord = Record<string, UnicaAsrAdvancedOptionValue>;
export const unicaAsrDiarizationPolicies = ["enabled", "disabled"] as const;
export type UnicaAsrDiarizationPolicy = (typeof unicaAsrDiarizationPolicies)[number];

export interface UnicaAsrAdvancedOptions {
  diarize?: boolean;
  diarizationPolicy?: UnicaAsrDiarizationPolicy;
  /** @deprecated Release-A passthrough only; SpeechRecognition v2 ignores this section. */
  processingOptions?: UnicaAsrAdvancedOptionRecord;
  /** @deprecated Release-A passthrough only; SpeechRecognition v2 ignores this section. */
  vadOptions?: UnicaAsrAdvancedOptionRecord;
  generalOptions?: UnicaAsrAdvancedOptionRecord;
}

export const agentRagModes = ["all_collections", "selected_collections"] as const;
export type AgentRagMode = (typeof agentRagModes)[number];
export const agentSearchModes = ["profile", "custom"] as const;
export type AgentSearchMode = (typeof agentSearchModes)[number];
export const agentEmbeddingModes = ["global", "custom"] as const;
export type AgentEmbeddingMode = (typeof agentEmbeddingModes)[number];
export const agentTranscriptionModes = ["raw_only", "auto_action"] as const;
export type AgentTranscriptionMode = (typeof agentTranscriptionModes)[number];
export const agentTranscriptionFlowModes = ["standard", "workflow", "assistant_workflow"] as const;
export type AgentTranscriptionFlowMode = (typeof agentTranscriptionFlowModes)[number];
export const agentMediaInputModes = ["default", "agent_intent_driven"] as const;
export type AgentMediaInputMode = (typeof agentMediaInputModes)[number];
export const agentExecutionModes = ["standard", "workflow"] as const;
export type AgentExecutionMode = (typeof agentExecutionModes)[number];
export const agentModes = ["rag", "llm"] as const;
export type AgentMode = (typeof agentModes)[number];

/** training_draft — черновик обучения: в списках и каталоге не виден, чаты проверки с ним работают. */
export const agentStatuses = ["active", "archived", "training_draft"] as const;
export type AgentStatus = (typeof agentStatuses)[number];

export const agentWorkflowRunStatuses = [
  "queued",
  "pending",
  "running",
  "waiting_approval",
  "waiting_delay",
  "waiting_external",
  // Пауза пошаговой отладки после узла (step-debug D2); отлична от waiting_approval.
  "waiting_debug_step",
  "success",
  "error",
  "cancelled",
] as const;
export type AgentWorkflowRunStatus = (typeof agentWorkflowRunStatuses)[number];
export const agentWorkflowRunDispatchSources = [
  "scheduled_task",
  "agent_execution",
  "agent_transcription",
  "external_message",
  "webhook_trigger",
  // Дебаг-прогон step-debug: захваченный author-driven вызов, исполняется по draft-бандлу сессии.
  "debug",
] as const;
export type AgentWorkflowRunDispatchSource = (typeof agentWorkflowRunDispatchSources)[number];

export const agentWorkflowRunStepStatuses = [
  "running",
  "success",
  "error",
  "waiting",
  "skipped",
  // Выход узла подставлен из пина дебаг-сессии (step-debug D3), узел не исполнялся.
  "pinned",
] as const;
export type AgentWorkflowRunStepStatus = (typeof agentWorkflowRunStepStatuses)[number];

export const agentWorkflowRunEventPhases = ["started", "completed", "failed", "info"] as const;
export type AgentWorkflowRunEventPhase = (typeof agentWorkflowRunEventPhases)[number];

export const agentWorkflowRunEventActorKinds = ["workflow", "model", "tool", "approval", "system"] as const;
export type AgentWorkflowRunEventActorKind = (typeof agentWorkflowRunEventActorKinds)[number];

export const agentWorkflowRunEventVisibilities = ["user", "debug"] as const;
export type AgentWorkflowRunEventVisibility = (typeof agentWorkflowRunEventVisibilities)[number];

export const agentProfileArtifactMutationKinds = ["created", "updated", "renamed", "moved", "sent", "deleted"] as const;
export type AgentProfileArtifactMutationKind = (typeof agentProfileArtifactMutationKinds)[number];

export const agentProfileArtifactCleanupStrategies = ["delete", "restore", "none"] as const;
export type AgentProfileArtifactCleanupStrategy = (typeof agentProfileArtifactCleanupStrategies)[number];

export const agentProfileArtifactStatuses = ["active", "cleaned", "cleanup_failed", "not_found", "unsupported"] as const;
export type AgentProfileArtifactStatus = (typeof agentProfileArtifactStatuses)[number];

export const agentWorkflowApprovalRequestStatuses = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "cancelled",
] as const;
export type AgentWorkflowApprovalRequestStatus = (typeof agentWorkflowApprovalRequestStatuses)[number];

export const agentKnowledgeBases = pgTable(
  "agent_knowledge_bases",
  {
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    knowledgeBaseId: varchar("knowledge_base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.agentId, table.knowledgeBaseId] }),
    workspaceIdx: index("agent_knowledge_bases_workspace_idx").on(table.workspaceId),
    knowledgeBaseIdx: index("agent_knowledge_bases_knowledge_base_idx").on(table.knowledgeBaseId),
  }),
);

export const knowledgeBaseAskAiRuns = pgTable("knowledge_base_ask_ai_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
  workspaceId: varchar("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  knowledgeBaseId: varchar("knowledge_base_id")
    .notNull()
    .references(() => knowledgeBases.id, { onDelete: "cascade" }),
  /** «RAG перед RAG» (0366): базы, по которым фактически шёл поиск после стадии kb_routing. */
  knowledgeBaseIds: text("knowledge_base_ids").array(),
  prompt: text("prompt").notNull(),
  normalizedQuery: text("normalized_query"),
  status: text("status").notNull().default("success"),
  errorMessage: text("error_message"),
  errorDetails: jsonb("error_details").$type<RagPipelineErrorDetails | null>(),
  source: text("source").$type<RagPipelineExecutionSource>().notNull().default("agent_chat"),
  agentResponseExecutionId: uuid("agent_response_execution_id").references(() => agentResponseExecutions.id, {
    onDelete: "set null",
  }),
  searchProfileId: varchar("search_profile_id").references(() => searchProfiles.id, { onDelete: "set null" }),
  searchProfileVersion: integer("search_profile_version"),
  searchStrategy: text("search_strategy").$type<SearchProfileStrategy>(),
  queryRewriteEnabled: boolean("query_rewrite_enabled"),
  rewrittenQuery: text("rewritten_query"),
  rerankEnabled: boolean("rerank_enabled"),
  rerankModel: text("rerank_model"),
  indexingProfileId: varchar("indexing_profile_id").references(() => indexingProfiles.id, { onDelete: "set null" }),
  indexingProfileVersion: integer("indexing_profile_version"),
  topK: integer("top_k"),
  bm25Weight: doublePrecision("bm25_weight"),
  bm25Limit: integer("bm25_limit"),
  vectorWeight: doublePrecision("vector_weight"),
  vectorLimit: integer("vector_limit"),
  vectorCollection: text("vector_collection"),
  embeddingProviderId: varchar("embedding_provider_id").references(() => embeddingProviders.id, {
    onDelete: "set null",
  }),
  // Снимок провайдера на момент запуска. Удаление подключения не меняет историю RAG.
  llmProviderId: varchar("llm_provider_id"),
  llmModel: text("llm_model"),
  bm25ResultCount: integer("bm25_result_count"),
  vectorResultCount: integer("vector_result_count"),
  vectorDocumentCount: integer("vector_document_count"),
  combinedResultCount: integer("combined_result_count"),
  embeddingTokens: integer("embedding_tokens"),
  llmTokens: integer("llm_tokens"),
  totalTokens: integer("total_tokens"),
  retrievalDurationMs: doublePrecision("retrieval_duration_ms"),
  bm25DurationMs: doublePrecision("bm25_duration_ms"),
  vectorDurationMs: doublePrecision("vector_duration_ms"),
  llmDurationMs: doublePrecision("llm_duration_ms"),
  totalDurationMs: doublePrecision("total_duration_ms"),
  isMultiQuery: boolean("is_multi_query"),
  chunksCount: integer("chunks_count"),
  successfulChunksCount: integer("successful_chunks_count"),
  failedChunksCount: integer("failed_chunks_count"),
  rrfApplied: boolean("rrf_applied"),
  rrfInputDocuments: integer("rrf_input_documents"),
  rrfOutputDocuments: integer("rrf_output_documents"),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  responseText: text("response_text"),
  responseFormat: text("response_format"),
  citations: jsonb("citations"),
  combinedResults: jsonb("combined_results"),
  combinedResultsBeforeRerank: jsonb("combined_results_before_rerank"),
  combinedResultsAfterRerank: jsonb("combined_results_after_rerank"),
  searchConfigSnapshot: jsonb("search_config_snapshot"),
  pipelineLog: jsonb("pipeline_log").$type<KnowledgeBaseAskAiPipelineStepLog[] | null>(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => ({
  createdAtIdx: index("knowledge_base_ask_ai_runs_created_at_idx").on(table.createdAt),
}));

export const ragArenaExperimentResults = pgTable(
  "rag_arena_experiment_results",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    experimentId: varchar("experiment_id")
      .notNull()
      .references(() => ragArenaExperiments.id, { onDelete: "cascade" }),
    caseId: varchar("case_id")
      .notNull()
      .references(() => ragArenaCases.id, { onDelete: "cascade" }),
    askAiRunId: varchar("ask_ai_run_id").references(() => knowledgeBaseAskAiRuns.id, { onDelete: "set null" }),
    status: text("status").$type<RagArenaResultStatus>().notNull().default("pending"),
    metrics: jsonb("metrics").$type<RagArenaResultMetrics>().notNull().default(sql`'{}'::jsonb`),
    review: jsonb("review").$type<RagArenaReview>().notNull().default(sql`'{}'::jsonb`),
    /**
     * Судья арены (0372): утверждения ответа с доказательствами, модель, версия промпта, токены и
     * длительность. Числовые оценки (faithfulness, answerRelevance, completeness, косинусы) лежат
     * в `metrics` рядом с Hit/Recall, чтобы сводка считалась одним проходом.
     */
    judgeDetails: jsonb("judge_details").$type<RagArenaJudgeDetails>(),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    experimentCaseUnique: uniqueIndex("rag_arena_results_experiment_case_uidx").on(table.experimentId, table.caseId),
    experimentIdx: index("rag_arena_results_experiment_idx").on(table.experimentId, table.createdAt),
    statusIdx: index("rag_arena_results_status_idx").on(table.experimentId, table.status, table.createdAt),
    askAiIdx: index("rag_arena_results_ask_ai_idx").on(table.askAiRunId),
  }),
);
export type RagArenaExperimentResult = typeof ragArenaExperimentResults.$inferSelect;
export type RagArenaExperimentResultInsert = typeof ragArenaExperimentResults.$inferInsert;

// --- Проверка достоверности ответов RAG (docs/rag-answer-quality-metrics-strategy-2026-09.md, 0372) ---

/**
 * Одна строка на проверенный ответ: ярусы 0 (сигналы) → 1 (близость по эмбеддингам) → 2 (судья).
 * `chat_message_id`, `assistant_id`, `chat_id` без внешних ключей намеренно: проверка — след операции
 * и переживает удаление сообщения и ассистента, статистика по дням от этого не портится. Вопрос и
 * связь с журналом прогона дублируются, чтобы «Пробелы в знаниях» и список проверок не зависели от
 * ретенции `knowledge_base_ask_ai_runs`.
 */
export const chatAnswerQualityChecks = pgTable(
  "chat_answer_quality",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id"),
    chatId: varchar("chat_id"),
    chatMessageId: varchar("chat_message_id"),
    askAiRunId: varchar("ask_ai_run_id").references(() => knowledgeBaseAskAiRuns.id, { onDelete: "set null" }),
    agentResponseExecutionId: uuid("agent_response_execution_id"),
    source: text("source").$type<AnswerQualitySource>().notNull(),
    llmModel: text("llm_model"),
    embeddingProviderId: varchar("embedding_provider_id"),
    status: text("status").$type<AnswerQualityCheckStatus>().notNull().default("done"),
    tierReached: integer("tier_reached").notNull().default(0),
    skipReason: text("skip_reason").$type<AnswerQualitySkipReason>(),
    verdict: text("verdict").$type<AnswerQualityVerdict>(),
    question: text("question"),
    citationsCount: integer("citations_count"),
    sourcesAttached: boolean("sources_attached"),
    requestedIdentifiersFound: boolean("requested_identifiers_found"),
    bestScore: doublePrecision("best_score"),
    lexicalCoverage: doublePrecision("lexical_coverage"),
    cosineAnswerContextMax: doublePrecision("cosine_answer_context_max"),
    cosineAnswerContextMean: doublePrecision("cosine_answer_context_mean"),
    cosineQuestionAnswer: doublePrecision("cosine_question_answer"),
    faithfulness: doublePrecision("faithfulness"),
    answerRelevance: doublePrecision("answer_relevance"),
    claimsTotal: integer("claims_total"),
    claimsSupported: integer("claims_supported"),
    claimsContradicted: integer("claims_contradicted"),
    /** Детализация утверждений; обнуляется политикой ретенции, строка и оценки остаются. */
    claims: jsonb("claims").$type<AnswerQualityClaim[]>(),
    judgeModel: text("judge_model"),
    judgePromptVersion: text("judge_prompt_version"),
    judgeTokensIn: integer("judge_tokens_in"),
    judgeTokensOut: integer("judge_tokens_out"),
    judgeDurationMs: integer("judge_duration_ms"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    judgedAt: timestamp("judged_at", { withTimezone: true }),
  },
  (table) => ({
    createdIdx: index("chat_answer_quality_created_idx").on(table.createdAt),
    workspaceIdx: index("chat_answer_quality_workspace_idx").on(table.workspaceId, table.createdAt),
    agentIdx: index("chat_answer_quality_agent_idx").on(table.agentId, table.createdAt),
    verdictIdx: index("chat_answer_quality_verdict_idx").on(table.verdict, table.createdAt),
    chatMessageUnique: uniqueIndex("chat_answer_quality_chat_message_uidx")
      .on(table.chatMessageId)
      .where(sql`chat_message_id IS NOT NULL`),
    askAiRunUnique: uniqueIndex("chat_answer_quality_ask_ai_run_uidx")
      .on(table.askAiRunId)
      .where(sql`ask_ai_run_id IS NOT NULL`),
    executionIdx: index("chat_answer_quality_execution_idx").on(table.agentResponseExecutionId),
  }),
);
export type ChatAnswerQualityCheck = typeof chatAnswerQualityChecks.$inferSelect;
export type ChatAnswerQualityCheckInsert = typeof chatAnswerQualityChecks.$inferInsert;

/**
 * Очередь воркера `chat-answer-quality`: одна вставка после `finalizeRunLog` конвейера RAG
 * (по `ask_ai_run_id`), идентификатор сообщения чата дописывается маршрутом чата, когда ответ
 * сохранён. Claim по `status='pending' AND next_run_at <= now()` с `FOR UPDATE SKIP LOCKED`;
 * зависшие `running` возвращаются в очередь по истечении `lease_until`.
 */
export const chatAnswerQualityJobs = pgTable(
  "chat_answer_quality_jobs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
    askAiRunId: varchar("ask_ai_run_id").notNull(),
    workspaceId: varchar("workspace_id").notNull(),
    agentId: varchar("agent_id"),
    chatId: varchar("chat_id"),
    chatMessageId: varchar("chat_message_id"),
    agentResponseExecutionId: uuid("agent_response_execution_id"),
    source: text("source").$type<AnswerQualitySource>().notNull(),
    sourcesAttached: boolean("sources_attached"),
    requestedIdentifiersFound: boolean("requested_identifiers_found"),
    status: text("status").$type<AnswerQualityJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    leaseOwner: text("lease_owner"),
    checkId: varchar("check_id"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    askAiRunUnique: uniqueIndex("chat_answer_quality_jobs_ask_ai_run_uidx").on(table.askAiRunId),
    claimIdx: index("chat_answer_quality_jobs_claim_idx").on(table.status, table.nextRunAt, table.createdAt),
    chatMessageIdx: index("chat_answer_quality_jobs_chat_message_idx").on(table.chatMessageId),
    // Уборка выполненных заданий (janitor: status = 'done' старше срока) и свип воркера по updated_at.
    retentionIdx: index("chat_answer_quality_jobs_retention_idx").on(table.status, table.updatedAt),
  }),
);
export type ChatAnswerQualityJob = typeof chatAnswerQualityJobs.$inferSelect;
export type ChatAnswerQualityJobInsert = typeof chatAnswerQualityJobs.$inferInsert;

/**
 * Суточный срез проверок по пространству, ассистенту и модели: воркер делает один upsert на
 * проверку, страница «Знания и поиск → Качество» и вкладка «Качество» ассистента читают только его.
 * Пустая строка в `assistant_id` / `llm_model` — «не задано» (первичный ключ не терпит NULL).
 */
export const chatAnswerQualityStatsDay = pgTable(
  "chat_answer_quality_stats_day",
  {
    day: date("day").notNull(),
    workspaceId: varchar("workspace_id").notNull(),
    agentId: varchar("agent_id").notNull().default(""),
    llmModel: text("llm_model").notNull().default(""),
    checksTotal: integer("checks_total").notNull().default(0),
    withSourcesTotal: integer("with_sources_total").notNull().default(0),
    supportedCount: integer("supported_count").notNull().default(0),
    partialCount: integer("partial_count").notNull().default(0),
    unsupportedCount: integer("unsupported_count").notNull().default(0),
    abstainedCount: integer("abstained_count").notNull().default(0),
    noSourcesCount: integer("no_sources_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    faithfulnessSum: doublePrecision("faithfulness_sum").notNull().default(0),
    faithfulnessCount: integer("faithfulness_count").notNull().default(0),
    answerRelevanceSum: doublePrecision("answer_relevance_sum").notNull().default(0),
    answerRelevanceCount: integer("answer_relevance_count").notNull().default(0),
    cosineAnswerContextSum: doublePrecision("cosine_answer_context_sum").notNull().default(0),
    cosineAnswerContextCount: integer("cosine_answer_context_count").notNull().default(0),
    judgeCalls: integer("judge_calls").notNull().default(0),
    judgeTokensIn: bigint("judge_tokens_in", { mode: "number" }).notNull().default(0),
    judgeTokensOut: bigint("judge_tokens_out", { mode: "number" }).notNull().default(0),
    judgeDurationMsSum: bigint("judge_duration_ms_sum", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.day, table.workspaceId, table.agentId, table.llmModel] }),
    workspaceDayIdx: index("chat_answer_quality_stats_day_workspace_idx").on(table.workspaceId, table.day),
    dayIdx: index("chat_answer_quality_stats_day_day_idx").on(table.day),
  }),
);
export type ChatAnswerQualityStatsDay = typeof chatAnswerQualityStatsDay.$inferSelect;
export type ChatAnswerQualityStatsDayInsert = typeof chatAnswerQualityStatsDay.$inferInsert;

// Relations
// Zod schemas for validation
export const insertSiteSchema = createInsertSchema(sites)
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
    workspaceId: true,
    ownerId: true,
    status: true,
    lastCrawled: true,
    nextCrawl: true,
    error: true,
  })
  .extend({
    name: z.string().trim().min(1, "Название проекта обязательно").max(200, "Слишком длинное название"),
    url: z.string().trim().url("Некорректный URL"),
    startUrls: z
      .array(z.string().trim().url("Некорректный URL"))
      .min(1, "Укажите хотя бы один URL"),
    crawlDepth: z.number().int().min(1, "Минимальная глубина 1").max(10, "Слишком большая глубина"),
    maxChunkSize: z
      .number()
      .int("Размер чанка должен быть целым числом")
      .min(200, "Минимальный размер чанка 200 символов")
      .max(8000, "Максимальный размер чанка 8000 символов"),
    chunkOverlap: z.boolean().default(false),
    chunkOverlapSize: z
      .number()
      .int("Перехлест должен быть целым числом")
      .min(0, "Перехлест не может быть отрицательным")
      .max(4000, "Максимальный перехлест 4000 символов")
      .default(0),
    crawlFrequency: z
      .string()
      .trim()
      .optional()
      .transform((value) => value ?? "manual"),
    followExternalLinks: z.boolean().optional(),
    excludePatterns: z.array(z.string()).optional(),
  });

export const insertEmbeddingProviderSchema = createInsertSchema(embeddingProviders)
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
    workspaceId: true,
  })
  .extend({
    name: z.string().trim().min(1, "Укажите название сервиса").max(200, "Слишком длинное название"),
    providerType: z.enum(embeddingProviderTypes).default("gigachat"),
    adapterKind: z.enum(providerAdapterKinds).optional(),
    authMode: z.enum(providerAuthModes).optional(),
    isActive: z.boolean().default(true),
    description: z
      .string()
      .trim()
      .max(1000, "Описание слишком длинное")
      .optional()
      .transform((value) => (value && value.length > 0 ? value : undefined)),
    tokenUrl: z
      .string()
      .trim()
      .url("Некорректный URL для получения Access Token")
      .or(z.literal("")),
    embeddingsUrl: z
      .string()
      .trim()
      .url("Некорректный URL сервиса эмбеддингов"),
    authorizationKey: z.string().trim().optional().or(z.literal("")),
    scope: z.string().trim().optional().or(z.literal("")),
    model: z.string().trim().optional().or(z.literal("")),
    availableModels: z.array(z.object({
      label: z.string().trim(),
      value: z.string().trim(),
    })).optional().default([]),
    allowSelfSignedCertificate: z.boolean().default(false),
    inspectRequests: z.boolean().default(true),
    maxTokensPerVectorization: z
      .number({ error: "Введите максимальное количество токенов" })
      .int("Значение должно быть целым")
      .positive("Значение должно быть больше нуля")
      .max(100000, "Значение слишком большое")
      .optional(),
    requestHeaders: z.record(z.string(), z.string()).default({}),
    requestConfig: z
      .any()
      .optional()
      .superRefine((value, ctx) => {
        addDeprecatedNumCtxIssues(value, ctx);
      })
      .transform((value) => {
        const config =
          value && typeof value === "object" && !Array.isArray(value)
            ? (value as Partial<EmbeddingRequestConfig>)
            : {};

        return embeddingRequestConfigSchema.parse({
          ...DEFAULT_EMBEDDING_REQUEST_CONFIG,
          ...config,
        });
      }),
    responseConfig: z
      .any()
      .optional()
      .transform((value) => {
        const config =
          value && typeof value === "object" && !Array.isArray(value)
            ? (value as Partial<EmbeddingResponseConfig>)
            : {};

        return embeddingResponseConfigSchema.parse({
          ...DEFAULT_EMBEDDING_RESPONSE_CONFIG,
          ...config,
        });
      }),
    qdrantConfig: z
      .any()
      .optional()
      .transform(() => ({ ...DEFAULT_QDRANT_CONFIG } as QdrantIntegrationConfig)),
    unicaWorkspaceId: z
      .string()
      .trim()
      .min(1, "Укажите workSpaceId для Unica AI")
      .max(200, "Слишком длинное значение workSpaceId")
      .optional(),
  })
  .superRefine((data, ctx) => {
    const adapterKind = resolveEmbeddingProviderAdapterKind(data);
    const authMode = resolveProviderAuthMode(data);

    if (authMode === "oauth_client_credentials" && (!data.tokenUrl || data.tokenUrl.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Укажите URL для получения токена",
        path: ["tokenUrl"],
      });
    }

    if (authMode === "oauth_client_credentials" && (!data.scope || data.scope.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Укажите OAuth scope",
        path: ["scope"],
      });
    }

    if (
      (authMode === "oauth_client_credentials" || authMode === "bearer") &&
      (!data.authorizationKey || data.authorizationKey.trim().length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Укажите Authorization key",
        path: ["authorizationKey"],
      });
    }

    if (adapterKind === "legacy_unica" && (!data.unicaWorkspaceId || data.unicaWorkspaceId.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Для провайдера Unica AI обязательно укажите workSpaceId",
        path: ["unicaWorkspaceId"],
      });
    }
  });

export const updateEmbeddingProviderSchema = z
  .object({
    name: z.string().trim().min(1, "Укажите название сервиса").max(200, "Слишком длинное название").optional(),
    providerType: z.enum(embeddingProviderTypes).optional(),
    adapterKind: z.enum(providerAdapterKinds).optional(),
    authMode: z.enum(providerAuthModes).optional(),
    description: z
      .union([
        z.string().trim().max(1000, "Описание слишком длинное"),
        z.null(),
      ])
      .optional()
      .transform((value) => (typeof value === "string" && value.length === 0 ? null : value)),
    isActive: z.boolean().optional(),
    isGlobal: z.boolean().optional(),
    tokenUrl: z
      .string()
      .trim()
      .url("Некорректный URL для получения Access Token")
      .optional()
      .or(z.literal("")),
    embeddingsUrl: z
      .string()
      .trim()
      .url("Некорректный URL сервиса эмбеддингов")
      .optional(),
    authorizationKey: z.string().trim().optional().or(z.literal("")),
    scope: z.string().trim().optional().or(z.literal("")),
    model: z.string().trim().optional().or(z.literal("")),
    availableModels: z.array(z.object({
      label: z.string().trim(),
      value: z.string().trim(),
    })).optional(),
    allowSelfSignedCertificate: z.boolean().optional(),
    inspectRequests: z.boolean().optional(),
    maxTokensPerVectorization: z
      .number({ error: "Введите максимальное количество токенов" })
      .int("Значение должно быть целым")
      .positive("Значение должно быть больше нуля")
      .max(100000, "Значение слишком большое")
      .nullable()
      .optional(),
    requestHeaders: z.record(z.string(), z.string()).optional(),
    requestConfig: embeddingRequestConfigSchema
      .removeDefault()
      .partial()
      .optional()
      .superRefine((value, ctx) => {
        addDeprecatedNumCtxIssues(value, ctx);
      }),
    responseConfig: embeddingResponseConfigSchema.removeDefault().partial().optional(),
    qdrantConfig: qdrantIntegrationConfigSchema.partial().optional(),
    unicaWorkspaceId: z
      .union([
        z.string().trim().min(1, "Укажите workSpaceId для Unica AI").max(200, "Слишком длинное значение workSpaceId"),
        z.null(),
      ])
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Нет данных для обновления",
  });

export const insertLlmProviderSchema = createInsertSchema(llmProviders)
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
    workspaceId: true,
  })
  .extend({
    name: z.string().trim().min(1, "Укажите название сервиса").max(200, "Слишком длинное название"),
    providerType: z.enum(llmProviderTypes).default(DEFAULT_LLM_PROVIDER_TYPE),
    adapterKind: z.enum(providerAdapterKinds).optional(),
    authMode: z.enum(providerAuthModes).optional(),
    streamMode: z.enum(llmStreamModes).optional(),
    isActive: z.boolean().default(true),
    description: z
      .string()
      .trim()
      .max(1000, "Описание слишком длинное")
      .optional()
      .transform((value) => (value && value.length > 0 ? value : undefined)),
    tokenUrl: z.string().trim().optional().or(z.literal("")),
    completionUrl: z
      .string()
      .trim()
      .url("Некорректный URL сервиса LLM"),
    authorizationKey: z.string().trim().optional().or(z.literal("")),
    scope: z.string().trim().optional().or(z.literal("")),
    model: z.string().trim().optional().or(z.literal("")),
    availableModels: z
      .array(
        z.object({
          label: z.string().trim().min(1, "Введите название модели"),
          value: z.string().trim().min(1, "Введите идентификатор модели"),
        }),
      )
      .max(50, "Слишком много моделей")
      .optional()
      .transform((models) =>
        models
          ? models
              .map((model) => ({
                label: model.label.trim(),
                value: model.value.trim(),
              }))
              .filter((model) => model.label.length > 0 && model.value.length > 0)
          : undefined,
      ),
    allowSelfSignedCertificate: z.boolean().default(false),
    inspectRequests: z.boolean().default(true),
    // Доступность провайдера установки: всем пространствам или выбранным (workspaceIds).
    availability: z.enum(providerWorkspaceAvailabilities).default("all"),
    workspaceIds: z.array(z.string().trim().min(1)).max(5000).optional(),
    requestHeaders: z.record(z.string(), z.string()).default({}),
    requestConfig: z
      .any()
      .optional()
      .transform((value, ctx) => {
        addDeprecatedNumCtxIssues(value, ctx);
        if (ctx.issues.length > 0) {
          return z.NEVER;
        }
        const config =
          value && typeof value === "object" && !Array.isArray(value)
            ? (value as Partial<LlmRequestConfig>)
            : {};

        return llmRequestConfigSchema.parse({
          ...DEFAULT_LLM_REQUEST_CONFIG,
          ...config,
        });
      }),
    responseConfig: z
      .any()
      .optional()
      .transform((value) => {
        const config =
          value && typeof value === "object" && !Array.isArray(value)
            ? (value as Partial<LlmResponseConfig>)
            : {};

        return llmResponseConfigSchema.parse({
          ...DEFAULT_LLM_RESPONSE_CONFIG,
          ...config,
        });
      }),
  })
  .superRefine((data, ctx) => {
    const authMode = resolveProviderAuthMode(data);

    if (authMode === "oauth_client_credentials" && (!data.tokenUrl || data.tokenUrl.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Укажите URL для получения токена",
        path: ["tokenUrl"],
      });
    }

    if (
      (authMode === "oauth_client_credentials" || authMode === "bearer") &&
      (!data.authorizationKey || data.authorizationKey.trim().length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Укажите Authorization key",
        path: ["authorizationKey"],
      });
    }

    if (authMode === "oauth_client_credentials" && (!data.scope || data.scope.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Укажите OAuth scope",
        path: ["scope"],
      });
    }

  });

export const updateLlmProviderSchema = z
  .object({
    name: z.string().trim().min(1, "Укажите название сервиса").max(200, "Слишком длинное название").optional(),
    providerType: z.enum(llmProviderTypes).optional(),
    adapterKind: z.enum(providerAdapterKinds).optional(),
    authMode: z.enum(providerAuthModes).optional(),
    streamMode: z.enum(llmStreamModes).optional(),
    description: z
      .union([
        z.string().trim().max(1000, "Описание слишком длинное"),
        z.null(),
      ])
      .optional()
      .transform((value) => (typeof value === "string" && value.length === 0 ? null : value)),
    isActive: z.boolean().optional(),
    isGlobal: z.boolean().optional(),
    tokenUrl: z.string().trim().optional().or(z.literal("")),
    completionUrl: z
      .string()
      .trim()
      .url("Некорректный URL сервиса LLM")
      .optional(),
    authorizationKey: z.string().trim().optional().or(z.literal("")),
    scope: z.string().trim().optional().or(z.literal("")),
    model: z.string().trim().optional().or(z.literal("")),
    availableModels: z
      .array(
        z.object({
          label: z.string().trim().min(1, "Введите название модели"),
          value: z.string().trim().min(1, "Введите идентификатор модели"),
        }),
      )
      .max(50, "Слишком много моделей")
      .optional()
      .transform((models) =>
        models
          ? models
              .map((model) => ({
                label: model.label.trim(),
                value: model.value.trim(),
              }))
              .filter((model) => model.label.length > 0 && model.value.length > 0)
          : undefined,
      ),
    allowSelfSignedCertificate: z.boolean().optional(),
    inspectRequests: z.boolean().optional(),
    availability: z.enum(providerWorkspaceAvailabilities).optional(),
    workspaceIds: z.array(z.string().trim().min(1)).max(5000).optional(),
    requestHeaders: z.record(z.string(), z.string()).optional(),
    requestConfig: z
      .record(z.string(), z.any())
      .optional()
      .transform((value, ctx) => {
        addDeprecatedNumCtxIssues(value, ctx);
        if (ctx.issues.length > 0) {
          return z.NEVER;
        }
        return value === undefined
          ? undefined
          : llmRequestConfigSchema.parse({
              ...DEFAULT_LLM_REQUEST_CONFIG,
              ...value,
            });
      }),
    responseConfig: z
      .record(z.string(), z.any())
      .optional()
      .transform((value) =>
        value === undefined
          ? undefined
          : llmResponseConfigSchema.parse({
              ...DEFAULT_LLM_RESPONSE_CONFIG,
              ...value,
            }),
      ),
    expectedUpdatedAt: z.string().datetime({ offset: true }),
  })
  .refine((value) => Object.keys(value).some((key) => key !== "expectedUpdatedAt"), {
    message: "Нет данных для обновления",
  })
  .refine(
    (data) => {
      const authMode = resolveLlmProviderAuthMode(data);
      if (authMode !== "oauth_client_credentials") {
        return true;
      }
      if (data.tokenUrl === undefined) {
        return true;
      }
      if (data.tokenUrl.trim().length === 0) {
        return true;
      }
      try {
        new URL(data.tokenUrl);
        return true;
      } catch {
        return false;
      }
    },
    {
      message: "Некорректный URL для получения Access Token",
      path: ["tokenUrl"],
    },
  )
  .refine(
    (data) => {
      if (resolveLlmProviderAdapterKind(data) === "legacy_unica") {
        return true;
      }
      if (data.model === undefined) {
        return true;
      }
      if (data.model.trim().length === 0) {
        return true;
      }
      return true;
    },
    {
      message: "Укажите модель",
      path: ["model"],
    },
  )
  .refine(
    (data) => {
      const authMode = resolveLlmProviderAuthMode(data);
      if (authMode === "none") {
        return true;
      }
      if (data.authorizationKey === undefined) {
        return true;
      }
      if (data.authorizationKey.trim().length === 0) {
        return false;
      }
      return true;
    },
    {
      message: "Укажите Authorization key",
      path: ["authorizationKey"],
    },
  );

// Модель, сообщения и режим потока задаёт OCR. Температуру выбирает сама модель.
// Дополнительные поля провайдера не должны менять эти правила.
const OCR_RESERVED_BODY_FIELD_KEYS = ["model", "messages", "stream", "temperature"] as const;

const ocrProviderAdditionalBodyFieldsSchema = z
  .record(z.string(), z.unknown())
  .default({})
  .transform((value) => value ?? {})
  .refine(
    (value) => !OCR_RESERVED_BODY_FIELD_KEYS.some((key) => Object.prototype.hasOwnProperty.call(value, key)),
    {
      message: `Поля ${OCR_RESERVED_BODY_FIELD_KEYS.join(", ")} задаются системой и недопустимы в additionalBodyFields`,
    },
  );

const ocrProviderBaseSchema = createInsertSchema(ocrProviders)
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    name: z.string().trim().min(1, "Укажите название OCR-провайдера").max(200, "Слишком длинное название"),
    llmProviderConfigId: z.string().trim().min(1, "Выберите LLM-провайдера"),
    model: z.string().trim().min(1, "Укажите модель"),
    imageTransport: z.enum(ocrImageTransports).default("base64"),
    imageDetail: z.enum(ocrImageDetails).default("auto"),
    imageEnhancementEnabled: z.boolean().default(true),
    additionalBodyFields: ocrProviderAdditionalBodyFieldsSchema,
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
  });

export const insertOcrProviderSchema = ocrProviderBaseSchema;

export const updateOcrProviderSchema = ocrProviderBaseSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Нет данных для обновления",
  });

const callbackUrlSchema = z
  .string()
  .trim()
  .min(1, "Укажите Callback URL")
  .max(500, "Слишком длинный Callback URL")
  .refine(
    (value) => {
      if (value.startsWith("/")) {
        return true;
      }

      try {
        void new URL(value);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Укажите абсолютный URL или путь, начинающийся с /" },
  );

export const upsertAuthProviderSchema = z
  .object({
    provider: z.enum(authProviderTypes),
    clientId: z
      .string()
      .trim()
      .min(1, "Укажите Client ID")
      .max(200, "Слишком длинный Client ID"),
    clientSecret: z
      .string()
      .trim()
      .max(200, "Слишком длинный Client Secret")
      .optional(),
    callbackUrl: callbackUrlSchema,
    isEnabled: z.boolean(),
  })
  .strict();

// Assistant execution log tables
export const agentResponseExecutions = pgTable(
  "agent_response_executions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id").notNull(),
    userId: varchar("user_id"),
    agentId: varchar("agent_id").notNull(),
    chatId: varchar("chat_id"),
    userMessageId: varchar("user_message_id"),
    agentMessageId: varchar("agent_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    modelId: varchar("model_id").references(() => models.id, { onDelete: "set null" }),
    modelKey: text("model_key"),
    modelName: text("model_name"),
    source: text("source").notNull(),
    status: text("status").notNull(),
    hasStepErrors: boolean("has_step_errors").notNull().default(false),
    startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    finishedAt: timestamp("finished_at"),
    metadata: jsonb("metadata"),
  },
  (table) => ({
    startedAtIdx: index("agent_response_executions_started_at_idx").on(table.startedAt),
    workspaceIdx: index("agent_response_executions_workspace_idx").on(table.workspaceId, table.startedAt),
    agentIdx: index("agent_response_executions_agent_idx").on(table.agentId, table.startedAt),
    chatIdx: index("agent_response_executions_chat_idx").on(table.chatId),
    userIdx: index("agent_response_executions_user_idx").on(table.userId),
    agentMessageIdx: index("agent_response_executions_agent_message_idx").on(table.agentMessageId),
  }),
);

export const agentResponseExecutionSteps = pgTable(
  "agent_response_execution_steps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    executionId: uuid("execution_id")
      .notNull()
      .references(() => agentResponseExecutions.id, { onDelete: "cascade" }),
    order: integer("order").notNull(),
    type: text("type").notNull(),
    status: text("status").notNull(),
    startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    finishedAt: timestamp("finished_at"),
    inputPayload: jsonb("input_payload"),
    outputPayload: jsonb("output_payload"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    diagnosticInfo: text("diagnostic_info"),
  },
  (table) => ({
    executionIdx: index("agent_response_execution_steps_execution_idx").on(table.executionId, table.order),
  }),
);

export const chatMessageFeedback = pgTable(
  "chat_message_feedback",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ChatFeedbackKind>().notNull().default("chat_answer"),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "cascade" }),
    agentMessageId: varchar("agent_message_id").references(() => chatMessages.id, { onDelete: "cascade" }),
    userMessageId: varchar("user_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    agentResponseExecutionId: uuid("agent_response_execution_id").references(() => agentResponseExecutions.id, {
      onDelete: "set null",
    }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    vote: text("vote").$type<ChatFeedbackVote>(),
    reasonCode: text("reason_code").$type<ChatFeedbackReasonCode>(),
    reasonText: text("reason_text"),
    category: text("category").$type<GeneralFeedbackCategory>(),
    comment: text("comment"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    agentMessageCreatedIdx: index("chat_message_feedback_agent_message_created_idx").on(
      table.agentMessageId,
      table.createdAt,
    ),
    workspaceCreatedIdx: index("chat_message_feedback_workspace_created_idx").on(table.workspaceId, table.createdAt),
    executionIdx: index("chat_message_feedback_execution_idx").on(table.agentResponseExecutionId),
    chatCreatedIdx: index("chat_message_feedback_chat_created_idx").on(table.chatId, table.createdAt),
    voteReasonCreatedIdx: index("chat_message_feedback_vote_reason_created_idx").on(
      table.vote,
      table.reasonCode,
      table.createdAt,
    ),
    userCreatedIdx: index("chat_message_feedback_user_created_idx").on(table.userId, table.createdAt),
    kindCreatedIdx: index("chat_message_feedback_kind_created_idx").on(table.kind, table.createdAt),
    // 0351: SET NULL от chat_messages стреляет на каждое сообщение каскада чата.
    userMessageIdx: index("chat_message_feedback_user_message_idx")
      .on(table.userMessageId)
      .where(sql`${table.userMessageId} IS NOT NULL`),
    // Один отзыв-оценка на (ответ ассистента, пользователь). general (без assistant_message_id) — без ограничения.
    answerUserUniq: uniqueIndex("chat_message_feedback_answer_user_uniq")
      .on(table.agentMessageId, table.userId)
      .where(sql`kind = 'chat_answer'`),
    chatAnswerRequiresFields: check(
      "chat_message_feedback_chat_answer_requires_fields",
      sql`kind <> 'chat_answer' OR (chat_id IS NOT NULL AND agent_message_id IS NOT NULL AND vote IS NOT NULL)`,
    ),
  }),
);

/**
 * История оценок ответов (H-148): постановка (`put`) и снятие (`delete`) — событием. Сама оценка в
 * `chat_message_feedback` по-прежнему одна на (ответ, пользователь) и затирается сменой, а снятый дизлайк с причиной
 * остаётся здесь для отбора провалов. Удаляется вместе с чатом, сообщением и пространством.
 */
export const chatMessageFeedbackEventActions = ["put", "delete"] as const;
export type ChatMessageFeedbackEventAction = (typeof chatMessageFeedbackEventActions)[number];

export const chatMessageFeedbackEvents = pgTable(
  "chat_message_feedback_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    agentMessageId: varchar("agent_message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    action: varchar("action", { length: 16 }).$type<ChatMessageFeedbackEventAction>().notNull(),
    vote: text("vote").$type<ChatFeedbackVote>(),
    reasonCode: text("reason_code").$type<ChatFeedbackReasonCode>(),
    reasonText: text("reason_text"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    chatCreatedIdx: index("chat_message_feedback_events_chat_created_idx").on(table.chatId, table.createdAt),
    messageIdx: index("chat_message_feedback_events_message_idx").on(table.agentMessageId),
    workspaceCreatedIdx: index("chat_message_feedback_events_workspace_created_idx").on(table.workspaceId, table.createdAt),
    userIdx: index("chat_message_feedback_events_user_idx").on(table.userId),
    actionCheck: check("chat_message_feedback_events_action_check", sql`${table.action} IN ('put', 'delete')`),
  }),
);

export const chatFeedbackAttachments = pgTable(
  "chat_feedback_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    feedbackId: uuid("feedback_id").references(() => chatMessageFeedback.id, { onDelete: "set null" }),
    uploaderUserId: varchar("uploader_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    feedbackIdx: index("chat_feedback_attachments_feedback_idx").on(table.feedbackId),
    workspaceCreatedIdx: index("chat_feedback_attachments_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    uploaderCreatedIdx: index("chat_feedback_attachments_uploader_created_idx").on(
      table.uploaderUserId,
      table.createdAt,
    ),
    // 0351: отбор кандидатов s3-политики janitor по возрасту скриншота.
    createdAtIdx: index("chat_feedback_attachments_created_at_idx").on(table.createdAt),
  }),
);

// Журнал запусков агента («Центр активности» → Запуски агента). Одна строка на вызов
// executeAgentRuntime; события прилетают инкрементально через live-канал рантайма и
// переживают смерть рана (Node-таймаут/зомби — has_late_events). runId БЕЗ FK на
// assistant_workflow_runs: журнал живёт дольше воркфлоу-рана (janitor чистит их раздельно).
export const agentExecutions = pgTable(
  "agent_executions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: varchar("run_id").notNull(),
    stepId: varchar("step_id"),
    nodeId: varchar("node_id"),
    workspaceId: varchar("workspace_id").notNull(),
    userId: varchar("user_id"),
    agentId: varchar("agent_id"),
    chatId: varchar("chat_id"),
    dispatchSource: text("dispatch_source"),
    providerId: text("provider_id").notNull(),
    providerRunId: varchar("provider_run_id"),
    modelId: varchar("model_id"),
    modelKey: text("model_key"),
    modelName: text("model_name"),
    reasoningMode: text("reasoning_mode"),
    writePolicy: text("write_policy"),
    traceLevel: text("trace_level").notNull().default("basic"),
    debugEnabled: boolean("debug_enabled").notNull().default(false),
    limits: jsonb("limits"),
    status: text("status").notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    // З-08: причина остановки — колонками, а не находкой в metadata JSONB. stop_reason —
    // физическая причина остановки цикла финальной попытки (брейкер; NULL при штатном финале),
    // refusal_reason — причина честного отказа (abstention: брейкер или guard-фоллбэк),
    // abstained — быстрый флаг для срезов.
    stopReason: text("stop_reason"),
    refusalReason: text("refusal_reason"),
    abstained: boolean("abstained").notNull().default(false),
    providerAttempts: integer("provider_attempts").notNull().default(0),
    llmRounds: integer("llm_rounds").notNull().default(0),
    toolCalls: integer("tool_calls").notNull().default(0),
    payloadBytes: bigint("payload_bytes", { mode: "number" }).notNull().default(0),
    hasLateEvents: boolean("has_late_events").notNull().default(false),
    goalPreview: text("goal_preview"),
    finalTextPreview: text("final_text_preview"),
    metadata: jsonb("metadata"),
    startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    finishedAt: timestamp("finished_at"),
    lastEventAt: timestamp("last_event_at"),
    // Задача 5.2: durable отметка последнего heartbeat-раунда рантайма (agent.model_round с
    // heartbeatNo). Сторож зависших прогонов (agent-run-lifecycle-watchdog) считает «возраст без
    // признаков жизни» по max(lastHeartbeatAt, lastEventAt, startedAt) и переводит молчащие прогоны
    // в честный терминальный статус.
    lastHeartbeatAt: timestamp("last_heartbeat_at"),
  },
  (table) => ({
    startedAtIdx: index("agent_executions_started_at_idx").on(table.startedAt),
    workspaceIdx: index("agent_executions_workspace_idx").on(table.workspaceId, table.startedAt),
    agentIdx: index("agent_executions_agent_idx").on(table.agentId, table.startedAt),
    statusIdx: index("agent_executions_status_idx").on(table.status, table.startedAt),
    // З-08: срез «как часто и почему агент отказывается» по времени.
    refusalReasonIdx: index("agent_executions_refusal_reason_idx").on(table.refusalReason, table.startedAt),
    runIdx: index("agent_executions_run_idx").on(table.runId),
    chatIdx: index("agent_executions_chat_idx").on(table.chatId),
  }),
);

export const agentExecutionEvents = pgTable(
  "agent_execution_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    executionId: uuid("execution_id")
      .notNull()
      .references(() => agentExecutions.id, { onDelete: "cascade" }),
    // runtime — события Python-рантайма (seq = journalSeq), node — события монолита.
    source: text("source").notNull(),
    seq: integer("seq").notNull(),
    eventType: text("event_type").notNull(),
    phase: text("phase").notNull(),
    actorKind: text("actor_kind"),
    roundNo: integer("round_no"),
    toolName: text("tool_name"),
    capabilityKey: text("capability_key"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    durationMs: integer("duration_ms"),
    // summary — лёгкое превью, пишется всегда; payload — полные данные (только debug-режим,
    // janitor strip 7д); truncation — маркеры усечения (поле, исходная длина, причина).
    summary: jsonb("summary"),
    payload: jsonb("payload"),
    payloadBytes: integer("payload_bytes"),
    truncation: jsonb("truncation"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    executionSeqUnique: uniqueIndex("agent_execution_events_execution_seq_unique").on(
      table.executionId,
      table.source,
      table.seq,
    ),
    executionIdx: index("agent_execution_events_execution_idx").on(table.executionId, table.createdAt),
    createdAtIdx: index("agent_execution_events_created_at_idx").on(table.createdAt),
  }),
);

// Журнал обращений агента к интернету (стратегия v2, этап 1): строка на вызов web.search или web.fetch. По нему
// монолит проверяет происхождение ссылки (result_urls чата), считает бюджет обращений прогона и подтверждение записи
// после чтения веба.
export const agentWebRequests = pgTable(
  "agent_web_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "cascade" }),
    runId: varchar("run_id"),
    // search | fetch
    kind: text("kind").notNull(),
    query: text("query"),
    url: text("url"),
    finalUrl: text("final_url"),
    host: text("host"),
    // ok | blocked | denied | budget | rate_limited | error
    outcome: text("outcome").notNull(),
    errorCode: text("error_code"),
    resultUrls: jsonb("result_urls").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    cacheHit: boolean("cache_hit").notNull().default(false),
    durationMs: integer("duration_ms"),
    chargedCents: integer("charged_cents").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceIdx: index("agent_web_requests_workspace_idx").on(table.workspaceId, table.createdAt),
    chatIdx: index("agent_web_requests_chat_idx").on(table.chatId, table.createdAt),
    runIdx: index("agent_web_requests_run_idx").on(table.runId),
    userIdx: index("agent_web_requests_user_idx").on(table.userId),
  }),
);

export type AgentWebRequestRecord = typeof agentWebRequests.$inferSelect;

/**
 * Журнал генераций изображений агентом: что попросили, какой моделью, сколько картинок вышло и сколько
 * списано. Списание идемпотентно по `image:<id>` строки.
 */
function generationPulseColumns() {
  return {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    period: timestamp("period", { withTimezone: true }).notNull(),
    model: text("model").notNull(),
    kind: text("kind").$type<"text" | "image">().notNull(),
    requests: bigint("requests", { mode: "number" }).notNull(),
    errors: bigint("errors", { mode: "number" }).notNull(),
    timeouts: bigint("timeouts", { mode: "number" }).notNull(),
    refusals: bigint("refusals", { mode: "number" }).notNull(),
    buckets: bigint("buckets", { mode: "number" }).array().notNull(),
    tokens: bigint("tokens", { mode: "number" }).notNull(),
    decodeTokens: bigint("decode_tokens", { mode: "number" }).notNull(),
    decodeSeconds: doublePrecision("decode_seconds").notNull(),
    durationMs: bigint("duration_ms", { mode: "number" }).notNull(),
    peak: integer("peak").notNull(),
  };
}

export const generationPulseMinutes = pgTable("generation_pulse_minutes", {
  ...generationPulseColumns(),
  activity: jsonb("activity").$type<Record<string, number>>().notNull(),
}, (t) => [
  uniqueIndex("generation_pulse_minutes_period_uq").on(t.period, t.model, t.kind),
]);

export const generationPulseHours = pgTable("generation_pulse_hours", generationPulseColumns(), (t) => [
  uniqueIndex("generation_pulse_hours_period_uq").on(t.period, t.model, t.kind),
]);

export const generationPulseBatches = pgTable("generation_pulse_batches", {
  id: uuid("id").primaryKey(),
  period: timestamp("period", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("generation_pulse_batches_period_idx").on(t.period)]);

/** Fixed-width summaries of physical AI calls and end-to-end knowledge operations. */
export const aiOperationPulse = pgTable("ai_operation_pulse", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  grain: text("grain").$type<"minute" | "hour">().notNull(),
  period: timestamp("period", { withTimezone: true }).notNull(),
  kind: text("kind").notNull(),
  model: text("model").notNull(),
  firstMinute: timestamp("first_minute", { withTimezone: true }).notNull(),
  lastMinute: timestamp("last_minute", { withTimezone: true }).notNull(),
  requests: bigint("requests", { mode: "number" }).notNull(),
  errors: bigint("errors", { mode: "number" }).notNull(),
  timeouts: bigint("timeouts", { mode: "number" }).notNull(),
  cancelled: bigint("cancelled", { mode: "number" }).notNull(),
  durationMs: bigint("duration_ms", { mode: "number" }).notNull(),
  durationCount: bigint("duration_count", { mode: "number" }).notNull(),
  inputUnits: bigint("input_units", { mode: "number" }).notNull(),
  inputCount: bigint("input_count", { mode: "number" }).notNull(),
  outputUnits: bigint("output_units", { mode: "number" }).notNull(),
  outputCount: bigint("output_count", { mode: "number" }).notNull(),
  tokens: bigint("tokens", { mode: "number" }).notNull(),
  tokenCount: bigint("token_count", { mode: "number" }).notNull(),
  queueMs: bigint("queue_ms", { mode: "number" }).notNull(),
  queueCount: bigint("queue_count", { mode: "number" }).notNull(),
  processingMs: bigint("processing_ms", { mode: "number" }).notNull(),
  processingCount: bigint("processing_count", { mode: "number" }).notNull(),
  buckets: bigint("buckets", { mode: "number" }).array().notNull(),
}, (t) => [
  uniqueIndex("ai_operation_pulse_series_uq").on(t.kind, t.grain, t.period, t.model),
  index("ai_operation_pulse_cleanup_idx").on(t.period, t.id),
]);

// Independent delivery receipt. Its lifetime must not follow the chat or workspace.
export const generationPulseImageQueue = pgTable("generation_pulse_image_queue", {
  id: uuid("id").primaryKey(),
  model: text("model").notNull(),
  outcome: text("outcome").notNull(),
  durationMs: integer("duration_ms"),
  producedCount: integer("produced_count"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  dueAt: timestamp("due_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  interruptedAt: timestamp("interrupted_at", { withTimezone: true }),
}, (t) => [
  index("generation_pulse_image_queue_due_idx").on(t.dueAt).where(sql`${t.dueAt} IS NOT NULL`),
  index("generation_pulse_image_queue_published_idx").on(t.publishedAt),
]);

export const agentImageGenerations = pgTable(
  "agent_image_generations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "cascade" }),
    runId: varchar("run_id"),
    // generate | edit
    kind: text("kind").notNull(),
    imageModelId: varchar("image_model_id").references(() => imageGenerationModels.id, { onDelete: "set null" }),
    providerId: varchar("provider_id"),
    providerModelKey: text("provider_model_key"),
    prompt: text("prompt"),
    size: text("size"),
    quality: text("quality"),
    requestedCount: integer("requested_count").notNull().default(1),
    producedCount: integer("produced_count").notNull().default(0),
    // ok | blocked | rejected | insufficient_credits | error
    outcome: text("outcome").notNull(),
    errorCode: text("error_code"),
    attachmentIds: jsonb("attachment_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    // usage провайдера как есть (токены, cost_rub) — для сверки; списание идёт по цене варианта.
    providerUsage: jsonb("provider_usage").$type<Record<string, unknown>>(),
    durationMs: integer("duration_ms"),
    chargedCents: integer("charged_cents").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceCheck: check("agent_image_generations_workspace_ck", sql`${table.workspaceId} IS NOT NULL OR ${table.kind} = 'probe'`),
    workspaceIdx: index("agent_image_generations_workspace_idx").on(table.workspaceId, table.createdAt),
    chatIdx: index("agent_image_generations_chat_idx").on(table.chatId, table.createdAt),
    runIdx: index("agent_image_generations_run_idx").on(table.runId),
    userIdx: index("agent_image_generations_user_idx").on(table.userId),
    imageModelIdx: index("agent_image_generations_image_model_idx").on(table.imageModelId),
  }),
);

export type AgentImageGenerationRecord = typeof agentImageGenerations.$inferSelect;
export type AgentExecutionRecord = typeof agentExecutions.$inferSelect;
export type AgentExecutionInsert = typeof agentExecutions.$inferInsert;
export type AgentExecutionEventRecord = typeof agentExecutionEvents.$inferSelect;
export type AgentExecutionEventInsert = typeof agentExecutionEvents.$inferInsert;

// --- Устройства пользователей: приложение Unica Desktop (волна 1, shared/device-protocol.ts) ------------------------
// Компьютер пользователя подключается к Унике исходящим соединением и выполняет команды агента в папках, которые
// разрешил владелец компьютера. Полных путей здесь нет: папка — идентификатор, имя для показа и ключ пути `/device/…`.
export const deviceFolderModeValues = ["read", "write"] as const;
export const devicePairingStatuses = ["pending", "approved", "claimed"] as const;
export type DevicePairingStatus = (typeof devicePairingStatuses)[number];
export const deviceCommandStatuses = ["sent", "acked", "done", "failed", "expired"] as const;
export type DeviceCommandStatus = (typeof deviceCommandStatuses)[number];

/** Привязка компьютера: пользователь и одно рабочее пространство. Отозванная строка остаётся для журнала. */
export const userDevices = pgTable(
  "user_devices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Имя в пути агента: /device/<mount_key>/…; уникально среди действующих устройств человека в пространстве.
    mountKey: text("mount_key").notNull(),
    platform: text("platform").notNull(),
    appVersion: text("app_version").notNull(),
    protocolVersion: integer("protocol_version").notNull(),
    // Токен устройства хранится только хэшем (sha256 hex); действует лишь на /api/device/v1.
    tokenHash: text("token_hash").notNull(),
    tokenLastFour: text("token_last_four").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: varchar("revoked_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    tokenHashIdx: uniqueIndex("user_devices_token_hash_idx").on(table.tokenHash),
    ownerMountKeyIdx: uniqueIndex("user_devices_owner_mount_key_idx")
      .on(table.userId, table.workspaceId, table.mountKey)
      .where(sql`${table.revokedAt} IS NULL`),
    workspaceIdx: index("user_devices_workspace_idx").on(table.workspaceId),
    revokedByIdx: index("user_devices_revoked_by_idx").on(table.revokedBy).where(sql`${table.revokedBy} IS NOT NULL`),
  }),
);

/** Разрешённые папки устройства: список целиком присылает компьютер, сервер его только хранит. */
export const userDeviceFolders = pgTable(
  "user_device_folders",
  {
    deviceId: uuid("device_id").notNull().references(() => userDevices.id, { onDelete: "cascade" }),
    // Идентификатор выдаёт компьютер.
    id: uuid("id").notNull(),
    name: text("name").notNull(),
    mountKey: text("mount_key").notNull(),
    mode: text("mode").$type<(typeof deviceFolderModeValues)[number]>().notNull().default("read"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.deviceId, table.id] }),
    mountKeyIdx: uniqueIndex("user_device_folders_mount_key_idx").on(table.deviceId, table.mountKey),
    modeCheck: check("user_device_folders_mode_check", sql`${table.mode} IN ('read', 'write')`),
  }),
);

/** Привязка по коду: компьютер просит, человек подтверждает на странице Уники, компьютер один раз забирает токен. */
export const devicePairings = pgTable(
  "device_pairings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userCode: text("user_code").notNull(),
    pollTokenHash: text("poll_token_hash").notNull(),
    deviceName: text("device_name").notNull(),
    platform: text("platform").notNull(),
    appVersion: text("app_version").notNull(),
    protocolVersion: integer("protocol_version").notNull(),
    status: text("status").$type<DevicePairingStatus>().notNull().default("pending"),
    approvedBy: varchar("approved_by").references(() => users.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => userDevices.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    userCodeIdx: uniqueIndex("device_pairings_user_code_idx").on(table.userCode),
    createdIdx: index("device_pairings_created_idx").on(table.createdAt),
    approvedByIdx: index("device_pairings_approved_by_idx").on(table.approvedBy).where(sql`${table.approvedBy} IS NOT NULL`),
    workspaceIdx: index("device_pairings_workspace_idx").on(table.workspaceId).where(sql`${table.workspaceId} IS NOT NULL`),
    deviceIdx: index("device_pairings_device_idx").on(table.deviceId).where(sql`${table.deviceId} IS NOT NULL`),
    statusCheck: check("device_pairings_status_check", sql`${table.status} IN ('pending', 'approved', 'claimed')`),
  }),
);

/** Журнал команд устройству: что просили, чем кончилось. Содержимого файлов здесь нет. */
export const deviceCommands = pgTable(
  "device_commands",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    deviceId: uuid("device_id").notNull().references(() => userDevices.id, { onDelete: "cascade" }),
    // Пространство и пользователь повторяют привязку устройства: для отбора в журнале без соединения таблиц.
    workspaceId: varchar("workspace_id").notNull(),
    userId: varchar("user_id").notNull(),
    executionId: varchar("execution_id"),
    runId: varchar("run_id"),
    op: text("op").notNull(),
    folderId: uuid("folder_id"),
    relativePath: text("relative_path"),
    status: text("status").$type<DeviceCommandStatus>().notNull().default("sent"),
    errorCode: text("error_code"),
    resultBytes: integer("result_bytes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => ({
    deviceIdx: index("device_commands_device_idx").on(table.deviceId, table.createdAt),
    workspaceIdx: index("device_commands_workspace_idx").on(table.workspaceId, table.createdAt),
    createdIdx: index("device_commands_created_idx").on(table.createdAt),
    statusCheck: check("device_commands_status_check", sql`${table.status} IN ('sent', 'acked', 'done', 'failed', 'expired')`),
  }),
);

export type UserDeviceRecord = typeof userDevices.$inferSelect;
export type UserDeviceFolderRecord = typeof userDeviceFolders.$inferSelect;
export type DevicePairingRecord = typeof devicePairings.$inferSelect;
export type DeviceCommandRecord = typeof deviceCommands.$inferSelect;

// --- Подключение внешнего приложения по коду (server/apps, shared/app-pairing.ts) -------------------------------------
// Приложение (например, пульт агентов) просит доступ, человек подтверждает код под своим входом, приложение один раз
// забирает личный API-токен этого человека. Пространство не выбирается: токен открывает те пространства, что человек
// видит сам. Хранятся только хеши секретов; заявка живёт 10 минут и убирается janitor-задачей `pg.app_pairings`.
export const appPairingStatuses = ["pending", "approved", "claimed"] as const;
export type AppPairingStatus = (typeof appPairingStatuses)[number];

export const appPairings = pgTable(
  "app_pairings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userCode: text("user_code").notNull(),
    pollTokenHash: text("poll_token_hash").notNull(),
    appName: text("app_name").notNull(),
    appVersion: text("app_version").notNull(),
    status: text("status").$type<AppPairingStatus>().notNull().default("pending"),
    approvedBy: varchar("approved_by").references(() => users.id, { onDelete: "cascade" }),
    tokenId: varchar("token_id").references(() => personalApiTokens.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    userCodeIdx: uniqueIndex("app_pairings_user_code_idx").on(table.userCode),
    createdIdx: index("app_pairings_created_idx").on(table.createdAt),
    approvedByIdx: index("app_pairings_approved_by_idx").on(table.approvedBy).where(sql`${table.approvedBy} IS NOT NULL`),
    tokenIdx: index("app_pairings_token_idx").on(table.tokenId).where(sql`${table.tokenId} IS NOT NULL`),
    statusCheck: check("app_pairings_status_check", sql`${table.status} IN ('pending', 'approved', 'claimed')`),
  }),
);

export type AppPairingRecord = typeof appPairings.$inferSelect;

// --- Новый агент: сервис сессий агента (Python, rospartner.ai.unica.agent, app/sessions) ---------------------------
// Таблицы сервиса живут в базе монолита и заводятся миграциями 0386–0387: своей базы у сервиса нет. Пишет в них сервис;
// монолит читает состояние сессий и удаляет их вместе с чатом, пространством и пользователем. Точки восстановления
// движка уходят вместе со строкой сессии триггером базы (0387).
export const agentSessionStatuses = [
  "queued",
  "running",
  "waiting_model",
  "waiting_tool",
  "waiting_transcription",
  "waiting_user",
  "stopping",
  "finished",
  "stopped",
  "budget_exhausted",
  "failed",
] as const;
export type AgentSessionStatus = (typeof agentSessionStatuses)[number];

export const agentSessions = pgTable(
  "agent_sessions",
  {
    id: uuid("id").primaryKey(),
    // Номер записи прогона в журнале монолита (agent_executions.id) — ключ идемпотентного старта.
    executionId: text("execution_id").notNull(),
    runId: varchar("run_id"),
    nodeId: varchar("node_id"),
    // Сессия не переживает свой чат и пространство, кто бы их ни удалил: монолит, ретенция ops или каскад (0387).
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id"),
    actorUserId: varchar("actor_user_id"),
    status: text("status").$type<AgentSessionStatus>().notNull(),
    // Снимок настроек запуска без секретов.
    launch: jsonb("launch").$type<Record<string, unknown>>().notNull(),
    leaseOwner: text("lease_owner"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    attempt: integer("attempt").notNull().default(0),
    claimsWithoutProgress: integer("claims_without_progress").notNull().default(0),
    waitingOperationId: uuid("waiting_operation_id"),
    resumeAfter: timestamp("resume_after", { withTimezone: true }),
    waitingAsrExecutionId: uuid("waiting_asr_execution_id"),
    modelWaitSince: timestamp("model_wait_since", { withTimezone: true }),
    usage: jsonb("usage").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
    result: jsonb("result").$type<Record<string, unknown>>(),
    error: jsonb("error").$type<{ code?: string; message?: string }>(),
    eventsSeq: bigint("events_seq", { mode: "number" }).notNull().default(0),
    heartbeatSentAt: timestamp("heartbeat_sent_at", { withTimezone: true }),
    resultDeliveredAt: timestamp("result_delivered_at", { withTimezone: true }),
    deliveryAttempts: integer("delivery_attempts").notNull().default(0),
    deliveryNextAt: timestamp("delivery_next_at", { withTimezone: true }),
    deliveryError: text("delivery_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => ({
    executionIdUniqueIdx: uniqueIndex("agent_sessions_execution_id_unique_idx").on(table.executionId),
    workspaceIdx: index("agent_sessions_workspace_idx").on(table.workspaceId),
    chatIdx: index("agent_sessions_chat_idx").on(table.chatId),
    actorIdx: index("agent_sessions_actor_idx").on(table.actorUserId),
    transcriptionWaitIdx: index("agent_sessions_transcription_wait_idx")
      .on(table.waitingAsrExecutionId)
      .where(sql`${table.status} = 'waiting_transcription'`),
    claimableIdx: index("agent_sessions_claimable_idx")
      .on(table.status, table.leaseExpiresAt, table.resumeAfter)
      .where(sql`${table.status} IN ('queued', 'running', 'waiting_model', 'stopping')`),
    finishedIdx: index("agent_sessions_finished_idx").on(table.finishedAt).where(sql`${table.finishedAt} IS NOT NULL`),
    resultPendingIdx: index("agent_sessions_result_pending_idx")
      .on(table.deliveryNextAt)
      .where(
        sql`${table.status} IN ('finished', 'stopped', 'budget_exhausted', 'failed') AND ${table.resultDeliveredAt} IS NULL`,
      ),
    toolWaitIdx: index("agent_sessions_tool_wait_idx").on(table.waitingOperationId).where(sql`${table.status}='waiting_tool'`),
    heartbeatIdx: index("agent_sessions_heartbeat_idx")
      .on(table.heartbeatSentAt)
      .where(sql`${table.status} IN ('queued', 'running', 'waiting_model', 'waiting_tool', 'waiting_transcription', 'waiting_user', 'stopping')`),
    statusCheck: check(
      "agent_sessions_status_check",
      sql`${table.status} IN ('queued', 'running', 'waiting_model', 'waiting_tool', 'waiting_transcription', 'waiting_user', 'stopping', 'finished', 'stopped', 'budget_exhausted', 'failed')`,
    ),
  }),
);

export const asyncOperations = pgTable(
  "async_operations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id").notNull().references(() => agentSessions.id, { onDelete: "cascade" }),
    operation: text("operation").notNull(),
    inputHash: text("input_hash").notNull(),
    request: jsonb("request").notNull(),
    status: text("status").notNull().default("queued"),
    attempt: integer("attempt").notNull().default(0),
    dispatchAt: timestamp("dispatch_at", { withTimezone: true }).notNull().defaultNow(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    result: jsonb("result"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => ({
    once: uniqueIndex("async_operations_once").on(t.sessionId, t.operation, t.inputHash),
    outbox: index("async_operations_outbox").on(t.operation, t.dispatchAt).where(sql`${t.status}='queued'`),
    lease: index("async_operations_lease").on(t.operation, t.leaseUntil).where(sql`${t.status}='running'`),
    age: index("async_operations_age").on(t.operation, t.createdAt).where(sql`${t.status} IN ('queued','running')`),
    state: check("async_operations_state", sql`${t.status} IN ('queued','running','succeeded','failed','cancelled')`),
  }),
);

export const agentSessionEvents = pgTable(
  "agent_session_events",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => agentSessions.id, { onDelete: "cascade" }),
    seq: bigint("seq", { mode: "number" }).notNull(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.sessionId, table.seq] }),
    undeliveredIdx: index("agent_session_events_undelivered_idx")
      .on(table.sessionId, table.seq)
      .where(sql`${table.deliveredAt} IS NULL`),
  }),
);

export const agentSessionCommands = pgTable(
  "agent_session_commands",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => agentSessions.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"stop" | "input">().notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    // Забрано шагом агента, но ещё не подтверждено точкой восстановления (H-86): после падения отдаётся снова.
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
  },
  (table) => ({
    sessionIdx: index("agent_session_commands_session_idx").on(table.sessionId),
    idempotencyUniqueIdx: uniqueIndex("agent_session_commands_idempotency_unique_idx")
      .on(table.sessionId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    pendingIdx: index("agent_session_commands_pending_idx")
      .on(table.sessionId, table.id)
      .where(sql`${table.consumedAt} IS NULL`),
    kindCheck: check("agent_session_commands_kind_check", sql`${table.kind} IN ('stop', 'input')`),
  }),
);

export const agentModelSlots = pgTable(
  "agent_model_slots",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => agentSessions.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").notNull(),
    owner: text("owner").notNull(),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    workspaceIdx: index("agent_model_slots_workspace_idx").on(table.workspaceId),
    sessionIdx: index("agent_model_slots_session_idx").on(table.sessionId),
  }),
);

export const agentModelWaiters = pgTable(
  "agent_model_waiters",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => agentSessions.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").notNull(),
    since: timestamp("since", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("agent_model_waiters_workspace_idx").on(table.workspaceId),
    sessionIdx: index("agent_model_waiters_session_idx").on(table.sessionId),
  }),
);

// Учёт песочниц сервиса. Связи с сессией нет намеренно: строку убирают вместе с контейнером.
export const agentSandboxes = pgTable(
  "agent_sandboxes",
  {
    sessionId: uuid("session_id").primaryKey(),
    name: text("name"),
    inflight: integer("inflight").notNull().default(0),
    busyUntil: timestamp("busy_until", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    idleIdx: index("agent_sandboxes_idle_idx").on(table.lastUsedAt),
  }),
);

// Точки восстановления движка агента. Имена и форму таблиц задаёт библиотека langgraph-checkpoint-postgres 3.1.2;
// описание здесь — для проверок схемы, код монолита в эти таблицы не пишет.
const checkpointBytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const agentCheckpointMigrations = pgTable("checkpoint_migrations", {
  v: integer("v").primaryKey(),
});

export const agentCheckpoints = pgTable(
  "checkpoints",
  {
    threadId: text("thread_id").notNull(),
    checkpointNs: text("checkpoint_ns").notNull().default(""),
    checkpointId: text("checkpoint_id").notNull(),
    parentCheckpointId: text("parent_checkpoint_id"),
    type: text("type"),
    checkpoint: jsonb("checkpoint").notNull(),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.threadId, table.checkpointNs, table.checkpointId] }),
    threadIdx: index("checkpoints_thread_id_idx").on(table.threadId),
  }),
);

export const agentCheckpointBlobs = pgTable(
  "checkpoint_blobs",
  {
    threadId: text("thread_id").notNull(),
    checkpointNs: text("checkpoint_ns").notNull().default(""),
    channel: text("channel").notNull(),
    version: text("version").notNull(),
    type: text("type").notNull(),
    blob: checkpointBytea("blob"),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.threadId, table.checkpointNs, table.channel, table.version] }),
    threadIdx: index("checkpoint_blobs_thread_id_idx").on(table.threadId),
  }),
);

export const agentCheckpointWrites = pgTable(
  "checkpoint_writes",
  {
    threadId: text("thread_id").notNull(),
    checkpointNs: text("checkpoint_ns").notNull().default(""),
    checkpointId: text("checkpoint_id").notNull(),
    taskId: text("task_id").notNull(),
    idx: integer("idx").notNull(),
    channel: text("channel").notNull(),
    type: text("type"),
    blob: checkpointBytea("blob").notNull(),
    taskPath: text("task_path").notNull().default(""),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.threadId, table.checkpointNs, table.checkpointId, table.taskId, table.idx] }),
    threadIdx: index("checkpoint_writes_thread_id_idx").on(table.threadId),
  }),
);

// Переписка агента при чате для следующего хода (план «агент помнит весь чат», 10.11.2026, миграция 0438). Пишет
// сервис сессий в конце хода, читает следующая сессия чата; монолит читает только служебные поля для запуска и
// удаляет строку вместе с чатом. Связи с сессией нет намеренно: сессии уходят по сроку хранения, переписка — с чатом.
export const agentChatThreads = pgTable(
  "agent_chat_threads",
  {
    chatId: varchar("chat_id")
      .primaryKey()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    sourceSessionId: uuid("source_session_id").notNull(),
    engineVersion: integer("engine_version").notNull(),
    messages: checkpointBytea("messages").notNull(),
    messageCount: integer("message_count").notNull().default(0),
    approxTokens: integer("approx_tokens").notNull().default(0),
    coveredMessageId: varchar("covered_message_id"),
    contextDigest: jsonb("context_digest").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    compactions: integer("compactions").notNull().default(0),
    // Последний запрос ведущего агента к модели в прошлом ходе (запрос + ответ) и бюджет запроса той модели по окну из
    // карточки: по ним поле ввода режима «Агент» показывает заполнение контекста. NULL — неизвестно / окно не задано.
    contextTokens: integer("context_tokens"),
    contextBudgetTokens: integer("context_budget_tokens"),
    // Отметка прежнего «Сжать контекст перед следующим ответом» (0472). С 09.12.2026 не используется: колонку обнуляет
    // только агент прежней версии во время смешанной выкатки. Удалить миграцией в следующем релизе.
    compactRequestedAt: timestamp("compact_requested_at", { withTimezone: true }),
    // «Сжать контекст» сразу (план 09.12.2026, миграция 0522): идёт сжатие по кнопке — отправка агенту в чате
    // заблокирована; последнее сжатие не получилось; вытесненная часть разговора ждёт следующего хода (файл истории).
    compactingStartedAt: timestamp("compacting_started_at", { withTimezone: true }),
    compactFailedAt: timestamp("compact_failed_at", { withTimezone: true }),
    pendingHistory: text("pending_history"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`).notNull(),
  },
  (table) => ({
    workspaceIdx: index("agent_chat_threads_workspace_idx").on(table.workspaceId),
  }),
);

export type AgentSessionRecord = typeof agentSessions.$inferSelect;

// Задача 5.2: durable реестр идемпотентности вызовов агента с побочными эффектами. Ключ =
// (run_id, node_id, tool_kind, tool_ref, input_hash) — переживает re-queue (5.1) и ре-диспатч
// прерванного прогона. Назначение: при возобновлении/повторе НЕ выполнять повторно завершённый
// write-вызов, а переиспользовать записанный результат (нет двойной БЗ/документа/действия). READ-
// вызовы идемпотентны по природе и в реестр не попадают. Статусы: pending (исполнение начато, исход
// неизвестен — bias «не двоить»), completed (результат записан → реплей), failed (исполнение упало
// до side-effect → разрешён повтор с новым согласованием), abandoned (reaper реапнул заведомо мёртвый
// pending, исход неизвестен и авто-повтор небезопасен → терминал без replay/retry, честная 409).
export const agentToolIdempotency = pgTable(
  "agent_tool_idempotency",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id").notNull(),
    runId: varchar("run_id").notNull(),
    nodeId: varchar("node_id").notNull(),
    toolKind: text("tool_kind").notNull(),
    toolRef: text("tool_ref").notNull(),
    inputHash: text("input_hash").notNull(),
    // pending | completed | failed | abandoned
    status: text("status").notNull(),
    result: jsonb("result"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    keyUnique: uniqueIndex("agent_tool_idempotency_key_unique").on(
      table.runId,
      table.nodeId,
      table.toolKind,
      table.toolRef,
      table.inputHash,
    ),
    runIdx: index("agent_tool_idempotency_run_idx").on(table.runId, table.nodeId),
    workspaceIdx: index("agent_tool_idempotency_workspace_idx").on(table.workspaceId, table.createdAt),
    // Скан reaper (5.2, AGENT-IDEMPOTENCY-STUCK-PENDING/RETENTION): stale-pending по статусу+возрасту,
    // ретенция completed/failed по статусу+created_at.
    statusCreatedIdx: index("agent_tool_idempotency_status_created_idx").on(table.status, table.createdAt),
  }),
);

export type AgentToolIdempotencyRecord = typeof agentToolIdempotency.$inferSelect;
export type AgentToolIdempotencyInsert = typeof agentToolIdempotency.$inferInsert;

// Types
export type Site = typeof sites.$inferSelect;
export type InsertSite = z.infer<typeof insertSiteSchema>;
export type SiteInsert = typeof sites.$inferInsert;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type WorkspaceEmbedKey = typeof workspaceEmbedKeys.$inferSelect;
export type WorkspaceEmbedKeyInsert = typeof workspaceEmbedKeys.$inferInsert;
export type WorkspaceEmbedKeyDomain = typeof workspaceEmbedKeyDomains.$inferSelect;
export type WorkspaceEmbedKeyDomainInsert = typeof workspaceEmbedKeyDomains.$inferInsert;
export type User = typeof users.$inferSelect;
export type DocsArticleProgressRecord = typeof docsArticleProgress.$inferSelect;
export type DocsArticleProgressInsert = typeof docsArticleProgress.$inferInsert;
export type EmailConfirmationToken = typeof emailConfirmationTokens.$inferSelect;
export type EmailConfirmationTokenInsert = typeof emailConfirmationTokens.$inferInsert;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export type PasswordResetTokenInsert = typeof passwordResetTokens.$inferInsert;
export type PublicUser = Omit<
  User,
  | "passwordHash"
  | "personalApiTokenHash"
  | "personalApiTokenLastFour"
  | "avatarKey"
  | "avatarUpdatedAt"
  // OAuth-идентификаторы — серверная деталь: клиенту не нужны и не должны
  // попадать в /api/auth/session и sessionStorage (аудит M3).
  | "yandexId"
  | "yandexEmailVerified"
> & {
  avatarUrl: string | null;
  avatarSource: UserAvatarSource;
  hasPersonalApiToken: boolean;
  personalApiTokenLastFour: string | null;
};
export type PersonalApiToken = typeof personalApiTokens.$inferSelect;
export type InsertPersonalApiToken = typeof personalApiTokens.$inferInsert;
export type PublicPersonalApiToken = Omit<PersonalApiToken, "tokenHash" | "userId">;
export type Model = typeof models.$inferSelect;
export type ModelInsert = typeof models.$inferInsert;
export type Workspace = typeof workspaces.$inferSelect;
export type WorkspaceInsert = typeof workspaces.$inferInsert;
export type WorkspaceMember = typeof workspaceMembers.$inferSelect;
export type WorkspaceMemberInsert = typeof workspaceMembers.$inferInsert;
export type WorkspaceInvitation = typeof workspaceInvitations.$inferSelect;
export type WorkspaceInvitationInsert = typeof workspaceInvitations.$inferInsert;
export type FileStorageProvider = typeof fileStorageProviders.$inferSelect;
export type FileStorageProviderInsert = typeof fileStorageProviders.$inferInsert;
export type File = typeof files.$inferSelect;
export type FileInsert = typeof files.$inferInsert;
export type WorkspaceUsageMonth = typeof workspaceUsageMonth.$inferSelect;
export type WorkspaceUsageMonthInsert = typeof workspaceUsageMonth.$inferInsert;
export type AdminAnalyticsRollupState = typeof adminAnalyticsRollupState.$inferSelect;
export type AdminAnalyticsRollupStateInsert = typeof adminAnalyticsRollupState.$inferInsert;
export type AdminAnalyticsUserActivityDay = typeof adminAnalyticsUserActivityDay.$inferSelect;
export type AdminAnalyticsUserActivityDayInsert = typeof adminAnalyticsUserActivityDay.$inferInsert;
export type AdminAnalyticsWorkspaceActivityDay = typeof adminAnalyticsWorkspaceActivityDay.$inferSelect;
export type AdminAnalyticsWorkspaceActivityDayInsert = typeof adminAnalyticsWorkspaceActivityDay.$inferInsert;
export type AdminAnalyticsFeatureUsageDay = typeof adminAnalyticsFeatureUsageDay.$inferSelect;
export type AdminAnalyticsFeatureUsageDayInsert = typeof adminAnalyticsFeatureUsageDay.$inferInsert;
export type AdminAnalyticsEntityLifecycleDay = typeof adminAnalyticsEntityLifecycleDay.$inferSelect;
export type AdminAnalyticsEntityLifecycleDayInsert = typeof adminAnalyticsEntityLifecycleDay.$inferInsert;
export type WorkspaceLlmUsageLedger = typeof workspaceLlmUsageLedger.$inferSelect;
export type WorkspaceLlmUsageLedgerInsert = typeof workspaceLlmUsageLedger.$inferInsert;
export type WorkspaceEmbeddingUsageLedger = typeof workspaceEmbeddingUsageLedger.$inferSelect;
export type WorkspaceEmbeddingUsageLedgerInsert = typeof workspaceEmbeddingUsageLedger.$inferInsert;
export type WorkspaceVectorCollection = typeof workspaceVectorCollections.$inferSelect;
export type AuthProvider = typeof authProviders.$inferSelect;
export type AuthProviderInsert = typeof authProviders.$inferInsert;
export type SystemNotificationLog = typeof systemNotificationLogs.$inferSelect;
export type SystemNotificationLogInsert = typeof systemNotificationLogs.$inferInsert;
export type EmbeddingProvider = typeof embeddingProviders.$inferSelect;
export type EmbeddingProviderInsert = typeof embeddingProviders.$inferInsert;
export type InsertEmbeddingProvider = z.infer<typeof insertEmbeddingProviderSchema>;
export type UpdateEmbeddingProvider = z.infer<typeof updateEmbeddingProviderSchema>;
export type UpsertAuthProvider = z.infer<typeof upsertAuthProviderSchema>;
export type PublicEmbeddingProvider = Omit<EmbeddingProvider, "authorizationKey" | "availableModels"> & {
  hasAuthorizationKey: boolean;
  hasSensitiveRequestHeaders: boolean;
  availableModels: LlmModelOption[];
};
export type SpeechProvider = typeof speechProviders.$inferSelect;
export type SpeechProviderInsert = typeof speechProviders.$inferInsert;
export type SpeechProviderSecret = typeof speechProviderSecrets.$inferSelect;

/** @deprecated Release-A compatibility for persisted provider config. */
export interface UnicaAsrConfig {
  baseUrl: string;
  workspaceId: string;
  skipSslVerify?: boolean;
  pollingIntervalMs?: number;
  timeoutMs?: number;
  fileStorageProviderId?: string;
}
export type LlmProvider = typeof llmProviders.$inferSelect;
export type LlmProviderInsert = typeof llmProviders.$inferInsert;
export type UnicaChatConfig = typeof unicaChatConfig.$inferSelect;
export type UnicaChatConfigInsert = typeof unicaChatConfig.$inferInsert;
export type AgentLlmPolicy = typeof agentLlmPolicy.$inferSelect;
export type AgentLlmPolicyInsert = typeof agentLlmPolicy.$inferInsert;
export type LlmRuntimePolicy = typeof llmRuntimePolicy.$inferSelect;
export type LlmRuntimePolicyInsert = typeof llmRuntimePolicy.$inferInsert;
export type OcrProvider = typeof ocrProviders.$inferSelect;
export type InsertOcrProvider = z.infer<typeof insertOcrProviderSchema>;
export type UpdateOcrProvider = z.infer<typeof updateOcrProviderSchema>;
export type InsertLlmProvider = z.infer<typeof insertLlmProviderSchema>;
export type UpdateLlmProvider = z.infer<typeof updateLlmProviderSchema>;
export type PublicLlmProvider = Omit<LlmProvider, "authorizationKey" | "availableModels"> & {
  hasAuthorizationKey: boolean;
  /** Пространства режима: открытые (availability = selected) или закрытые (all_except). */
  workspaceIds?: string[];
  availableModels: LlmModelOption[];
  recommendedModels?: LlmModelOption[];
};
export type ChatSession = typeof chatSessions.$inferSelect;
export type ChatSessionInsert = typeof chatSessions.$inferInsert;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type ChatMessageInsert = typeof chatMessages.$inferInsert;
export type ChatMessageFeedback = typeof chatMessageFeedback.$inferSelect;
export type ChatMessageFeedbackInsert = typeof chatMessageFeedback.$inferInsert;
export type ChatFeedbackAttachment = typeof chatFeedbackAttachments.$inferSelect;
export type ChatFeedbackAttachmentInsert = typeof chatFeedbackAttachments.$inferInsert;
export type Transcript = typeof transcripts.$inferSelect;
export type TranscriptInsert = typeof transcripts.$inferInsert;
export type TranscriptCorrection = typeof transcriptCorrections.$inferSelect;
export type TranscriptCorrectionInsert = typeof transcriptCorrections.$inferInsert;
export type TranscriptView = typeof transcriptViews.$inferSelect;
export type TranscriptViewInsert = typeof transcriptViews.$inferInsert;
export type TranscriptAudioSource = typeof transcriptAudioSources.$inferSelect;
export type TranscriptAudioSourceInsert = typeof transcriptAudioSources.$inferInsert;
export type CanvasDocument = typeof canvasDocuments.$inferSelect;
export type CanvasDocumentInsert = typeof canvasDocuments.$inferInsert;
export type DocumentRevision = typeof documentRevisions.$inferSelect;
export type DocumentRevisionInsert = typeof documentRevisions.$inferInsert;
export type DocumentEditProposal = typeof documentEditProposals.$inferSelect;
export type DocumentEditProposalInsert = typeof documentEditProposals.$inferInsert;
export type DocumentWorkingSet = typeof documentWorkingSets.$inferSelect;
export type DocumentWorkingSetInsert = typeof documentWorkingSets.$inferInsert;
export type DocumentWorkingSetItem = typeof documentWorkingSetItems.$inferSelect;
export type DocumentWorkingSetItemInsert = typeof documentWorkingSetItems.$inferInsert;
export type DocumentResultPackage = typeof documentResultPackages.$inferSelect;
export type DocumentResultPackageInsert = typeof documentResultPackages.$inferInsert;
export const sessions = pgTable(
  "session",
  {
    sid: varchar("sid").primaryKey(),
    sess: json("sess").notNull(),
    expire: timestamp("expire", { precision: 6, withTimezone: false }).notNull(),
  },
  (table) => ({
    expireIdx: index("session_expire_idx").on(table.expire),
  }),
);
export type SessionRow = typeof sessions.$inferSelect;
export const asrExecutions = pgTable(
  "asr_executions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    // Use text instead of uuid because workspaces.id and agents.id are varchar, not uuid
    workspaceId: text("workspace_id"),
    agentId: text("agent_id"),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    chatId: uuid("chat_id"),
    userMessageId: uuid("user_message_id"),
    transcriptMessageId: uuid("transcript_message_id"),
    transcriptId: uuid("transcript_id"),
    engine: text("engine"),
    /** @deprecated Release-A compatibility; read fallback only until Release B. */
    provider: text("provider"),
    mode: text("mode"),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    status: text("status").notNull().default("pending"),
    lifecycleStatus: text("lifecycle_status").notNull().default("accepted"),
    currentStage: text("current_stage"),
    statusReasonCode: text("status_reason_code"),
    statusReasonDomain: text("status_reason_domain"),
    failureStage: text("failure_stage"),
    failureHttpStatus: integer("failure_http_status"),
    retryable: boolean("retryable"),
    attachmentId: uuid("attachment_id"),
    /** @deprecated Release-A compatibility; new runtime writes externalFileUri. */
    providerFileId: text("provider_file_id"),
    /** @deprecated Release-A compatibility; new runtime writes operationId. */
    providerOperationId: text("provider_operation_id"),
    /** @deprecated Release-A compatibility; new runtime writes taskId. */
    providerTaskId: text("provider_task_id"),
    externalFileUri: text("external_file_uri"),
    operationId: text("operation_id"),
    taskId: text("task_id"),
    correlationId: text("correlation_id"),
    correlationQuality: text("correlation_quality"),
    lastTransitionAt: timestamp("last_transition_at", { withTimezone: true }),
    postprocessingStatus: text("postprocessing_status"),
    postprocessingErrorMessage: text("postprocessing_error_message"),
    language: text("language"),
    fileName: text("file_name"),
    fileSizeBytes: bigint("file_size_bytes", { mode: "bigint" }),
    durationMs: bigint("duration_ms", { mode: "bigint" }),
    audioDurationMs: bigint("audio_duration_ms", { mode: "bigint" }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    pipelineEvents: jsonb("pipeline_events").$type<unknown[]>(),
    /** 0397: кто запустил расшифровку — человек, агент, сценарий, API, приём в БЗ. NULL у строк до обновления. */
    origin: varchar("origin", { length: 24 }).$type<UserActionOrigin>(),
  },
  (table) => ({
    createdAtIdx: index("asr_executions_created_at_idx").on(table.createdAt),
    workspaceIdx: index("asr_executions_workspace_idx").on(table.workspaceId, table.createdAt),
    userIdx: index("asr_executions_user_idx").on(table.userId, table.createdAt),
    statusIdx: index("asr_executions_status_idx").on(table.status, table.createdAt),
    lifecycleStatusIdx: index("asr_executions_lifecycle_status_idx").on(table.lifecycleStatus, table.createdAt),
    failureStageIdx: index("asr_executions_failure_stage_idx").on(table.failureStage, table.createdAt),
    providerOperationIdx: index("asr_executions_provider_operation_idx").on(table.providerOperationId),
    providerTaskIdx: index("asr_executions_provider_task_idx").on(table.providerTaskId),
    operationIdx: index("asr_executions_operation_idx").on(table.operationId),
    taskIdx: index("asr_executions_task_idx").on(table.taskId),
    attachmentIdx: index("asr_executions_attachment_idx").on(table.attachmentId),
    // 0350: janitor при purge чатов сравнивает chat_id::text с chat_sessions.id (varchar) — нужен expression-индекс.
    chatTextIdx: index("asr_executions_chat_text_idx").on(sql`(${table.chatId}::text)`),
    // 0351: анти-джойн janitor при purge архивных ассистентов (assistant_id = root.id).
    agentIdx: index("asr_executions_agent_idx")
      .on(table.agentId)
      .where(sql`${table.agentId} IS NOT NULL`),
  }),
);

export type AsrExecution = typeof asrExecutions.$inferSelect;
export type AsrExecutionInsert = typeof asrExecutions.$inferInsert;

export const asrExecutionEvents = pgTable(
  "asr_execution_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    executionId: uuid("execution_id")
      .notNull()
      .references(() => asrExecutions.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    stage: text("stage").notNull(),
    fromLifecycleStatus: text("from_lifecycle_status"),
    toLifecycleStatus: text("to_lifecycle_status"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    elapsedMs: bigint("elapsed_ms", { mode: "bigint" }),
    failureStage: text("failure_stage"),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    failureHttpStatus: integer("failure_http_status"),
    retryable: boolean("retryable"),
    details: jsonb("details").$type<Record<string, unknown>>(),
  },
  (table) => ({
    occurredAtIdx: index("asr_execution_events_occurred_at_idx").on(table.occurredAt),
    executionOccurredAtIdx: index("asr_execution_events_execution_occurred_at_idx").on(
      table.executionId,
      table.occurredAt,
    ),
    stageOccurredAtIdx: index("asr_execution_events_stage_occurred_at_idx").on(table.stage, table.occurredAt),
    failureStageOccurredAtIdx: index("asr_execution_events_failure_stage_occurred_at_idx").on(
      table.failureStage,
      table.occurredAt,
    ),
  }),
);

export type AsrExecutionEventRow = typeof asrExecutionEvents.$inferSelect;
export type AsrExecutionEventInsert = typeof asrExecutionEvents.$inferInsert;

export const asrCompletionJobStatuses = [
  "starting",
  "dispatch_unknown",
  "pending",
  "transcribing",
  "completing",
  "postprocessing",
  "success",
  "error",
  "cancelled",
] as const;
export type AsrCompletionJobStatus = (typeof asrCompletionJobStatuses)[number];
export const asrCompletionJobActionStatuses = ["pending", "queued", "running", "success", "error", "cancelled", "skipped"] as const;
export type AsrCompletionJobActionStatus = (typeof asrCompletionJobActionStatuses)[number];

export const asrCompletionJobs = pgTable(
  "asr_completion_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    // Nullable during rolling deploys; new runtime always writes all three fields.
    requestOperationId: text("request_operation_id"),
    idempotencyKey: text("idempotency_key"),
    requestFingerprint: text("request_fingerprint"),
    operationId: text("operation_id").notNull(),
    taskId: text("task_id"),
    asrExecutionId: uuid("asr_execution_id").references(() => asrExecutions.id, { onDelete: "set null" }),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    /** @deprecated Release-A compatibility; new runtime writes externalFileUri. */
    providerFileId: text("provider_file_id"),
    // Snapshots intentionally have no FK: they must survive attachment/message cleanup.
    attachmentId: uuid("attachment_id"),
    userMessageId: varchar("user_message_id"),
    externalFileUri: text("external_file_uri"),
    fileName: text("file_name"),
    actionPlanExplicit: boolean("action_plan_explicit").notNull().default(false),
    postTranscriptionActionIds: jsonb("post_transcription_action_ids").$type<string[] | null>(),
    status: text("status").$type<AsrCompletionJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    workerId: text("worker_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    transcriptId: varchar("transcript_id").references(() => transcripts.id, { onDelete: "set null" }),
    transcriptMessageId: varchar("transcript_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
    cancellationConfirmedAt: timestamp("cancellation_confirmed_at", { withTimezone: true }),
    billingCompletedAt: timestamp("billing_completed_at", { withTimezone: true }),
    // 0394: перезапуск зависшей задачи. Параметры старта сохраняются, чтобы повторная задача
    // распознавалась так же (диаризация и прочее); NULL у задач, созданных до 0394, —
    // такие не перезапускаются. processing_seen_at — первый ответ сервиса «в работе»:
    // от него, а не от постановки в очередь сервиса, считается порог зависания.
    recognitionOptions: jsonb("recognition_options").$type<UnicaAsrAdvancedOptions | null>(),
    recognitionRestarts: integer("recognition_restarts").notNull().default(0),
    processingSeenAt: timestamp("processing_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    operationUniqueIdx: uniqueIndex("asr_completion_jobs_operation_unique_idx").on(table.operationId),
    requestOperationUniqueIdx: uniqueIndex("asr_completion_jobs_request_operation_unique_idx")
      .on(table.workspaceId, table.requestOperationId)
      .where(sql`${table.requestOperationId} IS NOT NULL`),
    idempotencyUniqueIdx: uniqueIndex("asr_completion_jobs_idempotency_unique_idx")
      .on(table.workspaceId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    statusNextRetryIdx: index("asr_completion_jobs_status_next_retry_idx").on(table.status, table.nextRetryAt, table.createdAt),
    statusUpdatedIdx: index("asr_completion_jobs_status_updated_idx").on(table.status, table.updatedAt),
    leaseIdx: index("asr_completion_jobs_lease_idx").on(table.status, table.leaseExpiresAt),
    chatIdx: index("asr_completion_jobs_chat_idx").on(table.chatId, table.createdAt),
    asrExecutionIdx: index("asr_completion_jobs_asr_execution_idx").on(table.asrExecutionId),
    asrExecutionNewUniqueIdx: uniqueIndex("asr_completion_jobs_asr_execution_new_unique_idx")
      .on(table.asrExecutionId)
      .where(sql`${table.requestOperationId} IS NOT NULL AND ${table.asrExecutionId} IS NOT NULL`),
    // 0260: FK-индекс под каскад удаления пространства (workspace_id).
    workspaceIdx: index("asr_completion_jobs_workspace_id_idx").on(table.workspaceId),
    // 0351: FK-индекс под каскад purge архивных ассистентов (он же анти-джойн janitor).
    agentIdx: index("asr_completion_jobs_agent_idx").on(table.agentId),
    // 0351: SET NULL от transcripts/chat_messages внутри каскада чата.
    transcriptIdx: index("asr_completion_jobs_transcript_idx")
      .on(table.transcriptId)
      .where(sql`${table.transcriptId} IS NOT NULL`),
    transcriptMessageIdx: index("asr_completion_jobs_transcript_message_idx")
      .on(table.transcriptMessageId)
      .where(sql`${table.transcriptMessageId} IS NOT NULL`),
  }),
);

export type AsrCompletionJob = typeof asrCompletionJobs.$inferSelect;
export type AsrCompletionJobInsert = typeof asrCompletionJobs.$inferInsert;

export const asrCompletionJobActions = pgTable(
  "asr_completion_job_actions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    asrCompletionJobId: uuid("asr_completion_job_id")
      .notNull()
      .references(() => asrCompletionJobs.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    transcriptId: varchar("transcript_id").references(() => transcripts.id, { onDelete: "set null" }),
    transcriptMessageId: varchar("transcript_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    sequenceIndex: integer("sequence_index").notNull(),
    actionId: varchar("action_id").notNull(),
    actionLabel: text("action_label").notNull(),
    placement: text("placement").notNull().default("canvas"),
    status: text("status").$type<AsrCompletionJobActionStatus>().notNull().default("pending"),
    agentActionRunId: uuid("agent_action_run_id").references(() => agentActionRuns.id, { onDelete: "set null" }),
    statusMessageId: varchar("status_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    documentId: uuid("document_id"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    jobSequenceUniqueIdx: uniqueIndex("asr_completion_job_actions_job_sequence_unique_idx").on(
      table.asrCompletionJobId,
      table.sequenceIndex,
    ),
    jobStatusIdx: index("asr_completion_job_actions_job_status_idx").on(table.asrCompletionJobId, table.status),
    runIdx: index("asr_completion_job_actions_run_idx").on(table.agentActionRunId),
    transcriptIdx: index("asr_completion_job_actions_transcript_idx").on(table.transcriptId),
    // 0260: FK-индекс под каскад удаления пространства (workspace_id).
    workspaceIdx: index("asr_completion_job_actions_workspace_id_idx").on(table.workspaceId),
    // 0350: FK-индекс под каскад удаления чата (chat_id).
    chatIdx: index("asr_completion_job_actions_chat_idx").on(table.chatId),
    // 0351: FK-индекс под каскад purge архивных ассистентов.
    agentIdx: index("asr_completion_job_actions_agent_idx").on(table.agentId),
    // 0351: SET NULL от chat_messages стреляет на каждое сообщение каскада чата.
    statusMessageIdx: index("asr_completion_job_actions_status_message_idx")
      .on(table.statusMessageId)
      .where(sql`${table.statusMessageId} IS NOT NULL`),
    transcriptMessageIdx: index("asr_completion_job_actions_transcript_message_idx")
      .on(table.transcriptMessageId)
      .where(sql`${table.transcriptMessageId} IS NOT NULL`),
  }),
);

export type AsrCompletionJobAction = typeof asrCompletionJobActions.$inferSelect;
export type AsrCompletionJobActionInsert = typeof asrCompletionJobActions.$inferInsert;
export type KnowledgeBaseRagRequest = typeof knowledgeBaseRagRequests.$inferSelect;
export type KnowledgeBaseRagRequestInsert = typeof knowledgeBaseRagRequests.$inferInsert;
export type KnowledgeBaseSearchSettingsRow = typeof knowledgeBaseSearchSettings.$inferSelect;
export type KnowledgeBaseSearchSettingsInsert = typeof knowledgeBaseSearchSettings.$inferInsert;
export type KnowledgeBaseAskAiRun = typeof knowledgeBaseAskAiRuns.$inferSelect;
export type KnowledgeBaseAskAiRunInsert = typeof knowledgeBaseAskAiRuns.$inferInsert;
export type RagArenaBenchmarkRecord = typeof ragArenaBenchmarks.$inferSelect;
export type RagArenaBenchmarkInsertRecord = typeof ragArenaBenchmarks.$inferInsert;
export type RagArenaCaseRecord = typeof ragArenaCases.$inferSelect;
export type RagArenaCaseInsertRecord = typeof ragArenaCases.$inferInsert;
export type RagArenaExperimentRecord = typeof ragArenaExperiments.$inferSelect;
export type RagArenaExperimentInsertRecord = typeof ragArenaExperiments.$inferInsert;
export type RagArenaExperimentResultRecord = typeof ragArenaExperimentResults.$inferSelect;
export type RagArenaExperimentResultInsertRecord = typeof ragArenaExperimentResults.$inferInsert;
export type KnowledgeDocumentIndexRevisionRecord =
  typeof knowledgeDocumentIndexRevisions.$inferSelect;
export type KnowledgeDocumentIndexRevisionInsert =
  typeof knowledgeDocumentIndexRevisions.$inferInsert;
export type KnowledgeDocumentChunkSet = typeof knowledgeDocumentChunkSets.$inferSelect;
export type KnowledgeDocumentChunkSetInsert = typeof knowledgeDocumentChunkSets.$inferInsert;
export type KnowledgeDocumentChunkItem = typeof knowledgeDocumentChunkItems.$inferSelect;
export type KnowledgeDocumentChunkItemInsert = typeof knowledgeDocumentChunkItems.$inferInsert;
export type Action = typeof actions.$inferSelect;
export type ActionInsert = typeof actions.$inferInsert;
export type ActionExecution = typeof actionExecutions.$inferSelect;
export type ActionExecutionInsert = typeof actionExecutions.$inferInsert;
export type AgentActionRun = typeof agentActionRuns.$inferSelect;
export type AgentActionRunInsert = typeof agentActionRuns.$inferInsert;
export type AsrCompletionJobActionRecord = typeof asrCompletionJobActions.$inferSelect;
export type AsrCompletionJobActionInsertRecord = typeof asrCompletionJobActions.$inferInsert;
export type AgentAction = typeof agentActions.$inferSelect;
export type AgentActionInsert = typeof agentActions.$inferInsert;

/**
 * Журнал блокировок: отказы операции по нехватке кредитов пространства (27.11.2026). Поля `limit_*`,
 * `usage_snapshot`, `upgrade_available`, `is_soft` остались от удалённых тарифных лимитов и новыми
 * записями не заполняются.
 */
export const guardBlockEvents = pgTable(
  "guard_block_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    operationType: text("operation_type").notNull(),
    resourceType: text("resource_type").notNull(),
    reasonCode: text("reason_code").notNull(),
    message: text("message").notNull(),
    upgradeAvailable: boolean("upgrade_available").notNull().default(false),
    limitKey: text("limit_key"),
    limitCurrent: doublePrecision("limit_current"),
    limitValue: doublePrecision("limit_value"),
    limitUnit: text("limit_unit"),
    expectedCost: jsonb("expected_cost"),
    usageSnapshot: jsonb("usage_snapshot"),
    meta: jsonb("meta"),
    requestId: text("request_id"),
    actorType: text("actor_type"),
  actorId: text("actor_id"),
  isSoft: boolean("is_soft").notNull().default(false),
  /** Сколько кредитов (в сотых) требовала операция. */
  requiredCents: bigint("required_cents", { mode: "number" }),
  /** Сколько было на балансе в момент отказа. */
  availableCents: bigint("available_cents", { mode: "number" }),
  /** Ближайшее пополнение по тарифу; null — пополнения нет. */
  resetsAt: timestamp("resets_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceIdx: index("guard_block_events_workspace_idx").on(table.workspaceId, table.createdAt),
    createdIdx: index("guard_block_events_created_idx").on(table.createdAt),
  }),
);

export type GuardBlockEvent = typeof guardBlockEvents.$inferSelect;
export type GuardBlockEventInsert = typeof guardBlockEvents.$inferInsert;

export const tariffPlans = pgTable(
  "tariff_plans",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    shortDescription: text("short_description"),
    sortOrder: integer("sort_order").notNull().default(0),
    includedCreditsAmount: integer("included_credits_amount").notNull().default(0),
    includedCreditsPeriod: text("included_credits_period").notNull().default("monthly"),
    isDefault: boolean("is_default").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    defaultPlanUnique: uniqueIndex("tariff_plans_default_unique")
      .on(table.isDefault)
      .where(sql`is_default = true`),
  }),
);

export const tariffLimits = pgTable(
  "tariff_limits",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    planId: varchar("plan_id")
      .notNull()
      .references(() => tariffPlans.id, { onDelete: "cascade" }),
    limitKey: text("limit_key").notNull(),
    unit: text("unit").notNull(),
    limitValue: doublePrecision("limit_value"),
    isEnabled: boolean("is_enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    planIdx: index("tariff_limits_plan_idx").on(table.planId),
    planKeyIdx: index("tariff_limits_plan_key_idx").on(table.planId, table.limitKey),
    planKeyUnique: uniqueIndex("tariff_limits_plan_key_unique").on(table.planId, table.limitKey),
  }),
);

export type TariffPlan = typeof tariffPlans.$inferSelect;
export type TariffPlanInsert = typeof tariffPlans.$inferInsert;
export type TariffLimit = typeof tariffLimits.$inferSelect;
export type TariffLimitInsert = typeof tariffLimits.$inferInsert;

export const workspaceCreditAccounts = pgTable("workspace_credit_accounts", {
  workspaceId: varchar("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  currentBalance: bigint("current_balance", { mode: "number" }).notNull().default(0),
  // Облако (0515): оплаченный остаток — переведённые кабинетом рубли в копейках. Меняют только external_topup,
  // external_withdraw и оплаченная часть списания; не разность «баланс минус бонусы». В коробке всегда 0.
  paidBalance: bigint("paid_balance", { mode: "number" }).notNull().default(0),
  nextTopUpAt: timestamp("next_top_up_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  paidBalanceCheck: check(
    "workspace_credit_accounts_paid_balance_check",
    sql`${table.paidBalance} >= 0 AND (${table.paidBalance} = 0 OR ${table.paidBalance} <= ${table.currentBalance})`,
  ),
}));

export const workspaceCreditLedger = pgTable(
  "workspace_credit_ledger",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    amountDelta: bigint("amount_delta", { mode: "number" }).notNull(),
    entryType: text("entry_type").notNull(),
    creditType: text("credit_type").notNull().default("subscription"),
    reason: text("reason"),
    sourceRef: text("source_ref").notNull(),
    planId: varchar("plan_id"),
    planCode: text("plan_code"),
    subscriptionId: text("subscription_id"),
    period: text("period"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    sourceUnique: uniqueIndex("workspace_credit_ledger_source_uq").on(table.workspaceId, table.entryType, table.sourceRef),
    workspaceIdx: index("workspace_credit_ledger_workspace_idx").on(table.workspaceId, table.occurredAt),
  }),
);

/**
 * Бонусный пакет кредитов (0463, #261): сумма, крайний срок использования, причина. Тратится до своего срока
 * и не сгорает при ежемесячном пополнении. current_balance счёта включает остатки открытых пакетов;
 * подписочная часть = current_balance − сумма remaining_cents открытых пакетов. Кто начислил — снимком.
 */
export const workspaceCreditGrantCloseReasons = ["expired", "revoked"] as const;
export type WorkspaceCreditGrantCloseReason = (typeof workspaceCreditGrantCloseReasons)[number];

export const workspaceCreditGrants = pgTable(
  "workspace_credit_grants",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    remainingCents: bigint("remaining_cents", { mode: "number" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    reason: text("reason").notNull(),
    grantedByUserId: varchar("granted_by_user_id"),
    grantedByEmail: text("granted_by_email"),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedReason: varchar("closed_reason", { length: 16 }).$type<WorkspaceCreditGrantCloseReason>(),
    closedByUserId: varchar("closed_by_user_id"),
    // Облако (0515): id пакета в личном кабинете — повтор команды не создаёт второй пакет.
    externalRef: varchar("external_ref", { length: 255 }),
  },
  (table) => ({
    externalRefUnique: uniqueIndex("workspace_credit_grants_external_ref_uq")
      .on(table.workspaceId, table.externalRef)
      .where(sql`"external_ref" IS NOT NULL`),
    openIdx: index("workspace_credit_grants_open_idx").on(table.workspaceId, table.expiresAt).where(sql`"closed_at" IS NULL`),
    expiryIdx: index("workspace_credit_grants_expiry_idx").on(table.expiresAt).where(sql`"closed_at" IS NULL`),
    amountCheck: check(
      "workspace_credit_grants_amount_check",
      sql`${table.amountCents} > 0 AND ${table.remainingCents} >= 0 AND ${table.remainingCents} <= ${table.amountCents}`,
    ),
    closedReasonCheck: check(
      "workspace_credit_grants_closed_reason_check",
      sql`${table.closedReason} IS NULL OR ${table.closedReason} IN ('expired', 'revoked')`,
    ),
  }),
);

export type WorkspaceCreditGrant = typeof workspaceCreditGrants.$inferSelect;

export type WorkspaceCreditAccount = typeof workspaceCreditAccounts.$inferSelect;

export type WorkspaceCreditAccountInsert = typeof workspaceCreditAccounts.$inferInsert;
export type WorkspaceCreditLedgerEntry = typeof workspaceCreditLedger.$inferSelect;
export type WorkspaceCreditLedgerInsert = typeof workspaceCreditLedger.$inferInsert;

// --- Knowledge Document Images ---

export const knowledgeDocumentImages = pgTable(
  "knowledge_document_images",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    documentId: varchar("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    versionId: varchar("version_id")
      .notNull()
      .references(() => knowledgeDocumentVersions.id, { onDelete: "cascade" }),
    // Общий ingest-asset объявлен ниже; FK создаётся миграцией, как у других forward refs.
    sourceAssetId: uuid("source_asset_id"),

    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    originalIndex: integer("original_index").notNull(),

    pageNumber: integer("page_number"),
    positionOffset: integer("position_offset"),

    width: integer("width").notNull(),
    height: integer("height").notNull(),
    mimeType: varchar("mime_type", { length: 50 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),

    storageBucket: varchar("storage_bucket", { length: 255 }).notNull(),
    storageKey: varchar("storage_key", { length: 500 }).notNull(),

    caption: text("caption"),
    captionModel: varchar("caption_model", { length: 100 }),
    captionGeneratedAt: timestamp("caption_generated_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    versionHashUnique: uniqueIndex("kdi_version_content_hash_uq").on(
      table.versionId,
      table.contentHash,
    ),
    documentIdx: index("kdi_document_id_idx").on(table.documentId),
    baseIdx: index("kdi_base_id_idx").on(table.baseId),
    sourceAssetIdx: index("kdi_source_asset_id_idx").on(table.sourceAssetId),
  }),
);

export type KnowledgeDocumentImage = typeof knowledgeDocumentImages.$inferSelect;
export type KnowledgeDocumentImageInsert = typeof knowledgeDocumentImages.$inferInsert;

// ─────────────────────────────────────────────────────────────────────────────
// Workflow Domain Foundation (Release 1.70 / Epic 1)
// ─────────────────────────────────────────────────────────────────────────────

export const workflowDefinitions = pgTable(
  "workflow_definitions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    kind: varchar("kind", { length: 32 }).$type<(typeof workflowDefinitionKinds)[number]>().notNull(),
    scopeKind: varchar("scope_kind", { length: 32 }).$type<(typeof workflowDefinitionScopeKinds)[number]>().notNull(),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 32 }).$type<(typeof workflowDefinitionStatuses)[number]>().notNull().default("draft"),
    title: text("title").notNull(),
    description: text("description"),
    schemaVersion: integer("schema_version").notNull().default(1),
    draftEditorDocument: jsonb("draft_editor_document").$type<Record<string, unknown>>().notNull().default({}),
    draftWorkflowDocument: jsonb("draft_workflow_document").$type<Record<string, unknown>>().notNull().default({}),
    draftRevision: integer("draft_revision").notNull().default(1),
    currentPublishedVersionId: uuid("current_published_version_id"),
    currentPublishedVersionNo: integer("current_published_version_no"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    templateSource: varchar("template_source", { length: 32 }).$type<(typeof workflowTemplateSources)[number] | null>(),
    systemTemplateKey: varchar("system_template_key", { length: 255 }),
    managedReleaseTag: varchar("managed_release_tag", { length: 255 }),
    managedByBundleVersion: varchar("managed_by_bundle_version", { length: 255 }),
    // Провенанс сборки (Сборки v2, по образцу actions): сценарий материализован установкой
    // сборки. originRef — логическая идентичность "build:<buildId>@workflow:main";
    // originContentHash — sha256 поведенческого снимка версии автора; managedByBuild=true
    // блокирует правки/публикацию у получателя (reference-режим, лок 423); locallyModified —
    // защитный флаг на случай обхода лока (резолвер обновлений не затирает такие копии).
    originRef: varchar("origin_ref", { length: 255 }),
    originContentHash: varchar("origin_content_hash", { length: 128 }),
    sourceBuildId: varchar("source_build_id", { length: 255 }),
    sourceBuildVersion: varchar("source_build_version", { length: 100 }),
    managedByBuild: boolean("managed_by_build").notNull().default(false),
    locallyModified: boolean("locally_modified").notNull().default(false),
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    scopeStatusUpdatedIdx: index("workflow_definitions_scope_status_updated_idx").on(
      table.scopeKind,
      table.status,
      table.updatedAt,
    ),
    workspaceKindStatusUpdatedIdx: index("workflow_definitions_workspace_kind_status_updated_idx").on(
      table.workspaceId,
      table.kind,
      table.status,
      table.updatedAt,
    ),
    publishedVersionIdx: index("workflow_definitions_published_version_idx").on(table.currentPublishedVersionId),
    systemTemplateKeyUniqueIdx: uniqueIndex("workflow_definitions_system_template_key_uq").on(table.systemTemplateKey),
    // Частичный индекс идентичности managed-сценариев: lookup резолвера сборок по (workspace, originRef).
    originRefIdx: index("workflow_definitions_origin_ref_idx")
      .on(table.workspaceId, table.originRef)
      .where(sql`origin_ref IS NOT NULL`),
  }),
);

export type WorkflowDefinition = typeof workflowDefinitions.$inferSelect;
export type WorkflowDefinitionInsert = typeof workflowDefinitions.$inferInsert;

export const workflowDefinitionVersions = pgTable(
  "workflow_definition_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    definitionId: uuid("definition_id")
      .notNull()
      .references(() => workflowDefinitions.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    editorDocument: jsonb("editor_document").$type<Record<string, unknown>>().notNull(),
    workflowDocument: jsonb("workflow_document").$type<Record<string, unknown>>().notNull(),
    releaseNote: text("release_note"),
    changeSummary: jsonb("change_summary").$type<Record<string, unknown>>().notNull().default({}),
    langgraphCompatibility: jsonb("langgraph_compatibility").$type<Record<string, unknown>>().notNull().default({}),
    bundleManifest: jsonb("bundle_manifest").$type<Record<string, unknown>>().notNull().default({}),
    publishedByUserId: varchar("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    definitionVersionUniqueIdx: uniqueIndex("workflow_definition_versions_definition_version_uq").on(
      table.definitionId,
      table.versionNo,
    ),
    definitionPublishedIdx: index("workflow_definition_versions_definition_published_idx").on(
      table.definitionId,
      table.publishedAt,
    ),
  }),
);

export type WorkflowDefinitionVersion = typeof workflowDefinitionVersions.$inferSelect;
export type WorkflowDefinitionVersionInsert = typeof workflowDefinitionVersions.$inferInsert;

export const customNodeLibraries = pgTable(
  "custom_node_libraries",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    slug: varchar("slug", { length: 255 }).notNull(),
    description: text("description"),
    status: varchar("status", { length: 32 }).$type<CustomNodeLibraryStatus>().notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    slugUniqueIdx: uniqueIndex("custom_node_libraries_slug_uq").on(table.slug),
    statusSortIdx: index("custom_node_libraries_status_sort_idx").on(table.status, table.sortOrder),
  }),
);

export type CustomNodeLibrary = typeof customNodeLibraries.$inferSelect;
export type CustomNodeLibraryInsert = typeof customNodeLibraries.$inferInsert;

export const customNodeDefinitions = pgTable(
  "custom_node_definitions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    libraryId: uuid("library_id")
      .notNull()
      .references(() => customNodeLibraries.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 255 }).notNull(),
    name: text("name").notNull(),
    description: text("description"),
    status: varchar("status", { length: 32 }).$type<CustomNodeDefinitionStatus>().notNull().default("draft"),
    currentPublishedVersionId: uuid("current_published_version_id"),
    draftSourceCode: text("draft_source_code").notNull().default("return input;"),
    draftInputSchema: jsonb("draft_input_schema").$type<JsonObject>().notNull().default(sql`'{"type":"object","additionalProperties":true}'::jsonb`),
    draftOutputSchema: jsonb("draft_output_schema").$type<JsonObject>().notNull().default(sql`'{"type":"object","additionalProperties":true}'::jsonb`),
    draftRuntimeConfig: jsonb("draft_runtime_config").$type<CustomNodeRuntimeConfig>().notNull().default(sql`'{"language":"javascript","timeoutMs":1000,"sourceSizeLimitBytes":50000,"inputSizeLimitBytes":262144,"outputSizeLimitBytes":262144}'::jsonb`),
    draftRevision: integer("draft_revision").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    libraryKeyUniqueIdx: uniqueIndex("custom_node_definitions_library_key_uq").on(table.libraryId, table.key),
    libraryStatusIdx: index("custom_node_definitions_library_status_idx").on(table.libraryId, table.status),
    publishedVersionIdx: index("custom_node_definitions_published_version_idx").on(table.currentPublishedVersionId),
  }),
);

export type CustomNodeDefinition = typeof customNodeDefinitions.$inferSelect;
export type CustomNodeDefinitionInsert = typeof customNodeDefinitions.$inferInsert;

export const customNodeVersions = pgTable(
  "custom_node_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    nodeDefinitionId: uuid("node_definition_id")
      .notNull()
      .references(() => customNodeDefinitions.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    sourceCode: text("source_code").notNull(),
    inputSchema: jsonb("input_schema").$type<JsonObject>().notNull(),
    outputSchema: jsonb("output_schema").$type<JsonObject>().notNull(),
    runtimeConfig: jsonb("runtime_config").$type<CustomNodeRuntimeConfig>().notNull(),
    sourceHash: varchar("source_hash", { length: 64 }).notNull(),
    publishedByUserId: varchar("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    definitionVersionUniqueIdx: uniqueIndex("custom_node_versions_definition_version_uq").on(
      table.nodeDefinitionId,
      table.versionNo,
    ),
    definitionPublishedIdx: index("custom_node_versions_definition_published_idx").on(
      table.nodeDefinitionId,
      table.publishedAt,
    ),
    sourceHashIdx: index("custom_node_versions_source_hash_idx").on(table.sourceHash),
  }),
);

export type CustomNodeVersion = typeof customNodeVersions.$inferSelect;
export type CustomNodeVersionInsert = typeof customNodeVersions.$inferInsert;

export const workflowStatusTemplates = pgTable(
  "workflow_status_templates",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    template: text("template").notNull(),
    allowedNodeKinds: text("allowed_node_kinds")
      .array()
      .$type<WorkflowStatusTemplateAllowedNodeKind[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    activeUpdatedIdx: index("workflow_status_templates_active_updated_idx").on(table.isActive, table.updatedAt),
    allowedNodeKindsIdx: index("workflow_status_templates_allowed_node_kinds_idx").using(
      "gin",
      table.allowedNodeKinds,
    ),
    nameUniqueIdx: uniqueIndex("workflow_status_templates_name_uq").on(sql`lower(${table.name})`),
  }),
);

export type WorkflowStatusTemplate = typeof workflowStatusTemplates.$inferSelect;
export type WorkflowStatusTemplateInsert = typeof workflowStatusTemplates.$inferInsert;

export const workflowAuditLog = pgTable(
  "workflow_audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    definitionId: uuid("definition_id")
      .notNull()
      .references(() => workflowDefinitions.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    actorId: varchar("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 50 }).$type<(typeof workflowAuditActions)[number]>().notNull(),
    versionId: uuid("version_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    createdAtIdx: index("workflow_audit_log_created_at_idx").on(table.createdAt),
    workspaceCreatedAtIdx: index("workflow_audit_log_workspace_created_at_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    definitionCreatedAtIdx: index("workflow_audit_log_definition_created_at_idx").on(
      table.definitionId,
      table.createdAt,
    ),
  }),
);

export type WorkflowAuditLog = typeof workflowAuditLog.$inferSelect;
export type WorkflowAuditLogInsert = typeof workflowAuditLog.$inferInsert;

export const agentWorkflowRuns = pgTable(
  "agent_workflow_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    userMessageId: varchar("user_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    workflowDefinitionId: uuid("workflow_definition_id")
      .notNull()
      .references(() => workflowDefinitions.id, { onDelete: "restrict" }),
      // null — только у отладочного прогона черновика без опубликованной версии (миграция 0437, CHECK
      // assistant_workflow_runs_version_or_debug_chk): он исполняет замороженный бандл сессии отладки.
      resolvedWorkflowVersionId: uuid("resolved_workflow_version_id")
        .references(() => workflowDefinitionVersions.id, { onDelete: "restrict" }),
      resolvedWorkflowVersionNo: integer("resolved_workflow_version_no"),
      workflowContentHash: varchar("workflow_content_hash", { length: 64 }).notNull(),
      dispatchSource: varchar("dispatch_source", { length: 64 })
        .$type<AgentWorkflowRunDispatchSource>()
        .notNull()
        .default("agent_execution"),
      enqueueKey: varchar("enqueue_key", { length: 200 }),
      enqueuePayloadHash: varchar("enqueue_payload_hash", { length: 64 }),
      status: varchar("status", { length: 32 }).$type<AgentWorkflowRunStatus>().notNull().default("queued"),
    queuePosition: integer("queue_position").notNull().default(1),
    queueKey: varchar("queue_key", { length: 255 }),
    inputEnvelope: jsonb("input_envelope").$type<Record<string, unknown>>().notNull().default({}),
    runtimeState: jsonb("runtime_state").$type<Record<string, unknown>>().notNull().default({}),
    currentStepId: varchar("current_step_id", { length: 255 }),
    waitingNodeId: varchar("waiting_node_id", { length: 255 }),
    wakeAt: timestamp("wake_at", { withTimezone: true }),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: varchar("locked_by", { length: 255 }),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    errorCode: varchar("error_code", { length: 255 }),
    errorMessage: text("error_message"),
    // Тело ответа для sync-вебхука: { source: "final_text", result } или захват узла respond_webhook
    // ({ source: "respond_node", statusCode, headers, body }). Читается публичным sync-обработчиком.
    responsePayload: jsonb("response_payload").$type<Record<string, unknown>>(),
    // Дебаг-сессия step-debug (0287). БЕЗ FK на workflow_debug_sessions: таблицей прогонов владеет
    // workflow-рантайм, сессиями — кластер дефиниций монолита (готовность к schema-per-service,
    // прецедент bundle_snapshots/0285). Осиротевшая ссылка безвредна — уборка на janitor.
    debugSessionId: uuid("debug_session_id"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    chatStatusQueueIdx: index("agent_workflow_runs_chat_status_queue_idx").on(
      table.chatId,
      table.status,
      table.queuePosition,
      table.createdAt,
    ),
    enqueueKeyUnique: uniqueIndex("agent_workflow_runs_enqueue_key_unique").on(table.workspaceId, table.enqueueKey).where(sql`${table.enqueueKey} IS NOT NULL`),
    statusWakeIdx: index("agent_workflow_runs_status_wake_idx").on(
      table.status,
      table.wakeAt,
      table.createdAt,
    ),
    statusLeaseIdx: index("agent_workflow_runs_status_lease_idx").on(
      table.status,
      table.lastHeartbeatAt,
      table.lockedAt,
      table.queuePosition,
      table.createdAt,
    ),
    agentCreatedIdx: index("agent_workflow_runs_agent_created_idx").on(table.agentId, table.createdAt),
    resolvedVersionIdx: index("agent_workflow_runs_resolved_version_idx").on(table.resolvedWorkflowVersionId),
    queueKeyStatusIdx: index("agent_workflow_runs_queue_key_status_idx").on(table.queueKey, table.status),
    // 0351: SET NULL от chat_messages стреляет на каждое сообщение каскада чата.
    userMessageIdx: index("agent_workflow_runs_user_message_idx")
      .on(table.userMessageId)
      .where(sql`${table.userMessageId} IS NOT NULL`),
    // 0261: композит под листинг истории ранов определения (workspace_id + workflow_definition_id +
    // created_at DESC, listWorkflowRunsForDefinition). Ведущий workspace_id покрывает и FK-каскад
    // удаления пространства → заменяет одиночный workspace_id-индекс из 0260 (тот дропнут в 0261).
    workspaceWorkflowCreatedIdx: index("agent_workflow_runs_workspace_workflow_created_idx").on(
      table.workspaceId,
      table.workflowDefinitionId,
      table.createdAt,
    ),
    // 0287: выборка прогонов дебаг-сессии (step-debug), частичная по непустому debug_session_id.
    debugSessionCreatedIdx: index("agent_workflow_runs_debug_session_created_idx")
      .on(table.debugSessionId, table.createdAt)
      .where(sql`"debug_session_id" IS NOT NULL`),
    // 0514: отбор уборщика «Завершённые запуски сценариев» и обнуления шагов — по времени завершения.
    finishedAtIdx: index("agent_workflow_runs_finished_at_idx")
      .on(table.finishedAt)
      .where(sql`"finished_at" IS NOT NULL`),
  }),
);

export type AgentWorkflowRun = typeof agentWorkflowRuns.$inferSelect;
export type AgentWorkflowRunInsert = typeof agentWorkflowRuns.$inferInsert;

// Снапшот скомпилированного бандла прогона (миграция 0285). Ключ (resolvedWorkflowVersionId, contentHash):
// персистится на enqueue, воркер читает IR/workflowJson ЛОКАЛЬНО — без definition-port (декаплинг
// workflow-микросервиса, контракт §«Форма доставки IR»). БЕЗ FK на версии: рантайм не зависит от кластера
// дефиниций (готовность к schema-per-service). Опубликованные версии иммутабельны → ключ стабилен.
export const agentWorkflowBundleSnapshots = pgTable(
  "agent_workflow_bundle_snapshots",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    resolvedWorkflowVersionId: uuid("resolved_workflow_version_id").notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    // Документы бандла — как прочие jsonb-блобы домена (inputEnvelope/runtimeState): в схеме
    // Record<string, unknown>, типизация WorkflowJsonV1/WorkflowIrV1 — на границе сервиса.
    workflowJson: jsonb("workflow_json").$type<Record<string, unknown>>().notNull(),
    ir: jsonb("ir").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    versionHashUniq: uniqueIndex("agent_workflow_bundle_snapshots_version_hash_uniq").on(
      table.resolvedWorkflowVersionId,
      table.contentHash,
    ),
  }),
);

export type AgentWorkflowBundleSnapshot = typeof agentWorkflowBundleSnapshots.$inferSelect;

// ─────────────────────────────────────────────────────────────────────────────
// Step-debug: дебаг-сессии и пины (0287, roadmap D1)
// ─────────────────────────────────────────────────────────────────────────────

export const workflowDebugSessionStatuses = [
  // armed — сессия ждёт author-driven вызов; capturing — CAS-переход на время enqueue захвата;
  // active — вызов захвачен (capturedRunId); published/discarded/expired — терминальные.
  "armed",
  "capturing",
  "active",
  "published",
  "discarded",
  "expired",
] as const;
export type WorkflowDebugSessionStatus = (typeof workflowDebugSessionStatuses)[number];

// Эфемерная дебаг-сессия step-debug: снимок черновика (editorDocument + скомпилированный бандл)
// + арминг захвата реального входа. Владелец — кластер дефиниций монолита (arm компилирует через
// compileWorkflowDraft); рантайм-сервис ссылается на неё только по id прогона (runs.debug_session_id).
// expires_at несёт ДВА разных таймаута по фазе жизни (0292): до захвата — ожидание вызова
// (armTtlSeconds), после — скользящая жизнь сессии (sessionTtlSeconds, продлевается активностью).
// Протухшие закрывает sweeper (D6.3), до него — ленивый expired-статус читателей.
export const workflowDebugSessions = pgTable(
  "workflow_debug_sessions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    workflowDefinitionId: uuid("workflow_definition_id")
      .notNull()
      .references(() => workflowDefinitions.id, { onDelete: "cascade" }),
    // Author-driven захват: ловим ТОЛЬКО вызовы этого пользователя (обычные юзеры не задеты).
    authorUserId: varchar("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 32 })
      .$type<WorkflowDebugSessionStatus>()
      .notNull()
      .default("armed"),
    armedAt: timestamp("armed_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // Сужение захвата: { channel?: 'chat'|'webhook', assistantId?: string }. Пустой объект = любой
    // author-driven вызов этой дефиниции.
    captureFilter: jsonb("capture_filter").$type<Record<string, unknown>>().notNull().default({}),
    // Пауза перед входным узлом захваченного прогона (обработка движком — D2; в D1 поле контрактное).
    pauseBeforeEntry: boolean("pause_before_entry").notNull().default(true),
    // БЕЗ FK на assistant_workflow_runs: прогонами владеет workflow-рантайм (schema-per-service).
    capturedRunId: uuid("captured_run_id"),
    // Захваченный прогон освобождён (отменён в рантайме) при закрытии сессии — 0292. Пока NULL, а
    // сессия терминальна, прогон считается неосвобождённым: reaper sweeper'а повторит отмену
    // (идемпотентно, без чтения чужой таблицы прогонов).
    capturedRunReleasedAt: timestamp("captured_run_released_at", { withTimezone: true }),
    // Снимок черновика на момент arm: нормализованный editorDocument + скомпилированный бандл.
    // Дебаг-прогон исполняется по нему; ключ снапшота бандла = (реальная versionId, draftContentHash) —
    // hash черновика отличает его от опубликованного бандла, затенения нет (0285-дедуп безопасен).
    draftEditorDocument: jsonb("draft_editor_document").$type<Record<string, unknown>>().notNull(),
    draftWorkflowJson: jsonb("draft_workflow_json").$type<Record<string, unknown>>().notNull(),
    draftIrJson: jsonb("draft_ir_json").$type<Record<string, unknown>>().notNull(),
    draftContentHash: varchar("draft_content_hash", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceDefinitionStatusIdx: index("workflow_debug_sessions_workspace_definition_status_idx").on(
      table.workspaceId,
      table.workflowDefinitionId,
      table.status,
    ),
    // Для sweeper'а протухших armed-сессий (D6.3).
    statusExpiresIdx: index("workflow_debug_sessions_status_expires_idx").on(table.status, table.expiresAt),
  }),
);

export type WorkflowDebugSession = typeof workflowDebugSessions.$inferSelect;
export type WorkflowDebugSessionInsert = typeof workflowDebugSessions.$inferInsert;

// Per-session оверлей замороженных выходов узлов (= n8n pinData, roadmap D3). Live-прогоны эту
// таблицу НЕ читают никогда: оверлей грузится только при run.debug_session_id (структурная изоляция).
export const workflowDebugPins = pgTable(
  "workflow_debug_pins",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    debugSessionId: uuid("debug_session_id")
      .notNull()
      .references(() => workflowDebugSessions.id, { onDelete: "cascade" }),
    nodeId: varchar("node_id", { length: 255 }).notNull(),
    // Форма context.steps[nodeId] — подставляется движком вместо исполнения узла.
    pinnedOutput: jsonb("pinned_output").$type<Record<string, unknown>>().notNull().default({}),
    pinnedByUserId: varchar("pinned_by_user_id").references(() => users.id, { onDelete: "set null" }),
    // true = выход правился вручную (Edit output), а не заморожен из реального прогона.
    editable: boolean("editable").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    sessionNodeUniq: uniqueIndex("workflow_debug_pins_session_node_uq").on(table.debugSessionId, table.nodeId),
  }),
);

export type WorkflowDebugPin = typeof workflowDebugPins.$inferSelect;
export type WorkflowDebugPinInsert = typeof workflowDebugPins.$inferInsert;

export const agentWorkflowFormRequestStatuses = ["pending", "submitted", "expired", "cancelled"] as const;
export type AgentWorkflowFormRequestStatus = (typeof agentWorkflowFormRequestStatuses)[number];

export const agentWorkflowFormRequests = pgTable(
  "agent_workflow_form_requests",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentWorkflowRuns.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    userMessageId: varchar("user_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    nodeId: varchar("node_id", { length: 255 }).notNull(),
    stepId: varchar("step_id", { length: 255 }).notNull(),
    title: text("title"),
    description: text("description"),
    formSchema: jsonb("form_schema").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    initialPayload: jsonb("initial_payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    submittedPayload: jsonb("submitted_payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: varchar("status", { length: 32 })
      .$type<AgentWorkflowFormRequestStatus>()
      .notNull()
      .default("pending"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    submittedByUserId: varchar("submitted_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    workspaceStatusRequestedIdx: index("agent_workflow_forms_workspace_status_requested_idx").on(
      table.workspaceId,
      table.status,
      table.requestedAt,
    ),
    runStatusIdx: index("agent_workflow_forms_run_status_idx").on(table.runId, table.status),
    chatStatusIdx: index("agent_workflow_forms_chat_status_idx").on(table.chatId, table.status),
    // 0351: FK-индексы под каскад purge архивных ассистентов и SET NULL от chat_messages.
    agentIdx: index("agent_workflow_forms_agent_idx").on(table.agentId),
    userMessageIdx: index("agent_workflow_forms_user_message_idx")
      .on(table.userMessageId)
      .where(sql`${table.userMessageId} IS NOT NULL`),
  }),
);

export type AgentWorkflowFormRequest = typeof agentWorkflowFormRequests.$inferSelect;
export type AgentWorkflowFormRequestInsert = typeof agentWorkflowFormRequests.$inferInsert;

export const agentWorkflowContextRequestStatuses = ["pending", "submitted", "expired", "cancelled"] as const;
export type AgentWorkflowContextRequestStatus = (typeof agentWorkflowContextRequestStatuses)[number];

export const agentWorkflowContextRequests = pgTable(
  "agent_workflow_context_requests",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentWorkflowRuns.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    userMessageId: varchar("user_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    nodeId: varchar("node_id", { length: 255 }).notNull(),
    stepId: varchar("step_id", { length: 255 }).notNull(),
    acceptedTypes: jsonb("accepted_types")
      .$type<ContextRef["type"][]>()
      .notNull()
      .default(sql`'["knowledge_base","canvas_document"]'::jsonb`),
    question: text("question").notNull(),
    queryHint: text("query_hint"),
    submittedContextRefs: jsonb("submitted_context_refs").$type<ContextRef[]>().notNull().default(sql`'[]'::jsonb`),
    resolvedContextRefs: jsonb("resolved_context_refs")
      .$type<ResolvedContextRef[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: varchar("status", { length: 32 })
      .$type<AgentWorkflowContextRequestStatus>()
      .notNull()
      .default("pending"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    submittedByUserId: varchar("submitted_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    workspaceStatusRequestedIdx: index("agent_workflow_context_workspace_status_requested_idx").on(
      table.workspaceId,
      table.status,
      table.requestedAt,
    ),
    runStatusIdx: index("agent_workflow_context_run_status_idx").on(table.runId, table.status),
    chatStatusIdx: index("agent_workflow_context_chat_status_idx").on(table.chatId, table.status),
    // 0351: FK-индексы под каскад purge архивных ассистентов и SET NULL от chat_messages.
    agentIdx: index("agent_workflow_context_agent_idx").on(table.agentId),
    userMessageIdx: index("agent_workflow_context_user_message_idx")
      .on(table.userMessageId)
      .where(sql`${table.userMessageId} IS NOT NULL`),
  }),
);

export type AgentWorkflowContextRequest = typeof agentWorkflowContextRequests.$inferSelect;
export type AgentWorkflowContextRequestInsert = typeof agentWorkflowContextRequests.$inferInsert;

export const agentWorkflowRunSteps = pgTable(
  "agent_workflow_run_steps",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentWorkflowRuns.id, { onDelete: "cascade" }),
    sequenceNo: integer("sequence_no").notNull(),
    nodeId: varchar("node_id", { length: 255 }).notNull(),
    stepId: varchar("step_id", { length: 255 }).notNull(),
    nodeKind: varchar("node_kind", { length: 32 }).$type<(typeof workflowNodeKinds)[number]>().notNull(),
    status: varchar("status", { length: 32 }).$type<AgentWorkflowRunStepStatus>().notNull(),
    branchPortId: varchar("branch_port_id", { length: 255 }),
    // 0287: номер попытки узла в дебаг-прогоне (step-debug rerun); NULL = обычный (первичный) проход.
    attemptNo: integer("attempt_no"),
    inputPayload: jsonb("input_payload").$type<Record<string, unknown>>().notNull().default({}),
    outputPayload: jsonb("output_payload").$type<Record<string, unknown>>().notNull().default({}),
    errorCode: varchar("error_code", { length: 255 }),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    runSequenceUniqueIdx: uniqueIndex("agent_workflow_run_steps_run_sequence_uq").on(
      table.runId,
      table.sequenceNo,
    ),
    runNodeIdx: index("agent_workflow_run_steps_run_node_idx").on(table.runId, table.nodeId, table.createdAt),
  }),
);

export type AgentWorkflowRunStep = typeof agentWorkflowRunSteps.$inferSelect;
export type AgentWorkflowRunStepInsert = typeof agentWorkflowRunSteps.$inferInsert;

export const agentWorkflowRunEvents = pgTable(
  "agent_workflow_run_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentWorkflowRuns.id, { onDelete: "cascade" }),
    sequenceNo: integer("sequence_no").notNull(),
    nodeId: varchar("node_id", { length: 255 }),
    stepId: varchar("step_id", { length: 255 }),
    eventType: varchar("event_type", { length: 255 }).notNull(),
    phase: varchar("phase", { length: 32 }).$type<AgentWorkflowRunEventPhase>().notNull(),
    actorKind: varchar("actor_kind", { length: 32 }).$type<AgentWorkflowRunEventActorKind>().notNull(),
    visibility: varchar("visibility", { length: 32 })
      .$type<AgentWorkflowRunEventVisibility>()
      .notNull()
      .default("debug"),
    capabilityKey: varchar("capability_key", { length: 255 }),
    toolName: varchar("tool_name", { length: 255 }),
    retryReason: varchar("retry_reason", { length: 255 }),
    iconKey: varchar("icon_key", { length: 64 }),
    tone: varchar("tone", { length: 32 }),
    title: text("title").notNull().default(""),
    summary: text("summary"),
    metaPreview: jsonb("meta_preview").$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    createdAtIdx: index("agent_workflow_run_events_created_at_idx").on(table.createdAt),
    runSequenceUniqueIdx: uniqueIndex("agent_workflow_run_events_run_sequence_uq").on(
      table.runId,
      table.sequenceNo,
    ),
    runCreatedIdx: index("agent_workflow_run_events_run_created_idx").on(table.runId, table.createdAt),
    runVisibilityIdx: index("agent_workflow_run_events_run_visibility_idx").on(
      table.runId,
      table.visibility,
      table.createdAt,
    ),
  }),
);

export type AgentWorkflowRunEvent = typeof agentWorkflowRunEvents.$inferSelect;
export type AgentWorkflowRunEventInsert = typeof agentWorkflowRunEvents.$inferInsert;

export const agentProfileArtifacts = pgTable(
  "agent_profile_artifacts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => agentWorkflowRuns.id, { onDelete: "set null" }),
    stepId: varchar("step_id", { length: 255 }),
    nodeId: varchar("node_id", { length: 255 }),
    operationKey: varchar("operation_key", { length: 255 }).notNull(),
    inputHash: varchar("input_hash", { length: 128 }),
    mutationKind: varchar("mutation_kind", { length: 32 })
      .$type<AgentProfileArtifactMutationKind>()
      .notNull(),
    resourceType: varchar("resource_type", { length: 128 }).notNull(),
    resourceId: varchar("resource_id", { length: 255 }).notNull(),
    parentResourceType: varchar("parent_resource_type", { length: 128 }),
    parentResourceId: varchar("parent_resource_id", { length: 255 }),
    title: text("title").notNull().default(""),
    appPath: text("app_path"),
    appUrl: text("app_url"),
    beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
    afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown> | null>(),
    resultEntity: jsonb("result_entity").$type<Record<string, unknown> | null>(),
    cleanupStrategy: varchar("cleanup_strategy", { length: 32 })
      .$type<AgentProfileArtifactCleanupStrategy>()
      .notNull()
      .default("none"),
    cleanupInput: jsonb("cleanup_input").$type<Record<string, unknown>>().notNull().default({}),
    status: varchar("status", { length: 32 }).$type<AgentProfileArtifactStatus>().notNull().default("active"),
    cleanupError: text("cleanup_error"),
    cleanedAt: timestamp("cleaned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceChatStatusCreatedIdx: index("agent_profile_artifacts_ws_chat_status_created_idx").on(
      table.workspaceId,
      table.chatId,
      table.status,
      table.createdAt,
    ),
    runCreatedIdx: index("agent_profile_artifacts_run_created_idx").on(table.runId, table.createdAt),
    resourceIdx: index("agent_profile_artifacts_resource_idx").on(
      table.workspaceId,
      table.resourceType,
      table.resourceId,
    ),
    operationIdx: index("agent_profile_artifacts_operation_idx").on(table.operationKey, table.createdAt),
    // 0260: FK-индекс под каскад удаления чат-сессии (chat_id; в составном он 2-й после workspace_id).
    chatIdx: index("agent_profile_artifacts_chat_id_idx").on(table.chatId),
  }),
);

export type AgentProfileArtifact = typeof agentProfileArtifacts.$inferSelect;
export type AgentProfileArtifactInsert = typeof agentProfileArtifacts.$inferInsert;

// --- З-33 (волна 5): двухфазный lifecycle файловых артефактов агента (draft → commit) ---
// Терминальная операция не только рендерит файл, но и сразу публикует карточку в чат. При
// двухфазном режиме публикация откладывается: вложение создано, карточки нет — это и есть черновик.
// Платформа публикует его САМА в конце прогона, после всех проверок; черновик проигравшей попытки
// не публикуется вовсе (вместо плашки «заменено» на уже видимом файле).
export const agentArtifactDraftStatuses = ["draft", "committed", "discarded"] as const;
export type AgentArtifactDraftStatus = (typeof agentArtifactDraftStatuses)[number];

export const agentArtifactDrafts = pgTable(
  "agent_artifact_drafts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    // Вложение уже создано и лежит в хранилище — черновиком является именно НЕОПУБЛИКОВАННОСТЬ.
    attachmentId: varchar("attachment_id").notNull(),
    // Прогон-владелец. Без FK на assistant_workflow_runs: черновик обязан пережить удаление прогона,
    // иначе reaper потеряет из виду файл, который так и не был опубликован.
    runId: varchar("run_id", { length: 255 }),
    stepId: varchar("step_id", { length: 255 }),
    // Слот дедупликации З-31 = операция: две версии одного отчёта борются за один слот, PDF и XLSX —
    // за разные. Имя инструмента в рантайме санитайзится, поэтому слотом служит ключ операции.
    toolSlot: varchar("tool_slot", { length: 255 }),
    systemOperation: varchar("system_operation", { length: 255 }).notNull(),
    cardContent: text("card_content").notNull().default(""),
    cardMetadataExtra: jsonb("card_metadata_extra").$type<Record<string, unknown>>().notNull().default({}),
    status: varchar("status", { length: 32 }).$type<AgentArtifactDraftStatus>().notNull().default("draft"),
    messageId: varchar("message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    discardReason: varchar("discard_reason", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => ({
    runStatusIdx: index("agent_artifact_drafts_run_status_idx").on(table.runId, table.status),
    statusCreatedIdx: index("agent_artifact_drafts_status_created_idx").on(table.status, table.createdAt),
    attachmentIdx: index("agent_artifact_drafts_attachment_idx").on(table.attachmentId),
    chatIdx: index("agent_artifact_drafts_chat_idx").on(table.chatId),
    workspaceIdx: index("agent_artifact_drafts_workspace_idx").on(table.workspaceId),
    // 0351: SET NULL от chat_messages стреляет на каждое сообщение каскада чата.
    messageIdx: index("agent_artifact_drafts_message_idx")
      .on(table.messageId)
      .where(sql`${table.messageId} IS NOT NULL`),
  }),
);

export type AgentArtifactDraft = typeof agentArtifactDrafts.$inferSelect;
export type AgentArtifactDraftInsert = typeof agentArtifactDrafts.$inferInsert;

export const agentWorkflowApprovalRequests = pgTable(
  "agent_workflow_approval_requests",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentWorkflowRuns.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    userMessageId: varchar("user_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    nodeId: varchar("node_id", { length: 255 }).notNull(),
    stepId: varchar("step_id", { length: 255 }).notNull(),
    approvalRoleCode: varchar("approval_role_code", { length: 255 }).notNull(),
    status: varchar("status", { length: 32 })
      .$type<AgentWorkflowApprovalRequestStatus>()
      .notNull()
      .default("pending"),
    decisionComment: text("decision_comment"),
    requestPayload: jsonb("request_payload").$type<Record<string, unknown>>().notNull().default({}),
    decisionPayload: jsonb("decision_payload").$type<Record<string, unknown>>().notNull().default({}),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    dueAt: timestamp("due_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedByUserId: varchar("decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    workspaceStatusRequestedIdx: index("agent_workflow_approvals_workspace_status_requested_idx").on(
      table.workspaceId,
      table.status,
      table.requestedAt,
    ),
    runStatusIdx: index("agent_workflow_approvals_run_status_idx").on(table.runId, table.status),
    chatStatusIdx: index("agent_workflow_approvals_chat_status_idx").on(table.chatId, table.status),
    // 0351: FK-индексы под каскад purge архивных ассистентов и SET NULL от chat_messages.
    agentIdx: index("agent_workflow_approvals_agent_idx").on(table.agentId),
    userMessageIdx: index("agent_workflow_approvals_user_message_idx")
      .on(table.userMessageId)
      .where(sql`${table.userMessageId} IS NOT NULL`),
  }),
);

// Доступ выдаётся по решению конкретной карточки. NULL taskRunId — до закрытия чата.
export const agentChatGrants = pgTable("agent_chat_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  approvalId: uuid("approval_id").notNull().references(() => agentWorkflowApprovalRequests.id, { onDelete: "cascade" }),
  chatId: varchar("chat_id").notNull().references(() => chatSessions.id, { onDelete: "cascade" }),
  taskRunId: uuid("task_run_id").references(() => agentWorkflowRuns.id, { onDelete: "cascade" }),
  scopeHash: text("scope_hash").notNull(),
  label: text("label").notNull(),
}, (table) => ({
  approval: index("agent_chat_grants_approval_idx").on(table.approvalId),
  chatScope: uniqueIndex("agent_chat_grants_chat_scope_idx").on(table.chatId, table.scopeHash).where(sql`${table.taskRunId} IS NULL`),
  runScope: uniqueIndex("agent_chat_grants_run_scope_idx").on(table.taskRunId, table.scopeHash).where(sql`${table.taskRunId} IS NOT NULL`),
  chat: index("agent_chat_grants_chat_idx").on(table.chatId),
}));

export type AgentWorkflowApprovalRequest = typeof agentWorkflowApprovalRequests.$inferSelect;
export type AgentWorkflowApprovalRequestInsert = typeof agentWorkflowApprovalRequests.$inferInsert;

// ─────────────────────────────────────────────────────────────────────────────
// Plugins / Skills / Connections v1
// ─────────────────────────────────────────────────────────────────────────────

export const pluginRegistry = pgTable(
  "plugin_registry",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    icon: text("icon"),
    category: varchar("category", { length: 100 }),
    author: jsonb("author").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    permissions: jsonb("permissions").$type<JsonObject[]>().notNull().default(sql`'[]'::jsonb`),
    visibility: varchar("visibility", { length: 32 }).$type<PackageVisibility>().notNull().default("private"),
    status: varchar("status", { length: 32 }).$type<PackageStatus>().notNull().default("active"),
    source: varchar("source", { length: 32 }).$type<PackageSource>().notNull().default("local"),
    trustLevel: varchar("trust_level", { length: 32 }).$type<PluginTrustLevel>().notNull().default("trusted"),
    compatibility: jsonb("compatibility").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    latestVersion: varchar("latest_version", { length: 100 }),
    sourcePath: text("source_path"),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    statusIdx: index("plugin_registry_status_idx").on(table.status, table.updatedAt),
    sourceIdx: index("plugin_registry_source_idx").on(table.source, table.updatedAt),
  }),
);

export type PluginRegistryEntry = typeof pluginRegistry.$inferSelect;
export type PluginRegistryEntryInsert = typeof pluginRegistry.$inferInsert;

export const pluginVersions = pgTable(
  "plugin_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    pluginId: varchar("plugin_id", { length: 255 })
      .notNull()
      .references(() => pluginRegistry.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 100 }).notNull(),
    manifest: jsonb("manifest").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    sourcePath: text("source_path"),
    manifestHash: varchar("manifest_hash", { length: 128 }),
    isActive: boolean("is_active").notNull().default(true),
    publishedByUserId: varchar("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pluginVersionUniqueIdx: uniqueIndex("plugin_versions_plugin_version_uq").on(table.pluginId, table.version),
    pluginActiveIdx: index("plugin_versions_plugin_active_idx").on(table.pluginId, table.isActive, table.createdAt),
  }),
);

export type PluginVersion = typeof pluginVersions.$inferSelect;
export type PluginVersionInsert = typeof pluginVersions.$inferInsert;

export const skillRegistry = pgTable(
  "skill_registry",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    icon: text("icon"),
    category: varchar("category", { length: 100 }),
    author: jsonb("author").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    permissions: jsonb("permissions").$type<JsonObject[]>().notNull().default(sql`'[]'::jsonb`),
    visibility: varchar("visibility", { length: 32 }).$type<PackageVisibility>().notNull().default("private"),
    status: varchar("status", { length: 32 }).$type<PackageStatus>().notNull().default("active"),
    source: varchar("source", { length: 32 }).$type<PackageSource>().notNull().default("local"),
    compatibility: jsonb("compatibility").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    latestVersion: varchar("latest_version", { length: 100 }),
    sourcePath: text("source_path"),
    // Провенанс пользовательских скиллов (`source:'user'`). БЕЗ FK — loose coupling под будущий вынос в
    // Catalog-сервис (зеркало builds.sourceWorkspaceId/originUserId). NULL = системный/глобальный скилл.
    sourceWorkspaceId: varchar("source_workspace_id"),
    originUserId: varchar("origin_user_id"),
    // Build (Сборка): навык, который поставила сборка, обновляется её новой версией и руками не правится.
    originRef: varchar("origin_ref", { length: 255 }),
    originContentHash: varchar("origin_content_hash", { length: 128 }),
    sourceBuildId: varchar("source_build_id", { length: 255 }),
    sourceBuildVersion: varchar("source_build_version", { length: 100 }),
    managedByBuild: boolean("managed_by_build").notNull().default(false),
    // Кому виден навык пространства: `assistants` — «Уника AI» и ассистентам, к которым привязан; `workspace` —
    // любому ассистенту пространства (фирменный стиль, общий регламент). CHECK — миграция 0432.
    availability: varchar("availability", { length: 32 }).$type<"agents" | "workspace">().notNull().default("agents"),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
      statusIdx: index("skill_registry_status_idx").on(table.status, table.updatedAt),
      sourceIdx: index("skill_registry_source_idx").on(table.source, table.updatedAt),
      sourceWorkspaceIdx: index("skill_registry_source_workspace_idx").on(table.sourceWorkspaceId),
      sourceBuildIdx: index("skill_registry_source_build_idx").on(table.sourceBuildId),
  }),
);

export type SkillRegistryEntry = typeof skillRegistry.$inferSelect;
export type SkillRegistryEntryInsert = typeof skillRegistry.$inferInsert;

export const skillVersions = pgTable(
  "skill_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    skillId: varchar("skill_id", { length: 255 })
      .notNull()
      .references(() => skillRegistry.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 100 }).notNull(),
    manifest: jsonb("manifest").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    sourcePath: text("source_path"),
    manifestHash: varchar("manifest_hash", { length: 128 }),
    sourcePluginId: varchar("source_plugin_id", { length: 255 }).references(() => pluginRegistry.id, {
      onDelete: "set null",
    }),
    sourcePluginVersionId: uuid("source_plugin_version_id").references(() => pluginVersions.id, {
      onDelete: "set null",
    }),
    isActive: boolean("is_active").notNull().default(true),
    publishedByUserId: varchar("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    skillVersionUniqueIdx: uniqueIndex("skill_versions_skill_version_uq").on(table.skillId, table.version),
    skillActiveIdx: index("skill_versions_skill_active_idx").on(table.skillId, table.isActive, table.createdAt),
  }),
);

export type SkillVersion = typeof skillVersions.$inferSelect;
export type SkillVersionInsert = typeof skillVersions.$inferInsert;

// Файлы навыка-папки: у навыка пространства нет папки на диске, поэтому его материалы лежат здесь.
// Текст — в `content`; бинарный файл (шаблон документа) — в хранилище пространства `workspace_id` по `storage_key`.
// Ровно одно из двух (CHECK `skill_resource_files_body_chk`). Исполняемому коду в навыке пространства места нет.
export const skillResourceFiles = pgTable(
  "skill_resource_files",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    skillVersionId: uuid("skill_version_id")
      .notNull()
      .references(() => skillVersions.id, { onDelete: "cascade" }),
    path: varchar("path", { length: 400 }).notNull(),
    content: text("content"),
    storageKey: varchar("storage_key", { length: 1024 }),
    mimeType: varchar("mime_type", { length: 255 }),
    // Пространство, в бакете которого лежит бинарный файл. Без FK — как `skill_registry.source_workspace_id`.
    workspaceId: varchar("workspace_id"),
    sizeBytes: integer("size_bytes").notNull(),
    contentHash: varchar("content_hash", { length: 128 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    skillResourceFileUniqueIdx: uniqueIndex("skill_resource_files_version_path_uq").on(table.skillVersionId, table.path),
  }),
);

export type SkillResourceFile = typeof skillResourceFiles.$inferSelect;
export type SkillResourceFileInsert = typeof skillResourceFiles.$inferInsert;

export const connectionTypeRegistry = pgTable(
  "connection_type_registry",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    pluginId: varchar("plugin_id", { length: 255 })
      .notNull()
      .references(() => pluginRegistry.id, { onDelete: "cascade" }),
    pluginVersionId: uuid("plugin_version_id")
      .notNull()
      .references(() => pluginVersions.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 255 }).notNull(),
    fullKey: varchar("full_key", { length: 511 }).notNull(),
    name: text("name").notNull(),
    description: text("description"),
    authSchema: jsonb("auth_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    configSchema: jsonb("config_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    secretSchema: jsonb("secret_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    healthCheck: jsonb("health_check").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    scopeRules: jsonb("scope_rules").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    fullKeyUniqueIdx: uniqueIndex("connection_type_registry_full_key_uq").on(table.fullKey),
    pluginIdx: index("connection_type_registry_plugin_idx").on(table.pluginId, table.isActive),
  }),
);

export type ConnectionTypeRegistryEntry = typeof connectionTypeRegistry.$inferSelect;
export type ConnectionTypeRegistryEntryInsert = typeof connectionTypeRegistry.$inferInsert;

export const capabilityRegistry = pgTable(
  "capability_registry",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    pluginId: varchar("plugin_id", { length: 255 })
      .notNull()
      .references(() => pluginRegistry.id, { onDelete: "cascade" }),
    pluginVersionId: uuid("plugin_version_id")
      .notNull()
      .references(() => pluginVersions.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 255 }).notNull(),
    fullKey: varchar("full_key", { length: 511 }).notNull(),
    name: text("name").notNull(),
    description: text("description"),
    category: varchar("category", { length: 100 }),
    operationKeys: jsonb("operation_keys").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    fullKeyUniqueIdx: uniqueIndex("capability_registry_full_key_uq").on(table.fullKey),
    pluginIdx: index("capability_registry_plugin_idx").on(table.pluginId, table.isActive),
  }),
);

export type CapabilityRegistryEntry = typeof capabilityRegistry.$inferSelect;
export type CapabilityRegistryEntryInsert = typeof capabilityRegistry.$inferInsert;

export const operationRegistry = pgTable(
  "operation_registry",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    pluginId: varchar("plugin_id", { length: 255 })
      .notNull()
      .references(() => pluginRegistry.id, { onDelete: "cascade" }),
    pluginVersionId: uuid("plugin_version_id")
      .notNull()
      .references(() => pluginVersions.id, { onDelete: "cascade" }),
    capabilityId: uuid("capability_id").references(() => capabilityRegistry.id, { onDelete: "set null" }),
    key: varchar("key", { length: 255 }).notNull(),
    fullKey: varchar("full_key", { length: 511 }).notNull(),
    name: text("name").notNull(),
    description: text("description"),
    operationType: varchar("operation_type", { length: 50 }).$type<OperationType>().notNull(),
    requiredConnectionTypeId: uuid("required_connection_type_id").references(() => connectionTypeRegistry.id, {
      onDelete: "set null",
    }),
    permissionLevel: varchar("permission_level", { length: 32 })
      .$type<OperationPermissionLevel>()
      .notNull()
      .default("read"),
    confirmationPolicy: varchar("confirmation_policy", { length: 32 })
      .$type<ConfirmationPolicy>()
      .notNull()
      .default("ask"),
    inputSchema: jsonb("input_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    outputSchema: jsonb("output_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    executorBinding: jsonb("executor_binding").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    tags: jsonb("tags").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    fullKeyUniqueIdx: uniqueIndex("operation_registry_full_key_uq").on(table.fullKey),
    pluginIdx: index("operation_registry_plugin_idx").on(table.pluginId, table.isActive),
    connectionIdx: index("operation_registry_connection_idx").on(table.requiredConnectionTypeId, table.operationType),
  }),
);

export type OperationRegistryEntry = typeof operationRegistry.$inferSelect;
export type OperationRegistryEntryInsert = typeof operationRegistry.$inferInsert;

export const pluginEventRegistry = pgTable(
  "plugin_event_registry",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    pluginId: varchar("plugin_id", { length: 255 })
      .notNull()
      .references(() => pluginRegistry.id, { onDelete: "cascade" }),
    pluginVersionId: uuid("plugin_version_id")
      .notNull()
      .references(() => pluginVersions.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 255 }).notNull(),
    fullKey: varchar("full_key", { length: 511 }).notNull(),
    name: text("name").notNull(),
    description: text("description"),
    source: varchar("source", { length: 32 }).$type<EventSource>().notNull(),
    eventName: varchar("event_name", { length: 255 }).notNull(),
    payloadSchema: jsonb("payload_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    fullKeyUniqueIdx: uniqueIndex("plugin_event_registry_full_key_uq").on(table.fullKey),
    pluginIdx: index("plugin_event_registry_plugin_idx").on(table.pluginId, table.isActive),
  }),
);

export type PluginEventRegistryEntry = typeof pluginEventRegistry.$inferSelect;
export type PluginEventRegistryEntryInsert = typeof pluginEventRegistry.$inferInsert;

export const installedPlugins = pgTable(
  "installed_plugins",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    pluginId: varchar("plugin_id", { length: 255 })
      .notNull()
      .references(() => pluginRegistry.id, { onDelete: "cascade" }),
    pluginVersionId: uuid("plugin_version_id").references(() => pluginVersions.id, { onDelete: "set null" }),
    status: varchar("status", { length: 32 }).$type<InstallStatus>().notNull().default("installed"),
    installedByUserId: varchar("installed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    installedAt: timestamp("installed_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspacePluginUniqueIdx: uniqueIndex("installed_plugins_workspace_plugin_uq").on(table.workspaceId, table.pluginId),
    workspaceIdx: index("installed_plugins_workspace_idx").on(table.workspaceId, table.status, table.updatedAt),
  }),
);

export type InstalledPlugin = typeof installedPlugins.$inferSelect;
export type InstalledPluginInsert = typeof installedPlugins.$inferInsert;

export const installedSkills = pgTable(
  "installed_skills",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    skillId: varchar("skill_id", { length: 255 })
      .notNull()
      .references(() => skillRegistry.id, { onDelete: "cascade" }),
    skillVersionId: uuid("skill_version_id").references(() => skillVersions.id, { onDelete: "set null" }),
    sourcePluginId: varchar("source_plugin_id", { length: 255 }).references(() => pluginRegistry.id, {
      onDelete: "set null",
    }),
    status: varchar("status", { length: 32 }).$type<InstallStatus>().notNull().default("installed"),
    // Целостность пакета (gap-analysis 4.6, защита от rug-pull / tool-poisoning). `pinnedManifestHash` —
    // ЗАКРЕПЛЁННЫЙ при установке/одобрении хеш определения скилла (копия skill_versions.manifest_hash на
    // момент доверия). На каждой загрузке текущий хеш версии сверяется с пином: несовпадение = подмена
    // определения ПОСЛЕ доверия → `integrityStatus='quarantined'` (в снимок агента не попадает). `provenance`
    // — происхождение пакета (источник/URL/маркетплейс/издатель/состояние подписи) для аудита; кто/когда уже
    // в installedByUserId/installedAt, версия — в skillVersionId. См. docs/agent-package-integrity-security.md.
    pinnedManifestHash: varchar("pinned_manifest_hash", { length: 128 }),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    integrityStatus: varchar("integrity_status", { length: 32 })
      .$type<PackageIntegrityStatus>()
      .notNull()
      .default("active"),
    provenanceSource: varchar("provenance_source", { length: 64 }),
    provenance: jsonb("provenance").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    installedByUserId: varchar("installed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    installedAt: timestamp("installed_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceSkillUniqueIdx: uniqueIndex("installed_skills_workspace_skill_uq").on(table.workspaceId, table.skillId),
    workspaceIdx: index("installed_skills_workspace_idx").on(table.workspaceId, table.status, table.updatedAt),
  }),
);

export type InstalledSkill = typeof installedSkills.$inferSelect;
export type InstalledSkillInsert = typeof installedSkills.$inferInsert;

/**
 * Build (Сборка) — публикуемая поставка ассистента. Плоскость каталога:
 * БЕЗ workspaceId (глобальный реестр на инстансе), отделена от tenant-плоскости.
 * Зеркало паттерна skillRegistry / skillVersions / installedSkills.
 */
export const builds = pgTable(
  "builds",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    icon: text("icon"),
    category: varchar("category", { length: 100 }),
    author: jsonb("author").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    // Провенанс источника. БЕЗ FK — loose coupling под будущий вынос в Catalog-сервис.
    sourceWorkspaceId: varchar("source_workspace_id"),
    originUserId: varchar("origin_user_id"),
    visibility: varchar("visibility", { length: 32 }).$type<BuildVisibility>().notNull().default("private"),
    status: varchar("status", { length: 32 }).$type<BuildStatus>().notNull().default("active"),
    latestVersion: varchar("latest_version", { length: 100 }),
    installCount: integer("install_count").notNull().default(0),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    // Инструкция к сборке (Markdown) — одна на сборку, правится без выпуска версии; картинки — в каталожном хранилище.
    instructionMarkdown: text("instruction_markdown"),
    instructionUpdatedAt: timestamp("instruction_updated_at", { withTimezone: true }),
    instructionUpdatedBy: varchar("instruction_updated_by"),
    // Автор, которого показывает витрина (имя, логин, почта). Первый публиковавший; учётка удалена — пусто.
    ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    starsCount: integer("stars_count").notNull().default(0),
    commentsCount: integer("comments_count").notNull().default(0),
    // Скрытие с витрины (status = deprecated): кто скрыл, почему; скрытую администратором автор не возвращает.
    hiddenReason: text("hidden_reason"),
    hiddenByUserId: varchar("hidden_by_user_id"),
    hiddenByAdmin: boolean("hidden_by_admin").notNull().default(false),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    statusIdx: index("builds_status_idx").on(table.status, table.updatedAt),
    visibilityIdx: index("builds_visibility_idx").on(table.visibility, table.updatedAt),
    ownerUserIdx: index("builds_owner_user_idx").on(table.ownerUserId),
  }),
);

export type Build = typeof builds.$inferSelect;
export type BuildInsert = typeof builds.$inferInsert;

/**
 * Группа категорий каталога сборок (например, «Вид судопроизводства», «Роль»). Заводит только администратор
 * инсталляции — предметная область живёт в данных, не в коде; из групп строятся фильтры витрины.
 */
export const buildCategoryGroups = pgTable(
  "build_category_groups",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description"),
    selection: varchar("selection", { length: 16 }).$type<BuildCategorySelection>().notNull().default("multi"),
    required: boolean("required").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    nameUniqueIdx: uniqueIndex("build_category_groups_name_uq").on(sql`lower(${table.name})`),
  }),
);

export type BuildCategoryGroup = typeof buildCategoryGroups.$inferSelect;

export const buildCategories = pgTable(
  "build_categories",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    groupId: uuid("group_id")
      .notNull()
      .references(() => buildCategoryGroups.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 100 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    groupLabelUniqueIdx: uniqueIndex("build_categories_group_label_uq").on(table.groupId, sql`lower(${table.label})`),
  }),
);

export type BuildCategory = typeof buildCategories.$inferSelect;

/** Категории сборки — у сборки, не у версии: администратор и автор меняют их без выпуска версии. */
export const buildCategoryLinks = pgTable(
  "build_category_links",
  {
    buildId: varchar("build_id", { length: 255 })
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => buildCategories.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.buildId, table.categoryId] }),
    categoryIdx: index("build_category_links_category_idx").on(table.categoryId),
  }),
);

/** Звезда сборки — один переключатель на пользователя (аналог лайка, как на GitHub). */
export const buildStars = pgTable(
  "build_stars",
  {
    buildId: varchar("build_id", { length: 255 })
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.buildId, table.userId] }),
    userIdx: index("build_stars_user_idx").on(table.userId),
  }),
);

/** Комментарий к сборке — плоская лента; удаление мягкое (автор комментария или администратор). */
export const buildComments = pgTable(
  "build_comments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    buildId: varchar("build_id", { length: 255 })
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    // Пространство, из которого написан, — для отметки «Пользуется» (там стоит эта сборка).
    workspaceId: varchar("workspace_id"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: varchar("deleted_by"),
  },
  (table) => ({
    buildCreatedIdx: index("build_comments_build_created_idx").on(table.buildId, table.createdAt),
    userIdx: index("build_comments_user_idx").on(table.userId),
  }),
);

export type BuildComment = typeof buildComments.$inferSelect;

export const buildVersions = pgTable(
  "build_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    buildId: varchar("build_id", { length: 255 })
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 100 }).notNull(),
    manifest: jsonb("manifest").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    manifestHash: varchar("manifest_hash", { length: 128 }),
    changelog: text("changelog"),
    isActive: boolean("is_active").notNull().default(true),
    publishedByUserId: varchar("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    buildVersionUniqueIdx: uniqueIndex("build_versions_build_version_uq").on(table.buildId, table.version),
    buildActiveIdx: index("build_versions_build_active_idx").on(table.buildId, table.isActive, table.createdAt),
  }),
);

export type BuildVersion = typeof buildVersions.$inferSelect;
export type BuildVersionInsert = typeof buildVersions.$inferInsert;

/** Установка Build в workspace (tenant-плоскость). Зеркало installedSkills. */
export const installedBuilds = pgTable(
  "installed_builds",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    buildId: varchar("build_id", { length: 255 })
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    buildVersionId: uuid("build_version_id").references(() => buildVersions.id, { onDelete: "set null" }),
    materializedAgentId: varchar("materialized_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    mode: varchar("mode", { length: 32 }).$type<InstallMode>().notNull().default("reference"),
    pinnedVersion: boolean("pinned_version").notNull().default(false),
    status: varchar("status", { length: 32 }).$type<BuildInstallStatus>().notNull().default("installed"),
    // Доступная для обновления версия (denорм для бейджа); null — обновлений нет.
    revision: integer("revision").notNull().default(1),
    availableVersionId: uuid("available_version_id").references(() => buildVersions.id, { onDelete: "set null" }),
    // Политика применения обновлений: manual (дефолт) | auto_patch | auto_minor | pinned.
    updatePolicy: varchar("update_policy", { length: 32 }).$type<BuildUpdatePolicy>().notNull().default("manual"),
    lastUpdateCheckAt: timestamp("last_update_check_at", { withTimezone: true }),
    resolutionReport: jsonb("resolution_report").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    installedByUserId: varchar("installed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    installedAt: timestamp("installed_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceBuildUniqueIdx: uniqueIndex("installed_builds_workspace_build_uq").on(table.workspaceId, table.buildId),
    workspaceIdx: index("installed_builds_workspace_idx").on(table.workspaceId, table.status, table.updatedAt),
    // 0351: SET NULL при каскаде purge архивных ассистентов.
    materializedAgentIdx: index("installed_builds_materialized_agent_idx")
      .on(table.materializedAgentId)
      .where(sql`${table.materializedAgentId} IS NOT NULL`),
  }),
);

export type InstalledBuild = typeof installedBuilds.$inferSelect;
export type InstalledBuildInsert = typeof installedBuilds.$inferInsert;

/** Откуда установлен пакет агента: репозиторий Git-хостинга, прямая ссылка на архив или на файл-агент. */
export const agentPackageSourceKinds = ["git", "archive", "file"] as const;
export type AgentPackageSourceKind = (typeof agentPackageSourceKinds)[number];

export const agentPackageOriginStatuses = ["installing", "installed", "failed"] as const;
export type AgentPackageOriginStatus = (typeof agentPackageOriginStatuses)[number];

/**
 * Происхождение агента, установленного пакетом по ссылке (0496). Личность источника — адрес и путь внутри
 * него (`source_key` — их хеш): `id` из самого пакета личностью не служит, иначе чужая ссылка с тем же id
 * выдала бы себя за уже установленного агента.
 *
 * Строка резервируется первой, до создания агента (`status = installing`, `agent_id` пуст): повторный запрос
 * после обрыва соединения находит её и не создаёт второго агента. `revision` — счётчик для смены статуса
 * сравнением (как у `installed_builds.revision`). Уникальность — по незавершившимся неудачей строкам; строка
 * убирается при архивации агента (агенты удаляются мягко, каскад внешнего ключа сработал бы только при
 * физическом удалении). У копии, созданной из уже установленного источника, строки нет.
 */
export const agentPackageOrigins = pgTable(
  "agent_package_origins",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "cascade" }),
    sourceKind: varchar("source_kind", { length: 16 }).$type<AgentPackageSourceKind>().notNull(),
    sourceUrl: text("source_url").notNull(),
    sourcePath: text("source_path").notNull().default(""),
    sourceKey: varchar("source_key", { length: 64 }).notNull(),
    sourceRef: varchar("source_ref", { length: 255 }),
    sourceCommit: varchar("source_commit", { length: 64 }),
    packageId: varchar("package_id", { length: 255 }),
    packageVersion: varchar("package_version", { length: 64 }),
    fingerprint: varchar("fingerprint", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).$type<AgentPackageOriginStatus>().notNull().default("installing"),
    revision: integer("revision").notNull().default(1),
    report: jsonb("report").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    installedByUserId: varchar("installed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    installedAt: timestamp("installed_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceSourceUniqueIdx: uniqueIndex("agent_package_origins_workspace_source_uq")
      .on(table.workspaceId, table.sourceKey)
      .where(sql`${table.status} <> 'failed'`),
    workspaceSourceIdx: index("agent_package_origins_workspace_source_idx").on(table.workspaceId, table.sourceKey),
    agentIdx: index("agent_package_origins_agent_idx").on(table.agentId),
    installedByUserIdx: index("agent_package_origins_installed_by_user_idx")
      .on(table.installedByUserId)
      .where(sql`${table.installedByUserId} IS NOT NULL`),
  }),
);

export type AgentPackageOrigin = typeof agentPackageOrigins.$inferSelect;
export type AgentPackageOriginInsert = typeof agentPackageOrigins.$inferInsert;

// История обновлений установленной сборки: аудит и основа для отката.
export const installedBuildUpdateEvents = pgTable(
  "installed_build_update_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    installedBuildId: uuid("installed_build_id")
      .notNull()
      .references(() => installedBuilds.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    buildId: varchar("build_id", { length: 255 }).notNull(),
    fromVersionId: uuid("from_version_id"),
    toVersionId: uuid("to_version_id"),
    event: varchar("event", { length: 32 }).$type<BuildUpdateEvent>().notNull(),
    resolutionReport: jsonb("resolution_report").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    installedBuildIdx: index("installed_build_update_events_install_idx").on(
      table.installedBuildId,
      table.createdAt,
    ),
    workspaceIdx: index("installed_build_update_events_workspace_idx").on(table.workspaceId, table.createdAt),
  }),
);

export type InstalledBuildUpdateEvent = typeof installedBuildUpdateEvents.$inferSelect;
export type InstalledBuildUpdateEventInsert = typeof installedBuildUpdateEvents.$inferInsert;

/**
 * Рекомендации сборок с витрины под ответом агента (функция «Рекомендации агента»): строка на показ карточки и её
 * исход. Лимиты показа (одна на чат, три в неделю на человека), отказ человека от сборки навсегда и снятие сборки,
 * которую чаще отклоняют, чем ставят, считаются по этой таблице. Удаляется вместе с чатом, сборкой и пространством.
 */
export const buildSuggestionStatuses = ["shown", "installed", "dismissed"] as const;
export type BuildSuggestionStatus = (typeof buildSuggestionStatuses)[number];

export const buildSuggestions = pgTable(
  "build_suggestions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    buildId: varchar("build_id", { length: 255 })
      .notNull()
      .references(() => builds.id, { onDelete: "cascade" }),
    chatId: varchar("chat_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    messageId: varchar("message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 }).$type<BuildSuggestionStatus>().notNull().default("shown"),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    decidedAt: timestamp("decided_at"),
  },
  (table) => ({
    userCreatedIdx: index("build_suggestions_user_created_idx").on(table.userId, table.createdAt),
    buildStatusIdx: index("build_suggestions_build_status_idx").on(table.buildId, table.status),
    // Одна карточка на чат: два ответа подряд не дадут вторую.
    chatUnique: uniqueIndex("build_suggestions_chat_unique").on(table.chatId),
    messageUnique: uniqueIndex("build_suggestions_message_unique").on(table.messageId),
    workspaceIdx: index("build_suggestions_workspace_idx").on(table.workspaceId),
    statusCheck: check("build_suggestions_status_check", sql`${table.status} IN ('shown', 'installed', 'dismissed')`),
  }),
);

export type BuildSuggestion = typeof buildSuggestions.$inferSelect;

export const workspaceConnections = pgTable(
  "workspace_connections",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionTypeId: uuid("connection_type_id")
      .notNull()
      .references(() => connectionTypeRegistry.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: varchar("slug", { length: 255 }).notNull(),
    config: jsonb("config").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    allowedScopes: jsonb("allowed_scopes").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    status: varchar("status", { length: 32 }).$type<ConnectionStatus>().notNull().default("draft"),
    health: jsonb("health").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceSlugUniqueIdx: uniqueIndex("workspace_connections_workspace_slug_uq").on(table.workspaceId, table.slug),
    workspaceIdx: index("workspace_connections_workspace_idx").on(table.workspaceId, table.isActive, table.updatedAt),
    typeIdx: index("workspace_connections_type_idx").on(table.connectionTypeId, table.status),
  }),
);

export type WorkspaceConnection = typeof workspaceConnections.$inferSelect;
export type WorkspaceConnectionInsert = typeof workspaceConnections.$inferInsert;

export const workspaceConnectionSecrets = pgTable(
  "workspace_connection_secrets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => workspaceConnections.id, { onDelete: "cascade" }),
    encryptedSecrets: jsonb("encrypted_secrets").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    connectionUniqueIdx: uniqueIndex("workspace_connection_secrets_connection_uq").on(table.connectionId),
  }),
);

export type WorkspaceConnectionSecret = typeof workspaceConnectionSecrets.$inferSelect;
export type WorkspaceConnectionSecretInsert = typeof workspaceConnectionSecrets.$inferInsert;

// ── Каналы мессенджеров (server/messenger-channels, shared/messenger-channels.ts) ──
// Бот заводится администратором инсталляции, пространство его включает, сотрудник привязывает свой
// аккаунт мессенджера одноразовой ссылкой. Каждое входящее сообщение идёт от привязанного человека,
// через его обычный чат и обычные проверки доступа (членство, статус учётки, права) при каждой отправке.
export const messengerBots = pgTable(
  "messenger_bots",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    provider: varchar("provider", { length: 32 }).$type<MessengerProvider>().notNull(),
    title: text("title").notNull(),
    status: varchar("status", { length: 32 }).$type<MessengerBotStatus>().notNull().default("active"),
    receiveMode: varchar("receive_mode", { length: 32 }).$type<MessengerReceiveMode>().notNull().default("webhook"),
    apiBaseUrl: text("api_base_url"),
    botUsername: varchar("bot_username", { length: 255 }),
    botExternalId: varchar("bot_external_id", { length: 255 }),
    availability: varchar("availability", { length: 32 }).$type<MessengerBotAvailability>().notNull().default("all"),
    autoEnable: boolean("auto_enable").notNull().default(false),
    releaseMode: varchar("release_mode", { length: 32 }).$type<MessengerReleaseMode>().notNull().default("text_and_files"),
    /** Смещение длинного опроса: следующий update_id, который ещё не забран. */
    pollOffset: bigint("poll_offset", { mode: "number" }),
    /** Режим тем в личном чате (Telegram: Threaded Mode): тема на каждую пару «пространство + агент». */
    topicsEnabled: boolean("topics_enabled").notNull().default(false),
    lastError: text("last_error"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    statusIdx: index("messenger_bots_status_idx").on(table.status, table.receiveMode),
    createdByIdx: index("messenger_bots_created_by_idx").on(table.createdByUserId),
    updatedByIdx: index("messenger_bots_updated_by_idx").on(table.updatedByUserId),
  }),
);

export type MessengerBot = typeof messengerBots.$inferSelect;
export type MessengerBotInsert = typeof messengerBots.$inferInsert;

/** Токен бота и секрет вебхука — шифрованно (`server/secret-storage.ts`), одна строка на бота. */
export const messengerBotSecrets = pgTable(
  "messenger_bot_secrets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    encryptedSecrets: jsonb("encrypted_secrets").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    botUniqueIdx: uniqueIndex("messenger_bot_secrets_bot_uq").on(table.botId),
  }),
);

/** Пространства, которым доступен бот при `availability = selected`. */
export const messengerBotWorkspaceAccess = pgTable(
  "messenger_bot_workspace_access",
  {
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.botId, table.workspaceId] }),
    workspaceIdx: index("messenger_bot_workspace_access_workspace_idx").on(table.workspaceId),
  }),
);

/** Бот включён в пространстве; агент по умолчанию для сотрудников, которые ещё не выбрали своего. */
export const messengerBotInstallations = pgTable(
  "messenger_bot_installations",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    isActive: boolean("is_active").notNull().default(true),
    defaultAgentId: varchar("default_agent_id").references(() => agents.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pairUniqueIdx: uniqueIndex("messenger_bot_installations_pair_uq").on(table.botId, table.workspaceId),
    workspaceIdx: index("messenger_bot_installations_workspace_idx").on(table.workspaceId),
    defaultAgentIdx: index("messenger_bot_installations_default_agent_idx").on(table.defaultAgentId),
    updatedByIdx: index("messenger_bot_installations_updated_by_idx").on(table.updatedByUserId),
  }),
);

export type MessengerBotInstallation = typeof messengerBotInstallations.$inferSelect;

/** Одноразовые коды привязки: в базе только хэш, срок 10 минут. */
export const messengerLinkCodes = pgTable(
  "messenger_link_codes",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => ({
    codeHashUniqueIdx: uniqueIndex("messenger_link_codes_code_hash_uq").on(table.codeHash),
    botIdx: index("messenger_link_codes_bot_idx").on(table.botId),
    userIdx: index("messenger_link_codes_user_idx").on(table.userId),
    expiresIdx: index("messenger_link_codes_expires_idx").on(table.expiresAt),
  }),
);

/** Аккаунт мессенджера ↔ пользователь Уники. Отозванная привязка остаётся строкой для журнала. */
export const messengerIdentityLinks = pgTable(
  "messenger_identity_links",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    externalUserId: varchar("external_user_id", { length: 255 }).notNull(),
    externalChatId: varchar("external_chat_id", { length: 255 }).notNull(),
    externalUsername: varchar("external_username", { length: 255 }),
    notifyCategories: jsonb("notify_categories").$type<MessengerNotifyPreferences>().notNull(),
    linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: varchar("revoked_by_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Человек заблокировал бота в мессенджере: отправка прекращена до следующего его сообщения. */
    blockedByUserAt: timestamp("blocked_by_user_at", { withTimezone: true }),
  },
  (table) => ({
    activeExternalUniqueIdx: uniqueIndex("messenger_identity_links_active_external_uq")
      .on(table.botId, table.externalUserId)
      .where(sql`${table.revokedAt} IS NULL`),
    activeUserUniqueIdx: uniqueIndex("messenger_identity_links_active_user_uq")
      .on(table.botId, table.userId)
      .where(sql`${table.revokedAt} IS NULL`),
    userIdx: index("messenger_identity_links_user_idx").on(table.userId),
    revokedByIdx: index("messenger_identity_links_revoked_by_idx").on(table.revokedByUserId),
  }),
);

export type MessengerIdentityLink = typeof messengerIdentityLinks.$inferSelect;

/** Текущий контекст человека в мессенджере: пространство, агент и чат, куда идут его сообщения. */
export const messengerConversations = pgTable(
  "messenger_conversations",
  {
    linkId: uuid("link_id")
      .primaryKey()
      .references(() => messengerIdentityLinks.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "set null" }),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceIdx: index("messenger_conversations_workspace_idx").on(table.workspaceId),
    agentIdx: index("messenger_conversations_agent_idx").on(table.agentId),
    chatIdx: index("messenger_conversations_chat_idx").on(table.chatId),
  }),
);

export type MessengerConversation = typeof messengerConversations.$inferSelect;

/** Чат Уники, открытый из мессенджера: по нему ответы агента уходят обратно в мессенджер. */
export const messengerChats = pgTable(
  "messenger_chats",
  {
    chatId: varchar("chat_id")
      .primaryKey()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    linkId: uuid("link_id")
      .notNull()
      .references(() => messengerIdentityLinks.id, { onDelete: "cascade" }),
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    /** Тема, куда уходят ответы этого чата; null — общая ветка (бот без тем). */
    externalThreadId: varchar("external_thread_id", { length: 64 }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    linkIdx: index("messenger_chats_link_idx").on(table.linkId),
    botIdx: index("messenger_chats_bot_idx").on(table.botId),
    activityIdx: index("messenger_chats_activity_idx").on(table.lastActivityAt),
  }),
);

/**
 * Темы в личном чате с ботом: одна на пару «пространство + агент» привязки. Набор поддерживает сверка
 * (server/messenger-channels/topics.ts): создаёт, переименовывает, закрывает и открывает темы в мессенджере.
 */
export const messengerTopics = pgTable(
  "messenger_topics",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    linkId: uuid("link_id")
      .notNull()
      .references(() => messengerIdentityLinks.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    externalThreadId: varchar("external_thread_id", { length: 64 }),
    name: varchar("name", { length: 128 }).notNull(),
    state: varchar("state", { length: 32 }).$type<MessengerTopicState>().notNull().default("pending"),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pairUniqueIdx: uniqueIndex("messenger_topics_pair_uq").on(table.linkId, table.workspaceId, table.agentId),
    threadUniqueIdx: uniqueIndex("messenger_topics_thread_uq").on(table.linkId, table.externalThreadId),
    workspaceIdx: index("messenger_topics_workspace_idx").on(table.workspaceId),
    agentIdx: index("messenger_topics_agent_idx").on(table.agentId),
    chatIdx: index("messenger_topics_chat_idx").on(table.chatId),
  }),
);

export type MessengerTopic = typeof messengerTopics.$inferSelect;

/** Входящие события: защита от повторной доставки и журнал для админки. Текст сообщений не храним. */
export const messengerInboundEvents = pgTable(
  "messenger_inbound_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    providerUpdateId: varchar("provider_update_id", { length: 255 }).notNull(),
    linkId: uuid("link_id").references(() => messengerIdentityLinks.id, { onDelete: "set null" }),
    status: varchar("status", { length: 32 }).$type<MessengerInboundStatus>().notNull(),
    errorCode: varchar("error_code", { length: 128 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    updateUniqueIdx: uniqueIndex("messenger_inbound_events_update_uq").on(table.botId, table.providerUpdateId),
    linkIdx: index("messenger_inbound_events_link_idx").on(table.linkId),
    createdIdx: index("messenger_inbound_events_created_idx").on(table.createdAt),
  }),
);

/** Очередь доставки в мессенджер: повторы, учёт ограничений провайдера, журнал. */
export const messengerOutbox = pgTable(
  "messenger_outbox",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    botId: uuid("bot_id")
      .notNull()
      .references(() => messengerBots.id, { onDelete: "cascade" }),
    linkId: uuid("link_id")
      .notNull()
      .references(() => messengerIdentityLinks.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 32 }).$type<MessengerOutboxKind>().notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    dedupeKey: varchar("dedupe_key", { length: 255 }).notNull(),
    status: varchar("status", { length: 32 }).$type<MessengerOutboxStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    externalMessageId: varchar("external_message_id", { length: 255 }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (table) => ({
    dedupeUniqueIdx: uniqueIndex("messenger_outbox_dedupe_uq").on(table.botId, table.dedupeKey),
    queueIdx: index("messenger_outbox_queue_idx").on(table.status, table.nextAttemptAt),
    linkIdx: index("messenger_outbox_link_idx").on(table.linkId),
    createdIdx: index("messenger_outbox_created_idx").on(table.createdAt),
  }),
);

export type MessengerOutboxRecord = typeof messengerOutbox.$inferSelect;

/** Нажатия кнопок: короткий id в мессенджере, действие — здесь. Нажать может только владелец привязки. */
export const messengerActions = pgTable(
  "messenger_actions",
  {
    id: varchar("id", { length: 32 }).primaryKey(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => messengerIdentityLinks.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 32 }).$type<MessengerActionKind>().notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (table) => ({
    linkIdx: index("messenger_actions_link_idx").on(table.linkId),
    expiresIdx: index("messenger_actions_expires_idx").on(table.expiresAt),
  }),
);

// ── Webhook-триггеры workflow (n8n-подобные): узел webhook_trigger владеет уникальным
//    URL (slug). Запуск идёт через workflow-ассистента (RAG из его KB) и авто-чат,
//    поэтому assistant_id/chat_id в run-таблице остаются NOT NULL (headless не вводим).
// Режимы входа: без защиты, личный токен (все права пользователя), общий секрет триггера — своя подпись
// HMAC-SHA256 по сырому телу (`X-Unica-Signature-256`), пресеты GitHub (`X-Hub-Signature-256`) и GitLab
// (`X-Gitlab-Token`). Секрет хранится зашифрованным в `secret_encrypted` и показывается один раз (H-119).
export const workflowWebhookTriggerAuthModes = [
  "none",
  "bearer_personal_token",
  "hmac_sha256",
  "github_signature",
  "gitlab_token",
] as const;
export type WorkflowWebhookTriggerAuthMode = (typeof workflowWebhookTriggerAuthModes)[number];

// Режим ответа вебхука: async — сразу 202 (результат уходит узлом http_request);
// sync — соединение держится до завершения рана и результат возвращается в том же запросе.
export const workflowWebhookResponseModes = ["async", "sync"] as const;
export type WorkflowWebhookResponseMode = (typeof workflowWebhookResponseModes)[number];

export const workflowTriggerEventStatuses = ["received", "queued", "ignored", "failed"] as const;
export type WorkflowTriggerEventStatus = (typeof workflowTriggerEventStatuses)[number];

export const workflowWebhookTriggers = pgTable(
  "workflow_webhook_triggers",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    definitionId: uuid("definition_id")
      .notNull()
      .references(() => workflowDefinitions.id, { onDelete: "cascade" }),
    nodeId: varchar("node_id", { length: 255 }).notNull(),
    // Nullable: триггер регистрируется при публикации сценария (ассистент может быть ещё не
    // привязан), а исполняющий ассистент резолвится в рантайме по 1:1-привязке definitionId.
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "cascade" }),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    slug: varchar("slug", { length: 64 }).notNull(),
    authMode: varchar("auth_mode", { length: 32 })
      .$type<WorkflowWebhookTriggerAuthMode>()
      .notNull()
      .default("bearer_personal_token"),
    responseMode: varchar("response_mode", { length: 16 })
      .$type<WorkflowWebhookResponseMode>()
      .notNull()
      .default("async"),
    isActive: boolean("is_active").notNull().default(true),
    // Общий секрет режимов hmac_sha256 / github_signature / gitlab_token: `enc.v2…` (secret-storage),
    // наружу не отдаётся. null — секрет не выпущен: вызовы в режиме с секретом получают 503.
    secretEncrypted: text("secret_encrypted"),
    secretRotatedAt: timestamp("secret_rotated_at", { withTimezone: true }),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    slugUniqueIdx: uniqueIndex("workflow_webhook_triggers_slug_uq").on(table.slug),
    definitionNodeUniqueIdx: uniqueIndex("workflow_webhook_triggers_definition_node_uq").on(
      table.definitionId,
      table.nodeId,
    ),
    workspaceIdx: index("workflow_webhook_triggers_workspace_idx").on(table.workspaceId),
    // 0351: FK-индекс под каскад purge архивных ассистентов.
    agentIdx: index("workflow_webhook_triggers_agent_idx")
      .on(table.agentId)
      .where(sql`${table.agentId} IS NOT NULL`),
  }),
);

export type WorkflowWebhookTriggerRecord = typeof workflowWebhookTriggers.$inferSelect;
export type WorkflowWebhookTriggerRecordInsert = typeof workflowWebhookTriggers.$inferInsert;

export const workflowTriggerEvents = pgTable(
  "workflow_trigger_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    triggerId: uuid("trigger_id")
      .notNull()
      .references(() => workflowWebhookTriggers.id, { onDelete: "cascade" }),
    eventId: varchar("event_id", { length: 255 }).notNull(),
    status: varchar("status", { length: 32 }).$type<WorkflowTriggerEventStatus>().notNull(),
    workflowRunId: uuid("workflow_run_id").references(() => agentWorkflowRuns.id, { onDelete: "set null" }),
    chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "set null" }),
    errorCode: varchar("error_code", { length: 128 }),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    triggerEventUniqueIdx: uniqueIndex("workflow_trigger_events_trigger_event_uq").on(
      table.triggerId,
      table.eventId,
    ),
    triggerCreatedIdx: index("workflow_trigger_events_trigger_created_idx").on(table.triggerId, table.createdAt),
    // 0350: индекс под SET NULL при удалении чата; частичный — событий без chat_id большинство.
    chatIdx: index("workflow_trigger_events_chat_idx")
      .on(table.chatId)
      .where(sql`${table.chatId} IS NOT NULL`),
    // 0351: SET NULL при retention-удалении assistant_workflow_runs.
    workflowRunIdx: index("workflow_trigger_events_workflow_run_idx")
      .on(table.workflowRunId)
      .where(sql`${table.workflowRunId} IS NOT NULL`),
  }),
);

export type WorkflowTriggerEventRecord = typeof workflowTriggerEvents.$inferSelect;
export type WorkflowTriggerEventRecordInsert = typeof workflowTriggerEvents.$inferInsert;

export const enabledCapabilities = pgTable(
  "enabled_capabilities",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installedPluginId: uuid("installed_plugin_id")
      .notNull()
      .references(() => installedPlugins.id, { onDelete: "cascade" }),
    capabilityId: uuid("capability_id")
      .notNull()
      .references(() => capabilityRegistry.id, { onDelete: "cascade" }),
    isEnabled: boolean("is_enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceCapabilityUniqueIdx: uniqueIndex("enabled_capabilities_workspace_capability_uq").on(
      table.workspaceId,
      table.capabilityId,
    ),
    workspaceIdx: index("enabled_capabilities_workspace_idx").on(table.workspaceId, table.isEnabled, table.updatedAt),
  }),
);

export type EnabledCapability = typeof enabledCapabilities.$inferSelect;
export type EnabledCapabilityInsert = typeof enabledCapabilities.$inferInsert;

export const featureAccessGroups = pgTable(
  "feature_access_groups",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    nameUniqueIdx: uniqueIndex("feature_access_groups_name_uq").on(table.name),
    updatedAtIdx: index("feature_access_groups_updated_at_idx").on(table.updatedAt),
  }),
);

export const featureAccessGroupMembers = pgTable(
  "feature_access_group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => featureAccessGroups.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    addedByUserId: varchar("added_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.groupId, table.workspaceId] }),
    workspaceIdx: index("feature_access_group_members_workspace_idx").on(table.workspaceId),
  }),
);

export const featureAccessRules = pgTable(
  "feature_access_rules",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    featureKey: varchar("feature_key", { length: 128 }).$type<PlatformFeatureKey>().notNull(),
    targetKind: varchar("target_kind", { length: 32 }).$type<FeatureAccessTargetKind>().notNull(),
    targetId: varchar("target_id", { length: 255 }).notNull(),
    value: jsonb("value").$type<PlatformFeatureAccessRuleValue>().notNull().default(sql`'false'::jsonb`),
    note: text("note").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    featureTargetUniqueIdx: uniqueIndex("feature_access_rules_feature_target_uq").on(
      table.featureKey,
      table.targetKind,
      table.targetId,
    ),
    featureActiveIdx: index("feature_access_rules_feature_active_idx").on(
      table.featureKey,
      table.isActive,
      table.updatedAt,
    ),
    targetIdx: index("feature_access_rules_target_idx").on(table.targetKind, table.targetId),
  }),
);

export const featureAccessAuditLog = pgTable(
  "feature_access_audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 64 }).notNull(),
    targetType: varchar("target_type", { length: 64 }).notNull(),
    targetId: varchar("target_id", { length: 255 }),
    featureKey: varchar("feature_key", { length: 128 }).$type<PlatformFeatureKey>(),
    groupId: uuid("group_id").references(() => featureAccessGroups.id, { onDelete: "set null" }),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    createdAtIdx: index("feature_access_audit_log_created_at_idx").on(table.createdAt),
    featureCreatedAtIdx: index("feature_access_audit_feature_created_at_idx").on(table.featureKey, table.createdAt),
    groupCreatedAtIdx: index("feature_access_audit_group_created_at_idx").on(table.groupId, table.createdAt),
    workspaceCreatedAtIdx: index("feature_access_audit_workspace_created_at_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  }),
);

/**
 * Раскатка функции на долю рабочих пространств: одна строка на функцию. Пространство получает `value`, если его корзина
 * `uint32_be(sha256(salt + ":" + workspace_id)[0..4]) mod 10000` меньше `percent_bp`; при `population = 'active'` —
 * только активное за `active_window_days`. `kill_switch` выключает функцию у всех, перекрывая и правила.
 */
export const featureAccessRollouts = pgTable("feature_access_rollouts", {
  featureKey: varchar("feature_key", { length: 128 }).$type<PlatformFeatureKey>().primaryKey(),
  percentBp: integer("percent_bp").notNull().default(0),
  population: varchar("population", { length: 16 }).$type<"all" | "active">().notNull().default("active"),
  activeWindowDays: integer("active_window_days").notNull().default(30),
  salt: varchar("salt", { length: 255 }).notNull(),
  value: jsonb("value").$type<PlatformFeatureAccessRuleValue>().notNull().default(sql`'true'::jsonb`),
  killSwitch: boolean("kill_switch").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  updatedByIdx: index("feature_access_rollouts_updated_by_idx").on(table.updatedByUserId),
}));

export type FeatureAccessGroup = typeof featureAccessGroups.$inferSelect;
export type FeatureAccessGroupInsert = typeof featureAccessGroups.$inferInsert;
export type FeatureAccessGroupMember = typeof featureAccessGroupMembers.$inferSelect;
export type FeatureAccessGroupMemberInsert = typeof featureAccessGroupMembers.$inferInsert;
export type FeatureAccessRule = typeof featureAccessRules.$inferSelect;
export type FeatureAccessRuleInsert = typeof featureAccessRules.$inferInsert;
export type FeatureAccessAuditLog = typeof featureAccessAuditLog.$inferSelect;
export type FeatureAccessAuditLogInsert = typeof featureAccessAuditLog.$inferInsert;
export type FeatureAccessRollout = typeof featureAccessRollouts.$inferSelect;
export type FeatureAccessRolloutInsert = typeof featureAccessRollouts.$inferInsert;

export const packageInstallLogs = pgTable(
  "package_install_logs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    packageKind: varchar("package_kind", { length: 32 }).notNull(),
    packageId: varchar("package_id", { length: 255 }).notNull(),
    packageVersion: varchar("package_version", { length: 100 }),
    action: varchar("action", { length: 32 }).$type<InstallLogAction>().notNull(),
    status: varchar("status", { length: 32 }).$type<InstallLogStatus>().notNull(),
    message: text("message"),
    details: jsonb("details").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    actorId: varchar("actor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceIdx: index("package_install_logs_workspace_idx").on(table.workspaceId, table.createdAt),
    packageIdx: index("package_install_logs_package_idx").on(table.packageKind, table.packageId, table.createdAt),
  }),
);

export type PackageInstallLog = typeof packageInstallLogs.$inferSelect;
export type PackageInstallLogInsert = typeof packageInstallLogs.$inferInsert;

export const mcpServerRegistryEntries = pgTable(
  "mcp_server_registry_entries",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    key: varchar("key", { length: 255 }).notNull(),
    name: text("name").notNull(),
    description: text("description"),
    trustTier: varchar("trust_tier", { length: 32 }).$type<McpServerTrustTier>().notNull().default("vendor_verified"),
    status: varchar("status", { length: 32 }).$type<McpServerRegistryStatus>().notNull().default("active"),
    transport: varchar("transport", { length: 32 }).$type<McpTransport>().notNull().default("streamable_http"),
    protocolVersion: varchar("protocol_version", { length: 64 }).notNull().default("2025-11-25"),
    latestVersion: varchar("latest_version", { length: 100 }),
    defaultBaseUrl: text("default_base_url"),
    sourcePluginId: varchar("source_plugin_id", { length: 255 }).references(() => pluginRegistry.id, {
      onDelete: "set null",
    }),
    sourcePath: text("source_path"),
    // Двухуровневый реестр (0374): NULL — сервер уровня инсталляции из локального манифеста,
    // значение — сервер, который пространство подключило по адресу; ключ уникален внутри уровня.
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    origin: varchar("origin", { length: 32 }).$type<McpServerOrigin>().notNull().default("local_manifest"),
    sourceUrl: text("source_url"),
    configSchema: jsonb("config_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    secretSchema: jsonb("secret_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    headerTemplates: jsonb("header_templates").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    toolDefaults: jsonb("tool_defaults").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    instanceKeyUniqueIdx: uniqueIndex("mcp_server_registry_entries_instance_key_uq")
      .on(table.key)
      .where(sql`${table.workspaceId} IS NULL`),
    workspaceKeyUniqueIdx: uniqueIndex("mcp_server_registry_entries_workspace_key_uq")
      .on(table.workspaceId, table.key)
      .where(sql`${table.workspaceId} IS NOT NULL`),
    statusIdx: index("mcp_server_registry_entries_status_idx").on(table.status, table.updatedAt),
  }),
);

export type McpServerRegistryEntry = typeof mcpServerRegistryEntries.$inferSelect;
export type McpServerRegistryEntryInsert = typeof mcpServerRegistryEntries.$inferInsert;

export const mcpServerVersions = pgTable(
  "mcp_server_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    serverId: uuid("server_id")
      .notNull()
      .references(() => mcpServerRegistryEntries.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 100 }).notNull(),
    protocolVersion: varchar("protocol_version", { length: 64 }).notNull().default("2025-11-25"),
    manifest: jsonb("manifest").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    manifestHash: varchar("manifest_hash", { length: 128 }),
    // Исходный unica-mcp.json для карточек origin = unica_manifest (0417); manifest — его внутренний вид.
    unicaManifest: jsonb("unica_manifest").$type<JsonObject>(),
    sourcePath: text("source_path"),
    publishedByUserId: varchar("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    serverVersionUniqueIdx: uniqueIndex("mcp_server_versions_server_version_uq").on(table.serverId, table.version),
    serverIdx: index("mcp_server_versions_server_idx").on(table.serverId, table.createdAt),
  }),
);

export type McpServerVersion = typeof mcpServerVersions.$inferSelect;
export type McpServerVersionInsert = typeof mcpServerVersions.$inferInsert;

export const workspaceMcpInstallations = pgTable(
  "workspace_mcp_installations",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => mcpServerRegistryEntries.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => mcpServerVersions.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 32 }).$type<McpInstallationStatus>().notNull().default("draft"),
    transport: varchar("transport", { length: 32 }).$type<McpTransport>().notNull().default("streamable_http"),
    baseUrl: text("base_url").notNull(),
    config: jsonb("config").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    policyOverrides: jsonb("policy_overrides").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    health: jsonb("health").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    discoveryFingerprint: varchar("discovery_fingerprint", { length: 128 }),
    // Провенанс MCP-подключения (gap-analysis 4.6): снимок происхождения на момент создания
    // (serverKey/baseUrl/source/trustTier/installedBy) для аудита. Кто/когда — в createdByUserId/createdAt,
    // версия — в versionId. См. docs/agent-package-integrity-security.md.
    provenance: jsonb("provenance").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastDiscoveredAt: timestamp("last_discovered_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    isActive: boolean("is_active").notNull().default(true),
    // Включение MCP-интеграции инсталляции (0417): адрес, манифест и секреты берутся из интеграции,
    // baseUrl — справочная копия её адреса. NULL — подключение по адресу или из манифеста плагина.
    integrationId: uuid("integration_id").references((): AnyPgColumn => mcpIntegrations.id, { onDelete: "cascade" }),
    // Настройки уровня workspace из манифеста интеграции.
    workspaceSettings: jsonb("workspace_settings").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceServerUniqueIdx: uniqueIndex("workspace_mcp_installations_workspace_server_uq")
      .on(table.workspaceId, table.serverId)
      .where(sql`${table.integrationId} IS NULL`),
    workspaceIntegrationUniqueIdx: uniqueIndex("workspace_mcp_installations_workspace_integration_uq")
      .on(table.workspaceId, table.integrationId)
      .where(sql`${table.integrationId} IS NOT NULL`),
    integrationIdx: index("workspace_mcp_installations_integration_idx").on(table.integrationId),
    workspaceStatusIdx: index("workspace_mcp_installations_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.updatedAt,
    ),
  }),
);

export type WorkspaceMcpInstallation = typeof workspaceMcpInstallations.$inferSelect;
export type WorkspaceMcpInstallationInsert = typeof workspaceMcpInstallations.$inferInsert;

export const workspaceMcpInstallationSecrets = pgTable(
  "workspace_mcp_installation_secrets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    installationId: uuid("installation_id")
      .notNull()
      .references(() => workspaceMcpInstallations.id, { onDelete: "cascade" }),
    encryptedSecrets: jsonb("encrypted_secrets").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    installationUniqueIdx: uniqueIndex("workspace_mcp_installation_secrets_installation_uq").on(table.installationId),
  }),
);

export type WorkspaceMcpInstallationSecret = typeof workspaceMcpInstallationSecrets.$inferSelect;
export type WorkspaceMcpInstallationSecretInsert = typeof workspaceMcpInstallationSecrets.$inferInsert;

export const workspaceMcpDiscoveredTools = pgTable(
  "workspace_mcp_discovered_tools",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationId: uuid("installation_id")
      .notNull()
      .references(() => workspaceMcpInstallations.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => mcpServerRegistryEntries.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => mcpServerVersions.id, { onDelete: "cascade" }),
    toolName: varchar("tool_name", { length: 255 }).notNull(),
    displayName: text("display_name").notNull(),
    description: text("description"),
    inputSchema: jsonb("input_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    rawTool: jsonb("raw_tool").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    // Подсказки инструмента из tools/list (readOnlyHint/destructiveHint/title): политика по умолчанию
    // для сервера, подключённого по адресу, и часть пина целостности определения (0374).
    annotations: jsonb("annotations").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    permissionLevel: varchar("permission_level", { length: 32 })
      .$type<McpToolPermissionLevel>()
      .notNull()
      .default("read"),
    confirmationPolicy: varchar("confirmation_policy", { length: 32 })
      .$type<ConfirmationPolicy>()
      .notNull()
      .default("ask"),
    enabled: boolean("enabled").notNull().default(true),
    exposedToAgent: boolean("exposed_to_agent").notNull().default(true),
    healthStatus: varchar("health_status", { length: 32 }).$type<McpToolHealthStatus>().notNull().default("healthy"),
    tags: jsonb("tags").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    discoveryFingerprint: varchar("discovery_fingerprint", { length: 128 }),
    // Целостность определения MCP-tool'а (gap-analysis 4.6, защита от rug-pull / tool-poisoning).
    // `pinnedDefinitionHash` ЗАКРЕПЛЯЕТСЯ при первом обнаружении (trust-on-first-use) и покрывает ВСЁ, что
    // видит модель: toolName + description + inputSchema (заметь: discoveryFingerprint description НЕ
    // покрывает, а именно описание — главный вектор tool-poisoning). При повторном обнаружении определение
    // перезаписывается, а пин — НЕТ; на загрузке текущий хеш сверяется с пином: несовпадение = rug-pull →
    // `integrityStatus='quarantined'` (агенту не отдаётся). Повторное одобрение (updateWorkspaceMcpToolPolicy)
    // перезакрепляет пин. См. docs/agent-package-integrity-security.md.
    pinnedDefinitionHash: varchar("pinned_definition_hash", { length: 128 }),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    integrityStatus: varchar("integrity_status", { length: 32 })
      .$type<PackageIntegrityStatus>()
      .notNull()
      .default("active"),
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    installationToolUniqueIdx: uniqueIndex("workspace_mcp_discovered_tools_installation_tool_uq").on(
      table.installationId,
      table.toolName,
    ),
    workspaceAgentIdx: index("workspace_mcp_discovered_tools_workspace_agent_idx").on(
      table.workspaceId,
      table.enabled,
      table.exposedToAgent,
      table.healthStatus,
      table.updatedAt,
    ),
  }),
);

export type WorkspaceMcpDiscoveredTool = typeof workspaceMcpDiscoveredTools.$inferSelect;
export type WorkspaceMcpDiscoveredToolInsert = typeof workspaceMcpDiscoveredTools.$inferInsert;

export const mcpExecutionLogs = pgTable(
  "mcp_execution_logs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    installationId: uuid("installation_id").references(() => workspaceMcpInstallations.id, {
      onDelete: "set null",
    }),
    toolId: uuid("tool_id").references(() => workspaceMcpDiscoveredTools.id, { onDelete: "set null" }),
    runId: uuid("run_id"),
    chatId: varchar("chat_id", { length: 255 }),
    stepId: varchar("step_id", { length: 255 }),
    nodeId: varchar("node_id", { length: 255 }),
    requestPayloadHash: varchar("request_payload_hash", { length: 128 }),
    approvalState: varchar("approval_state", { length: 64 }).notNull().default("not_required"),
    status: varchar("status", { length: 64 }).notNull().default("success"),
    latencyMs: integer("latency_ms"),
    errorCode: varchar("error_code", { length: 255 }),
    requestPreview: jsonb("request_preview").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    resultPreview: jsonb("result_preview").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    // Кто вызывал, через какую интеграцию и чьим ключом (0418). Без FK: журнал большой, ссылки только справочные.
    actorUserId: varchar("actor_user_id"),
    integrationId: uuid("integration_id"),
    credentialSource: varchar("credential_source", { length: 32 }).$type<McpCredentialSource>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    createdAtIdx: index("mcp_execution_logs_created_at_idx").on(table.createdAt),
    workspaceCreatedIdx: index("mcp_execution_logs_workspace_created_idx").on(table.workspaceId, table.createdAt),
    toolCreatedIdx: index("mcp_execution_logs_tool_created_idx").on(table.toolId, table.createdAt),
    runCreatedIdx: index("mcp_execution_logs_run_created_idx").on(table.runId, table.createdAt),
  }),
);

export type McpExecutionLog = typeof mcpExecutionLogs.$inferSelect;
export type McpExecutionLogInsert = typeof mcpExecutionLogs.$inferInsert;

/**
 * MCP-интеграция инсталляции (0417): настроенный админом экземпляр сервера с манифестом unica-mcp.json.
 * Пространства её только включают (workspace_mcp_installations.integration_id), инструменты копируются из
 * mcp_integration_tools задачами mcp_integration_sync_jobs.
 */
export const mcpIntegrations = pgTable(
  "mcp_integrations",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    serverId: uuid("server_id")
      .notNull()
      .references(() => mcpServerRegistryEntries.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => mcpServerVersions.id, { onDelete: "cascade" }),
    // Новая версия манифеста, прочитанная при проверке связи: применяется только кнопкой админа.
    pendingVersionId: uuid("pending_version_id").references(() => mcpServerVersions.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    // Адрес сервиса (без пути MCP) и полный адрес MCP = baseUrl + mcpPath манифеста.
    baseUrl: text("base_url").notNull(),
    mcpUrl: text("mcp_url").notNull(),
    status: varchar("status", { length: 32 }).$type<McpInstallationStatus>().notNull().default("draft"),
    credentialMode: varchar("credential_mode", { length: 32 }).$type<McpIntegrationCredentialMode>().notNull().default("user"),
    availability: varchar("availability", { length: 32 }).$type<McpIntegrationAvailability>().notNull().default("all"),
    autoEnable: boolean("auto_enable").notNull().default(false),
    // Несекретные настройки уровня installation из манифеста.
    settings: jsonb("settings").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    health: jsonb("health").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    discoveryFingerprint: varchar("discovery_fingerprint", { length: 128 }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastDiscoveredAt: timestamp("last_discovered_at", { withTimezone: true }),
    lastError: text("last_error"),
    // Когда админ последний раз сменил хост интеграции — пометка у пользователей с личными ключами.
    hostChangedAt: timestamp("host_changed_at", { withTimezone: true }),
    // Вход через внешнюю систему: адрес возврата, который администратор вписал в приложение у провайдера.
    oauthRedirectUri: text("oauth_redirect_uri"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    nameUniqueIdx: uniqueIndex("mcp_integrations_name_uq").on(sql`lower(${table.name})`),
    serverIdx: index("mcp_integrations_server_idx").on(table.serverId),
  }),
);

export type McpIntegration = typeof mcpIntegrations.$inferSelect;
export type McpIntegrationInsert = typeof mcpIntegrations.$inferInsert;

/** Служебный ключ, секрет связи и секретные настройки интеграции (server/secret-storage.ts). */
export const mcpIntegrationSecrets = pgTable(
  "mcp_integration_secrets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => mcpIntegrations.id, { onDelete: "cascade" }),
    encryptedSecrets: jsonb("encrypted_secrets").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    integrationUniqueIdx: uniqueIndex("mcp_integration_secrets_integration_uq").on(table.integrationId),
  }),
);

/** Пространства, которым доступна интеграция при availability = selected. */
export const mcpIntegrationWorkspaceAccess = pgTable(
  "mcp_integration_workspace_access",
  {
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => mcpIntegrations.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.integrationId, table.workspaceId] }),
    workspaceIdx: index("mcp_integration_workspace_access_workspace_idx").on(table.workspaceId),
  }),
);

/**
 * Инструменты интеграции — источник для копий в пространствах. Пин определения и карантин живут здесь:
 * пространство не перепинивает и не снимает карантин. min_confirmation_policy — нижняя граница
 * подтверждения, которую пространство может только ужесточить.
 */
export const mcpIntegrationTools = pgTable(
  "mcp_integration_tools",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => mcpIntegrations.id, { onDelete: "cascade" }),
    toolName: varchar("tool_name", { length: 255 }).notNull(),
    displayName: text("display_name").notNull(),
    description: text("description"),
    inputSchema: jsonb("input_schema").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    rawTool: jsonb("raw_tool").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    annotations: jsonb("annotations").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    permissionLevel: varchar("permission_level", { length: 32 }).$type<McpToolPermissionLevel>().notNull().default("write"),
    minConfirmationPolicy: varchar("min_confirmation_policy", { length: 32 })
      .$type<McpToolConfirmationPolicy>()
      .notNull()
      .default("ask"),
    defaultEnabled: boolean("default_enabled").notNull().default(true),
    defaultExposedToAgent: boolean("default_exposed_to_agent").notNull().default(true),
    healthStatus: varchar("health_status", { length: 32 }).$type<McpToolHealthStatus>().notNull().default("healthy"),
    pinnedDefinitionHash: varchar("pinned_definition_hash", { length: 128 }),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    integrityStatus: varchar("integrity_status", { length: 32 }).$type<PackageIntegrityStatus>().notNull().default("active"),
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    integrationToolUniqueIdx: uniqueIndex("mcp_integration_tools_integration_tool_uq").on(table.integrationId, table.toolName),
  }),
);

export type McpIntegrationTool = typeof mcpIntegrationTools.$inferSelect;

/**
 * Личный ключ сотрудника к MCP-интеграции (0418): один на пару «интеграция × пользователь», работает во всех
 * пространствах пользователя. Ключ зашифрован (server/secret-storage.ts); settings — настройки уровня user.
 */
export const mcpIntegrationUserConnections = pgTable(
  "mcp_integration_user_connections",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => mcpIntegrations.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    encryptedCredential: text("encrypted_credential").notNull(),
    settings: jsonb("settings").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    status: varchar("status", { length: 32 }).$type<McpUserConnectionStatus>().notNull().default("unchecked"),
    // Имя из инструмента «кто я» сервера: «Фролов Иван (cp.rp-it.ru)».
    externalIdentity: text("external_identity"),
    lastError: text("last_error"),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    // Вид подключения: ключ (`token`) или вход через внешнюю систему (`oauth2`, токен доступа — в encrypted_credential).
    credentialKind: varchar("credential_kind", { length: 16 }).$type<McpUserCredentialKind>().notNull().default("token"),
    encryptedRefreshToken: text("encrypted_refresh_token"),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
    grantedScopes: text("granted_scopes").array(),
    // Отпечаток настроек входа на момент входа: изменились адреса, приложение или права — нужен новый вход.
    oauthFingerprint: text("oauth_fingerprint"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pairUniqueIdx: uniqueIndex("mcp_integration_user_connections_pair_uq").on(table.integrationId, table.userId),
    userIdx: index("mcp_integration_user_connections_user_idx").on(table.userId),
  }),
);

export type McpIntegrationUserConnection = typeof mcpIntegrationUserConnections.$inferSelect;

export type McpUserCredentialKind = "token" | "oauth2";

/** Незавершённые входы через внешнюю систему: одноразовый `state` (хранится хэш), живут 10 минут. */
export const mcpOauthStates = pgTable(
  "mcp_oauth_states",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    stateHash: varchar("state_hash", { length: 64 }).notNull(),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => mcpIntegrations.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    encryptedCodeVerifier: text("encrypted_code_verifier"),
    returnTo: text("return_to"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => ({
    stateHashUniqueIdx: uniqueIndex("mcp_oauth_states_state_hash_uq").on(table.stateHash),
    expiresIdx: index("mcp_oauth_states_expires_idx").on(table.expiresAt),
    userIdx: index("mcp_oauth_states_user_idx").on(table.userId),
    integrationIdx: index("mcp_oauth_states_integration_idx").on(table.integrationId),
  }),
);

/** Файлы, которые агент выгрузил из песочницы для вызова MCP-инструмента; живут сутки. */
export const mcpStagedFiles = pgTable(
  "mcp_staged_files",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    executionId: varchar("execution_id").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    name: text("name").notNull(),
    mimeType: varchar("mime_type", { length: 255 }),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    executionIdx: index("mcp_staged_files_execution_idx").on(table.executionId),
    expiresIdx: index("mcp_staged_files_expires_idx").on(table.expiresAt),
    workspaceIdx: index("mcp_staged_files_workspace_idx").on(table.workspaceId),
  }),
);

/** Устойчивая очередь копирования инструментов интеграции в пространства: одна строка на пару. */
export const mcpIntegrationSyncJobs = pgTable(
  "mcp_integration_sync_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => mcpIntegrations.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 32 }).$type<McpIntegrationSyncJobStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pairUniqueIdx: uniqueIndex("mcp_integration_sync_jobs_pair_uq").on(table.integrationId, table.workspaceId),
    queueIdx: index("mcp_integration_sync_jobs_queue_idx").on(table.status, table.runAfter),
    workspaceIdx: index("mcp_integration_sync_jobs_workspace_idx").on(table.workspaceId),
  }),
);

export const packageDrafts = pgTable(
  "package_drafts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    kind: varchar("kind", { length: 32 }).$type<"plugin" | "skill">().notNull(),
    status: varchar("status", { length: 32 }).$type<PackageDraftStatus>().notNull().default("draft"),
    title: text("title").notNull(),
    prompt: text("prompt").notNull().default(""),
    selectedModelKey: text("selected_model_key").notNull(),
    selectedProviderId: varchar("selected_provider_id").references(() => llmProviders.id, { onDelete: "set null" }),
    latestVersionNumber: integer("latest_version_number").notNull().default(1),
    manifestDraft: jsonb("manifest_draft").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    publishedPackageId: varchar("published_package_id", { length: 255 }),
    publishedPackageVersion: varchar("published_package_version", { length: 100 }),
    approvedByUserId: varchar("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    kindIdx: index("package_drafts_kind_idx").on(table.kind, table.status, table.updatedAt),
    statusIdx: index("package_drafts_status_idx").on(table.status, table.updatedAt),
  }),
);

export type PackageDraft = typeof packageDrafts.$inferSelect;
export type PackageDraftInsert = typeof packageDrafts.$inferInsert;

export const packageDraftVersions = pgTable(
  "package_draft_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => packageDrafts.id, { onDelete: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    manifestDraft: jsonb("manifest_draft").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    normalizedSourceMap: jsonb("normalized_source_map").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    notes: text("notes"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    uniqueVersionIdx: uniqueIndex("package_draft_versions_draft_version_uq").on(table.draftId, table.versionNumber),
    draftIdx: index("package_draft_versions_draft_idx").on(table.draftId, table.createdAt),
  }),
);

export type PackageDraftVersion = typeof packageDraftVersions.$inferSelect;
export type PackageDraftVersionInsert = typeof packageDraftVersions.$inferInsert;

export const packageDraftSources = pgTable(
  "package_draft_sources",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => packageDrafts.id, { onDelete: "cascade" }),
    draftVersionId: uuid("draft_version_id")
      .notNull()
      .references(() => packageDraftVersions.id, { onDelete: "cascade" }),
    sourceKind: varchar("source_kind", { length: 32 }).$type<PackageDraftSourceKind>().notNull(),
    name: text("name").notNull(),
    mimeType: varchar("mime_type", { length: 255 }),
    content: text("content").notNull(),
    parsedSummary: jsonb("parsed_summary").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    draftIdx: index("package_draft_sources_draft_idx").on(table.draftId, table.createdAt),
    versionIdx: index("package_draft_sources_version_idx").on(table.draftVersionId, table.createdAt),
  }),
);

export type PackageDraftSource = typeof packageDraftSources.$inferSelect;
export type PackageDraftSourceInsert = typeof packageDraftSources.$inferInsert;

export const packageBuildRuns = pgTable(
  "package_build_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => packageDrafts.id, { onDelete: "cascade" }),
    draftVersionId: uuid("draft_version_id")
      .references(() => packageDraftVersions.id, { onDelete: "set null" }),
    status: varchar("status", { length: 32 }).$type<PackageBuildRunStatus>().notNull().default("running"),
    modelKey: text("model_key").notNull(),
    requestedByUserId: varchar("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    promptSnapshot: text("prompt_snapshot").notNull().default(""),
    inputSummary: jsonb("input_summary").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    resultSummary: jsonb("result_summary").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    draftIdx: index("package_build_runs_draft_idx").on(table.draftId, table.createdAt),
    statusIdx: index("package_build_runs_status_idx").on(table.status, table.createdAt),
  }),
);

export type PackageBuildRun = typeof packageBuildRuns.$inferSelect;
export type PackageBuildRunInsert = typeof packageBuildRuns.$inferInsert;

export const packageBuildRunSteps = pgTable(
  "package_build_run_steps",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    buildRunId: uuid("build_run_id")
      .notNull()
      .references(() => packageBuildRuns.id, { onDelete: "cascade" }),
    stepKey: varchar("step_key", { length: 100 }).notNull(),
    stepTitle: text("step_title").notNull(),
    stepOrder: integer("step_order").notNull().default(0),
    status: varchar("status", { length: 32 }).$type<PackageBuildRunStatus>().notNull().default("running"),
    input: jsonb("input").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    output: jsonb("output").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    buildIdx: index("package_build_run_steps_build_idx").on(table.buildRunId, table.stepOrder),
  }),
);

export type PackageBuildRunStep = typeof packageBuildRunSteps.$inferSelect;
export type PackageBuildRunStepInsert = typeof packageBuildRunSteps.$inferInsert;

export const packageValidationRuns = pgTable(
  "package_validation_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => packageDrafts.id, { onDelete: "cascade" }),
    draftVersionId: uuid("draft_version_id")
      .references(() => packageDraftVersions.id, { onDelete: "set null" }),
    status: varchar("status", { length: 32 }).$type<PackageValidationStatus>().notNull(),
    issues: jsonb("issues").$type<JsonObject[]>().notNull().default(sql`'[]'::jsonb`),
    testSummary: jsonb("test_summary").$type<JsonObject>().notNull().default(sql`'{}'::jsonb`),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    draftIdx: index("package_validation_runs_draft_idx").on(table.draftId, table.createdAt),
    statusIdx: index("package_validation_runs_status_idx").on(table.status, table.createdAt),
  }),
);

export type PackageValidationRun = typeof packageValidationRuns.$inferSelect;
export type PackageValidationRunInsert = typeof packageValidationRuns.$inferInsert;

// ─────────────────────────────────────────────────────────────────────────────
// RBAC — Enterprise Role-Based Access Control (Epic 1.62)
// ─────────────────────────────────────────────────────────────────────────────

/** Catalog of all available permissions in the system (workspace-scoped). */
export const permissionDefinitions = pgTable(
  "permission_definitions",
  {
    id: varchar("id", { length: 100 }).primaryKey(),
    module: varchar("module", { length: 50 }).notNull(),
    action: varchar("action", { length: 100 }).notNull(),
    description: text("description").notNull().default(""),
    isSensitive: boolean("is_sensitive").notNull().default(false),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    moduleActionIdx: uniqueIndex("permission_definitions_module_action_idx").on(
      table.module,
      table.action,
    ),
  }),
);

export type PermissionDefinition = typeof permissionDefinitions.$inferSelect;
export type PermissionDefinitionInsert = typeof permissionDefinitions.$inferInsert;

/** Custom and system roles within a workspace. */
export const workspaceRoles = pgTable(
  "workspace_roles",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description").notNull().default(""),
    isSystem: boolean("is_system").notNull().default(false),
    systemCode: varchar("system_code", { length: 50 }),
    priority: integer("priority").notNull().default(0),
    color: varchar("color", { length: 20 }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceIdx: index("workspace_roles_workspace_idx").on(table.workspaceId),
    // Partial unique index: only non-null system_code must be unique per workspace.
    // Custom roles have system_code = NULL so multiple custom roles per workspace are allowed.
    workspaceSystemCodeUniq: uniqueIndex("workspace_roles_ws_system_code_uq")
      .on(table.workspaceId, table.systemCode)
      .where(sql`system_code IS NOT NULL`),
  }),
);

export type WorkspaceRole = typeof workspaceRoles.$inferSelect;
export type WorkspaceRoleInsert = typeof workspaceRoles.$inferInsert;

/** Junction: permissions assigned to a workspace role. */
export const workspaceRolePermissions = pgTable(
  "workspace_role_permissions",
  {
    roleId: varchar("role_id")
      .notNull()
      .references(() => workspaceRoles.id, { onDelete: "cascade" }),
    permissionId: varchar("permission_id", { length: 100 })
      .notNull()
      .references(() => permissionDefinitions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.roleId, table.permissionId] }),
    roleIdx: index("workspace_role_permissions_role_idx").on(table.roleId),
    // 0260: FK-индекс под каскад удаления права (permission_id; в PK он 2-й после role_id).
    permissionIdx: index("workspace_role_permissions_permission_id_idx").on(table.permissionId),
  }),
);

export type WorkspaceRolePermission = typeof workspaceRolePermissions.$inferSelect;
export type WorkspaceRolePermissionInsert = typeof workspaceRolePermissions.$inferInsert;

/** Junction: roles assigned to workspace members (supports multiple roles per user). */
export const workspaceMemberRoleAssignments = pgTable(
  "workspace_member_role_assignments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: varchar("role_id")
      .notNull()
      .references(() => workspaceRoles.id, { onDelete: "cascade" }),
    assignedBy: varchar("assigned_by").references(() => users.id, { onDelete: "set null" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    // withTimezone is consistent with other temporal fields in the schema.
    // Expiry enforcement is future scope — a background job or query-time filter is needed.
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceMemberRoleUniq: uniqueIndex("wmra_workspace_user_role_uq").on(
      table.workspaceId,
      table.userId,
      table.roleId,
    ),
    workspaceUserIdx: index("wmra_workspace_user_idx").on(table.workspaceId, table.userId),
    workspaceRoleIdx: index("wmra_workspace_role_idx").on(table.workspaceId, table.roleId),
    // Supports efficient filtering of active (non-expired) assignments
    expiresAtIdx: index("wmra_expires_at_idx").on(table.expiresAt),
  }),
);

export type WorkspaceMemberRoleAssignment = typeof workspaceMemberRoleAssignments.$inferSelect;
export type WorkspaceMemberRoleAssignmentInsert = typeof workspaceMemberRoleAssignments.$inferInsert;

// ─── Корпоративный каталог (LDAP / AD) ──────────────────────────────────────
// docs/dev/directory-login.md. Подключение и политика каталога, правила «группа → пространство + роль»,
// связь учётки Уники с записью каталога, участие, выданное правилами, и журнал синхронизаций.

export const directoryPresets = ["active_directory", "freeipa", "generic_ldap"] as const;
export type DirectoryPreset = (typeof directoryPresets)[number];
export const directoryTlsModes = ["ldaps", "starttls"] as const;
export type DirectoryTlsMode = (typeof directoryTlsModes)[number];
export const directoryUnmatchedPolicies = ["default_workspace", "deny"] as const;
export type DirectoryUnmatchedPolicy = (typeof directoryUnmatchedPolicies)[number];
export const directoryPersonalWorkspaceModes = ["off", "on_first_login"] as const;
export type DirectoryPersonalWorkspaceMode = (typeof directoryPersonalWorkspaceModes)[number];
export const directorySyncKinds = ["delta", "full"] as const;
export type DirectorySyncKind = (typeof directorySyncKinds)[number];
export const directorySyncTriggers = ["schedule", "manual"] as const;
export type DirectorySyncTrigger = (typeof directorySyncTriggers)[number];
export const directorySyncStatuses = ["running", "succeeded", "failed", "halted_threshold"] as const;
export type DirectorySyncStatus = (typeof directorySyncStatuses)[number];
export const localLoginModes = ["all", "admins_only"] as const;
export type LocalLoginMode = (typeof localLoginModes)[number];

export type DirectoryHost = { host: string; port: number };
/** Группа каталога: неизменный идентификатор, текущий DN и имя для показа. */
export type DirectoryGroupRef = { id: string; dn: string; name: string };
/** Переопределения атрибутов пресета: ключ — роль атрибута (login, email, …), значение — имя в каталоге. */
export type DirectoryAttributeMap = Partial<Record<string, string>>;
/** Курсор прохода изменений: номер USN конкретного контроллера (AD) или метка времени (остальные). */
export type DirectoryDeltaCursor = { host: string; usn: string } | { timestamp: string };
export type DirectorySyncCounters = {
  seen: number;
  created: number;
  updated: number;
  disabled: number;
  enabled: number;
  membershipsAdded: number;
  membershipsRemoved: number;
  conflicts: number;
};
export type DirectorySyncIssue = {
  kind: "email_conflict" | "invalid_entry";
  externalId?: string;
  userId?: string;
  workspaceId?: string;
  detail?: string;
};

export const directoryProviders = pgTable("directory_providers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  displayName: text("display_name").notNull(),
  isEnabled: boolean("is_enabled").notNull().default(false),
  /** Каталог для логина без домена (`ivanov`). */
  isDefault: boolean("is_default").notNull().default(false),
  preset: text("preset").$type<DirectoryPreset>().notNull().default("active_directory"),
  hosts: jsonb("hosts").$type<DirectoryHost[]>().notNull().default(sql`'[]'::jsonb`),
  tlsMode: text("tls_mode").$type<DirectoryTlsMode>().notNull().default("ldaps"),
  caPem: text("ca_pem").notNull().default(""),
  bindDn: text("bind_dn").notNull().default(""),
  /** Пароль служебной учётки, зашифрованный `server/secret-storage.ts`. */
  bindPasswordEncrypted: text("bind_password_encrypted").notNull().default(""),
  userBaseDn: text("user_base_dn").notNull().default(""),
  userFilter: text("user_filter").notNull().default(""),
  groupBaseDn: text("group_base_dn").notNull().default(""),
  /** UPN-суффиксы и NetBIOS-имена, по которым логин направляется в этот каталог. */
  loginDomains: jsonb("login_domains").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  attributeMap: jsonb("attribute_map").$type<DirectoryAttributeMap>().notNull().default(sql`'{}'::jsonb`),
  accessGroup: jsonb("access_group").$type<DirectoryGroupRef | null>(),
  unmatchedPolicy: text("unmatched_policy").$type<DirectoryUnmatchedPolicy>().notNull().default("deny"),
  defaultWorkspaceId: varchar("default_workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  defaultRoleId: varchar("default_role_id").references(() => workspaceRoles.id, { onDelete: "set null" }),
  personalWorkspaceMode: text("personal_workspace_mode")
    .$type<DirectoryPersonalWorkspaceMode>()
    .notNull()
    .default("off"),
  syncIntervalMinutes: integer("sync_interval_minutes").notNull().default(15),
  fullSyncHour: integer("full_sync_hour").notNull().default(3),
  fullSyncMinute: integer("full_sync_minute").notNull().default(0),
  disableThresholdPercent: integer("disable_threshold_percent").notNull().default(10),
  loginFailuresLimit: integer("login_failures_limit").notNull().default(5),
  connectTimeoutMs: integer("connect_timeout_ms").notNull().default(5000),
  operationTimeoutMs: integer("operation_timeout_ms").notNull().default(10000),
  poolSize: integer("pool_size").notNull().default(4),
  deltaCursor: jsonb("delta_cursor").$type<DirectoryDeltaCursor | null>(),
  lastFullSyncAt: timestamp("last_full_sync_at", { withTimezone: true }),
  lastDeltaSyncAt: timestamp("last_delta_sync_at", { withTimezone: true }),
  syncRequestedKind: text("sync_requested_kind").$type<DirectorySyncKind | null>(),
  /** Когда синхронизацию поставили в очередь: по нему экран замечает, что запуск задерживается. */
  syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
  /** Разовое разрешение превысить порог отключений в следующей полной сверке. */
  syncForceThreshold: boolean("sync_force_threshold").notNull().default(false),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  presetChk: check("directory_providers_preset_chk", sql`${table.preset} IN ('active_directory', 'freeipa', 'generic_ldap')`),
  tlsModeChk: check("directory_providers_tls_mode_chk", sql`${table.tlsMode} IN ('ldaps', 'starttls')`),
  unmatchedPolicyChk: check(
    "directory_providers_unmatched_policy_chk",
    sql`${table.unmatchedPolicy} IN ('default_workspace', 'deny')`,
  ),
  personalWorkspaceModeChk: check(
    "directory_providers_personal_workspace_mode_chk",
    sql`${table.personalWorkspaceMode} IN ('off', 'on_first_login')`,
  ),
  defaultWorkspaceIdx: index("directory_providers_default_workspace_idx").on(table.defaultWorkspaceId),
  defaultRoleIdx: index("directory_providers_default_role_idx").on(table.defaultRoleId),
}));

export type DirectoryProvider = typeof directoryProviders.$inferSelect;
export type DirectoryProviderInsert = typeof directoryProviders.$inferInsert;

export const directoryGroupRules = pgTable(
  "directory_group_rules",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    providerId: varchar("provider_id")
      .notNull()
      .references(() => directoryProviders.id, { onDelete: "cascade" }),
    groupExternalId: text("group_external_id").notNull(),
    groupDn: text("group_dn").notNull(),
    groupName: text("group_name").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    roleId: varchar("role_id")
      .notNull()
      .references(() => workspaceRoles.id, { onDelete: "cascade" }),
    createdByAdminId: varchar("created_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    ruleUniq: uniqueIndex("directory_group_rules_uq").on(
      table.providerId,
      table.groupExternalId,
      table.workspaceId,
      table.roleId,
    ),
    workspaceIdx: index("directory_group_rules_workspace_idx").on(table.workspaceId),
    roleIdx: index("directory_group_rules_role_idx").on(table.roleId),
  }),
);

export type DirectoryGroupRule = typeof directoryGroupRules.$inferSelect;
export type DirectoryGroupRuleInsert = typeof directoryGroupRules.$inferInsert;

export const userDirectoryLinks = pgTable(
  "user_directory_links",
  {
    userId: varchar("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    providerId: varchar("provider_id")
      .notNull()
      .references(() => directoryProviders.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    dn: text("dn").notNull(),
    login: text("login").notNull(),
    upn: text("upn").notNull().default(""),
    /** Истина, только если `users.email` взят из почтового атрибута каталога: на остальные адреса письма не шлём. */
    emailIsMailbox: boolean("email_is_mailbox").notNull().default(false),
    attributesHash: text("attributes_hash").notNull().default(""),
    /** Учётку заблокировал каталог: синхронизация вправе снять блокировку, ручную — нет. */
    disabledByDirectory: boolean("disabled_by_directory").notNull().default(false),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    externalUniq: uniqueIndex("user_directory_links_provider_external_uq").on(table.providerId, table.externalId),
  }),
);

export type UserDirectoryLink = typeof userDirectoryLinks.$inferSelect;
export type UserDirectoryLinkInsert = typeof userDirectoryLinks.$inferInsert;

/** Участие и роли, выданные правилами каталога: синхронизация снимает только их. */
export const directoryMembershipGrants = pgTable(
  "directory_membership_grants",
  {
    providerId: varchar("provider_id")
      .notNull()
      .references(() => directoryProviders.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    roleId: varchar("role_id")
      .notNull()
      .references(() => workspaceRoles.id, { onDelete: "cascade" }),
    /** Правило создало само участие, а не только добавило роль к уже существующему. */
    createdMembership: boolean("created_membership").notNull().default(false),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.providerId, table.userId, table.workspaceId, table.roleId] }),
    userIdx: index("directory_membership_grants_user_idx").on(table.userId),
    workspaceIdx: index("directory_membership_grants_workspace_idx").on(table.workspaceId),
    roleIdx: index("directory_membership_grants_role_idx").on(table.roleId),
  }),
);

export type DirectoryMembershipGrant = typeof directoryMembershipGrants.$inferSelect;
export type DirectoryMembershipGrantInsert = typeof directoryMembershipGrants.$inferInsert;

export const directorySyncRuns = pgTable(
  "directory_sync_runs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    providerId: varchar("provider_id")
      .notNull()
      .references(() => directoryProviders.id, { onDelete: "cascade" }),
    kind: text("kind").$type<DirectorySyncKind>().notNull(),
    trigger: text("trigger").$type<DirectorySyncTrigger>().notNull(),
    status: text("status").$type<DirectorySyncStatus>().notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    counters: jsonb("counters").$type<Partial<DirectorySyncCounters>>().notNull().default(sql`'{}'::jsonb`),
    issues: jsonb("issues").$type<DirectorySyncIssue[]>().notNull().default(sql`'[]'::jsonb`),
    errorMessage: text("error_message"),
  },
  (table) => ({
    providerStartedIdx: index("directory_sync_runs_provider_started_idx").on(table.providerId, table.startedAt),
  }),
);

export type DirectorySyncRun = typeof directorySyncRuns.$inferSelect;
export type DirectorySyncRunInsert = typeof directorySyncRuns.$inferInsert;

/** Политика входа уровня установки (singleton). */
/**
 * Ключи подписи сервисных токенов (ES256): монолит подписывает короткие токены на вызов внутреннего сервиса,
 * сервисы проверяют их открытым ключом из JWKS. Ключ создаётся сам, закрытая часть — шифротекстом.
 */
export const serviceSigningKeys = pgTable("service_signing_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()::text`),
  kid: varchar("kid", { length: 64 }).notNull().unique(),
  algorithm: varchar("algorithm", { length: 16 }).notNull().default("ES256"),
  publicJwk: jsonb("public_jwk").$type<Record<string, string>>().notNull(),
  privateKey: secretText("private_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }),
});
export type ServiceSigningKey = typeof serviceSigningKeys.$inferSelect;

export const authPolicySettings = pgTable("auth_policy_settings", {
  id: varchar("id").primaryKey().default("auth_policy_settings_singleton"),
  localLoginMode: text("local_login_mode").$type<LocalLoginMode>().notNull().default("all"),
  // Переопределения потолков частоты из админки (shared/rate-limit-policy.ts); пусто — по умолчанию.
  rateLimits: jsonb("rate_limits").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
  // Политика блокировки учётной записи (shared/account-lockout-policy.ts); пусто — по умолчанию (выключена).
  accountLockout: jsonb("account_lockout").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // Политика паролей (shared/password-policy.ts); пусто — по умолчанию.
  passwordPolicy: jsonb("password_policy").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  // Политика сеансов и неактивных учётных записей (shared/session-policy.ts); пусто — по умолчанию.
  sessionPolicy: jsonb("session_policy").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
}, (table) => ({
  localLoginModeChk: check("auth_policy_settings_local_login_mode_chk", sql`${table.localLoginMode} IN ('all', 'admins_only')`),
}));

export type AuthPolicySettings = typeof authPolicySettings.$inferSelect;

/**
 * Прежние хеши паролей для правила «не повторять последние N» (0505). Хранится хеш bcrypt, не
 * пароль; лишние строки сверх потолка истории удаляются при каждой смене.
 */
export const userPasswordHistory = pgTable(
  "user_password_history",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    userCreatedIdx: index("user_password_history_user_created_idx").on(table.userId, table.createdAt),
  }),
);

export const directorySyncEventOrigins = ["sync", "login", "admin"] as const;
export type DirectorySyncEventOrigin = (typeof directorySyncEventOrigins)[number];
export const directorySyncEventKinds = [
  "user_created",
  "user_updated",
  "user_disabled",
  "user_enabled",
  "user_linked",
  "access_granted",
  "access_revoked",
  "issue",
] as const;
export type DirectorySyncEventKind = (typeof directorySyncEventKinds)[number];
/** Подробности события: изменённые поля «было → стало», причина выдачи доступа, текст замечания. */
export type DirectorySyncEventDetails = {
  login?: string;
  changes?: Array<{ field: "fullName" | "email" | "login" | "dn"; from: string; to: string }>;
  reason?: "rule" | "default_workspace" | "disabled" | "out_of_scope" | "rule_removed";
  groupName?: string;
  email?: string;
  emailIsMailbox?: boolean;
  issue?: string;
};

/** Журнал событий каталога. Срок хранения — политика janitor `pg.directory_sync_events`. */
export const directorySyncEvents = pgTable(
  "directory_sync_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    providerId: varchar("provider_id")
      .notNull()
      .references(() => directoryProviders.id, { onDelete: "cascade" }),
    runId: varchar("run_id").references(() => directorySyncRuns.id, { onDelete: "set null" }),
    origin: text("origin").$type<DirectorySyncEventOrigin>().notNull(),
    kind: text("kind").$type<DirectorySyncEventKind>().notNull(),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    /** ФИО и логин на момент события: журнал читаем и после удаления учётной записи. */
    userLabel: text("user_label").notNull().default(""),
    workspaceId: varchar("workspace_id"),
    workspaceName: text("workspace_name"),
    roleName: text("role_name"),
    details: jsonb("details").$type<DirectorySyncEventDetails>().notNull().default(sql`'{}'::jsonb`),
    actorId: varchar("actor_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    originChk: check("directory_sync_events_origin_chk", sql`${table.origin} IN ('sync', 'login', 'admin')`),
    kindChk: check(
      "directory_sync_events_kind_chk",
      sql`${table.kind} IN ('user_created', 'user_updated', 'user_disabled', 'user_enabled', 'user_linked', 'access_granted', 'access_revoked', 'issue')`,
    ),
    runKindIdx: index("directory_sync_events_run_kind_idx").on(table.runId, table.kind, table.occurredAt),
    providerOccurredIdx: index("directory_sync_events_provider_occurred_idx").on(table.providerId, table.occurredAt),
    userOccurredIdx: index("directory_sync_events_user_occurred_idx").on(table.userId, table.occurredAt),
    occurredAtIdx: index("directory_sync_events_occurred_at_idx").on(table.occurredAt),
  }),
);

export type DirectorySyncEvent = typeof directorySyncEvents.$inferSelect;
export type DirectorySyncEventInsert = typeof directorySyncEvents.$inferInsert;

// ─── Resource-Level Access Control (Epic 6) ─────────────────────────────────

/** ACL rules for KB resources (knowledge_base, knowledge_node). */
export const resourceAccessRules = pgTable(
  "resource_access_rules",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** e.g. 'knowledge_base' | 'knowledge_node' */
    resourceType: varchar("resource_type", { length: 50 }).notNull(),
    resourceId: varchar("resource_id").notNull(),
    principalType: varchar("principal_type", { length: 10 })
      .$type<"role" | "user">()
      .notNull(),
    /** Role ID or User ID */
    principalId: varchar("principal_id").notNull(),
    accessLevel: varchar("access_level", { length: 20 })
      .$type<"view" | "edit" | "manage">()
      .notNull(),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceIdx: index("rar_workspace_idx").on(table.workspaceId),
    resourceIdx: index("rar_resource_idx").on(table.workspaceId, table.resourceType, table.resourceId),
    principalUniq: uniqueIndex("rar_principal_uq").on(
      table.workspaceId,
      table.resourceType,
      table.resourceId,
      table.principalType,
      table.principalId,
    ),
  }),
);

export type ResourceAccessRule = typeof resourceAccessRules.$inferSelect;
export type ResourceAccessRuleInsert = typeof resourceAccessRules.$inferInsert;

export const resourceTypeValues = ["knowledge_base", "knowledge_node"] as const;
export type ResourceType = (typeof resourceTypeValues)[number];
export type ResourceAccessLevel = "view" | "edit" | "manage";
export type ResourcePrincipalType = "role" | "user";

export interface SetResourceRuleInput {
  principalType: ResourcePrincipalType;
  principalId: string;
  accessLevel: ResourceAccessLevel;
}

// ─── Cross-Workspace Knowledge Base Sharing (on-prem) ─────────────────────────
//
// Грант = кросс-воркспейс entitlement «пространство-владелец расшарило свою KB
// пространству-получателю на чтение». Это ОТДЕЛЬНАЯ таблица (а не resource_access_rules),
// потому что нужны ДВА разных workspace FK (owner/grantee); старый ACL это структурно
// не выражает (один workspace_id NOT NULL + principal role|user).
// Фича строго on-prem — авторизация и мутации обёрнуты resolveDeploymentMode()==='onprem'
// (см. server/acl/kb-share-grants.ts). Дизайн: docs/knowledge-base-sharing-design.md.

export const knowledgeBaseGrantAccessLevels = ["read"] as const;
export type KnowledgeBaseGrantAccessLevel = (typeof knowledgeBaseGrantAccessLevels)[number];

/** Активные/отозванные гранты на кросс-воркспейс read-доступ к KB. */
export const knowledgeBaseGrants = pgTable(
  "knowledge_base_grants",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    baseId: varchar("base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    ownerWorkspaceId: varchar("owner_workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    granteeWorkspaceId: varchar("grantee_workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** В MVP только 'read' (CHECK в миграции 0243). */
    accessLevel: varchar("access_level", { length: 10 })
      .$type<KnowledgeBaseGrantAccessLevel>()
      .notNull()
      .default("read"),
    /** 'manual' | 'build:<buildId>' — провенанс гранта (Фаза 3 — доставка через Сборки). */
    source: varchar("source", { length: 64 }).notNull().default("manual"),
    grantedByUserId: varchar("granted_by_user_id").references(() => users.id, { onDelete: "set null" }),
    grantedAt: timestamp("granted_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    /** soft-revoke — отозванный грант не удаляется (audit trail). NULL = активен. */
    revokedAt: timestamp("revoked_at"),
    revokedByUserId: varchar("revoked_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    // Активный грант уникален на пару (base, grantee); повторный grant после revoke не блокируется.
    activeUniq: uniqueIndex("kbg_active_uq")
      .on(table.baseId, table.granteeWorkspaceId)
      .where(sql`revoked_at IS NULL`),
    // Горячий путь: «какие base_id видит этот workspace».
    granteeIdx: index("kbg_grantee_idx")
      .on(table.granteeWorkspaceId)
      .where(sql`revoked_at IS NULL`),
    // UX владельца: «кому я раздал и на какие KB».
    ownerBaseIdx: index("kbg_owner_base_idx").on(table.ownerWorkspaceId, table.baseId),
  }),
);

export type KnowledgeBaseGrant = typeof knowledgeBaseGrants.$inferSelect;
export type KnowledgeBaseGrantInsert = typeof knowledgeBaseGrants.$inferInsert;

export const knowledgeBaseGrantEventTypes = [
  "granted",
  "revoked",
  "build_install_grant",
  "build_uninstall_revoke",
  "instance_shared",
  "instance_unshared",
] as const;
export type KnowledgeBaseGrantEventType = (typeof knowledgeBaseGrantEventTypes)[number];

/** Append-only журнал выдачи/отзыва грантов (forensics, INV-7). */
export const knowledgeBaseGrantEvents = pgTable(
  "knowledge_base_grant_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    grantId: varchar("grant_id").references(() => knowledgeBaseGrants.id, { onDelete: "set null" }),
    baseId: varchar("base_id").notNull(),
    ownerWorkspaceId: varchar("owner_workspace_id").notNull(),
    granteeWorkspaceId: varchar("grantee_workspace_id").notNull(),
    event: varchar("event", { length: 24 }).$type<KnowledgeBaseGrantEventType>().notNull(),
    actorUserId: varchar("actor_user_id"),
    /** Режим деплоя на момент события (на cloud событий быть не должно — страховка аудита). */
    deploymentMode: varchar("deployment_mode", { length: 10 }).notNull(),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    baseIdx: index("kbge_base_idx").on(table.baseId, table.createdAt),
  }),
);

export type KnowledgeBaseGrantEvent = typeof knowledgeBaseGrantEvents.$inferSelect;
export type KnowledgeBaseGrantEventInsert = typeof knowledgeBaseGrantEvents.$inferInsert;

// ─── Agent Context: Instructions (instance / workspace / assistant) ───────────
// Дизайн: docs/assistant-context-and-skills-design.md (§4.4).
// Развязка WHAT/HOW: инструкции на уровнях инстанс → пространство → ассистент собираются единым слоем
// (server/agent-context/assistant-context-service.ts) для обоих путей промпта (чат и агент).

/** Глобальная инструкция агента на весь инстанс. Админ-домен (requireAdmin), без workspace_id. */
export const instanceInstructions = pgTable("instance_instructions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  body: text("body").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  version: integer("version").notNull().default(1),
  updatedBy: varchar("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export type InstanceInstruction = typeof instanceInstructions.$inferSelect;
export type InstanceInstructionInsert = typeof instanceInstructions.$inferInsert;

export const instructionDocumentScopes = ["workspace", "agent", "user"] as const;
export type InstructionDocumentScope = (typeof instructionDocumentScopes)[number];

/** Инструкции уровня пространство/ассистент/[личный] (workspace-домен), версионируемый текст-слой. */
export const instructionDocuments = pgTable(
  "instruction_documents",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    scope: varchar("scope", { length: 16 }).$type<InstructionDocumentScope>().notNull(),
    /** assistantId | userId; NULL для scope='workspace'. Полиморфная ссылка — без FK. */
    scopeRefId: varchar("scope_ref_id"),
    body: text("body").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    version: integer("version").notNull().default(1),
    updatedBy: varchar("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    // Один документ на (пространство, уровень, объект); COALESCE — чтобы scope='workspace' (ref NULL)
    // оставался уникальным (NULL в обычном UNIQUE различны).
    scopeUniq: uniqueIndex("instruction_documents_scope_uq").on(
      table.workspaceId,
      table.scope,
      sql`COALESCE(${table.scopeRefId}, '')`,
    ),
    // Личные документы (scope='user') чистятся при выходе участника и удалении пользователя — FK у scope_ref_id нет.
    userRefIdx: index("instruction_documents_user_ref_idx")
      .on(table.scopeRefId)
      .where(sql`${table.scope} = 'user'`),
  }),
);

export type InstructionDocument = typeof instructionDocuments.$inferSelect;
export type InstructionDocumentInsert = typeof instructionDocuments.$inferInsert;

// ─── Agent Context: Memory (workspace / assistant / user) ─────────────────────
// Короткие факты, которые чат и агент получают в промпт как ДАННЫЕ (не указания) — отдельно от документов инструкций.
// Личную память агент ведёт сам; память пространства и ассистента меняется только по просьбе человека с правом, через
// карточку подтверждения. Явные FK вместо полиморфной ссылки: каскад при удалении пользователя или ассистента обязателен
// (личная память — персональные данные). Личная память привязана к пространству: сведения пространства не утекают в
// другие пространства и уходят вместе с ним. Лимиты и форма — shared/agent-memory.ts.

export const memoryScopes = ["workspace", "agent_shared", "agent", "user"] as const;
export type MemoryScope = (typeof memoryScopes)[number];
export const memoryNodeKinds = ["folder", "document"] as const;
export type MemoryNodeKind = (typeof memoryNodeKinds)[number];

/**
 * Память трёх уровней (shared/agent-memory.ts) — папка маленьких документов, как на диске: папки и документы с
 * заголовком, строкой описания и текстом. В промпт агента идёт только оглавление, текст он читает по требованию.
 * Уровни (scope): workspace — общий справочник пространства; user — личная память человека, одна на все пространства;
 * assistant — личная память человека внутри одного ассистента (у каждого пользователя своя, как чаты);
 * agent_shared — общая память ассистента для всех его пользователей (пишут `memory:manage` и обучение ассистента).
 * Каскады: удаление папки уносит содержимое; пространство, ассистент и пользователь — свою память.
 */
export const memoryNodes = pgTable(
  "memory_nodes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    /** Пространство (scope workspace, assistant и agent_shared); у личной памяти NULL — она одна на все пространства. */
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    scope: varchar("scope", { length: 16 }).$type<MemoryScope>().notNull(),
    /** Владелец личной памяти (scope user и assistant). */
    userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** scope='agent' — личная память пользователя внутри ассистента; scope='agent_shared' — общая память ассистента. */
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 16 }).$type<MemoryNodeKind>().notNull().default("document"),
    /** Родительская папка; NULL — корень уровня. */
    parentId: varchar("parent_id").references((): AnyPgColumn => memoryNodes.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 120 }).notNull(),
    /** Строка оглавления: по ней агент решает, открывать ли документ. Пусто — берётся первая строка текста. */
    description: varchar("description", { length: 200 }),
    /** Текст документа; у папки NULL. Длину (shared/agent-memory.ts) проверяет zod: лимит меняется без миграции. */
    body: text("body"),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: varchar("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    /** Когда агент последний раз открывал документ (memory.read): по нему и по updated_at оглавление отбирает нужное. */
    lastReadAt: timestamp("last_read_at"),
  },
  (table) => ({
    scopeCheck: check("memory_nodes_scope_check", sql`${table.scope} IN ('workspace', 'agent_shared', 'agent', 'user')`),
    kindCheck: check(
      "memory_nodes_kind_check",
      sql`(${table.kind} = 'document' AND ${table.body} IS NOT NULL) OR (${table.kind} = 'folder' AND ${table.body} IS NULL)`,
    ),
    // Строка принадлежит ровно той сущности, которую называет scope.
    scopeRefCheck: check(
      "memory_nodes_scope_ref_check",
      sql`(${table.scope} = 'workspace' AND ${table.workspaceId} IS NOT NULL AND ${table.userId} IS NULL AND ${table.agentId} IS NULL) OR (${table.scope} = 'agent_shared' AND ${table.workspaceId} IS NOT NULL AND ${table.agentId} IS NOT NULL AND ${table.userId} IS NULL) OR (${table.scope} = 'agent' AND ${table.workspaceId} IS NOT NULL AND ${table.agentId} IS NOT NULL AND ${table.userId} IS NOT NULL) OR (${table.scope} = 'user' AND ${table.workspaceId} IS NULL AND ${table.userId} IS NOT NULL AND ${table.agentId} IS NULL)`,
    ),
    // Один заголовок в папке без учёта регистра: «тот же документ» обновляется, а не дублируется.
    titleUniq: uniqueIndex("memory_nodes_title_uq").on(
      sql`COALESCE(${table.workspaceId}, '')`,
      table.scope,
      sql`COALESCE(${table.userId}, '')`,
      sql`COALESCE(${table.agentId}, '')`,
      sql`COALESCE(${table.parentId}, '')`,
      sql`lower(${table.title})`,
    ),
    parentIdx: index("memory_nodes_parent_idx").on(table.parentId),
    workspaceIdx: index("memory_nodes_workspace_idx").on(table.workspaceId, table.scope, table.updatedAt),
    agentIdx: index("memory_nodes_agent_idx")
      .on(table.agentId, table.userId, table.updatedAt)
      .where(sql`${table.agentId} IS NOT NULL`),
    userIdx: index("memory_nodes_user_idx")
      .on(table.userId, table.scope, table.updatedAt)
      .where(sql`${table.userId} IS NOT NULL`),
  }),
);

export type MemoryNode = typeof memoryNodes.$inferSelect;
export type MemoryNodeInsert = typeof memoryNodes.$inferInsert;

// ─── Agent Context: Rules (instance / workspace / assistant / user) ──────────
// «Правила» — клиентские хуки агента (shared/agent-rules.ts, миграция 0430): проверка перед сдачей результата, до и после
// операции. Версии неизменяемы (триггер), включение привязано к отпечатку версии; агент правило только предлагает.

export const agentRuleLevels = ["instance", "workspace", "agent", "user"] as const;
export type AgentRuleLevel = (typeof agentRuleLevels)[number];
export const agentRuleEventKinds = ["before_submit", "before_operation", "after_operation"] as const;
export type AgentRuleEventKind = (typeof agentRuleEventKinds)[number];
export const agentRuleStates = ["draft", "active", "disabled", "archived"] as const;
export type AgentRuleStateKind = (typeof agentRuleStates)[number];
export const agentRuleModes = ["observe", "remind", "return", "deny", "require_approval"] as const;
export type AgentRuleModeKind = (typeof agentRuleModes)[number];

/** Правило: уровень, состояние, режим и действующая версия. `revision` — оптимистичная блокировка экрана. */
export const agentRules = pgTable(
  "agent_rules",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    level: varchar("level", { length: 16 }).$type<AgentRuleLevel>().notNull(),
    /** Пространство (уровни workspace и assistant); у инсталляции и личных — NULL. */
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: varchar("agent_id").references(() => agents.id, { onDelete: "cascade" }),
    /** Владелец личного правила: действует в его сессиях во всех пространствах. */
    userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    description: varchar("description", { length: 500 }),
    /** Событие правила; новая версия его не меняет. */
    event: varchar("event", { length: 32 }).$type<AgentRuleEventKind>().notNull(),
    state: varchar("state", { length: 16 }).$type<AgentRuleStateKind>().notNull().default("draft"),
    mode: varchar("mode", { length: 24 }).$type<AgentRuleModeKind>().notNull().default("observe"),
    origin: varchar("origin", { length: 16 }).$type<"agent" | "human">().notNull().default("human"),
    activeVersionId: varchar("active_version_id").references((): AnyPgColumn => agentRuleVersions.id, { onDelete: "set null" }),
    /** Отпечаток включённой версии: правило действует, только пока он совпадает со спецификацией версии. */
    enabledSpecHash: varchar("enabled_spec_hash", { length: 64 }),
    revision: integer("revision").notNull().default(0),
    reviewDueAt: timestamp("review_due_at"),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: varchar("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    levelCheck: check("agent_rules_level_check", sql`${table.level} IN ('instance', 'workspace', 'agent', 'user')`),
    eventCheck: check("agent_rules_event_check", sql`${table.event} IN ('before_submit', 'before_operation', 'after_operation')`),
    stateCheck: check("agent_rules_state_check", sql`${table.state} IN ('draft', 'active', 'disabled', 'archived')`),
    modeCheck: check("agent_rules_mode_check", sql`${table.mode} IN ('observe', 'remind', 'return', 'deny', 'require_approval')`),
    originCheck: check("agent_rules_origin_check", sql`${table.origin} IN ('agent', 'human')`),
    levelRefCheck: check(
      "agent_rules_level_ref_check",
      sql`(${table.level} = 'instance' AND ${table.workspaceId} IS NULL AND ${table.agentId} IS NULL AND ${table.userId} IS NULL) OR (${table.level} = 'workspace' AND ${table.workspaceId} IS NOT NULL AND ${table.agentId} IS NULL AND ${table.userId} IS NULL) OR (${table.level} = 'agent' AND ${table.workspaceId} IS NOT NULL AND ${table.agentId} IS NOT NULL AND ${table.userId} IS NULL) OR (${table.level} = 'user' AND ${table.workspaceId} IS NULL AND ${table.agentId} IS NULL AND ${table.userId} IS NOT NULL)`,
    ),
    activeVersionCheck: check(
      "agent_rules_active_version_check",
      sql`${table.state} <> 'active' OR (${table.activeVersionId} IS NOT NULL AND ${table.enabledSpecHash} IS NOT NULL)`,
    ),
    workspaceIdx: index("agent_rules_workspace_idx").on(table.workspaceId, table.state).where(sql`${table.workspaceId} IS NOT NULL`),
    agentIdx: index("agent_rules_agent_idx").on(table.agentId).where(sql`${table.agentId} IS NOT NULL`),
    userIdx: index("agent_rules_user_idx").on(table.userId, table.state).where(sql`${table.userId} IS NOT NULL`),
    instanceIdx: index("agent_rules_instance_idx").on(table.state).where(sql`${table.level} = 'instance'`),
    activeVersionIdx: index("agent_rules_active_version_idx").on(table.activeVersionId),
    createdByIdx: index("agent_rules_created_by_idx").on(table.createdBy),
    updatedByIdx: index("agent_rules_updated_by_idx").on(table.updatedBy),
  }),
);

export type AgentRuleRow = typeof agentRules.$inferSelect;
export type AgentRuleInsert = typeof agentRules.$inferInsert;

/** Неизменяемая версия правила: правку спецификации, примеров и происхождения запрещает триггер — только новая версия. */
export const agentRuleVersions = pgTable(
  "agent_rule_versions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    ruleId: varchar("rule_id")
      .notNull()
      .references((): AnyPgColumn => agentRules.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    spec: jsonb("spec").$type<Record<string, unknown>>().notNull(),
    specHash: varchar("spec_hash", { length: 64 }).notNull(),
    examples: jsonb("examples").$type<Record<string, unknown>>().notNull().default(sql`'{"fire":[],"pass":[]}'::jsonb`),
    sourcePhrase: text("source_phrase"),
    provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    /** Итоги проверки до включения: контрольные примеры и прогон на истории. */
    checks: jsonb("checks").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    ruleVersionUq: uniqueIndex("agent_rule_versions_rule_version_uq").on(table.ruleId, table.version),
    createdByIdx: index("agent_rule_versions_created_by_idx").on(table.createdBy),
  }),
);

export type AgentRuleVersionRow = typeof agentRuleVersions.$inferSelect;
export type AgentRuleVersionInsert = typeof agentRuleVersions.$inferInsert;

/** Журнал срабатываний (180 дней): без содержимого документов — только короткое сообщение и улика. */
export const agentRuleEvents = pgTable(
  "agent_rule_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    ruleId: varchar("rule_id")
      .notNull()
      .references(() => agentRules.id, { onDelete: "cascade" }),
    versionId: varchar("version_id").references(() => agentRuleVersions.id, { onDelete: "set null" }),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
    runId: varchar("run_id", { length: 64 }),
    chatId: varchar("chat_id", { length: 64 }),
    executionId: varchar("execution_id", { length: 64 }),
    event: varchar("event", { length: 32 }).$type<AgentRuleEventKind>().notNull(),
    verdict: varchar("verdict", { length: 16 }).$type<"pass" | "fail" | "error" | "skipped">().notNull(),
    action: varchar("action", { length: 24 }).notNull(),
    message: varchar("message", { length: 500 }),
    evidence: varchar("evidence", { length: 500 }),
    /** Ключ события агента: повтор доставки не дублирует строку. */
    sourceKey: varchar("source_key", { length: 160 }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    eventCheck: check("agent_rule_events_event_check", sql`${table.event} IN ('before_submit', 'before_operation', 'after_operation')`),
    verdictCheck: check("agent_rule_events_verdict_check", sql`${table.verdict} IN ('pass', 'fail', 'error', 'skipped')`),
    actionCheck: check(
      "agent_rule_events_action_check",
      sql`${table.action} IN ('observed', 'reminded', 'returned', 'denied', 'approval_required', 'exhausted', 'unchecked', 'overridden')`,
    ),
    ruleCreatedIdx: index("agent_rule_events_rule_created_idx").on(table.ruleId, table.createdAt),
    workspaceCreatedIdx: index("agent_rule_events_workspace_created_idx").on(table.workspaceId, table.createdAt),
    createdIdx: index("agent_rule_events_created_idx").on(table.createdAt),
    versionIdx: index("agent_rule_events_version_idx").on(table.versionId),
    userIdx: index("agent_rule_events_user_idx").on(table.userId),
    sourceKeyUq: uniqueIndex("agent_rule_events_source_key_uq").on(table.sourceKey).where(sql`${table.sourceKey} IS NOT NULL`),
  }),
);

export type AgentRuleEventRow = typeof agentRuleEvents.$inferSelect;

/** Журнал изменений правил и настроек: только добавление (UPDATE запрещён триггером); копия уходит в SIEM. */
export const agentRuleChanges = pgTable(
  "agent_rule_changes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    ruleId: varchar("rule_id").references(() => agentRules.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorKind: varchar("actor_kind", { length: 16 }).$type<"user" | "agent" | "system">().notNull().default("user"),
    action: varchar("action", { length: 32 }).notNull(),
    before: jsonb("before").$type<Record<string, unknown> | null>(),
    after: jsonb("after").$type<Record<string, unknown> | null>(),
    reason: varchar("reason", { length: 500 }),
    weakening: boolean("weakening").notNull().default(false),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    actorKindCheck: check("agent_rule_changes_actor_kind_check", sql`${table.actorKind} IN ('user', 'agent', 'system')`),
    ruleCreatedIdx: index("agent_rule_changes_rule_created_idx").on(table.ruleId, table.createdAt),
    workspaceCreatedIdx: index("agent_rule_changes_workspace_created_idx").on(table.workspaceId, table.createdAt),
    createdIdx: index("agent_rule_changes_created_idx").on(table.createdAt),
    actorIdx: index("agent_rule_changes_actor_idx").on(table.actorUserId),
  }),
);

export type AgentRuleChangeRow = typeof agentRuleChanges.$inferSelect;

/** Переключатели инсталляции: правила пространств и личные правила разрешены. Одна строка `singleton`. */
export const agentRulesSettings = pgTable(
  "agent_rules_settings",
  {
    id: varchar("id", { length: 16 }).primaryKey().default("singleton"),
    workspaceRulesEnabled: boolean("workspace_rules_enabled").notNull().default(true),
    personalRulesEnabled: boolean("personal_rules_enabled").notNull().default(true),
    updatedBy: varchar("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    singletonCheck: check("agent_rules_settings_singleton_check", sql`${table.id} = 'singleton'`),
  }),
);

/** Строка — правила пространства заморожены: все его правила действуют в режиме наблюдения. */
export const agentRuleWorkspaceFreezes = pgTable(
  "agent_rule_workspace_freezes",
  {
    workspaceId: varchar("workspace_id")
      .primaryKey()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    frozenBy: varchar("frozen_by").references(() => users.id, { onDelete: "set null" }),
    reason: varchar("reason", { length: 500 }),
    frozenAt: timestamp("frozen_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    frozenByIdx: index("agent_rule_workspace_freezes_frozen_by_idx").on(table.frozenBy),
  }),
);

/**
 * Навыки, объявленные на ассистенте (источник истины) — §4.4.
 * Шаг universal-agent воркфлоу наполняет skillIds из этой привязки (∪ навыки, заданные явно на шаге).
 * Управление в рамках `agents:edit` (отдельного RBAC-права не требует).
 */
export const agentSkills = pgTable(
  "agent_skills",
  {
    agentId: varchar("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    skillId: varchar("skill_id")
      .notNull()
      .references(() => skillRegistry.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.agentId, table.skillId] }),
    workspaceIdx: index("agent_skills_workspace_idx").on(table.workspaceId),
    skillIdx: index("agent_skills_skill_idx").on(table.skillId),
  }),
);

export type AgentSkill = typeof agentSkills.$inferSelect;
export type AgentSkillInsert = typeof agentSkills.$inferInsert;

// ─── Permission Audit Log (Epic 7) ───────────────────────────────────────────

export const auditActions = [
  'role.created',
  'role.updated',
  'role.deleted',
  'role.permissions_changed',
  'member.roles_changed',
  'member.role_assigned',
  'member.role_revoked',
  // Уход из пространства (workspace-membership-service.ts): сам или по решению другого участника.
  'member.left',
  'member.removed',
  'resource.access_set',
  'resource.access_cleared',
  'resource.access_rule_added',
  'resource.access_rule_removed',
] as const;
export type AuditAction = (typeof auditActions)[number];

export const auditTargetTypes = ['role', 'member', 'resource'] as const;
export type AuditTargetType = (typeof auditTargetTypes)[number];

export const permissionAuditLog = pgTable(
  "permission_audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorId: varchar("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 50 }).$type<AuditAction>().notNull(),
    targetType: varchar("target_type", { length: 50 }).$type<AuditTargetType>().notNull(),
    targetId: varchar("target_id").notNull(),
    targetName: varchar("target_name", { length: 255 }),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    // Mirror indexes from migration 0145_permission_audit_log.sql
    createdAtIdx: index("permission_audit_log_created_at_idx").on(table.createdAt),
    workspaceCreatedAtIdx: index("idx_pal_workspace").on(table.workspaceId, table.createdAt),
    actorIdx: index("idx_pal_actor").on(table.actorId),
    targetIdx: index("idx_pal_target").on(table.targetType, table.targetId),
  }),
);

export type PermissionAuditLog = typeof permissionAuditLog.$inferSelect;
export type PermissionAuditLogInsert = typeof permissionAuditLog.$inferInsert;

export const workspaceLifecycleActions = [
  "archive",
  "restore",
  "schedule_deletion",
  "delete_now",
  "purge_started",
  "purged",
  // Удаление отменено для пространства, которое до постановки на срок лежало в архиве: назад в архив,
  // а не в работу (отмена удаления пользователя, admin-user-deletion-service.ts).
  "return_to_archive",
  // Смена владельца состояние не меняет, но в журнал пишется: по нему видно, кому ушло пространство.
  "ownership_transferred",
] as const;
export type WorkspaceLifecycleAction = (typeof workspaceLifecycleActions)[number];

/**
 * Журнал архивации и удаления пространств (0458). Внешних ключей нет намеренно: запись должна
 * пережить и само пространство, и учётные записи владельца и того, кто выполнил действие, —
 * поэтому название и почта сохраняются снимком на момент действия.
 */
export const workspaceLifecycleEvents = pgTable(
  "workspace_lifecycle_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: varchar("workspace_id").notNull(),
    workspaceName: text("workspace_name").notNull(),
    ownerUserId: varchar("owner_user_id"),
    ownerEmail: text("owner_email"),
    actorUserId: varchar("actor_user_id"),
    actorEmail: text("actor_email"),
    // system — действие уборщика по сроку; owner — владелец удалил своё пространство.
    actorKind: varchar("actor_kind", { length: 16 }).$type<"admin" | "owner" | "system">().notNull(),
    action: varchar("action", { length: 32 }).$type<WorkspaceLifecycleAction>().notNull(),
    fromStatus: varchar("from_status", { length: 32 }).$type<WorkspaceLifecycleStatus>().notNull(),
    toStatus: varchar("to_status", { length: 32 }).$type<WorkspaceLifecycleStatus | "deleted">().notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    createdAtIdx: index("workspace_lifecycle_events_created_at_idx").on(table.createdAt),
    workspaceIdx: index("workspace_lifecycle_events_workspace_idx").on(table.workspaceId, table.createdAt),
  }),
);

export type WorkspaceLifecycleEvent = typeof workspaceLifecycleEvents.$inferSelect;
export type WorkspaceLifecycleEventInsert = typeof workspaceLifecycleEvents.$inferInsert;

// Janitor (сервис-уборщик): переопределения политик уборки. Набор ресурсов и
// дефолты задаются реестром в коде (server/janitor); здесь хранятся только override.
export const cleanupPolicies = pgTable("cleanup_policies", {
  resourceKey: varchar("resource_key", { length: 128 }).primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  retentionDays: integer("retention_days"),
  batchSize: integer("batch_size"),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});
export type CleanupPolicyRow = typeof cleanupPolicies.$inferSelect;
export type CleanupPolicyRowInsert = typeof cleanupPolicies.$inferInsert;

// Журнал прогонов уборщика (наблюдаемость + last-run в админке).
export const cleanupRunLog = pgTable(
  "cleanup_run_log",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    resourceKey: varchar("resource_key", { length: 128 }).notNull(),
    mode: varchar("mode", { length: 16 }).notNull(),
    status: varchar("status", { length: 24 }).notNull(),
    matchedCount: integer("matched_count").notNull().default(0),
    deletedCount: integer("deleted_count").notNull().default(0),
    freedBytes: bigint("freed_bytes", { mode: "number" }).notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().default(sql`now()`),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    // Инициатор прогона: 'auto' (по расписанию) или 'manual' (ручной запуск из админки).
    triggeredBy: varchar("triggered_by", { length: 16 }).notNull().default("auto"),
    triggeredByAdminId: varchar("triggered_by_admin_id").references(() => users.id, { onDelete: "set null" }),
    // Отчёт прогона (0370): сверка хранилища на сирот пишет категории, объёмы и прогресс.
    report: jsonb("report").$type<Record<string, unknown> | null>(),
  },
  (table) => ({
    startedAtIdx: index("cleanup_run_log_started_at_idx").on(table.startedAt),
    resourceStartedAtIdx: index("cleanup_run_log_resource_started_at_idx").on(
      table.resourceKey,
      table.startedAt,
    ),
  }),
);
export type CleanupRunLogRow = typeof cleanupRunLog.$inferSelect;
export type CleanupRunLogInsert = typeof cleanupRunLog.$inferInsert;

// Аудит изменений политик уборки.
export const cleanupPolicyAuditLog = pgTable(
  "cleanup_policy_audit_log",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    resourceKey: varchar("resource_key", { length: 128 }).notNull(),
    actorId: varchar("actor_id").references(() => users.id, { onDelete: "set null" }),
    eventType: varchar("event_type", { length: 32 }).notNull(),
    before: jsonb("before").$type<Record<string, unknown> | null>(),
    after: jsonb("after").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (table) => ({
    resourceCreatedAtIdx: index("cleanup_policy_audit_log_resource_created_at_idx").on(
      table.resourceKey,
      table.createdAt,
    ),
  }),
);
export type CleanupPolicyAuditLogRow = typeof cleanupPolicyAuditLog.$inferSelect;
export type CleanupPolicyAuditLogInsert = typeof cleanupPolicyAuditLog.$inferInsert;

// ============================================================================
// Реестр глобальных переменных документов (L2.1, typed-document-assembly)
// ============================================================================

/**
 * Дефиниции переменных. Двухуровневая модель: `workspace_id IS NULL` — общая схема инстанса
 * (ориентир для типовых сценариев, правит только админ инстанса); иначе — переменная конкретного
 * пространства (право `global_variables:define`). Значения всегда per-workspace
 * (globalVariableValues). `key` immutable после создания; кросс-скоуп коллизии и prefix-конфликты
 * ключей контролируются сервисом (partial unique index ловит только дубли внутри скоупа).
 */
export const globalVariableDefinitions = pgTable(
  "global_variable_definitions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 200 }).notNull(),
    label: text("label").notNull(),
    description: text("description").notNull().default(""),
    valueType: text("value_type").$type<GlobalVariableValueType>().notNull().default("string"),
    required: boolean("required").notNull().default(false),
    enumOptions: jsonb("enum_options").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    // Только UI-подсказка (prefill формы значений); рантайм-fallback запрещён.
    defaultValue: jsonb("default_value").$type<unknown>(),
    groupKey: varchar("group_key", { length: 120 }),
    isSecret: boolean("is_secret").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    // Уникальность ключа — по скоупу: инстанс-схема и каждое пространство отдельно.
    instanceKeyUnique: uniqueIndex("global_variable_definitions_instance_key_unique")
      .on(table.key)
      .where(sql`${table.workspaceId} IS NULL`),
    workspaceKeyUnique: uniqueIndex("global_variable_definitions_workspace_key_unique")
      .on(table.workspaceId, table.key)
      .where(sql`${table.workspaceId} IS NOT NULL`),
    workspaceIdx: index("global_variable_definitions_workspace_idx").on(table.workspaceId),
  }),
);
export type GlobalVariableDefinitionRow = typeof globalVariableDefinitions.$inferSelect;
export type GlobalVariableDefinitionInsert = typeof globalVariableDefinitions.$inferInsert;

/**
 * Значения переменных пространства: `(workspace_id, definition_id)` уникальна. Для
 * workspace-scoped дефиниции значение может писать только её собственное пространство
 * (инвариант сервиса). jsonb сохраняет number/boolean без строкового парсинга.
 */
export const globalVariableValues = pgTable(
  "global_variable_values",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    definitionId: uuid("definition_id")
      .notNull()
      .references(() => globalVariableDefinitions.id, { onDelete: "cascade" }),
    value: jsonb("value").$type<unknown>().notNull(),
    setByUserId: varchar("set_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => ({
    wsDefUnique: uniqueIndex("global_variable_values_ws_def_unique").on(
      table.workspaceId,
      table.definitionId,
    ),
    definitionIdx: index("global_variable_values_definition_idx").on(table.definitionId),
  }),
);
export type GlobalVariableValueRow = typeof globalVariableValues.$inferSelect;
export type GlobalVariableValueInsert = typeof globalVariableValues.$inferInsert;

// ============================================================================
// Справочники (reference sets) — инстанс-глобальные версионируемые данные
// с maker-checker-апрувом. Дизайн: docs/reference-sets-design.md (D1–D7).
// Владелец домена в целевой карте — unica-workflow (editor/control);
// до распила — модуль core. Читаются runner'ом gateway-операциями reference.*.
// ============================================================================

/**
 * Реестр справочников. Скоуп: `workspace_id IS NULL` — инстанс (федеральные
 * нормы, читаются всеми пространствами); workspace-override заложен колонкой
 * (UI — Фаза 3). `key` immutable после создания. Указатель активной версии —
 * active_version_id; FK добавлен ALTER'ом в миграции 0291 (циклическая
 * зависимость таблиц — приём knowledge_documents.current_version_id).
 */
export const referenceSets = pgTable(
  "reference_sets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 200 }).notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    description: text("description").notNull().default(""),
    // NULL = источники вне БЗ (внешний импорт) — hash-гейт набор пропускает.
    sourceKnowledgeBaseId: varchar("source_knowledge_base_id").references(() => knowledgeBases.id, {
      onDelete: "set null",
    }),
    // FK на reference_set_versions — в SQL-миграции (см. комментарий выше).
    activeVersionId: uuid("active_version_id"),
    // Последнее подтверждение актуальности источников (touch hash-гейта).
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    // NULL = env-дефолт UNICA_REFERENCE_SET_STALE_AFTER_DAYS (паттерн «NULL = Авто»).
    staleAfterDays: integer("stale_after_days"),
    // Фаза 2: авто-создание черновика при изменении источника (в Фазе 1 только хранится).
    autoDraftOnChange: boolean("auto_draft_on_change").notNull().default(false),
    lastCheckOutcome: varchar("last_check_outcome", { length: 32 }).$type<ReferenceSetCheckOutcome>(),
    lastCheckAt: timestamp("last_check_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => ({
    // Уникальность ключа — по скоупу (как у globalVariableDefinitions).
    instanceKeyUnique: uniqueIndex("reference_sets_instance_key_unique")
      .on(table.key)
      .where(sql`${table.workspaceId} IS NULL`),
    workspaceKeyUnique: uniqueIndex("reference_sets_workspace_key_unique")
      .on(table.workspaceId, table.key)
      .where(sql`${table.workspaceId} IS NOT NULL`),
  }),
);
export type ReferenceSetRow = typeof referenceSets.$inferSelect;
export type ReferenceSetInsert = typeof referenceSets.$inferInsert;

/**
 * Иммутабельные версии справочника (образец — workflowDefinitionVersions):
 * после создания payload не меняется, допустимы только переходы status.
 * Инвариант «не более одной active на набор» — partial unique index.
 * Поля approved_* хранят решение и для rejected (кто/когда/комментарий).
 */
export const referenceSetVersions = pgTable(
  "reference_set_versions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    setId: uuid("set_id")
      .notNull()
      .references(() => referenceSets.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    payloadHash: varchar("payload_hash", { length: 64 }).notNull(),
    // Снимок источников на момент извлечения — вход hash-гейта.
    sourceDocs: jsonb("source_docs")
      .$type<ReferenceSetSourceDoc[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    provenance: jsonb("provenance")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    diffSummary: jsonb("diff_summary").$type<ReferenceSetDiffSummary>(),
    status: varchar("status", { length: 16 })
      .$type<ReferenceSetVersionStatus>()
      .notNull()
      .default("draft"),
    createdByType: varchar("created_by_type", { length: 16 })
      .$type<ReferenceSetCreatedByType>()
      .notNull()
      .default("user"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedByUserId: varchar("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approveComment: text("approve_comment"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => ({
    setVersionUnique: uniqueIndex("reference_set_versions_set_version_unique").on(
      table.setId,
      table.versionNo,
    ),
    oneActivePerSet: uniqueIndex("reference_set_versions_one_active_unique")
      .on(table.setId)
      .where(sql`${table.status} = 'active'`),
    setStatusIdx: index("reference_set_versions_set_status_idx").on(table.setId, table.status),
  }),
);
export type ReferenceSetVersionRow = typeof referenceSetVersions.$inferSelect;
export type ReferenceSetVersionInsert = typeof referenceSetVersions.$inferInsert;

/** Аудит домена справочников: создание/черновики/решения/итоги hash-гейта. */
export const referenceSetAuditLog = pgTable(
  "reference_set_audit_log",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    setId: uuid("set_id")
      .notNull()
      .references(() => referenceSets.id, { onDelete: "cascade" }),
    versionId: uuid("version_id").references(() => referenceSetVersions.id, {
      onDelete: "set null",
    }),
    actorType: varchar("actor_type", { length: 16 }).$type<ReferenceSetActorType>().notNull(),
    actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 40 }).$type<ReferenceSetAuditAction>().notNull(),
    details: jsonb("details")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => ({
    setCreatedIdx: index("reference_set_audit_log_set_created_idx").on(
      table.setId,
      table.createdAt,
    ),
  }),
);
export type ReferenceSetAuditLogRow = typeof referenceSetAuditLog.$inferSelect;
export type ReferenceSetAuditLogInsert = typeof referenceSetAuditLog.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════════
// Единый конвейер приёма контента «кинул и забыл» (docs/ingestion-unified-pipeline-design.md)
// PostgreSQL — источник истины конвейера: судьба пакета/источника/стадии читается из
// этих таблиц; брокер (этап Э1) — только wake-up-сигнал. Runtime-DDL для ingest_* не
// заводится: таблицы существуют только после миграции 0311.
// ═══════════════════════════════════════════════════════════════════════════════

export const ingestScopes = ["kb", "agent", "chat"] as const;
export type IngestScope = (typeof ingestScopes)[number];

export const ingestOriginKinds = ["upload", "url", "expanded", "connector"] as const;
export type IngestOriginKind = (typeof ingestOriginKinds)[number];

export const ingestBatchStatuses = [
  "collecting",
  "processing",
  "completed",
  "completed_with_issues",
  "canceled",
] as const;
export type IngestBatchStatus = (typeof ingestBatchStatuses)[number];

export const ingestSourceStatuses = [
  "received",
  "detecting",
  "extracting",
  "normalizing",
  "persisting",
  "chunking",
  "indexing",
  "ready",
  "ready_with_quality_notes",
  "needs_attention",
  "failed",
  "canceled",
  "superseded",
] as const;
export type IngestSourceStatus = (typeof ingestSourceStatuses)[number];

export const ingestStageRunStatuses = ["pending", "running", "succeeded", "failed", "canceled"] as const;
export type IngestStageRunStatus = (typeof ingestStageRunStatuses)[number];

// Имена стадий = имена очередей брокера (дизайн 3.7): routing key строится без маппинга.
// Канонический список живёт и в @unica/doc-model (C3) — снапшот-тест ловит расхождение.
export const ingestStages = [
  "detect",
  "extract.text",
  "extract.doc",
  "extract.sheet",
  "extract.ocr",
  "expand",
  // media.demux упразднена решением Р26 (17.08.2026): SpeechRecognition принимает
  // оригинальный файл целиком и сам извлекает аудиодорожку, транскода и сегментации нет.
  "media.asr",
  "vision",
  "normalize",
  "persist",
  "chunk",
  "index",
] as const;
export type IngestStage = (typeof ingestStages)[number];

export const ingestOutboxStatuses = ["pending", "sent", "failed"] as const;
export type IngestOutboxStatus = (typeof ingestOutboxStatuses)[number];

// Исход попытки стадии в журнале приёма (docs/kb-indexing-observability-strategy.md §3.10.3):
// повторяет StageRunOutcome раннера плюс `running` для открытой попытки.
export const ingestStageAttemptOutcomes = [
  "running",
  "succeeded",
  "needs_attention",
  "failed",
  "retry_scheduled",
  "retry_exhausted",
  "canceled",
  "lease_lost",
  "no_handler",
] as const;
export type IngestStageAttemptOutcome = (typeof ingestStageAttemptOutcomes)[number];

// Единица работы стадии: что стадия считает в heartbeat({unitDone}). Объявляется при регистрации
// хендлера (server/ingestion/stages/register-stage-handlers.ts).
export const ingestUnitKinds = ["page", "sheet", "image", "chunk", "document"] as const;
export type IngestUnitKind = (typeof ingestUnitKinds)[number];

// Исход единицы работы в журнале приёма (§3.10.4): ok — результат получен, degraded — получен
// с потерями, empty — единица законно пуста, failed — результата нет, skipped — не обрабатывалась.
export const ingestUnitOutcomeValues = ["ok", "degraded", "empty", "failed", "skipped"] as const;
export type IngestUnitOutcome = (typeof ingestUnitOutcomeValues)[number];

// Устарела с 0477: код её не читает и не пишет; форма закреплена контрактом сверки 0412/0413.
export const ingestSchedulerTurns = pgTable("ingest_scheduler_turns", {
  workspaceId: varchar("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  lastClaimedAt: timestamp("last_claimed_at", { withTimezone: true }).notNull(),
});

// Очередь пространств приёма — своя на каждую стадию: короткие заходы «готово?» одной стадии
// (Docling, задание индексации) не отодвигают пространство в очереди за местом в другой (распознавание).
export const ingestSchedulerStageTurns = pgTable("ingest_scheduler_stage_turns", {
  lastDispatchClass: text("last_dispatch_class"),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  stage: text("stage").notNull(),
  lastClaimedAt: timestamp("last_claimed_at", { withTimezone: true }).notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.workspaceId, table.stage], name: "ingest_scheduler_stage_turns_pkey" }),
}));

export const ingestProcessingPolicies = pgTable("ingest_processing_policies", {
  scopeKey: text("scope_key").primaryKey(),
  workspaceId: varchar("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
  policy: jsonb("policy").$type<import("./ingest-processing-policy").IngestProcessingPolicy>().notNull(),
  updatedByAdminId: varchar("updated_by_admin_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  workspaceIdx: index("ingest_processing_policies_workspace_id_idx").on(table.workspaceId).where(sql`${table.workspaceId} IS NOT NULL`),
  adminIdx: index("ingest_processing_policies_updated_by_admin_id_idx").on(table.updatedByAdminId).where(sql`${table.updatedByAdminId} IS NOT NULL`),
  scopeCheck: check("ingest_processing_policy_scope", sql`(${table.workspaceId} IS NULL AND ${table.scopeKey} = 'instance') OR
    (${table.workspaceId} IS NOT NULL AND ${table.scopeKey} = 'workspace:' || ${table.workspaceId})`),
}));

/** Общая для реплик выдача прав на запросы OCR, без URL и секретов провайдеров. */
export const parserResourcePolicy = pgTable("parser_resource_policy", {
  sampledAt: timestamp("sampled_at", { withTimezone: true }),
  id: integer("id").primaryKey(),
  revision: integer("revision").notNull().default(0),
  policy: jsonb("policy").notNull().default({}),
}, (t) => ({ single: check("parser_resource_policy_id_check", sql`${t.id}=1`) }));

export const parserReplicas = pgTable("parser_replicas", {
  id: text("id").primaryKey(),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
  sample: jsonb("sample").notNull(),
}, (t) => ({ seen: index("parser_replicas_seen").on(t.seenAt) }));

export const parserLoadMinutes = pgTable("parser_load_minutes", {
  bucket: timestamp("bucket", { withTimezone: true }).primaryKey(),
  processes: integer("processes").notNull(),
  pages: integer("pages").notNull(),
});

export const ocrModelPools = pgTable("ocr_model_pools", {
  id: text("id").primaryKey(),
  detected: integer("detected"),
  observedAt: timestamp("observed_at", { withTimezone: true }),
  policy: jsonb("policy").notNull().default({}),
  revision: integer("revision").notNull().default(0),
  pressureLimit: integer("pressure_limit"),
  pressureAt: timestamp("pressure_at", { withTimezone: true }),
}, (t) => ({
  positive: check("ocr_model_pools_detected_check", sql`${t.detected} > 0`),
}));

export const ocrModelRoutes = pgTable("ocr_model_routes", {
  id: text("id").primaryKey(),
  poolId: text("pool_id").notNull().references(() => ocrModelPools.id),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
  state: text("state").notNull(),
});

export const ocrRequests = pgTable("ocr_requests", {
  id: uuid("id").primaryKey(),
  poolId: text("pool_id").notNull().references(() => ocrModelPools.id),
  workspaceId: text("workspace_id").notNull(),
  actor: text("actor").notNull(),
  batch: text("batch").notNull(),
  urgent: boolean("urgent").notNull(),
  queuedAt: timestamp("queued_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  grantedAt: timestamp("granted_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => ({
  expiry: index("ocr_requests_pool").on(t.poolId, t.expiresAt),
}));

export const ocrLoadMinutes = pgTable("ocr_load_minutes", {
  poolId: text("pool_id").notNull().references(() => ocrModelPools.id),
  bucket: timestamp("bucket", { withTimezone: true }).notNull(),
  peak: integer("peak").notNull(),
}, (t) => ({ pk: primaryKey({ columns: [t.poolId, t.bucket] }) }));

export const ocrPoolTurns = pgTable("ocr_pool_turns", {
  poolId: text("pool_id").notNull().references(() => ocrModelPools.id),
  workspaceId: text("workspace_id").notNull(),
  actor: text("actor").notNull(),
  batch: text("batch").notNull(),
  servedAt: timestamp("served_at", { withTimezone: true }).notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.poolId, t.workspaceId, t.actor, t.batch] }),
  expiry: index("ocr_pool_turns_expiry").on(t.poolId, t.servedAt),
}));

export const ingestBatches = pgTable(
  "ingest_batches",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    scope: text("scope").$type<IngestScope>().notNull(),
    scopeRefId: varchar("scope_ref_id"),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    title: text("title"),
    sourceCount: integer("source_count").notNull().default(0),
    readyCount: integer("ready_count").notNull().default(0),
    warnedCount: integer("warned_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    attentionCount: integer("attention_count").notNull().default(0),
    status: text("status").$type<IngestBatchStatus>().notNull().default("collecting"),
    priority: integer("priority").notNull().default(5),
    etaSeconds: integer("eta_seconds"),
    creditsHoldId: varchar("credits_hold_id"),
    creditsEstimatedCents: bigint("credits_estimated_cents", { mode: "number" }).notNull().default(0),
    creditsSpentCents: bigint("credits_spent_cents", { mode: "number" }).notNull().default(0),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    // Подтверждение дорогого пакета (волна 3/N3+U15): порог считает сервер, состояние — здесь.
    confirmationRequired: boolean("confirmation_required").notNull().default(false),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    confirmMode: text("confirm_mode").$type<"all" | "text_only" | null>(),
    processingPolicy: jsonb("processing_policy").$type<import("./ingest-processing-policy").IngestProcessingPolicySnapshot>(),
    // Дебаунс автоиндексации пакета (волна 3/S17): состояние в PG, не в памяти процесса.
    indexDebounceUntil: timestamp("index_debounce_until", { withTimezone: true }),
    indexDebounceDeadline: timestamp("index_debounce_deadline", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (table) => ({
    openOcrIdx: index("ingest_open_ocr_batches").on(table.createdAt.desc(), table.id.desc())
      .where(sql`${table.status} IN ('processing','collecting') AND NOT ${table.cancelRequested}`),
    createdAtIdx: index("ingest_batches_created_at_idx").on(table.createdAt),
    workspaceStatusCreatedIdx: index("ingest_batches_workspace_status_created_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
    statusUpdatedIdx: index("ingest_batches_status_updated_idx").on(table.status, table.updatedAt),
  }),
);
export type IngestBatch = typeof ingestBatches.$inferSelect;
export type IngestBatchInsert = typeof ingestBatches.$inferInsert;

export const ingestSources = pgTable(
  "ingest_sources",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => ingestBatches.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    scope: text("scope").$type<IngestScope>().notNull(),
    scopeRefId: varchar("scope_ref_id"),
    targetParentId: varchar("target_parent_id"),
    // Self-FK объявлен в миграции 0311 (drizzle-описание самоссылки не заводим — стиль parentId соседей).
    parentSourceId: uuid("parent_source_id"),
    // Reservations survive stage retries and are serialized under the batch lock.
    policyOcrPages: integer("policy_ocr_pages").notNull().default(0),
    policyVisionImages: integer("policy_vision_images").notNull().default(0),
    nextAttentionCheckAt: timestamp("next_attention_check_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    originKind: text("origin_kind").$type<IngestOriginKind>().notNull(),
    originUri: text("origin_uri"),
    displayName: text("display_name").notNull(),
    blobKey: text("blob_key"),
    bytes: bigint("bytes", { mode: "number" }).notNull().default(0),
    contentSha256: varchar("content_sha256", { length: 64 }),
    contentDigestAlgo: text("content_digest_algo"),
    detectedMime: text("detected_mime"),
    contentClass: text("content_class"),
    detectConfidence: doublePrecision("detect_confidence"),
    detectorVersion: text("detector_version"),
    probe: jsonb("probe").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    // Длительность медиа из ffprobe-зонда (волна 6/M1): дубль значения из probe отдельной
    // колонкой — предоценка кредитов и потолок длительности читаются без разбора jsonb.
    durationMs: integer("duration_ms"),
    pipelineId: text("pipeline_id"),
    pipelineVersion: text("pipeline_version"),
    priority: integer("priority").notNull().default(5),
    status: text("status").$type<IngestSourceStatus>().notNull().default("received"),
    stage: text("stage").$type<IngestStage>(),
    stageUnitDone: integer("stage_unit_done").notNull().default(0),
    stageUnitTotal: integer("stage_unit_total"),
    // Дизайн описывает jsonb[]; осознанно одиночный jsonb-массив: читается целиком,
    // массив jsonb в PG хуже индексируется (см. миграцию 0311).
    qualityFlags: jsonb("quality_flags").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    errorCode: text("error_code"),
    errorDetail: text("error_detail"),
    parserVersion: text("parser_version"),
    chunkerVersion: text("chunker_version"),
    embeddingModel: text("embedding_model"),
    vectorDim: integer("vector_dim"),
    targetDocumentId: varchar("target_document_id"),
    canonicalKey: text("canonical_key"),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    // Явное «Скрыть» карточки пользователем (волна 3/N2): скрытые не отдаются в выдачу по умолчанию.
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    uploadSessionItemId: uuid("upload_session_item_id").references(() => knowledgeUploadSessionItems.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    terminalAt: timestamp("terminal_at", { withTimezone: true }),
  },
  (table) => ({
    rootCreatedAtIdx: index("ingest_sources_root_created_at_idx").on(table.createdAt).where(sql`"parent_source_id" IS NULL`),
    // 0381: лента админского журнала приёма — все источники, включая распакованные из архивов.
    // Порядок ленты — created_at DESC, id DESC: btree читается в обратную сторону без отдельного DESC-индекса.
    journalCreatedIdx: index("ingest_sources_journal_created_idx").on(table.createdAt, table.id),
    statusCreatedAtIdx: index("ingest_sources_status_created_at_idx").on(table.status, table.createdAt),
    activePreviewIdx: index("ingest_active_source_preview").on(table.batchId,table.workspaceId,sql`(status='extracting') DESC`,table.updatedAt.desc(),table.id).where(sql`status IN ('extracting','detecting','received','normalizing','persisting','chunking','indexing','needs_attention')`),
    batchStatusIdx: index("ingest_sources_batch_status_idx").on(table.batchId, table.status),
    workspaceStatusUpdatedIdx: index("ingest_sources_workspace_status_updated_idx").on(
      table.workspaceId,
      table.status,
      table.updatedAt,
    ),
    // 0351: отбор кандидатов s3-политик janitor по времени терминализации источника.
    terminalAtIdx: index("ingest_sources_terminal_at_idx")
      .on(table.terminalAt)
      .where(sql`${table.terminalAt} IS NOT NULL`),
    workspaceCanonicalKeyIdx: index("ingest_sources_workspace_canonical_key_idx").on(
      table.workspaceId,
      table.canonicalKey,
    ),
    uploadSessionItemIdx: index("ingest_sources_upload_session_item_idx").on(table.uploadSessionItemId),
    parentSourceIdx: index("ingest_sources_parent_source_idx").on(table.parentSourceId),
    scopeRefStatusUpdatedIdx: index("ingest_sources_scope_ref_status_updated_idx").on(
      table.scope,
      table.scopeRefId,
      table.status,
      table.updatedAt,
    ),
    // 0513: сборщик приёма ищет незавершённые источники удалённых баз знаний — только активные строки.
    kbScopeActiveIdx: index("ingest_sources_kb_scope_active_idx")
      .on(table.scopeRefId)
      .where(
        sql`${table.scope} = 'kb' AND ${table.scopeRefId} IS NOT NULL AND ${table.status} NOT IN ('ready', 'ready_with_quality_notes', 'failed', 'canceled', 'superseded')`,
      ),
  }),
);
export type IngestSource = typeof ingestSources.$inferSelect;
export type IngestSourceInsert = typeof ingestSources.$inferInsert;

/** Content-addressed bytes produced by ingestion. Dedupe is workspace-local only. */
export const ingestAssetBlobs = pgTable(
  "ingest_asset_blobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    mimeType: varchar("mime_type", { length: 100 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    storageBucket: varchar("storage_bucket", { length: 255 }).notNull(),
    storageKey: varchar("storage_key", { length: 500 }).notNull(),
    state: text("state").$type<"ready" | "deleting" | "failed">().notNull().default("ready"),
    orphanedAt: timestamp("orphaned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceHashUnique: uniqueIndex("ingest_asset_blobs_workspace_hash_uq").on(
      table.workspaceId,
      table.contentHash,
    ),
    orphanIdx: index("ingest_asset_blobs_orphan_idx").on(table.state, table.orphanedAt),
  }),
);
export type IngestAssetBlob = typeof ingestAssetBlobs.$inferSelect;
export type IngestAssetBlobInsert = typeof ingestAssetBlobs.$inferInsert;

/** One occurrence of a shared blob in a concrete source generation. */
export const ingestSourceAssets = pgTable(
  "ingest_source_assets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => ingestSources.id, { onDelete: "cascade" }),
    blobId: uuid("blob_id")
      .notNull()
      .references(() => ingestAssetBlobs.id, { onDelete: "restrict" }),
    originalIndex: integer("original_index").notNull(),
    pageNumber: integer("page_number"),
    positionOffset: integer("position_offset"),
    blockId: text("block_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    sourceIndexUnique: uniqueIndex("ingest_source_assets_source_index_uq").on(
      table.sourceId,
      table.originalIndex,
    ),
    sourceIdx: index("ingest_source_assets_source_idx").on(table.sourceId),
    blobIdx: index("ingest_source_assets_blob_idx").on(table.blobId),
  }),
);
export type IngestSourceAsset = typeof ingestSourceAssets.$inferSelect;
export type IngestSourceAssetInsert = typeof ingestSourceAssets.$inferInsert;

/** Versioned semantic analysis of a blob. Old model/prompt results remain reproducible. */
export const ingestAssetAnalyses = pgTable(
  "ingest_asset_analyses",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    blobId: uuid("blob_id")
      .notNull()
      .references(() => ingestAssetBlobs.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"document_vision">().notNull().default("document_vision"),
    providerId: text("provider_id").notNull(),
    llmProviderId: text("llm_provider_id").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    status: text("status").$type<"succeeded" | "failed">().notNull(),
    contentText: text("content_text"),
    errorCode: text("error_code"),
    usageTokens: integer("usage_tokens"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    configUnique: uniqueIndex("ingest_asset_analyses_config_uq").on(
      table.blobId,
      table.kind,
      table.providerId,
      table.llmProviderId,
      table.model,
      table.promptVersion,
    ),
    blobStatusIdx: index("ingest_asset_analyses_blob_status_idx").on(table.blobId, table.status),
  }),
);
export type IngestAssetAnalysis = typeof ingestAssetAnalyses.$inferSelect;
export type IngestAssetAnalysisInsert = typeof ingestAssetAnalyses.$inferInsert;

/**
 * Канонические текстовые чанки источника независимо от доменного scope.
 * Версия позволяет атомарно переключать переиндексацию, ordinal сохраняет
 * детерминированный порядок и даёт устойчивый ключ для vector payload.
 */
export const ingestSourceChunks = pgTable(
  "ingest_source_chunks",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => ingestSources.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    ordinal: integer("ordinal").notNull(),
    content: text("content").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    sourceVersionOrdinalUniqueIdx: uniqueIndex("ingest_source_chunks_source_version_ordinal_unique_idx").on(
      table.sourceId,
      table.version,
      table.ordinal,
    ),
    sourceVersionIdx: index("ingest_source_chunks_source_version_idx").on(table.sourceId, table.version),
    versionCheck: check("ingest_source_chunks_version_check", sql`${table.version} >= 1`),
    ordinalCheck: check("ingest_source_chunks_ordinal_check", sql`${table.ordinal} >= 0`),
  }),
);
export type IngestSourceChunk = typeof ingestSourceChunks.$inferSelect;
export type IngestSourceChunkInsert = typeof ingestSourceChunks.$inferInsert;

/** Состояния URL во фронтире краула (волна 4/E7). */
export const ingestCrawlFrontierStates = ["pending", "visiting", "visited", "skipped", "failed"] as const;
export type IngestCrawlFrontierState = (typeof ingestCrawlFrontierStates)[number];

/**
 * Фронтир краула (волна 4/E7): очередь URL и множество посещённых в PG вместо памяти
 * процесса. UNIQUE (source_id, normalized_url) — обход не посещает URL дважды;
 * claim идёт FOR UPDATE SKIP LOCKED по (source_id, state, depth, discovered_at).
 */
export const ingestCrawlFrontier = pgTable(
  "ingest_crawl_frontier",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => ingestSources.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    depth: integer("depth").notNull().default(0),
    state: text("state").$type<IngestCrawlFrontierState>().notNull().default("pending"),
    skipReason: text("skip_reason"),
    httpStatus: integer("http_status"),
    childSourceId: uuid("child_source_id"),
    attempts: integer("attempts").notNull().default(0),
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().default(sql`now()`),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    visitedAt: timestamp("visited_at", { withTimezone: true }),
  },
  (table) => ({
    sourceUrlUq: uniqueIndex("ingest_crawl_frontier_source_url_uq").on(table.sourceId, table.normalizedUrl),
    claimIdx: index("ingest_crawl_frontier_claim_idx").on(
      table.sourceId,
      table.state,
      table.depth,
      table.discoveredAt,
    ),
    stateIdx: index("ingest_crawl_frontier_state_idx").on(table.sourceId, table.state),
  }),
);
export type IngestCrawlFrontierRow = typeof ingestCrawlFrontier.$inferSelect;
export type IngestCrawlFrontierInsert = typeof ingestCrawlFrontier.$inferInsert;

export const ingestStageRuns = pgTable(
  "ingest_stage_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => ingestSources.id, { onDelete: "cascade" }),
    // Денормализация обязательна: per-workspace лимиты в claim без неё пошли бы через join.
    workspaceId: varchar("workspace_id").notNull(),
    stage: text("stage").$type<IngestStage>().notNull(),
    attempt: integer("attempt").notNull().default(0),
    failureCount: integer("failure_count").notNull().default(0),
    inputFingerprint: text("input_fingerprint").notNull(),
    status: text("status").$type<IngestStageRunStatus>().notNull().default("pending"),
    workerId: text("worker_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    progressCheckpoint: jsonb("progress_checkpoint")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    outputRef: text("output_ref"),
    errorCode: text("error_code"),
    errorDetail: text("error_detail"),
    retryClass: text("retry_class"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => ({
    sourceStageFingerprintUnique: uniqueIndex("ingest_stage_runs_source_stage_fingerprint_unique").on(
      table.sourceId,
      table.stage,
      table.inputFingerprint,
    ),
    // Частичный claim-индекс (WHERE status='pending') объявлен в миграции 0311; drizzle
    // partial-index здесь не описываем — источник истины по DDL миграция, не схема.
    workspaceStatusLeaseIdx: index("ingest_stage_runs_workspace_status_lease_idx").on(
      table.workspaceId,
      table.status,
      table.leaseExpiresAt,
    ),
    statusLeaseIdx: index("ingest_stage_runs_status_lease_idx").on(table.status, table.leaseExpiresAt),
    sourceStageIdx: index("ingest_stage_runs_source_stage_idx").on(table.sourceId, table.stage),
    // 0514: отбор уборщика «Журнал приёма: завершённые стадии» — по времени завершения.
    finishedAtIdx: index("ingest_stage_runs_finished_at_idx")
      .on(table.finishedAt)
      .where(sql`"finished_at" IS NOT NULL`),
  }),
);
export type IngestStageRun = typeof ingestStageRuns.$inferSelect;
export type IngestStageRunInsert = typeof ingestStageRuns.$inferInsert;

export const ingestWorkers = pgTable(
  "ingest_workers",
  {
    workerId: text("worker_id").primaryKey(),
    processRole: text("process_role"),
    host: text("host"),
    stages: text("stages").array().notNull().default(sql`'{}'::text[]`),
    capabilities: jsonb("capabilities").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    version: text("version"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  },
  (table) => ({
    heartbeatIdx: index("ingest_workers_heartbeat_idx").on(table.lastHeartbeatAt),
  }),
);
export type IngestWorker = typeof ingestWorkers.$inferSelect;
export type IngestWorkerInsert = typeof ingestWorkers.$inferInsert;

export const ingestOutbox = pgTable(
  "ingest_outbox",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id").notNull(),
    batchId: uuid("batch_id"),
    sourceId: uuid("source_id"),
    stageRunId: uuid("stage_run_id"),
    exchange: text("exchange").notNull(),
    routingKey: text("routing_key").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").$type<IngestOutboxStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    idempotencyKeyUnique: uniqueIndex("ingest_outbox_idempotency_key_unique").on(table.idempotencyKey),
    statusNextAttemptIdx: index("ingest_outbox_status_next_attempt_idx").on(table.status, table.nextAttemptAt),
  }),
);
export type IngestOutboxRow = typeof ingestOutbox.$inferSelect;
export type IngestOutboxInsert = typeof ingestOutbox.$inferInsert;

export const ingestDeadLetters = pgTable(
  "ingest_dead_letters",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    workspaceId: varchar("workspace_id").notNull(),
    batchId: uuid("batch_id"),
    sourceId: uuid("source_id"),
    stageRunId: uuid("stage_run_id"),
    stage: text("stage").$type<IngestStage>().notNull(),
    errorCode: text("error_code").notNull(),
    retryClass: text("retry_class"),
    parserVersion: text("parser_version"),
    attempt: integer("attempt"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    errorTail: text("error_tail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    republishedAt: timestamp("republished_at", { withTimezone: true }),
    republishedBy: varchar("republished_by"),
  },
  (table) => ({
    workspaceCreatedIdx: index("ingest_dead_letters_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    stageErrorIdx: index("ingest_dead_letters_stage_error_idx").on(table.stage, table.errorCode),
    // 0381: уборка карантина по возрасту (pg.ingest_dead_letters) и лента «Карантин» журнала.
    createdAtIdx: index("ingest_dead_letters_created_at_idx").on(table.createdAt),
  }),
);
export type IngestDeadLetter = typeof ingestDeadLetters.$inferSelect;
export type IngestDeadLetterInsert = typeof ingestDeadLetters.$inferInsert;

/**
 * История попыток стадий конвейера приёма (журнал приёма, волна 2). `ingest_stage_runs` хранит
 * только последнюю попытку и перезаписывает её время; здесь каждая попытка — своя строка, и
 * «первая упала по таймауту, вторая прошла» не теряется.
 *
 * Журнал не источник правды: пишется вне транзакций конвейера (server/ingestion/ingest-journal-store.ts),
 * незакрытые попытки добивает watchdog по состоянию ingest_stage_runs. Текста документа здесь нет.
 */
export const ingestStageAttempts = pgTable(
  "ingest_stage_attempts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => ingestSources.id, { onDelete: "cascade" }),
    /** Мягкая ссылка без FK: строка попытки переживает пересоздание прогона стадии. */
    stageRunId: uuid("stage_run_id").notNull(),
    /** Денормализация как в ingest_stage_runs, FK нет: каскад идёт по source_id. */
    workspaceId: varchar("workspace_id").notNull(),
    batchId: uuid("batch_id"),
    scope: text("scope").$type<IngestScope>().notNull(),
    stage: text("stage").$type<IngestStage>().notNull(),
    attempt: integer("attempt").notNull(),
    outcome: text("outcome").$type<IngestStageAttemptOutcome>().notNull().default("running"),
    /** Открытый каталог движков: CHECK нет. */
    engine: text("engine"),
    engineVersion: text("engine_version"),
    workerId: text("worker_id"),
    /** Ожидание захвата исполнителем: только у первой попытки прогона. */
    queueWaitMs: integer("queue_wait_ms"),
    durationMs: integer("duration_ms"),
    unitKind: text("unit_kind").$type<IngestUnitKind>(),
    /** 'per_unit' — у попытки есть строки единиц; 'aggregate' — счётчики только здесь. */
    unitJournal: text("unit_journal").$type<"per_unit" | "aggregate">(),
    unitsTotal: integer("units_total"),
    unitsOk: integer("units_ok").notNull().default(0),
    unitsDegraded: integer("units_degraded").notNull().default(0),
    unitsFailed: integer("units_failed").notNull().default(0),
    unitsSkipped: integer("units_skipped").notNull().default(0),
    errorCode: text("error_code"),
    retryClass: text("retry_class"),
    /** Машинный хвост исключения, не длиннее 512 символов. */
    errorTail: text("error_tail"),
    /** Санитизированный снимок попытки и служебные поля записи журнала (journalMode и т. п.). */
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    /** true — журнал единиц обрезан потолком строк на попытку. */
    journalTruncated: boolean("journal_truncated").notNull().default(false),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    runAttemptUnique: uniqueIndex("ingest_stage_attempts_run_attempt_uq").on(table.stageRunId, table.attempt),
    sourceCreatedIdx: index("ingest_stage_attempts_source_created_idx").on(table.sourceId, table.createdAt),
    createdAtIdx: index("ingest_stage_attempts_created_at_idx").on(table.createdAt),
    stageOutcomeCreatedIdx: index("ingest_stage_attempts_stage_outcome_created_idx").on(
      table.stage,
      table.outcome,
      table.createdAt,
    ),
    // Незакрытые попытки для добивания watchdog'ом: частичный индекс остаётся крошечным.
    runningCreatedIdx: index("ingest_stage_attempts_running_created_idx")
      .on(table.createdAt)
      .where(sql`"outcome" = 'running'`),
    outcomeCheck: check(
      "ingest_stage_attempts_outcome_check",
      sql`${table.outcome} IN ('running', 'succeeded', 'needs_attention', 'failed', 'retry_scheduled', 'retry_exhausted', 'canceled', 'lease_lost', 'no_handler')`,
    ),
    unitKindCheck: check(
      "ingest_stage_attempts_unit_kind_check",
      sql`${table.unitKind} IS NULL OR ${table.unitKind} IN ('page', 'sheet', 'image', 'chunk', 'document')`,
    ),
    attemptCheck: check("ingest_stage_attempts_attempt_check", sql`${table.attempt} >= 0`),
  }),
);
export type IngestStageAttemptRow = typeof ingestStageAttempts.$inferSelect;
export type IngestStageAttemptRowInsert = typeof ingestStageAttempts.$inferInsert;

/**
 * Исход единицы работы стадии (журнал приёма, волна 3): страница OCR, изображение vision, лист
 * книги, единица уровня документа у index. Только числа, коды и хеши — текста документа нет.
 * Клетка карты на экране — страница документа: page_no сводит к ней изображение №3 со страницы 12.
 */
export const ingestUnitOutcomes = pgTable(
  "ingest_unit_outcomes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /**
     * Мягкая ссылка без FK: каскад по попыткам не батчится движком уборки (deleteBatch
     * лимитирует только корневые строки). Целостность держат FK по source_id и инвариант
     * сроков политик: pg.ingest_unit_outcomes не хранит строки дольше pg.ingest_stage_attempts.
     */
    stageAttemptId: bigint("stage_attempt_id", { mode: "number" }).notNull(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => ingestSources.id, { onDelete: "cascade" }),
    /** Денормализация без FK: каскад идёт по source_id. */
    workspaceId: varchar("workspace_id").notNull(),
    stage: text("stage").$type<IngestStage>().notNull(),
    unitKind: text("unit_kind").$type<IngestUnitKind>().notNull(),
    /** 1-based номер страницы/листа/изображения; 0 — единица уровня документа. */
    unitNo: integer("unit_no").notNull(),
    /** Страница документа, к которой относится единица; NULL — номера страницы у единицы нет. */
    pageNo: integer("page_no"),
    outcome: text("outcome").$type<IngestUnitOutcome>().notNull(),
    engine: text("engine").notNull(),
    engineVersion: text("engine_version"),
    renderSource: text("render_source"),
    /** Код каталога единиц @unica/doc-model (unit-outcome-codes). NULL при outcome='ok'. */
    failureCode: text("failure_code"),
    qualityCode: text("quality_code"),
    charCount: integer("char_count"),
    letterRatio: doublePrecision("letter_ratio"),
    cyrillicRatio: doublePrecision("cyrillic_ratio"),
    /** Доля символов вне букв, цифр, пробелов и обычной пунктуации. */
    serviceCharRatio: doublePrecision("service_char_ratio"),
    illegibleMarks: integer("illegible_marks").notNull().default(0),
    /** Меток на 1000 символов. */
    illegibleRatio: doublePrecision("illegible_ratio"),
    /** Признак пустой единицы пришёл от распознавателя, а не выведен из пустой строки. */
    isEmptyMarker: boolean("is_empty_marker").notNull().default(false),
    textSha256: varchar("text_sha256", { length: 64 }),
    imageWidth: integer("image_width"),
    imageHeight: integer("image_height"),
    imageBytes: integer("image_bytes"),
    imageSha256: varchar("image_sha256", { length: 64 }),
    edgeFraction: doublePrecision("edge_fraction"),
    lapStdev: doublePrecision("lap_stdev"),
    enhancementApplied: boolean("enhancement_applied").notNull().default(false),
    cacheHit: boolean("cache_hit").notNull().default(false),
    attempts: integer("attempts").notNull().default(1),
    usageTokens: integer("usage_tokens"),
    durationMs: integer("duration_ms"),
    /** Дубль растра ссылается на первую единицу с тем же изображением. */
    dedupOfUnitNo: integer("dedup_of_unit_no"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    /** Идемпотентность записи: повтор батча после таймаута не даёт дублей. */
    attemptUnitUnique: uniqueIndex("ingest_unit_outcomes_attempt_unit_uq").on(
      table.stageAttemptId,
      table.unitKind,
      table.unitNo,
    ),
    /** Карта читается страницами: ведущая пара — (source_id, page_no). */
    sourcePageIdx: index("ingest_unit_outcomes_source_page_idx").on(
      table.sourceId,
      table.pageNo,
      table.unitKind,
      table.unitNo,
    ),
    createdAtIdx: index("ingest_unit_outcomes_created_at_idx").on(table.createdAt),
    problemIdx: index("ingest_unit_outcomes_source_problem_idx")
      .on(table.sourceId, table.pageNo)
      .where(sql`"outcome" <> 'ok'`),
    outcomeCheck: check(
      "ingest_unit_outcomes_outcome_check",
      sql`${table.outcome} IN ('ok', 'degraded', 'empty', 'failed', 'skipped')`,
    ),
    unitKindCheck: check(
      "ingest_unit_outcomes_unit_kind_check",
      sql`${table.unitKind} IN ('page', 'sheet', 'image', 'chunk', 'document')`,
    ),
    unitNoCheck: check("ingest_unit_outcomes_unit_no_check", sql`${table.unitNo} >= 0`),
    pageNoCheck: check("ingest_unit_outcomes_page_no_check", sql`${table.pageNo} IS NULL OR ${table.pageNo} >= 1`),
  }),
);
export type IngestUnitOutcomeRow = typeof ingestUnitOutcomes.$inferSelect;
export type IngestUnitOutcomeRowInsert = typeof ingestUnitOutcomes.$inferInsert;

/**
 * Холодная сводка документа журнала приёма (волна 4): агрегаты, которые переживают уборку
 * постраничных строк и попыток. Статус, стадия, код ошибки и пометки качества здесь не
 * дублируются — они читаются из ingest_sources. Живёт ровно столько, сколько строка источника:
 * source_id одновременно PK и FK с каскадом, собственной политики уборки нет.
 */
export const ingestSourceReports = pgTable(
  "ingest_source_reports",
  {
    sourceId: uuid("source_id")
      .primaryKey()
      .references(() => ingestSources.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id").notNull(),
    batchId: uuid("batch_id"),
    scope: text("scope").$type<IngestScope>().notNull(),
    /** Единица основной постраничной стадии (страница или лист); NULL — у документа её нет. */
    unitKind: text("unit_kind").$type<IngestUnitKind>(),
    unitsTotal: integer("units_total").notNull().default(0),
    unitsOk: integer("units_ok").notNull().default(0),
    unitsDegraded: integer("units_degraded").notNull().default(0),
    unitsFailed: integer("units_failed").notNull().default(0),
    unitsSkipped: integer("units_skipped").notNull().default(0),
    unitsCached: integer("units_cached").notNull().default(0),
    illegibleUnits: integer("illegible_units").notNull().default(0),
    /** Медиана числа символов по единицам с текстом. */
    unitCharMedian: integer("unit_char_median"),
    charsTotal: bigint("chars_total", { mode: "number" }).notNull().default(0),
    tokensTotal: bigint("tokens_total", { mode: "number" }).notNull().default(0),
    attemptsTotal: integer("attempts_total").notNull().default(0),
    language: text("language"),
    languageConfidence: doublePrecision("language_confidence"),
    /** {stage: {attempts, durationMs, queueWaitMs, outcome, engine, errorCode}} */
    stagesJson: jsonb("stages_json").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    /** {engine: {units, durationMs, failed}} */
    enginesJson: jsonb("engines_json").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    slowestStage: text("slowest_stage").$type<IngestStage>(),
    slowestStageMs: integer("slowest_stage_ms"),
    totalMs: integer("total_ms"),
    journalTruncated: boolean("journal_truncated").notNull().default(false),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    workspaceCreatedIdx: index("ingest_source_reports_workspace_created_idx").on(table.workspaceId, table.createdAt),
  }),
);
export type IngestSourceReport = typeof ingestSourceReports.$inferSelect;
export type IngestSourceReportInsert = typeof ingestSourceReports.$inferInsert;

/**
 * Суточные агрегаты журнала приёма (волна 5): «что масштабировать» с историей за месяц и после
 * уборки сырья. Ведро пишется абсолютным значением полного пересчёта дня. Суррогатный PK — потому
 * что движок уборки удаляет по одной колонке pkColumn; FK на пространство — потому что источника
 * у агрегата нет, и без каскада суммы удалённого пространства остались бы навсегда.
 */
export const ingestStageStatsDay = pgTable(
  "ingest_stage_stats_day",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    day: date("day").notNull(),
    workspaceId: varchar("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    scope: text("scope").$type<IngestScope>().notNull(),
    stage: text("stage").$type<IngestStage>().notNull(),
    engine: text("engine").notNull().default(""),
    contentClass: text("content_class").notNull().default(""),
    outcome: text("outcome").notNull(),
    attemptsCount: integer("attempts_count").notNull().default(0),
    sourcesCount: integer("sources_count").notNull().default(0),
    unitsCount: bigint("units_count", { mode: "number" }).notNull().default(0),
    unitsFailed: bigint("units_failed", { mode: "number" }).notNull().default(0),
    unitsDegraded: bigint("units_degraded", { mode: "number" }).notNull().default(0),
    unitsCached: bigint("units_cached", { mode: "number" }).notNull().default(0),
    durationMsSum: bigint("duration_ms_sum", { mode: "number" }).notNull().default(0),
    durationMsMax: integer("duration_ms_max").notNull().default(0),
    queueWaitMsSum: bigint("queue_wait_ms_sum", { mode: "number" }).notNull().default(0),
    charsSum: bigint("chars_sum", { mode: "number" }).notNull().default(0),
    tokensSum: bigint("tokens_sum", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    bucketUnique: uniqueIndex("ingest_stage_stats_day_bucket_uq").on(
      table.day,
      table.workspaceId,
      table.scope,
      table.stage,
      table.engine,
      table.contentClass,
      table.outcome,
    ),
    dayIdx: index("ingest_stage_stats_day_day_idx").on(table.day),
    stageDayIdx: index("ingest_stage_stats_day_stage_day_idx").on(table.stage, table.day),
    // FK-индекс под каскад offboarding пространства: в ведре workspace_id не ведущий.
    workspaceIdx: index("ingest_stage_stats_day_workspace_idx").on(table.workspaceId, table.day),
  }),
);
export type IngestStageStatsDay = typeof ingestStageStatsDay.$inferSelect;

/**
 * Покрытие ролл-апа и здоровье журнала: одна строка в сутки. Курсоры по bigserial определяют,
 * какие дни пересчитать; has_gap — сырьё вычистили раньше, чем ролл-ап его прочитал. Замер
 * размера журнальных таблиц пишется в строку текущего дня. Политики уборки нет.
 */
export const ingestStatsRollupDay = pgTable("ingest_stats_rollup_day", {
  day: date("day").primaryKey(),
  builtAt: timestamp("built_at", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  lastAttemptId: bigint("last_attempt_id", { mode: "number" }),
  lastUnitOutcomeId: bigint("last_unit_outcome_id", { mode: "number" }),
  attemptsScanned: integer("attempts_scanned").notNull().default(0),
  unitsScanned: integer("units_scanned").notNull().default(0),
  hasGap: boolean("has_gap").notNull().default(false),
  lastError: text("last_error"),
  lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
  /** {table: bytes} по журнальным отношениям. */
  journalBytes: jsonb("journal_bytes").$type<Record<string, number>>(),
  /** {table: seconds} — возраст старейшей строки. */
  journalOldestAgeSec: jsonb("journal_oldest_age_sec").$type<Record<string, number>>(),
  journalHealth: jsonb("journal_health").$type<Record<string, unknown>>(),
  journalMeasuredAt: timestamp("journal_measured_at", { withTimezone: true }),
});
export type IngestStatsRollupDay = typeof ingestStatsRollupDay.$inferSelect;

// Scheduled tasks: monolith owns scheduling, workflow owns execution. Revisions and runs
// retain immutable input snapshots; deleting a chat never cascades into the run/audit.
export const scheduledTasks = pgTable("scheduled_tasks", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  agentId: varchar("agent_id").references(() => agents.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  state: text("state").notNull().default("active"),
  revision: integer("revision").notNull().default(1),
  currentRevisionId: uuid("current_revision_id"),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  lastStartedAt: timestamp("last_started_at", { withTimezone: true }),
  // Плановый слот последнего запуска по расписанию (H-118): порог частоты считается от него, а не от старта.
  // Ручной запуск его не трогает, поэтому не сдвигает следующий плановый слот.
  lastScheduledFor: timestamp("last_scheduled_for", { withTimezone: true }),
  cursorAt: timestamp("cursor_at", { withTimezone: true }),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  pauseReason: text("pause_reason"),
  autoPauseRunId: uuid("auto_pause_run_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("scheduled_tasks_workspace_idx").on(table.workspaceId, table.state, table.updatedAt),
  dueIdx: index("scheduled_tasks_due_idx").on(table.nextRunAt).where(sql`${table.state} = 'active'`),
  ownerIdx: index("scheduled_tasks_owner_idx").on(table.ownerUserId),
  actorIdx: index("scheduled_tasks_actor_idx").on(table.actorUserId),
  agentIdx: index("scheduled_tasks_agent_idx").on(table.agentId),
  revisionFk: foreignKey({ name: "scheduled_tasks_current_revision_fk", columns: [table.id, table.currentRevisionId], foreignColumns: [scheduledTaskRevisions.taskId, scheduledTaskRevisions.id] }),
  stateCheck: check("scheduled_tasks_state_check", sql`${table.state} IN ('active','paused','completed','archived')`),
}));

export const scheduledTaskRevisions = pgTable("scheduled_task_revisions", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  taskId: uuid("task_id").notNull().references((): AnyPgColumn => scheduledTasks.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  taskRevisionUnique: uniqueIndex("scheduled_task_revisions_version_unique").on(table.taskId, table.revision),
  taskIdUnique: uniqueIndex("scheduled_task_revisions_task_id_unique").on(table.taskId, table.id),
  creatorIdx: index("scheduled_task_revisions_creator_idx").on(table.createdByUserId),
}));

export const scheduledTaskRuns = pgTable("scheduled_task_runs", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  taskId: uuid("task_id").notNull().references(() => scheduledTasks.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  revisionId: uuid("revision_id").notNull(),
  revision: integer("revision").notNull(),
  actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
  trigger: text("trigger").notNull(),
  requestKey: varchar("request_key", { length: 100 }),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  eligibleAt: timestamp("eligible_at", { withTimezone: true }).notNull(),
  status: text("status").notNull().default("queued"),
  capacityReserved: boolean("capacity_reserved").notNull().default(false),
  leaseOwner: text("lease_owner"),
  leaseEpoch: integer("lease_epoch").notNull().default(0),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  dispatchAttempts: integer("dispatch_attempts").notNull().default(0),
  dispatchNextAt: timestamp("dispatch_next_at", { withTimezone: true }),
  enqueuePayload: jsonb("enqueue_payload").$type<Record<string, unknown>>(),
  chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "set null" }),
  userMessageId: varchar("user_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
  workflowRunId: uuid("workflow_run_id"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  waitKind: text("wait_kind"),
  waitingSince: timestamp("waiting_since", { withTimezone: true }),
  activeSince: timestamp("active_since", { withTimezone: true }),
  activeMilliseconds: bigint("active_milliseconds", { mode: "number" }).notNull().default(0),
  windowFrom: timestamp("window_from", { withTimezone: true }),
  windowTo: timestamp("window_to", { withTimezone: true }),
  cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
  outcome: text("outcome"),
  summary: text("summary"),
  reportedOutcome: jsonb("reported_outcome").$type<Record<string, unknown>>(),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  revisionFk: foreignKey({ name: "scheduled_task_runs_revision_fk", columns: [table.taskId, table.revisionId], foreignColumns: [scheduledTaskRevisions.taskId, scheduledTaskRevisions.id] }),
  slotUnique: uniqueIndex("scheduled_task_runs_slot_unique").on(table.taskId, table.scheduledFor).where(sql`${table.trigger} = 'schedule'`),
  requestUnique: uniqueIndex("scheduled_task_runs_request_unique").on(table.taskId, table.requestKey).where(sql`${table.requestKey} IS NOT NULL`),
  unfinishedUnique: uniqueIndex("scheduled_task_runs_unfinished_unique").on(table.taskId).where(sql`${table.status} IN ('queued','dispatching','running','waiting')`),
  queueIdx: index("scheduled_task_runs_queue_idx").on(table.status, table.eligibleAt),
  retentionIdx: index("scheduled_task_runs_retention_idx").on(table.finishedAt),
  workspaceIdx: index("scheduled_task_runs_workspace_idx").on(table.workspaceId, table.createdAt),
  historyIdx: index("scheduled_task_runs_history_idx").on(table.taskId, table.createdAt),
  revisionIdx: index("scheduled_task_runs_revision_idx").on(table.revisionId),
  actorIdx: index("scheduled_task_runs_actor_idx").on(table.actorUserId),
  chatIdx: index("scheduled_task_runs_chat_idx").on(table.chatId),
  messageIdx: index("scheduled_task_runs_message_idx").on(table.userMessageId),
  workflowIdx: uniqueIndex("scheduled_task_runs_workflow_unique").on(table.workflowRunId).where(sql`${table.workflowRunId} IS NOT NULL`),
  statusCheck: check("scheduled_task_runs_status_check", sql`${table.status} IN ('queued','dispatching','running','waiting','succeeded','failed','canceled','timed_out','skipped')`),
  triggerCheck: check("scheduled_task_runs_trigger_check", sql`${table.trigger} IN ('schedule','manual')`),
}));
export type ScheduledTaskRecord = typeof scheduledTasks.$inferSelect;
export type ScheduledTaskRunRecord = typeof scheduledTaskRuns.$inferSelect;

export const scheduledTaskAudit = pgTable("scheduled_task_audit", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull(),
  runId: uuid("run_id"),
  actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  taskIdx: index("scheduled_task_audit_task_idx").on(table.taskId, table.createdAt),
  retentionIdx: index("scheduled_task_audit_retention_idx").on(table.createdAt),
  workspaceIdx: index("scheduled_task_audit_workspace_idx").on(table.workspaceId, table.createdAt),
  actorIdx: index("scheduled_task_audit_actor_idx").on(table.actorUserId),
}));

export const notificationEvents = pgTable("notification_events", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  eventKey: varchar("event_key", { length: 240 }).notNull(),
  payload: jsonb("payload").$type<ValidatedNotificationEvent>().notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  leaseOwner: uuid("lease_owner"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  diagnosticCode: text("diagnostic_code"),
  deliveredCount: integer("delivered_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
}, (t) => ({
  eventUnique: uniqueIndex("notification_events_workspace_key_uq").on(t.workspaceId, t.eventKey),
  dueIdx: index("notification_events_due_idx").on(t.status, t.nextAttemptAt, t.leaseUntil),
  statusCheck: check("notification_events_status_check", sql`${t.status} IN ('pending','processing','delivered','failed')`),
}));
export const notificationDeliveryAudit = pgTable("notification_delivery_audit", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  eventId: uuid("event_id").notNull().references(() => notificationEvents.id, { onDelete: "cascade" }),
  actorUserId: varchar("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  result: text("result").notNull(),
  previousAttempts: integer("previous_attempts").notNull(),
  previousDiagnosticCode: text("previous_diagnostic_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({ eventIdx: index("notification_delivery_audit_event_idx").on(table.eventId, table.createdAt) }));

export const notificationInbox = pgTable("notification_inbox", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  eventId: uuid("event_id").notNull().references(() => notificationEvents.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (t) => ({
  recipientUnique: uniqueIndex("notification_inbox_event_user_uq").on(t.eventId, t.userId),
  workspaceIdx: index("notification_inbox_workspace_user_idx").on(t.workspaceId, t.userId, t.createdAt, t.id),
  userIdx: index("notification_inbox_user_idx").on(t.userId),
  archiveIdx: index("notification_inbox_archive_idx").on(t.archivedAt, t.id).where(sql`${t.archivedAt} IS NOT NULL`),
}));
export const notificationPreferences = pgTable("notification_preferences", {
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  categories: jsonb("categories").$type<NotificationPreferences>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.workspaceId, t.userId] }),
  userIdx: index("notification_preferences_user_idx").on(t.userId),
}));

export const notificationAnnouncements = pgTable("notification_announcements", {
  content: jsonb("content"),
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  title: varchar("title", {length:160}).notNull(),
  body: text("body").notNull(),
  audience: jsonb("audience").$type<AnnouncementDto["audience"]>().notNull(),
  recipientIds: jsonb("recipient_ids").$type<string[]>().notNull().default([]),
  recipientCount: integer("recipient_count").notNull().default(0),
  status: text("status").notNull().default("draft"),
  revision: integer("revision").notNull().default(1),
  expiresAt: timestamp("expires_at", {withTimezone:true}),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, {onDelete:"set null"}),
  updatedByUserId: varchar("updated_by_user_id").references(() => users.id, {onDelete:"set null"}),
  publishedByUserId: varchar("published_by_user_id").references(() => users.id, {onDelete:"set null"}),
  canceledByUserId: varchar("canceled_by_user_id").references(() => users.id, {onDelete:"set null"}),
  createdAt: timestamp("created_at", {withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", {withTimezone:true}).notNull().defaultNow(),
  publishedAt: timestamp("published_at", {withTimezone:true}),
  canceledAt: timestamp("canceled_at", {withTimezone:true}),
}, (t) => ({
  workspaceIdx:index("notification_announcements_workspace_idx").on(t.workspaceId,t.createdAt),
  creatorIdx:index("notification_announcements_creator_idx").on(t.createdByUserId),
  updaterIdx:index("notification_announcements_updater_idx").on(t.updatedByUserId),
  publisherIdx:index("notification_announcements_publisher_idx").on(t.publishedByUserId),
  cancelerIdx:index("notification_announcements_canceler_idx").on(t.canceledByUserId),
  statusCheck:check("notification_announcements_status_check",sql`${t.status} IN ('draft','published','canceled')`),
  revisionCheck:check("notification_announcements_revision_check",sql`${t.revision} > 0`),
  recipientCheck:check("notification_announcements_recipient_check",sql`${t.recipientCount} BETWEEN 0 AND 10000`),
  bodyCheck:check("notification_announcements_body_check",sql`length(${t.body}) BETWEEN 1 AND 2000`),
}));

// Instance publications use their own recipients so v1 workspace workers never claim them.
export const notificationPublications = pgTable("notification_publications", {
 audience:jsonb("audience").notNull().default({}),
 expiresAt:timestamp("expires_at",{withTimezone:true}),
 id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
 externalId: varchar("external_id", {length:120}).notNull().unique(),
 kind: text("kind").notNull().default("release"),
 releaseVersion: varchar("release_version", {length:64}),
 contentHash: varchar("content_hash", {length:64}).notNull(),
 title: varchar("title", {length:160}).notNull(),
 content: jsonb("content").notNull(),
 status: text("status").notNull(),
 createdAt: timestamp("created_at", {withTimezone:true,precision:3}).notNull().defaultNow(),
 publishedAt: timestamp("published_at", {withTimezone:true,precision:3}),
 updatedAt: timestamp("updated_at", {withTimezone:true}).notNull().defaultNow(),
}, t => ({kindCheck:check("notification_publications_kind_check",sql`(${t.kind}='release' AND ${t.releaseVersion} IS NOT NULL) OR (${t.kind} IN ('manual_instance','security_alert','admin_notice') AND ${t.releaseVersion} IS NULL)`),statusCheck:check("notification_publications_status_check",sql`${t.status} IN ('awaiting_approval','dispatching','completed','partially_failed','suppressed','withdrawn')`)}));
export const notificationInstanceAnnouncements = pgTable("notification_instance_announcements", {
  content: jsonb("content"),
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  publicationId: uuid("publication_id").unique().references(() => notificationPublications.id),
  title: varchar("title", {length:160}).notNull(),
  body: text("body").notNull(),
  recipientCount: integer("recipient_count").notNull().default(0),
  status: text("status").notNull().default("draft"),
  revision: integer("revision").notNull().default(1),
  expiresAt: timestamp("expires_at", {withTimezone:true}),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, {onDelete:"set null"}),
  updatedByUserId: varchar("updated_by_user_id").references(() => users.id, {onDelete:"set null"}),
  publishedByUserId: varchar("published_by_user_id").references(() => users.id, {onDelete:"set null"}),
  canceledByUserId: varchar("canceled_by_user_id").references(() => users.id, {onDelete:"set null"}),
  createdAt: timestamp("created_at", {withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", {withTimezone:true}).notNull().defaultNow(),
  publishedAt: timestamp("published_at", {withTimezone:true}),
  canceledAt: timestamp("canceled_at", {withTimezone:true}),
}, (t) => ({
  createdIdx:index("notification_instance_announcements_created_idx").on(t.createdAt),
  creatorIdx:index("notification_instance_announcements_creator_idx").on(t.createdByUserId),
  updaterIdx:index("notification_instance_announcements_updater_idx").on(t.updatedByUserId),
  publisherIdx:index("notification_instance_announcements_publisher_idx").on(t.publishedByUserId),
  cancelerIdx:index("notification_instance_announcements_canceler_idx").on(t.canceledByUserId),
  statusCheck:check("notification_instance_announcements_status_check",sql`${t.status} IN ('draft','published','canceled')`),
  revisionCheck:check("notification_instance_announcements_revision_check",sql`${t.revision} > 0`),
  recipientCheck:check("notification_instance_announcements_recipient_check",sql`${t.recipientCount} >= 0`),
  bodyCheck:check("notification_instance_announcements_body_check",sql`length(${t.body}) BETWEEN 1 AND 2000`),
}));

export const notificationPublicationRecipients = pgTable("notification_publication_recipients", {
 id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
 publicationId: uuid("publication_id").notNull().references(()=>notificationPublications.id,{onDelete:"cascade"}),
 userId: varchar("user_id").notNull().references(()=>users.id,{onDelete:"cascade"}),
 state: text("state").notNull().default("pending"),
 reason: text("reason"),
 createdAt: timestamp("created_at", {withTimezone:true,precision:3}).notNull().defaultNow(),
 deliveredAt: timestamp("delivered_at", {withTimezone:true,precision:3}),
 readAt: timestamp("read_at", {withTimezone:true}),
 archivedAt: timestamp("archived_at", {withTimezone:true}),
},t=>({recipientUnique:uniqueIndex("notification_publication_recipients_publication_id_user_id_key").on(t.publicationId,t.userId),feedIdx:index("notification_publication_recipients_feed_idx").on(t.userId,t.createdAt,t.id).where(sql`${t.state}='delivered'`),dueIdx:index("notification_publication_recipients_due_idx").on(t.publicationId,t.id).where(sql`${t.state}='pending'`),stateCheck:check("notification_publication_recipients_state_check",sql`${t.state} IN ('pending','delivered','skipped','failed')`)}));
export const notificationAccountPreferences = pgTable("notification_account_preferences", {
 userId:varchar("user_id").primaryKey().references(()=>users.id,{onDelete:"cascade"}),
 productNews:boolean("product_news").notNull().default(true),
 platformAnnouncements:boolean("platform_announcements").notNull().default(true),
});
// Личные настройки агента: режим самостоятельности в чате (shared/agent-approval-mode.ts). Один выбор на учётную
// запись — действует во всех чатах, ассистентах и рабочих пространствах. Строки нет — «Спрашивать».
export const userAgentPreferences = pgTable("user_agent_preferences", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  approvalMode: text("approval_mode").notNull().default("ask"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  approvalModeCheck: check("user_agent_preferences_approval_mode_check", sql`${t.approvalMode} IN ('ask', 'auto', 'bypass')`),
}));
export const notificationReleasePolicy = pgTable("notification_release_policy", {
 singleton:boolean("singleton").primaryKey().default(true), mode:text("mode").notNull().default("auto"), externalLinks:boolean("external_links").notNull().default(true), activeVersion:varchar("active_version",{length:64}),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
},t=>({singletonCheck:check("notification_release_policy_singleton_check",sql`${t.singleton}`),modeCheck:check("notification_release_policy_mode_check",sql`${t.mode} IN ('auto','approval','disabled')`)}));
export const notificationReleaseActivations = pgTable("notification_release_activations", {
 version:varchar("version",{length:64}).primaryKey(),bundleHash:varchar("bundle_hash",{length:64}).notNull(),publicationId:uuid("publication_id").references(()=>notificationPublications.id),activatedAt:timestamp("activated_at",{withTimezone:true}).notNull().defaultNow(),
});
export const notificationMedia = pgTable("notification_media", {
 id:uuid("id").primaryKey().default(sql`gen_random_uuid()`),workspaceId:varchar("workspace_id").references(()=>workspaces.id,{onDelete:"cascade"}),ownerId:varchar("owner_id").references(()=>users.id,{onDelete:"set null"}),storageKey:text("storage_key").notNull(),mimeType:text("mime_type").notNull(),alt:text("alt").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>({mimeCheck:check("notification_media_mime_type_check",sql`${t.mimeType} IN ('image/png','image/jpeg','image/webp')`)}));

export const notificationReleaseAudit = pgTable("notification_release_audit", {
 id:uuid("id").primaryKey().default(sql`gen_random_uuid()`),actorId:varchar("actor_id").references(()=>users.id,{onDelete:"set null"}),action:text("action").notNull(),publicationId:uuid("publication_id").references(()=>notificationPublications.id,{onDelete:"set null"}),version:varchar("version",{length:64}),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>({createdIdx:index("notification_release_audit_created_idx").on(t.createdAt)}));

/** A request and its canonical user message share one durable receipt. */
export const chatTurnReceipts = pgTable("chat_turn_receipts", {
  chatId: varchar("chat_id").notNull().references(() => chatSessions.id, { onDelete: "cascade" }),
  operationId: uuid("operation_id").notNull(),
  requestHash: text("request_hash").notNull(),
  messageId: varchar("message_id").notNull().default(sql`gen_random_uuid()::text`),
  leaseUntil: timestamp("lease_until", { withTimezone: true }).notNull(),
  finished: boolean("finished").notNull().default(false),
  ownerId: uuid("owner_id").notNull().defaultRandom(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, table => [primaryKey({ columns: [table.chatId, table.operationId] }),
  index("chat_receipts_finished_idx").on(table.finishedAt).where(sql`${table.finishedAt} IS NOT NULL`)]);

export const chatQueuedMessages = pgTable("chat_queued_messages", {
  id: uuid("id").primaryKey(),
  position: bigserial("position", { mode: "number" }).notNull(),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  chatId: varchar("chat_id").notNull().references(() => chatSessions.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  agentId: varchar("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  afterOperationId: uuid("after_operation_id"),
  afterRunId: uuid("after_run_id").references(() => agentWorkflowRuns.id, { onDelete: "cascade" }),
  workflowDefinitionId: uuid("workflow_definition_id").references(() => workflowDefinitions.id, { onDelete: "restrict" }),
  content: text("content").notNull(),
  input: jsonb("input").$type<Record<string, unknown>>().notNull(),
  status: text("status").notNull().default("queued"),
  error: text("error"),
  userMessageId: varchar("user_message_id").references(() => chatMessages.id, { onDelete: "set null" }),
  enqueuePayload: jsonb("enqueue_payload").$type<Record<string, unknown>>(),
  workflowRunId: uuid("workflow_run_id").references(() => agentWorkflowRuns.id, { onDelete: "set null" }),
  leaseOwner: text("lease_owner"),
  leaseEpoch: integer("lease_epoch").notNull().default(0),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  /** Неподтверждённые попытки отправки подряд (5xx, 408, 429, сеть); предел — в server/chat-queue/repository.ts. */
  dispatchAttempts: integer("dispatch_attempts").notNull().default(0),
  retryAt: timestamp("retry_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  finishedIdx: index("chat_queue_finished_idx").on(table.finishedAt).where(sql`${table.finishedAt} IS NOT NULL`),
  chatPositionIdx: index("chat_queued_messages_chat_position_idx").on(table.chatId, table.position),
  pendingIdx: index("chat_queued_messages_pending_idx").on(table.retryAt).where(sql`${table.status} IN ('queued','dispatching')`),
  workspaceIdx: index("chat_queued_messages_workspace_idx").on(table.workspaceId),
  userIdx: index("chat_queued_messages_user_idx").on(table.userId),
  agentIdx: index("chat_queued_messages_agent_idx").on(table.agentId),
  afterRunIdx: index("chat_queued_messages_after_run_idx").on(table.afterRunId),
  definitionIdx: index("chat_queued_messages_definition_idx").on(table.workflowDefinitionId),
  userMessageIdx: index("chat_queued_messages_user_message_idx").on(table.userMessageId),
  workflowRunIdx: index("chat_queued_messages_workflow_run_idx").on(table.workflowRunId),
  anchorCheck: check("chat_queued_messages_anchor_check", sql`(${table.afterRunId} IS NOT NULL AND ${table.workflowDefinitionId} IS NOT NULL AND ${table.afterOperationId} IS NULL) OR (${table.afterOperationId} IS NOT NULL AND ${table.afterRunId} IS NULL AND ${table.workflowDefinitionId} IS NULL)`),
  statusCheck: check("chat_queued_messages_status_check", sql`${table.status} IN ('queued','dispatching','failed','dispatched','canceled')`),
}));

// Обучение ассистента на примерах (план 11.11.2026): пример — вход, эталон и критерии сравнения.
// Файлы лежат в хранилище пространства по storage_key; строки удаляются каскадом с ассистентом и пространством.
export const agentTrainingExamples = pgTable("agent_training_examples", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: varchar("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  inputText: text("input_text").notNull().default(""),
  referenceText: text("reference_text"),
  role: text("role").notNull().default("train"),
  criteria: jsonb("criteria").$type<Array<{ id: string; text: string }>>().notNull().default([]),
  /** Откуда критерии: NULL — по эталону, 'manual' — правил человек, 'passport:<время>' — из паспорта задачи. */
  criteriaBasis: text("criteria_basis"),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  agentIdx: index("agent_training_examples_agent_idx").on(table.agentId, table.createdAt),
  workspaceIdx: index("agent_training_examples_workspace_idx").on(table.workspaceId),
  creatorIdx: index("agent_training_examples_creator_idx").on(table.createdByUserId),
  roleCheck: check("agent_training_examples_role_check", sql`${table.role} IN ('train','holdout')`),
}));
export type AgentTrainingExampleRecord = typeof agentTrainingExamples.$inferSelect;

export const agentTrainingExampleFiles = pgTable("agent_training_example_files", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  exampleId: uuid("example_id").notNull().references(() => agentTrainingExamples.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type"),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  storageKey: text("storage_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  exampleIdx: index("agent_training_example_files_example_idx").on(table.exampleId, table.createdAt),
  workspaceIdx: index("agent_training_example_files_workspace_idx").on(table.workspaceId),
  referenceUnique: uniqueIndex("agent_training_example_files_reference_unique").on(table.exampleId).where(sql`${table.kind} = 'reference'`),
  kindCheck: check("agent_training_example_files_kind_check", sql`${table.kind} IN ('input','reference')`),
}));
export type AgentTrainingExampleFileRecord = typeof agentTrainingExampleFiles.$inferSelect;

// Проверка ассистента на примерах (план 11.11.2026, этап 2): прогон всех выбранных примеров и оценка по критериям.
// Ведёт воркер монолита по аренде; примеры идут по одному. У ассистента одна незаконченная проверка.
export const agentTrainingChecks = pgTable("agent_training_checks", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: varchar("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  /** Кто выполняет примеры: черновик обучения; null — сам ассистент. Примеры и эталоны — всегда у `agentId`. */
  runAgentId: varchar("run_agent_id").references(() => agents.id, { onDelete: "set null" }),
  requestedByUserId: varchar("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
  status: text("status").notNull().default("queued"),
  total: integer("total").notNull().default(0),
  done: integer("done").notNull().default(0),
  score: doublePrecision("score"),
  trainScore: doublePrecision("train_score"),
  holdoutScore: doublePrecision("holdout_score"),
  usageTokens: bigint("usage_tokens", { mode: "number" }).notNull().default(0),
  creditsChargedCents: bigint("credits_charged_cents", { mode: "number" }).notNull().default(0),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
  leaseOwner: text("lease_owner"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  agentIdx: index("agent_training_checks_agent_idx").on(table.agentId, table.createdAt),
  runAgentIdx: index("agent_training_checks_run_agent_idx").on(table.runAgentId),
  workspaceIdx: index("agent_training_checks_workspace_idx").on(table.workspaceId),
  requesterIdx: index("agent_training_checks_requester_idx").on(table.requestedByUserId),
  queueIdx: index("agent_training_checks_queue_idx").on(table.status, table.leaseUntil).where(sql`${table.status} IN ('queued','running')`),
  unfinishedUnique: uniqueIndex("agent_training_checks_unfinished_unique").on(table.agentId).where(sql`${table.status} IN ('queued','running')`),
  statusCheck: check("agent_training_checks_status_check", sql`${table.status} IN ('queued','running','succeeded','failed','canceled')`),
}));
export type AgentTrainingCheckRecord = typeof agentTrainingChecks.$inferSelect;

export const agentTrainingResults = pgTable("agent_training_results", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  checkId: uuid("check_id").notNull().references(() => agentTrainingChecks.id, { onDelete: "cascade" }),
  exampleId: uuid("example_id").references(() => agentTrainingExamples.id, { onDelete: "set null" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  exampleTitle: text("example_title").notNull(),
  role: text("role").notNull(),
  status: text("status").notNull().default("queued"),
  chatId: varchar("chat_id").references(() => chatSessions.id, { onDelete: "set null" }),
  workflowRunId: uuid("workflow_run_id"),
  answerText: text("answer_text"),
  files: jsonb("files").$type<Array<{ attachmentId: string; name: string }>>().notNull().default([]),
  verdicts: jsonb("verdicts").$type<Array<Record<string, unknown>>>().notNull().default([]),
  met: integer("met").notNull().default(0),
  criteriaTotal: integer("criteria_total").notNull().default(0),
  score: doublePrecision("score"),
  usageTokens: bigint("usage_tokens", { mode: "number" }).notNull().default(0),
  creditsChargedCents: bigint("credits_charged_cents", { mode: "number" }).notNull().default(0),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  /**
   * Как получен результат: attempt — ход повторён после срыва; matched / judged — сколько вердиктов поставила сверка
   * без модели и сколько проверяющий; clipped — проверяющий видел тексты не целиком; unreadableFiles — сданные файлы,
   * из которых платформа не извлекла текст.
   */
  facts: jsonb("facts").$type<{ attempt?: number; matched?: number; judged?: number; clipped?: boolean; unreadableFiles?: string[] }>(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  checkIdx: index("agent_training_results_check_idx").on(table.checkId, table.position),
  exampleIdx: index("agent_training_results_example_idx").on(table.exampleId, table.createdAt),
  workspaceIdx: index("agent_training_results_workspace_idx").on(table.workspaceId),
  chatIdx: index("agent_training_results_chat_idx").on(table.chatId),
  statusCheck: check("agent_training_results_status_check", sql`${table.status} IN ('queued','running','judging','succeeded','failed','skipped')`),
  roleCheck: check("agent_training_results_role_check", sql`${table.role} IN ('train','holdout')`),
}));
export type AgentTrainingResultRecord = typeof agentTrainingResults.$inferSelect;

// Снимок ассистента для обучения на примерах (этап 3): инструкция, навыки с содержимым и правила ассистента — всё,
// что обучение может поменять. Копии бинарных файлов навыков лежат в хранилище пространства под префиксом снимка.
export const agentTrainingSnapshots = pgTable("agent_training_snapshots", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: varchar("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  label: text("label").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  restoredAt: timestamp("restored_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  agentIdx: index("agent_training_snapshots_agent_idx").on(table.agentId, table.createdAt),
  workspaceIdx: index("agent_training_snapshots_workspace_idx").on(table.workspaceId),
  creatorIdx: index("agent_training_snapshots_creator_idx").on(table.createdByUserId),
  kindCheck: check("agent_training_snapshots_kind_check", sql`${table.kind} IN ('manual','before_training','round','before_restore')`),
}));
export type AgentTrainingSnapshotRecord = typeof agentTrainingSnapshots.$inferSelect;

// Задание обучения ассистента на примерах (этап 4): круги «правка → проверка → принять или откатить». Ведёт воркер
// монолита по аренде; пределы (потолок расхода, круги без прироста, всего кругов, длительность) держит платформа.
export const agentTrainingJobs = pgTable("agent_training_jobs", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: varchar("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  requestedByUserId: varchar("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
  /** Чат, из которого обучение запустил агент: туда уходит отчёт по окончании. */
  originChatId: varchar("origin_chat_id").references(() => chatSessions.id, { onDelete: "set null" }),
  status: text("status").notNull().default("queued"),
  phase: text("phase").notNull().default("baseline"),
  stopReason: text("stop_reason"),
  goal: doublePrecision("goal").notNull(),
  budgetCents: bigint("budget_cents", { mode: "number" }).notNull(),
  spentCents: bigint("spent_cents", { mode: "number" }).notNull().default(0),
  spentTokens: bigint("spent_tokens", { mode: "number" }).notNull().default(0),
  round: integer("round").notNull().default(0),
  roundsWithoutGain: integer("rounds_without_gain").notNull().default(0),
  currentCheckId: uuid("current_check_id").references(() => agentTrainingChecks.id, { onDelete: "set null" }),
  beforeSnapshotId: uuid("before_snapshot_id").references(() => agentTrainingSnapshots.id, { onDelete: "set null" }),
  bestSnapshotId: uuid("best_snapshot_id").references(() => agentTrainingSnapshots.id, { onDelete: "set null" }),
  baselineScore: doublePrecision("baseline_score"),
  baselineTrainScore: doublePrecision("baseline_train_score"),
  baselineHoldoutScore: doublePrecision("baseline_holdout_score"),
  bestScore: doublePrecision("best_score"),
  bestTrainScore: doublePrecision("best_train_score"),
  bestHoldoutScore: doublePrecision("best_holdout_score"),
  bestCheckId: uuid("best_check_id").references(() => agentTrainingChecks.id, { onDelete: "set null" }),
  /** Исходный замер и его повтор: по двум замерам одного состояния видно, что проваливается устойчиво, а что плавает. */
  baselineCheckId: uuid("baseline_check_id").references(() => agentTrainingChecks.id, { onDelete: "set null" }),
  baselineConfirmCheckId: uuid("baseline_confirm_check_id").references(() => agentTrainingChecks.id, { onDelete: "set null" }),
  /** Черновик ассистента, в котором идут круги; null — обучение старого вида (правило рабочего ассистента). */
  draftAgentId: varchar("draft_agent_id").references(() => agents.id, { onDelete: "set null" }),
  /** Соответствие навыков и правил черновика рабочим: { skills: { черновик: рабочий }, rules: { … } }. */
  draftMap: jsonb("draft_map").$type<{ skills: Record<string, string>; rules: Record<string, string> }>(),
  /** Решение по черновику: applied — перенесён в рабочего, discarded — отброшен; null — ждёт решения или его не было. */
  draftResolution: text("draft_resolution"),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
  leaseOwner: text("lease_owner"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  agentIdx: index("agent_training_jobs_agent_idx").on(table.agentId, table.createdAt),
  workspaceIdx: index("agent_training_jobs_workspace_idx").on(table.workspaceId),
  requesterIdx: index("agent_training_jobs_requester_idx").on(table.requestedByUserId),
  originChatIdx: index("agent_training_jobs_origin_chat_idx").on(table.originChatId),
  currentCheckIdx: index("agent_training_jobs_current_check_idx").on(table.currentCheckId),
  bestCheckIdx: index("agent_training_jobs_best_check_idx").on(table.bestCheckId),
  baselineCheckIdx: index("agent_training_jobs_baseline_check_idx").on(table.baselineCheckId),
  baselineConfirmCheckIdx: index("agent_training_jobs_baseline_confirm_check_idx").on(table.baselineConfirmCheckId),
  beforeSnapshotIdx: index("agent_training_jobs_before_snapshot_idx").on(table.beforeSnapshotId),
  draftAgentIdx: index("agent_training_jobs_draft_agent_idx").on(table.draftAgentId),
  bestSnapshotIdx: index("agent_training_jobs_best_snapshot_idx").on(table.bestSnapshotId),
  queueIdx: index("agent_training_jobs_queue_idx").on(table.status, table.leaseUntil).where(sql`${table.status} IN ('queued','running')`),
  unfinishedUnique: uniqueIndex("agent_training_jobs_unfinished_unique").on(table.agentId).where(sql`${table.status} IN ('queued','running')`),
  statusCheck: check("agent_training_jobs_status_check", sql`${table.status} IN ('queued','running','succeeded','failed','canceled')`),
  phaseCheck: check("agent_training_jobs_phase_check", sql`${table.phase} IN ('baseline','improving','evaluating','done')`),
}));
export type AgentTrainingJobRecord = typeof agentTrainingJobs.$inferSelect;

export const agentTrainingRounds = pgTable("agent_training_rounds", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  jobId: uuid("job_id").notNull().references(() => agentTrainingJobs.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  round: integer("round").notNull(),
  status: text("status").notNull().default("improving"),
  changeKind: text("change_kind"),
  changeTarget: text("change_target"),
  changeSummary: text("change_summary"),
  changeBefore: text("change_before"),
  changeAfter: text("change_after"),
  /** Служебный чат хода сборщика навыка, пока круг собирает навык; без внешнего ключа — круг остаётся историей. */
  builderChatId: varchar("builder_chat_id"),
  checkId: uuid("check_id").references(() => agentTrainingChecks.id, { onDelete: "set null" }),
  /** Перепроверка круга: прирост не больше разброса — вторая проверка, решение по среднему двух. */
  confirmCheckId: uuid("confirm_check_id").references(() => agentTrainingChecks.id, { onDelete: "set null" }),
  score: doublePrecision("score"),
  trainScore: doublePrecision("train_score"),
  holdoutScore: doublePrecision("holdout_score"),
  snapshotId: uuid("snapshot_id").references(() => agentTrainingSnapshots.id, { onDelete: "set null" }),
  spentCents: bigint("spent_cents", { mode: "number" }).notNull().default(0),
  errorMessage: text("error_message"),
  /** Исход круга простыми словами (`AgentTrainingRoundOutcome`); у кругов до 23.11.2026 — null. */
  outcome: text("outcome"),
  /** На чём основан исход: что правка исправила и сломала по сравнению с лучшей версией (`AgentTrainingRoundEvidence`). */
  evidence: jsonb("evidence").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => ({
  jobRoundUnique: uniqueIndex("agent_training_rounds_job_round_unique").on(table.jobId, table.round),
  workspaceIdx: index("agent_training_rounds_workspace_idx").on(table.workspaceId),
  checkIdx: index("agent_training_rounds_check_idx").on(table.checkId),
  confirmCheckIdx: index("agent_training_rounds_confirm_check_idx").on(table.confirmCheckId),
  snapshotIdx: index("agent_training_rounds_snapshot_idx").on(table.snapshotId),
  statusCheck: check("agent_training_rounds_status_check", sql`${table.status} IN ('improving','evaluating','accepted','rejected','failed')`),
}));
export type AgentTrainingRoundRecord = typeof agentTrainingRounds.$inferSelect;

// Задача обучения ассистента (перестроение 12.11.2026): общий промпт на все примеры и материалы задачи — файлы,
// общие для всех примеров (шаблоны, бланки, чек-листы, методики); агент кладёт их в навык.
export const agentTrainingTasks = pgTable("agent_training_tasks", {
  agentId: varchar("agent_id").primaryKey().references(() => agents.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  prompt: text("prompt").notNull().default(""),
  updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("agent_training_tasks_workspace_idx").on(table.workspaceId),
  updaterIdx: index("agent_training_tasks_updater_idx").on(table.updatedByUserId),
}));
export type AgentTrainingTaskRecord = typeof agentTrainingTasks.$inferSelect;

export const agentTrainingMaterials = pgTable("agent_training_materials", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  agentId: varchar("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type"),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  storageKey: text("storage_key").notNull(),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  agentIdx: index("agent_training_materials_agent_idx").on(table.agentId, table.createdAt),
  workspaceIdx: index("agent_training_materials_workspace_idx").on(table.workspaceId),
  creatorIdx: index("agent_training_materials_creator_idx").on(table.createdByUserId),
}));
export type AgentTrainingMaterialRecord = typeof agentTrainingMaterials.$inferSelect;

// Паспорт задачи обучения (перестроение 12.11.2026): переменные результата, выбор шаблона и обязательные шаги —
// платформа выводит их из примеров и материалов задачи; форма — shared/assistant-training.ts.
export const agentTrainingPassports = pgTable("agent_training_passports", {
  agentId: varchar("agent_id").primaryKey().references(() => agents.id, { onDelete: "cascade" }),
  workspaceId: varchar("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("building"),
  passport: jsonb("passport"),
  errorMessage: text("error_message"),
  examplesUsed: integer("examples_used").notNull().default(0),
  usageTokens: bigint("usage_tokens", { mode: "number" }).notNull().default(0),
  creditsChargedCents: bigint("credits_charged_cents", { mode: "number" }).notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  builtAt: timestamp("built_at", { withTimezone: true }),
  updatedByUserId: varchar("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("agent_training_passports_workspace_idx").on(table.workspaceId),
  updaterIdx: index("agent_training_passports_updater_idx").on(table.updatedByUserId),
  statusCheck: check("agent_training_passports_status_check", sql`${table.status} IN ('building','ready','failed')`),
}));
export type AgentTrainingPassportRecord = typeof agentTrainingPassports.$inferSelect;
