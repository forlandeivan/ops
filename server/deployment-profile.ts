import Redis from "ioredis";

import { createLogger } from "./lib/logger";

/**
 * Облачный профиль уборщика: в режиме `DEPLOYMENT_MODE=cloud` уборщик не стартует без Redis (без него
 * блокировка задач — заглушка, и несколько реплик выполняют одну уборку одновременно) и с открытыми
 * метриками. В коробке (`onprem`, а также без переменной) ничего не проверяется — поведение прежнее.
 *
 * Режим API монолит пишет в Redis (`unica:deployment-mode`); уборщик сверяет его на старте.
 */

export type DeploymentMode = "cloud" | "onprem";

export const DEPLOYMENT_MODE_REDIS_KEY = "unica:deployment-mode";

const logger = createLogger("deployment-profile");

export function resolveDeploymentMode(raw: string | undefined): DeploymentMode {
  return raw?.trim().toLowerCase() === "cloud" ? "cloud" : "onprem";
}

export function findCloudProfileProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  if (!env.REDIS_URL?.trim()) {
    problems.push("REDIS_URL не задан: без Redis несколько реплик уборщика выполняют одну задачу одновременно.");
  }
  if ((env.METRICS_ENABLED ?? "true").trim().toLowerCase() !== "false" && !env.METRICS_TOKEN?.trim()) {
    problems.push("METRICS_TOKEN не задан: /metrics открыт без пароля. Задайте токен или выключите метрики (METRICS_ENABLED=false).");
  }
  return problems;
}

export class UnsafeCloudProfileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeCloudProfileError";
  }
}

export function assertDeploymentProfile(env: NodeJS.ProcessEnv = process.env): DeploymentMode {
  const mode = resolveDeploymentMode(env.DEPLOYMENT_MODE);
  if (mode === "cloud") {
    const problems = findCloudProfileProblems(env);
    if (problems.length > 0) {
      throw new UnsafeCloudProfileError(
        [
          "Уборщик не запущен: в режиме DEPLOYMENT_MODE=cloud такие настройки недопустимы.",
          ...problems.map((problem, index) => `  ${index + 1}. ${problem}`),
          "Исправьте переменные окружения уборщика. Установка в закрытом контуре задаёт DEPLOYMENT_MODE=onprem.",
        ].join("\n"),
      );
    }
  }
  logger.info({ event_name: "deployment.profile", deployment_mode: mode }, `Режим поставки: ${mode}`);
  return mode;
}

export type ModeStore = {
  get(key: string): Promise<string | null>;
  quit(): Promise<unknown>;
};

function openModeStore(env: NodeJS.ProcessEnv): ModeStore | null {
  const url = env.REDIS_URL?.trim();
  if (!url) return null;
  const client = new Redis(url, { lazyConnect: true, connectTimeout: 3000, maxRetriesPerRequest: 1 });
  client.on("error", () => undefined);
  return client;
}

/** API в облаке, а уборщик нет — отказ стартовать. Режим API неизвестен — старт как раньше. */
export async function assertDeploymentModeMatchesApi(
  env: NodeJS.ProcessEnv = process.env,
  open: (env: NodeJS.ProcessEnv) => ModeStore | null = openModeStore,
): Promise<void> {
  const ownMode = resolveDeploymentMode(env.DEPLOYMENT_MODE);
  if (ownMode === "cloud") return;
  const store = open(env);
  if (!store) return;
  let apiMode: string | null = null;
  try {
    apiMode = await store.get(DEPLOYMENT_MODE_REDIS_KEY);
  } catch (error) {
    logger.warn({ event_name: "deployment.mode_check", outcome: "failure", err: error }, "Не удалось сверить режим поставки с API");
  } finally {
    await store.quit().catch(() => undefined);
  }
  if (apiMode === "cloud") {
    throw new UnsafeCloudProfileError(
      `Уборщик не запущен: API работает в режиме DEPLOYMENT_MODE=cloud, а уборщику режим не передан (${ownMode}). ` +
        "Задайте уборщику DEPLOYMENT_MODE=cloud.",
    );
  }
}
