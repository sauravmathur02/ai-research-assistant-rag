// API client: bearer auth with silent refresh, Server-Sent Events streaming, optional BYO Gemini key.
// VITE_API_BASE_URL points the static frontend (Cloudflare Pages) at the API (Hugging Face Space).
import type {
  AgentStep,
  AnalyticsSummary,
  ChatMessage,
  Dataset,
  DocumentChunk,
  DocumentsPayload,
  QueryResponse,
  Quota,
  Session,
  SqlResult,
  Tokens,
  UploadJob,
  User,
} from '../types';
import type {
  FeedbackRequest,
  GuestRequest,
  LoginRequest,
  QueryRequest,
  RefreshRequest,
  RegisterRequest,
  SearchRequest,
  SqlRequest,
} from './schema';

export const API_ROOT: string = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const API_BASE = `${API_ROOT}/api`;

const TOKEN_KEY = 'ara_tokens';
const API_KEY_KEY = 'ara_gemini_key';

type AuthListener = (tokens: Tokens | null, reason: string | null) => void;

let tokens: Tokens | null = loadTokens();
let refreshPromise: Promise<void> | null = null;
const authListeners = new Set<AuthListener>();

function loadTokens(): Tokens | null {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
  } catch {
    return null;
  }
}

function saveTokens(next: Tokens | null, reason: string | null = null): void {
  tokens = next;
  if (next) localStorage.setItem(TOKEN_KEY, JSON.stringify(next));
  else localStorage.removeItem(TOKEN_KEY);
  authListeners.forEach((fn) => fn(next, reason));
}

export function onAuthChange(fn: AuthListener): () => void {
  authListeners.add(fn);
  return () => {
    authListeners.delete(fn);
  };
}

export const isAuthenticated = (): boolean => Boolean(tokens?.access_token);
export const getStoredUser = (): User | null => tokens?.user || null;
export const getUserApiKey = (): string => sessionStorage.getItem(API_KEY_KEY) || '';

export function setUserApiKey(key: string): void {
  if (key) sessionStorage.setItem(API_KEY_KEY, key.trim());
  else sessionStorage.removeItem(API_KEY_KEY);
}

export class ApiError extends Error {
  status: number;
  body: unknown;
  requestId: string | null;

  constructor(message: string, status: number, body?: unknown, requestId: string | null = null) {
    super(message);
    this.status = status;
    this.body = body;
    const bodyId = body && typeof body === 'object' ? (body as { request_id?: string }).request_id : undefined;
    this.requestId = requestId || bodyId || null;
  }

  get kind(): string | undefined {
    return this.body && typeof this.body === 'object' ? (this.body as { kind?: string }).kind : undefined;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data: unknown = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const detail = typeof data === 'object' && data !== null ? (data as { detail?: unknown }).detail : undefined;
    const msg =
      (typeof detail === 'string' && detail) || (typeof data === 'string' && data) || res.statusText || 'Request failed';
    throw new ApiError(msg, res.status, data, res.headers.get('x-request-id'));
  }
  return data as T;
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers = { ...extra };
  if (tokens?.access_token) headers.Authorization = `Bearer ${tokens.access_token}`;
  const key = getUserApiKey();
  if (key) headers['X-Gemini-Api-Key'] = key;
  return headers;
}

