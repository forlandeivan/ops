/**
 * Облачный профиль уборщика: в облаке не стартует без Redis и с открытыми метриками; в коробке
 * проверок нет; при API в облаке уборщик без режима не стартует.
 */
import { describe, expect, it } from "vitest";

import {
  DEPLOYMENT_MODE_REDIS_KEY,
  UnsafeCloudProfileError,
  assertDeploymentModeMatchesApi,
  assertDeploymentProfile,
  type ModeStore,
} from "../../server/deployment-profile";

const store = (value: string | null): (() => ModeStore) => () => ({
  get: async (key) => (key === DEPLOYMENT_MODE_REDIS_KEY ? value : null),
  quit: async () => undefined,
});

describe("облачный профиль уборщика", () => {
  it("коробка стартует без Redis и токена метрик, как раньше", () => {
    expect(assertDeploymentProfile({})).toBe("onprem");
  });

  it("облако с Redis и токеном метрик стартует", () => {
    expect(assertDeploymentProfile({ DEPLOYMENT_MODE: "cloud", REDIS_URL: "redis://r", METRICS_TOKEN: "t" })).toBe("cloud");
  });

  it("облако без Redis и токена — одна ошибка с обеими причинами", () => {
    const run = () => assertDeploymentProfile({ DEPLOYMENT_MODE: "cloud" });
    expect(run).toThrow(UnsafeCloudProfileError);
    expect(run).toThrow(/REDIS_URL[\s\S]*METRICS_TOKEN/);
  });

  it("API в облаке, уборщик без режима — отказ; иначе старт как раньше", async () => {
    await expect(assertDeploymentModeMatchesApi({ REDIS_URL: "redis://x" }, store("cloud"))).rejects.toThrow(/DEPLOYMENT_MODE=cloud/);
    await expect(assertDeploymentModeMatchesApi({ REDIS_URL: "redis://x" }, store("onprem"))).resolves.toBeUndefined();
    await expect(assertDeploymentModeMatchesApi({}, () => null)).resolves.toBeUndefined();
  });
});
