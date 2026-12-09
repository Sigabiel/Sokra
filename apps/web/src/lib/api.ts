import {
  API_PREFIX,
  type Budget,
  type HealthResponse,
  type ModelChoices,
  type ModelOption,
  type ModelPurpose,
  type ModelTestResult,
  type ModuleDetail,
  type ModuleSummary,
  type ProviderId,
  type ProviderStatus,
  type ProviderUpdate,
  type UsageRange,
  type UsageSummary,
} from "@sokra/shared";

export class ApiError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
    readonly code?: string,
    readonly detail?: string,
  ) {
    super(detail ?? code ?? `${path}: HTTP ${status}`);
  }
}

async function request<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${API_PREFIX}${path}`, {
    method: init?.method ?? "GET",
    // The server only accepts JSON writes (see apps/server/src/security.ts).
    headers: init ? { "content-type": "application/json" } : undefined,
    body: init ? JSON.stringify(init.body ?? {}) : undefined,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new ApiError(path, res.status, body.error, body.message);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => request<HealthResponse>("/health"),
  modules: () => request<ModuleSummary[]>("/modules"),
  module: (id: string) => request<ModuleDetail>(`/modules/${encodeURIComponent(id)}`),
  providers: () => request<ProviderStatus[]>("/settings/providers"),
  updateProvider: (id: ProviderId, body: ProviderUpdate) =>
    request<ProviderStatus>(`/settings/providers/${id}`, { method: "PUT", body }),
  providerModels: (id: ProviderId, kind: "text" | "live") =>
    request<ModelOption[]>(`/settings/providers/${id}/models?kind=${kind}`),
  models: () => request<ModelChoices>("/settings/models"),
  setModel: (purpose: ModelPurpose, spec: string | null) =>
    request<ModelChoices>("/settings/models", { method: "PUT", body: { purpose, spec } }),
  testModel: (purpose: ModelPurpose) =>
    request<ModelTestResult>(`/settings/models/${purpose}/test`, { method: "POST" }),
  budget: () => request<Budget>("/settings/budget"),
  setBudget: (budget: Budget) => request<Budget>("/settings/budget", { method: "PUT", body: budget }),
  usage: (range: UsageRange) => request<UsageSummary>(`/usage?range=${range}`),
};
