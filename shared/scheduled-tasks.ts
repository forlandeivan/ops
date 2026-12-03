import { z } from "zod";
import { normalizeLegacyKeys } from "./legacy-keys";
import { scheduledTaskScheduleSchema } from "./scheduled-task-schedule";

export const scheduledTaskStates = [
  "active",
  "paused",
  "completed",
  "archived",
] as const;
export const scheduledTaskRunStatuses = [
  "queued",
  "dispatching",
  "running",
  "waiting",
  "succeeded",
  "failed",
  "canceled",
  "timed_out",
  "skipped",
] as const;
export type ScheduledTaskRunStatus = (typeof scheduledTaskRunStatuses)[number];
export const scheduledTaskModes = ["ask", "auto", "bypass"] as const;
export type ScheduledTaskMode = (typeof scheduledTaskModes)[number];
export const scheduledTaskNotifyPolicies = ["on_findings", "on_failure", "always", "never"] as const;
export type ScheduledTaskNotifyPolicy = (typeof scheduledTaskNotifyPolicies)[number];
/**
 * Куда пишет запуск (H-180): `same_chat` — первый запуск открывает чат исполнителя, следующие продолжают его
 * с историей и файлами; `new_chat` — новый чат на каждый запуск. Новые задачи агента создаются с `same_chat`;
 * у ревизий без поля (сохранены до H-180) — `new_chat`, их поведение не меняется. Сценарию доступен только `new_chat`.
 */
export const scheduledTaskChatTargets = ["new_chat", "same_chat"] as const;
export type ScheduledTaskChatTarget = (typeof scheduledTaskChatTargets)[number];
export function scheduledTaskChatTarget(definition: { execution: string; chatTarget?: ScheduledTaskChatTarget | null }): ScheduledTaskChatTarget {
  return definition.execution === "agent" && definition.chatTarget === "same_chat" ? "same_chat" : "new_chat";
}
/** Missing policy on existing revisions means on_findings. Human waits are mandatory. */
export function scheduledTaskNotificationKind(status: string, outcome: string, policy: ScheduledTaskNotifyPolicy = "on_findings"): "scheduled.completed" | "scheduled.failed" | "scheduled.attention" | null {
  if (status === "waiting") return "scheduled.attention";
  if (policy === "never" || status === "canceled" || status === "skipped") return null;
  if (status === "failed" || status === "timed_out" || outcome === "failed") return "scheduled.failed";
  if (status !== "succeeded" || policy === "on_failure") return null;
  return policy === "always" || outcome === "completed" || outcome === "attention" ? "scheduled.completed" : null;
}
const definitionFields = z
  .object({
    name: z.string().trim().min(1, "Укажите название").max(160),
    instruction: z.string().trim().min(1, "Опишите задачу").max(32_000),
    agentId: z.string().min(1),
    actorUserId: z.string().min(1),
    execution: z.enum(["agent", "workflow"]),
    mode: z.enum(scheduledTaskModes).default("ask"),
    notifyPolicy: z.enum(scheduledTaskNotifyPolicies).optional(),
    chatTarget: z.enum(scheduledTaskChatTargets).optional(),
    timezone: z.string().min(1).max(100),
    schedule: scheduledTaskScheduleSchema,
  })
  .strict();
function normalizeDefinition(input: unknown, ctx: z.RefinementCtx) {
  return normalizeLegacyKeys(input, ctx, { assistantId: "agentId" });
}
function checkChatTarget(value: { execution: string; chatTarget?: ScheduledTaskChatTarget }, ctx: z.RefinementCtx) {
  if (value.chatTarget === "same_chat" && value.execution !== "agent")
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["chatTarget"], message: "Один чат на все запуски доступен только агенту" });
}
export const scheduledTaskDefinitionSchema = z.preprocess(normalizeDefinition, definitionFields.superRefine(checkChatTarget));
export const scheduledTaskDefinitionInputSchema = z.preprocess(
  normalizeDefinition, definitionFields.extend({ schedule: z.unknown() }).superRefine(checkChatTarget),
);
export type ScheduledTaskDefinition = z.infer<
  typeof scheduledTaskDefinitionSchema
>;

export const scheduledTaskSettingsSchema = z
  .object({
    enabled: z.boolean().default(true),
    maxConcurrentRuns: z.number().int().min(1).max(100).default(3),
    maxConcurrentRunsPerWorkspace: z.number().int().min(1).max(20).default(1),
    maxTasksPerWorkspace: z.number().int().min(1).max(1000).default(20),
    minIntervalMinutesAgent: z.number().int().min(1).max(1440).default(60),
    minIntervalMinutesWorkflow: z.number().int().min(1).max(1440).default(15),
    catchUpWindowMinutes: z.number().int().min(1).max(10080).default(360),
    maxActiveMinutes: z.number().int().min(1).max(1440).default(30),
    maxWaitingHours: z.number().int().min(1).max(720).default(72),
    autoPauseFailureThreshold: z.number().int().min(1).max(100).default(5),
    startJitterMaxSeconds: z.number().int().min(0).max(600).default(600),
    chatRetentionDays: z.number().int().min(1).max(3650).default(30),
    chatRetentionPerTask: z.number().int().min(1).max(1000).default(50),
    allowedHours: z
      .object({
        from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        timezone: z.string().min(1),
      })
      .nullable()
      .default(null),
  })
  .strict();
export type ScheduledTaskSettings = z.infer<typeof scheduledTaskSettingsSchema>;
export const DEFAULT_SCHEDULED_TASK_SETTINGS =
  scheduledTaskSettingsSchema.parse({});

export type ScheduledTaskDto = {
  id: string;
  name: string;
  state: (typeof scheduledTaskStates)[number];
  revision: number;
  ownerUserId: string | null;
  actorUserId: string | null;
  agentId: string | null;
  /** @deprecated Older clients read this alias. */
  assistantId?: string | null;
  nextRunAt: string | null;
  lastStartedAt: string | null;
  updatedAt: string;
  canEdit: boolean;
  canReadContent: boolean;
  definition: (ScheduledTaskDefinition & { assistantId?: string }) | null;
  lastRun: ScheduledTaskRunDto | null;
  activeRun: ScheduledTaskRunDto | null;
};
export type ScheduledTaskRunDto = {
  id: string;
  taskId: string;
  revision: number;
  trigger: "schedule" | "manual";
  status: ScheduledTaskRunStatus;
  scheduledFor: string;
  startedAt: string | null;
  finishedAt: string | null;
  waitKind: string | null;
  chatId: string | null;
  outcome: string | null;
  summary: string | null;
  errorMessage: string | null;
  cancelRequested: boolean;
};

export const SCHEDULED_TASK_STATUS_LABELS: Record<
  ScheduledTaskRunStatus,
  string
> = {
  queued: "Ожидает запуска",
  dispatching: "Запускается",
  running: "Выполняется",
  waiting: "Нужен ответ",
  succeeded: "Завершено",
  failed: "Ошибка",
  canceled: "Отменено",
  timed_out: "Истекло время",
  skipped: "Пропущено",
};
