// API client: bearer auth with silent refresh, Server-Sent Events streaming, optional BYO Gemini key.
// VITE_API_BASE_URL points the static frontend (Cloudflare Pages) at the API (Hugging Face Space).
export const API_ROOT = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const API_BASE = `${API_ROOT}/api`;

const TOKEN_KEY = 'ara_tokens';
const API_KEY_KEY = 'ara_gemini_key';

let tokens = loadTokens();
let refreshPromise = null;
const authListeners = new Set();

function loadTokens() {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY)) || null;
  } catch {
    return null;
  }
}

function saveTokens(next, reason = null) {
  tokens = next;
  if (next) localStorage.setItem(TOKEN_KEY, JSON.stringify(next));
  else localStorage.removeItem(TOKEN_KEY);
  authListeners.forEach((fn) => fn(next, reason));
}

export function onAuthChange(fn) {
  authListeners.add(fn);
  return () => authListeners.delete(fn);
}

export function isAuthenticated() {
  return Boolean(tokens?.access_token);
}

export function getStoredUser() {
  return tokens?.user || null;
}

export function getUserApiKey() {
  return sessionStorage.getItem(API_KEY_KEY) || '';
}

export function setUserApiKey(key) {
  if (key) sessionStorage.setItem(API_KEY_KEY, key.trim());
  else sessionStorage.removeItem(API_KEY_KEY);
}

export class ApiError extends Error {
  constructor(message, status, body, requestId = null) {
    super(message);
    this.status = status;
    this.body = body;
    this.requestId = requestId || (body && typeof body === 'object' ? body.request_id : null) || null;
  }
}

async function parseResponse(res) {
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const msg =
      (typeof data === 'object' && typeof data?.detail === 'string' && data.detail) ||
      (typeof data === 'string' && data) ||
      res.statusText ||
      'Request failed';
    throw new ApiError(msg, res.status, data, res.headers.get('x-request-id'));
  }
  return data;
}

function authHeaders(extra = {}) {
  const headers = { ...extra };
  if (tokens?.access_token) headers.Authorization = `Bearer ${tokens.access_token}`;
  const key = getUserApiKey();
  if (key) headers['X-Gemini-Api-Key'] = key;
  return headers;
}

async function refreshTokens() {
  if (!tokens?.refresh_token) throw new ApiError('Session expired.', 401);
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: tokens.refresh_token }),
      });
      if (!res.ok) {
        saveTokens(null, 'expired');
        throw new ApiError('Your session has expired. Please sign in again.', 401);
      }
      const data = await res.json();
      saveTokens({ ...tokens, access_token: data.access_token, refresh_token: data.refresh_token });
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

// Fetch with auth; on 401 refresh once and retry.
async function authFetch(path, options = {}) {
  const doFetch = () => fetch(`${API_BASE}${path}`, { ...options, headers: authHeaders(options.headers) });
  let res = await doFetch();
  if (res.status === 401 && tokens?.refresh_token) {
    await refreshTokens();
    res = await doFetch();
  }
  return res;
}

const request = async (path, options) => parseResponse(await authFetch(path, options));
const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// --- Auth ---------------------------------------------------------------------------------
async function storeAuth(res) {
  const data = await parseResponse(res);
  saveTokens({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user });
  return data.user;
}

export async function startGuest(turnstileToken = null) {
  return storeAuth(await fetch(`${API_BASE}/auth/guest`, json('POST', { turnstile_token: turnstileToken })));
}

export async function login(email, password) {
  return storeAuth(await fetch(`${API_BASE}/auth/login`, json('POST', { email, password })));
}

export async function register({ email, password, displayName, turnstileToken = null }) {
  // Sent with the guest token (if any) so the guest workspace is upgraded in place.
  const res = await fetch(`${API_BASE}/auth/register`, {
    ...json('POST', { email, password, display_name: displayName, turnstile_token: turnstileToken }),
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  });
  return storeAuth(res);
}

export async function logout() {
  const refresh = tokens?.refresh_token;
  saveTokens(null);
  if (refresh) {
    try {
      await fetch(`${API_BASE}/auth/logout`, json('POST', { refresh_token: refresh }));
    } catch {
      // best effort
    }
  }
}

