import {
  type AccountDto,
  type AccountUpdate,
  type AddSourceRequest,
  type AdminUserDto,
  type AdminUserUpdate,
  API_PREFIX,
  type AsideInput,
  type AuthState,
  type Budget,
  type CardBulkInput,
  type CardDto,
  type CardInput,
  type CardOverview,
  type CardPage,
  type CardPageQuery,
  type CardProposalResult,
  type CardStatus,
  type CardUpdate,
  type ChatStreamEvent,
  type ConceptDetail,
  type ConceptGraph,
  type ConceptListItem,
  type ConceptMatchDecision,
  type ConceptMatchState,
  type ConceptMergeInput,
  type ConceptRelationInput,
  type ConceptUpdate,
  type DocumentBulkInput,
  type DocumentDetail,
  type DocumentSummary,
  type ExtractionStatus,
  type ForkInput,
  type HealthResponse,
  type InviteDto,
  type InviteInput,
  type LanguageSettings,
  type LecturePlan,
  type ModelChoices,
  type ModelOption,
  type ModelPurpose,
  type ModelTestResult,
  type ModuleDetail,
  type ModuleInput,
  type ModuleSummary,
  type ModuleUpdate,
  type OidcProviderInput,
  type OutlineNodeInput,
  type OutlineNodeUpdate,
  type PageHighlight,
  type ProgressDto,
  type ProviderId,
  type ProviderStatus,
  type ProviderUpdate,
  type PushConfig,
  type PushSubscribeInput,
  type RegisterInput,
  type ResearchBriefUpdate,
  type ResearchModuleInput,
  type ResearchModuleResult,
  type ResearchPlan,
  type ResearchRunDetail,
  type ResearchRunSummary,
  type ResetLink,
  type ReviewCard,
  type ReviewInput,
  type ReviewQueue,
  type RewindInput,
  type SearchHit,
  type SectionUpdate,
  type SemanticStatus,
  type SessionDetail,
  type SessionInput,
  type SessionSummary,
  type SetupInput,
  type SignInSettings,
  type StreakDto,
  type StreakSettings,
  type TermInput,
  type TermUpdate,
  type UnlockDecision,
  type UpdateStatus,
  type UsageRange,
  type UsageSummary,
  type VoiceSetup,
  type VoiceToolInput,
  type VoiceToolResult,
  type VoiceTurnsInput,
  type WebPageText,
  type WebSettings,
  type WebStatus,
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

/** Fired when the server says nobody is signed in (online mode); the auth gate then shows sign-in. */
export const SIGNED_OUT_EVENT = "sokra:signed-out";

async function request<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${API_PREFIX}${path}`, {
    method: init?.method ?? "GET",
    // The server only accepts JSON writes (see apps/server/src/security.ts).
    headers: init ? { "content-type": "application/json" } : undefined,
    body: init ? JSON.stringify(init.body ?? {}) : undefined,
  });
  if (!res.ok) {
    // Our routes answer { error }, Better Auth's (/auth/…) { code, message }.
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; message?: string };
    if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw new ApiError(path, res.status, body.error ?? body.code, body.message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Reads a streamed tutor answer (one JSON event per line) and hands each event to `onEvent`. */
async function streamEvents(
  path: string,
  body: unknown,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(`${API_PREFIX}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(path, res.status, body.error);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as ChatStreamEvent);
      newline = buffer.indexOf("\n");
    }
  }
}