async function refreshTokens(): Promise<void> {
  if (!tokens?.refresh_token) throw new ApiError('Session expired.', 401);
  if (!refreshPromise) {
    const current = tokens;
    refreshPromise = (async () => {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });
      if (!res.ok) {
        saveTokens(null, 'expired');
        throw new ApiError('Your session has expired. Please sign in again.', 401);
      }
      const data = (await res.json()) as Tokens;
      saveTokens({ ...current, access_token: data.access_token, refresh_token: data.refresh_token });
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** Fetch with auth; on 401 refresh once and retry. */
async function authFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const doFetch = () =>
    fetch(`${API_BASE}${path}`, { ...options, headers: authHeaders(options.headers as Record<string, string>) });
  let res = await doFetch();
  if (res.status === 401 && tokens?.refresh_token) {
    await refreshTokens();
    res = await doFetch();
  }
  return res;
}

const request = async <T>(path: string, options?: RequestInit): Promise<T> => parseResponse<T>(await authFetch(path, options));
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// --- Auth ---------------------------------------------------------------------------------
interface AuthResponse extends Tokens {
  user: User;
}

async function storeAuth(res: Response): Promise<User> {
  const data = await parseResponse<AuthResponse>(res);
  saveTokens({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user });
  return data.user;
}

export async function startGuest(turnstileToken: string | null = null): Promise<User> {
  const body: GuestRequest = { turnstile_token: turnstileToken };
  return storeAuth(await fetch(`${API_BASE}/auth/guest`, json('POST', body)));
}

export async function login(email: string, password: string): Promise<User> {
  const body: LoginRequest = { email, password };
  return storeAuth(await fetch(`${API_BASE}/auth/login`, json('POST', body)));
}

export async function register(params: {
  email: string;
  password: string;
  displayName?: string;
  turnstileToken?: string | null;
}): Promise<User> {
  const body: RegisterRequest = {
    email: params.email,
    password: params.password,
    display_name: params.displayName || '',
    turnstile_token: params.turnstileToken ?? null,
  };
  // Sent with the guest token (if any) so the guest workspace is upgraded in place.
  const res = await fetch(`${API_BASE}/auth/register`, {
    ...json('POST', body),
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  });
  return storeAuth(res);
}

export async function logout(): Promise<void> {
  const refresh = tokens?.refresh_token;
  saveTokens(null);
  if (refresh) {
    try {
      const body: RefreshRequest = { refresh_token: refresh };
      await fetch(`${API_BASE}/auth/logout`, json('POST', body));
    } catch {
      // best effort
    }
  }
}

export const fetchMe = () => request<{ user: User | null; quota: Quota }>('/auth/me');

export async function deleteAccount(): Promise<void> {
  await request('/auth/me', { method: 'DELETE' });
  saveTokens(null);
}

// --- System -------------------------------------------------------------------------------
export async function fetchHealth(): Promise<Record<string, unknown>> {
  return parseResponse(await fetch(`${API_BASE}/health`));
}

/** True when the API is up and its models are loaded. Never throws (a sleeping Space fails CORS). */
export async function checkReady(timeoutMs = 6000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/ready`, { signal: ctrl.signal, cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// --- Documents & datasets ---------------------------------------------------------------------
function filesForm(files: File[]): RequestInit {
  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));
  return { method: 'POST', body: formData };
}

export interface PreviewItem {
  name: string;
  size: number;
  kind: 'document' | 'dataset' | 'unknown';
  preview: string;
  char_count: number;
  error: string | null;
}

export interface UploadResult {
  name: string;
  kind: string;
  status: 'indexed' | 'replaced' | 'duplicate' | 'error';
  chunks: number;
  rows: number;
  tables: string[];
  duplicate_of: string | null;
  error: string | null;
}

export const fetchDocuments = () => request<DocumentsPayload>('/documents');
export const previewDocuments = (files: File[]) => request<{ previews: PreviewItem[] }>('/documents/preview', filesForm(files));
export const uploadDocuments = (files: File[]) =>
  request<DocumentsPayload & { results: UploadResult[]; total_indexed: number; total_rows: number }>(
    '/documents/upload',
    filesForm(files),
  );
export const uploadDocumentsAsync = (files: File[]) =>
  request<{ jobs: UploadJob[] }>('/documents/upload/async', filesForm(files));
export const fetchUploadJobs = () => request<{ jobs: UploadJob[] }>('/documents/jobs');
export const fetchDocumentChunks = (name: string) =>
  request<{ source: string; chunks: DocumentChunk[] }>(`/documents/${encodeURIComponent(name)}/chunks`);
export const deleteDocument = (name: string) =>
  request<DocumentsPayload>(`/documents/${encodeURIComponent(name)}`, { method: 'DELETE' });
export const clearDocuments = () => request<DocumentsPayload>('/documents', { method: 'DELETE' });
export const fetchDatasets = () => request<{ datasets: Dataset[] }>('/datasets');
export const deleteDataset = (table: string) => request(`/datasets/${encodeURIComponent(table)}`, { method: 'DELETE' });

// --- Sessions -----------------------------------------------------------------------------
export const fetchSessions = () => request<{ sessions: Session[] }>('/sessions');
export const createSession = (title = 'New Research Session') => request<{ session: Session }>('/sessions', json('POST', { title }));
export const fetchSession = (id: string) =>
  request<{ session: Session; messages: ChatMessage[] }>(`/sessions/${encodeURIComponent(id)}`);
export const renameSession = (id: string, title: string) =>
  request<{ session: Session }>(`/sessions/${encodeURIComponent(id)}`, json('PATCH', { title }));
export const deleteSession = (id: string) =>
  request<{ sessions: Session[] }>(`/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const sendFeedback = (messageId: number, value: 1 | -1 | 0, reason?: string | null) => {
  const body: FeedbackRequest = { value, reason: reason ?? null };
  return request<{ ok: boolean }>(`/messages/${messageId}/feedback`, json('POST', body));
};

// --- Search, SQL, analytics -----------------------------------------------------------------
export interface SearchHit extends Pick<SourceLike, 'source' | 'chunk_index' | 'content' | 'similarity'> {
  keyword_score: number;
  combined_score: number;
  matched_terms: string[];
}
type SourceLike = { source: string; chunk_index: number; content: string; similarity: number };

export interface SearchResponse {
  results: SearchHit[];
  total: number;
  retrieval_time: number;
  mode: string;
  query_terms: string[];
  web_results: { title: string; url: string; snippet: string }[];
  web_error: string | null;
}

export function searchDocuments(params: {
  query: string;
  mode?: 'hybrid' | 'semantic' | 'keyword';
  sourceFilter?: string[];
  topK?: number;
  minSimilarity?: number;
  includeWeb?: boolean;
}) {
  const body: SearchRequest = {
    query: params.query,
    mode: params.mode || 'hybrid',
    source_filter: params.sourceFilter || [],
    top_k: params.topK ?? 10,
    min_similarity: params.minSimilarity ?? 0,
    include_web: params.includeWeb ?? false,
  };
  return request<SearchResponse>('/search', json('POST', body));
}

export interface SchemaTable {
  table_name: string;
  kind: 'dataset' | 'system';
  row_count: number;
  columns: { name: string; type: string }[];
}

export const fetchSqlSchema = () => request<{ schema: SchemaTable[]; datasets: Dataset[] }>('/sql/schema');
export const runSql = (params: { question?: string | null; sql?: string | null }) => {
  const body: SqlRequest = { question: params.question ?? null, sql: params.sql ?? null };
  return request<SqlResult>('/sql', json('POST', body));
};
export const fetchAnalyticsHistory = () => request<AnalyticsSummary>('/analytics/history');

// --- Questions ----------------------------------------------------------------------------
export interface QueryParams {
  question: string;
  chatHistory?: { question: string; answer: string }[];
  forceComparison?: boolean;
  useMultiAgent?: boolean;
  enableWebSearch?: boolean;
  sessionId?: string | null;
}

function queryBody(p: QueryParams): QueryRequest {
  return {
    question: p.question,
    chat_history: (p.chatHistory || []).slice(-6).map((item) => ({
      question: item.question,
      answer: (item.answer || '').slice(0, 4000),
    })),
    force_comparison: p.forceComparison ?? false,
    use_multi_agent: p.useMultiAgent ?? true,
    enable_web_search: p.enableWebSearch ?? false,
    session_id: p.sessionId ?? null,
  };
}

export const queryAssistant = (params: QueryParams) => request<QueryResponse>('/query', json('POST', queryBody(params)));

export interface StreamHandlers {
  onStep?: (step: AgentStep) => void;
  onToken?: (text: string) => void;
  onReset?: () => void;
  onReplace?: (text: string) => void;
  signal?: AbortSignal;
}

/** Parse one SSE block ("event: x\ndata: {...}") into its event name and JSON payload. */
export function parseSseBlock(block: string): { event: string; data: any } | null {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event: ')) event = line.slice(7).trim();
    else if (line.startsWith('data: ')) dataLines.push(line.slice(6));
  }
  return dataLines.length ? { event, data: JSON.parse(dataLines.join('\n')) } : null;
}

/** Stream an answer over SSE. Resolves with the final response payload; rejects with ApiError. */
export async function streamQuery(params: QueryParams, handlers: StreamHandlers = {}): Promise<QueryResponse> {
  const res = await authFetch('/query/stream', { ...json('POST', queryBody(params)), signal: handlers.signal });
  if (!res.ok || !res.body) await parseResponse(res);

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalData: QueryResponse | null = null;

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const parsed = parseSseBlock(buffer.slice(0, sep));
      buffer = buffer.slice(sep + 2);
      if (!parsed) continue;
      const { event, data } = parsed;
      if (event === 'step') handlers.onStep?.(data);
      else if (event === 'token') handlers.onToken?.(data.text);
      else if (event === 'reset') handlers.onReset?.();
      else if (event === 'replace') handlers.onReplace?.(data.text);
      else if (event === 'final') finalData = data.data;
      else if (event === 'error') throw new ApiError(data.detail || 'Query failed.', data.status || 500, data);
    }
  }
  if (!finalData) throw new ApiError('The response stream ended unexpectedly.', 502);
  return finalData;
}