export const fetchMe = () => request('/auth/me');
export async function deleteAccount() {
  await request('/auth/me', { method: 'DELETE' });
  saveTokens(null);
}

// --- System -------------------------------------------------------------------------------
export async function fetchHealth() {
  return parseResponse(await fetch(`${API_BASE}/health`));
}

/** True when the API is up and its models are loaded. Never throws (a sleeping Space fails CORS). */
export async function checkReady(timeoutMs = 6000) {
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
function filesForm(files) {
  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));
  return { method: 'POST', body: formData };
}

export const fetchDocuments = () => request('/documents');
export const previewDocuments = (files) => request('/documents/preview', filesForm(files));
export const uploadDocuments = (files) => request('/documents/upload', filesForm(files));
export const deleteDocument = (name) => request(`/documents/${encodeURIComponent(name)}`, { method: 'DELETE' });
export const clearDocuments = () => request('/documents', { method: 'DELETE' });
export const fetchDatasets = () => request('/datasets');
export const deleteDataset = (table) => request(`/datasets/${encodeURIComponent(table)}`, { method: 'DELETE' });

// --- Sessions -----------------------------------------------------------------------------
export const fetchSessions = () => request('/sessions');
export const createSession = (title = 'New Research Session') => request('/sessions', json('POST', { title }));
export const fetchSession = (id) => request(`/sessions/${encodeURIComponent(id)}`);
export const deleteSession = (id) => request(`/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });

// --- Search, SQL, analytics -----------------------------------------------------------------
export function searchDocuments({ query, mode = 'hybrid', sourceFilter = [], topK = 10, minSimilarity = 0, includeWeb = false }) {
  return request(
    '/search',
    json('POST', {
      query,
      mode,
      source_filter: sourceFilter,
      top_k: topK,
      min_similarity: minSimilarity,
      include_web: includeWeb,
    }),
  );
}

export const fetchSqlSchema = () => request('/sql/schema');
export const runSql = ({ question = null, sql = null }) => request('/sql', json('POST', { question, sql }));
export const fetchAnalyticsHistory = () => request('/analytics/history');

// --- Questions ----------------------------------------------------------------------------
function queryBody({ question, chatHistory = [], forceComparison = false, useMultiAgent = true, enableWebSearch = false, sessionId = null }) {
  return {
    question,
    chat_history: chatHistory.slice(-6).map((item) => ({
      question: item.question,
      answer: (item.answer || '').slice(0, 4000),
    })),
    force_comparison: forceComparison,
    use_multi_agent: useMultiAgent,
    enable_web_search: enableWebSearch,
    session_id: sessionId,
  };
}

export const queryAssistant = (params) => request('/query', json('POST', queryBody(params)));

/**
 * Stream an answer over SSE. Handlers: onStep(step), onToken(text), onReset(), onReplace(text).
 * Resolves with the final response payload; rejects with ApiError on failure.
 */
export async function streamQuery(params, { onStep, onToken, onReset, onReplace, signal } = {}) {
  const res = await authFetch('/query/stream', { ...json('POST', queryBody(params)), signal });
  if (!res.ok) await parseResponse(res);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalData = null;

  const handle = (eventName, data) => {
    if (eventName === 'step') onStep?.(data);
    else if (eventName === 'token') onToken?.(data.text);
    else if (eventName === 'reset') onReset?.();
    else if (eventName === 'replace') onReplace?.(data.text);
    else if (eventName === 'final') finalData = data.data;
    else if (eventName === 'error') throw new ApiError(data.detail || 'Query failed.', data.status || 500, data);
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let eventName = 'message';
      const dataLines = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) eventName = line.slice(7).trim();
        else if (line.startsWith('data: ')) dataLines.push(line.slice(6));
      }
      if (dataLines.length) handle(eventName, JSON.parse(dataLines.join('\n')));
    }
  }
  if (!finalData) throw new ApiError('The response stream ended unexpectedly.', 502);
  return finalData;
}