export const api = {
  health: () => request<HealthResponse>("/health"),
  authState: () => request<AuthState>("/auth-state"),
  setup: (body: SetupInput) => request<unknown>("/account/setup", { method: "POST", body }),
  signIn: (email: string, password: string) =>
    request<unknown>("/auth/sign-in/email", { method: "POST", body: { email, password, rememberMe: true } }),
  signOut: () => request<unknown>("/auth/sign-out", { method: "POST" }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<unknown>("/auth/change-password", {
      method: "POST",
      body: { currentPassword, newPassword, revokeOtherSessions: true },
    }),
  updateAccount: (body: AccountUpdate) => request<AccountDto>("/account", { method: "PATCH", body }),
  register: (body: RegisterInput) => request<unknown>("/account/register", { method: "POST", body }),
  /** Before single sign-on creates an account: carries the invite code through the round trip. */
  holdInvite: (code: string) => request<void>("/account/invite", { method: "POST", body: { code } }),
  resetPassword: (token: string, newPassword: string) =>
    request<unknown>("/auth/reset-password", { method: "POST", body: { token, newPassword } }),
  admin: {
    users: () => request<AdminUserDto[]>("/admin/users"),
    updateUser: (id: string, body: AdminUserUpdate) =>
      request<void>(`/admin/users/${id}`, { method: "PATCH", body }),
    deleteUser: (id: string) => request<void>(`/admin/users/${id}`, { method: "DELETE" }),
    resetLink: (id: string) => request<ResetLink>(`/admin/users/${id}/reset-link`, { method: "POST" }),
    invites: () => request<InviteDto[]>("/admin/invites"),
    createInvite: (body: InviteInput) => request<InviteDto>("/admin/invites", { method: "POST", body }),
    revokeInvite: (code: string) => request<void>(`/admin/invites/${code}`, { method: "DELETE" }),
    signIn: () => request<SignInSettings>("/admin/sign-in"),
    updateSignIn: (body: Partial<Pick<SignInSettings, "registration" | "passwordEnabled">>) =>
      request<void>("/admin/sign-in", { method: "PUT", body }),
    saveProvider: ({ id, ...body }: OidcProviderInput) =>
      request<void>(`/admin/providers/${id}`, { method: "PUT", body }),
    deleteProvider: (id: string) => request<void>(`/admin/providers/${id}`, { method: "DELETE" }),
  },
  updates: () => request<UpdateStatus>("/updates"),
  push: () => request<PushConfig>("/push"),
  setReminderTime: (time: string) => request<PushConfig>("/push/time", { method: "PUT", body: { time } }),
  subscribePush: (input: PushSubscribeInput) =>
    request<PushConfig>("/push/subscriptions", { method: "POST", body: input }),
  unsubscribePush: (endpoint: string) =>
    request<PushConfig>("/push/subscriptions/remove", { method: "POST", body: { endpoint } }),
  testPush: (endpoint: string) => request<{ ok: true }>("/push/test", { method: "POST", body: { endpoint } }),
  modules: () => request<ModuleSummary[]>("/modules"),
  module: (id: string) => request<ModuleDetail>(`/modules/${encodeURIComponent(id)}`),
  createModule: (body: ModuleInput) => request<ModuleDetail>("/modules", { method: "POST", body }),
  updateModule: (id: string, body: ModuleUpdate) =>
    request<ModuleDetail>(`/modules/${id}`, { method: "PATCH", body }),
  deleteModule: (id: string) => request<void>(`/modules/${id}`, { method: "DELETE" }),
  addOutlineNode: (moduleId: string, body: OutlineNodeInput) =>
    request<ModuleDetail>(`/modules/${moduleId}/outline`, { method: "POST", body }),
  importOutline: (moduleId: string, text: string) =>
    request<ModuleDetail>(`/modules/${moduleId}/outline/import`, { method: "POST", body: { text } }),
  updateOutlineNode: (nodeId: string, body: OutlineNodeUpdate) =>
    request<ModuleDetail>(`/modules/outline/${nodeId}`, { method: "PATCH", body }),
  deleteOutlineNode: (nodeId: string) =>
    request<ModuleDetail>(`/modules/outline/${nodeId}`, { method: "DELETE" }),
  addTerm: (nodeId: string, body: TermInput) =>
    request<ModuleDetail>(`/modules/outline/${nodeId}/terms`, { method: "POST", body }),
  updateTerm: (termId: string, body: TermUpdate) =>
    request<ModuleDetail>(`/modules/terms/${termId}`, { method: "PATCH", body }),
  dismissTerm: (termId: string) =>
    request<ModuleDetail>(`/modules/terms/${termId}/dismiss`, { method: "POST" }),
  deleteTerm: (termId: string) => request<ModuleDetail>(`/modules/terms/${termId}`, { method: "DELETE" }),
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
  language: () => request<LanguageSettings>("/settings/language"),
  setLanguage: (change: Partial<LanguageSettings>) =>
    request<LanguageSettings>("/settings/language", { method: "PUT", body: change }),
  budget: () => request<Budget>("/settings/budget"),
  semantic: () => request<SemanticStatus>("/semantic"),
  enableSemantic: () => request<SemanticStatus>("/semantic/enable", { method: "POST" }),
  disableSemantic: () => request<SemanticStatus>("/semantic/disable", { method: "POST" }),
  setBudget: (budget: Budget) => request<Budget>("/settings/budget", { method: "PUT", body: budget }),
  documents: (moduleId?: string) =>
    request<DocumentSummary[]>(`/documents${moduleId ? `?moduleId=${encodeURIComponent(moduleId)}` : ""}`),
  document: (id: string) => request<DocumentDetail>(`/documents/${id}`),
  uploadDocument: async (file: File, moduleId: string | null) => {
    const query = new URLSearchParams({ name: file.name, ...(moduleId ? { moduleId } : {}) });
    const res = await fetch(`${API_PREFIX}/documents?${query}`, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: file,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError("/documents", res.status, body.error);
    }
    return (await res.json()) as DocumentSummary;
  },
  reindexDocument: (id: string) => request<DocumentDetail>(`/documents/${id}/reindex`, { method: "POST" }),
  refetchDocument: (id: string) => request<void>(`/documents/${id}/refetch`, { method: "POST" }),
  bulkDocuments: (body: DocumentBulkInput) => request<void>("/documents/bulk", { method: "POST", body }),
  deleteDocument: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),
  updateSection: (sectionId: string, body: SectionUpdate) =>
    request<{ ok: true }>(`/sections/${sectionId}`, { method: "PATCH", body }),
  search: (q: string, moduleId?: string) =>
    request<SearchHit[]>(`/search?${new URLSearchParams({ q, ...(moduleId ? { moduleId } : {}) })}`),
  addWebPage: (url: string, moduleId: string) =>
    request<DocumentSummary>("/documents/web", { method: "POST", body: { url, moduleId } }),
  webPageText: (documentId: string, page: number) =>
    request<WebPageText>(`/documents/${documentId}/text/${page}`),
  pageImageUrl: (documentId: string, page: number) => `${API_PREFIX}/documents/${documentId}/pages/${page}`,
  documentFileUrl: (documentId: string) => `${API_PREFIX}/documents/${documentId}/file`,
  restoreTerm: (termId: string) =>
    request<ModuleDetail>(`/modules/terms/${termId}/restore`, { method: "POST" }),
  restoreDismissed: (moduleId: string) =>
    request<ModuleDetail>(`/modules/${moduleId}/dismissed/restore`, { method: "POST" }),
  extraction: (moduleId: string) => request<ExtractionStatus>(`/modules/${moduleId}/extraction`),
  startExtraction: (moduleId: string, nodeId?: string) =>
    request<ExtractionStatus>(`/modules/${moduleId}/extraction`, { method: "POST", body: { nodeId } }),
  sessions: (moduleId?: string) =>
    request<SessionSummary[]>(`/sessions${moduleId ? `?moduleId=${moduleId}` : ""}`),
  session: (id: string) => request<SessionDetail>(`/sessions/${encodeURIComponent(id)}`),
  createSession: (input: SessionInput) =>
    request<SessionDetail>("/sessions", { method: "POST", body: input }),
  deleteSession: (id: string) => request<void>(`/sessions/${id}`, { method: "DELETE" }),
  sendMessage: (
    sessionId: string,
    text: string,
    onEvent: (event: ChatStreamEvent) => void,
    signal?: AbortSignal,
    dictated = false,
  ) =>
    streamEvents(
      `/sessions/${sessionId}/messages`,
      dictated ? { text, dictated } : { text },
      onEvent,
      signal,
    ),
  /** The lecture plan; `tz` is the browser's offset, so "today" is the learner's day. */
  lecture: (sessionId: string) =>
    request<LecturePlan>(`/sessions/${sessionId}/lecture?tz=${new Date().getTimezoneOffset()}`),
  decideProposal: (sessionId: string, decision: UnlockDecision) =>
    request<SessionDetail>(`/sessions/${sessionId}/proposals`, { method: "POST", body: decision }),
  askAside: (
    sessionId: string,
    input: AsideInput,
    onEvent: (event: ChatStreamEvent) => void,
    signal?: AbortSignal,
  ) => streamEvents(`/sessions/${sessionId}/aside`, input, onEvent, signal),
  startVoice: (id: string) => request<VoiceSetup>(`/sessions/${id}/voice`, { method: "POST", body: {} }),
  voiceTool: (id: string, input: VoiceToolInput) =>
    request<VoiceToolResult>(`/sessions/${id}/voice/tool`, { method: "POST", body: input }),
  saveVoiceTurns: (id: string, input: VoiceTurnsInput) =>
    request<SessionDetail>(`/sessions/${id}/voice/turns`, { method: "POST", body: input }),
  forkSession: (id: string, input: ForkInput) =>
    request<SessionDetail>(`/sessions/${id}/fork`, { method: "POST", body: input }),
  /** Replaces what the tutor carries of the earlier part with a summary; the chat keeps every message. */
  compactSession: (id: string) =>
    request<SessionDetail>(`/sessions/${id}/compact`, { method: "POST", body: {} }),
  rewindSession: (id: string, input: RewindInput) =>
    request<SessionDetail>(`/sessions/${id}/rewind`, { method: "POST", body: input }),
  pageHighlight: (documentId: string, page: number, quote: string) =>
    request<PageHighlight>(`/documents/${documentId}/pages/${page}/highlight?q=${encodeURIComponent(quote)}`),
  cards: (filter: { moduleId?: string; sessionId?: string; status?: CardStatus[] } = {}) => {
    const query = new URLSearchParams();
    if (filter.moduleId) query.set("moduleId", filter.moduleId);
    if (filter.sessionId) query.set("sessionId", filter.sessionId);
    if (filter.status) query.set("status", filter.status.join(","));
    return request<CardDto[]>(`/cards?${query}`);
  },
  cardPage: (query: CardPageQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined && value !== "") params.set(key, String(value));
    return request<CardPage>(`/cards/page?${params}`);
  },
  bulkCards: (body: CardBulkInput) => request<void>("/cards/bulk", { method: "POST", body }),
  concepts: (filter: { q?: string; moduleId?: string } = {}) => {
    const query = new URLSearchParams();
    if (filter.q) query.set("q", filter.q);
    if (filter.moduleId) query.set("moduleId", filter.moduleId);
    return request<ConceptListItem[]>(`/concepts?${query}`);
  },
  concept: (id: string) => request<ConceptDetail>(`/concepts/${encodeURIComponent(id)}`),
  conceptGraph: () => request<ConceptGraph>("/concepts/graph"),
  updateConcept: (id: string, body: ConceptUpdate) =>
    request<ConceptDetail>(`/concepts/${id}`, { method: "PATCH", body }),
  addRelation: (id: string, body: ConceptRelationInput) =>
    request<ConceptDetail>(`/concepts/${id}/relations`, { method: "POST", body }),
  removeRelation: (id: string, relationId: string) =>
    request<ConceptDetail>(`/concepts/${id}/relations/${relationId}`, { method: "DELETE" }),
  mergeConcept: (id: string, body: ConceptMergeInput) =>
    request<ConceptDetail>(`/concepts/${id}/merge`, { method: "POST", body }),
  addConceptSource: (id: string, body: AddSourceRequest) =>
    request<ConceptDetail>(`/concepts/${id}/sources`, { method: "POST", body }),
  removeConceptSource: (id: string, sectionId: string, moduleId: string) =>
    request<ConceptDetail>(`/concepts/${id}/sources/${sectionId}?moduleId=${encodeURIComponent(moduleId)}`, {
      method: "DELETE",
    }),
  splitConcept: (id: string, moduleId: string) =>
    request<ConceptDetail>(`/concepts/${id}/split`, { method: "POST", body: { moduleId } }),
  conceptMatches: () => request<ConceptMatchState>("/concepts/matches"),
  checkConceptMatches: () => request<ConceptMatchState>("/concepts/matches/check", { method: "POST" }),
  decideConceptMatch: (id: string, body: ConceptMatchDecision) =>
    request<ConceptMatchState>(`/concepts/matches/${id}/decide`, { method: "POST", body }),
  cardOverview: () => request<CardOverview>("/cards/overview"),
  reviewQueue: (moduleId?: string) =>
    request<ReviewQueue>(`/cards/queue${moduleId ? `?moduleId=${encodeURIComponent(moduleId)}` : ""}`),
  proposeCards: (sessionId: string) =>
    request<CardProposalResult>("/cards/propose", { method: "POST", body: { sessionId } }),
  createCard: (body: CardInput) => request<CardDto>("/cards", { method: "POST", body }),
  updateCard: (id: string, body: CardUpdate) => request<CardDto>(`/cards/${id}`, { method: "PATCH", body }),
  acceptCard: (id: string) => request<CardDto>(`/cards/${id}/accept`, { method: "POST" }),
  acceptCards: (ids: string[]) => request<void>("/cards/accept", { method: "POST", body: { ids } }),
  dismissCard: (id: string) => request<void>(`/cards/${id}/dismiss`, { method: "POST" }),
  deleteCard: (id: string) => request<void>(`/cards/${id}`, { method: "DELETE" }),
  reviewCard: (id: string, body: ReviewInput) =>
    request<ReviewCard>(`/cards/${id}/review`, { method: "POST", body }),
  usage: (range: UsageRange) => request<UsageSummary>(`/usage?range=${range}`),
  streak: () => request<StreakDto>("/streak"),
  progress: () => request<ProgressDto>("/progress"),
  researchRuns: () => request<ResearchRunSummary[]>("/research"),
  researchRun: (id: string) => request<ResearchRunDetail>(`/research/${encodeURIComponent(id)}`),
  createResearch: (topic: string) =>
    request<ResearchRunDetail>("/research", { method: "POST", body: { topic } }),
  deleteResearch: (id: string) => request<void>(`/research/${id}`, { method: "DELETE" }),
  sendInterview: (id: string, text: string) =>
    request<ResearchRunDetail>(`/research/${id}/messages`, { method: "POST", body: { text } }),
  updateBrief: (id: string, body: ResearchBriefUpdate) =>
    request<ResearchRunDetail>(`/research/${id}/brief`, { method: "PATCH", body }),
  startResearch: (id: string) => request<ResearchRunDetail>(`/research/${id}/start`, { method: "POST" }),
  stopResearch: (id: string) => request<ResearchRunDetail>(`/research/${id}/stop`, { method: "POST" }),
  resumeResearch: (id: string, budgetUsd?: number) =>
    request<ResearchRunDetail>(`/research/${id}/resume`, { method: "POST", body: { budgetUsd } }),
  researchSeen: (id: string) => request<void>(`/research/${id}/seen`, { method: "POST" }),
  researchPlan: (id: string) => request<ResearchPlan>(`/research/${id}/plan`),
  createResearchModule: (id: string, body: ResearchModuleInput) =>
    request<ResearchModuleResult>(`/research/${id}/module`, { method: "POST", body }),
  webSettings: () => request<WebStatus>("/settings/web"),
  setWebSettings: (change: Partial<WebSettings>) =>
    request<WebStatus>("/settings/web", { method: "PUT", body: change }),
  streakSettings: () => request<StreakSettings>("/settings/streak"),
  setStreakSettings: (change: Partial<StreakSettings>) =>
    request<StreakSettings>("/settings/streak", { method: "PUT", body: change }),
};
