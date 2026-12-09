import { API_PREFIX, type HealthResponse, type ModuleDetail, type ModuleSummary } from "@sokra/shared";

export class ApiError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
  ) {
    super(`${path}: HTTP ${status}`);
  }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_PREFIX}${path}`);
  if (!res.ok) throw new ApiError(path, res.status);
  return (await res.json()) as T;
}

export const api = {
  health: () => getJson<HealthResponse>("/health"),
  modules: () => getJson<ModuleSummary[]>("/modules"),
  module: (id: string) => getJson<ModuleDetail>(`/modules/${encodeURIComponent(id)}`),
};
