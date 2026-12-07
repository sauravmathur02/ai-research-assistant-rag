const API_BASE = '/api';

async function parseResponse(res) {
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const msg =
      (typeof data === 'object' && data?.detail) ||
      (typeof data === 'string' && data) ||
      res.statusText ||
      'Request failed';
    throw new Error(msg);
  }
  return data;
}

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`);
  return parseResponse(res);
}

export async function fetchDocuments() {
  const res = await fetch(`${API_BASE}/documents`);
  return parseResponse(res);
}

export async function previewDocuments(files) {
  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));
  const res = await fetch(`${API_BASE}/documents/preview`, {
    method: 'POST',
    body: formData,
  });
  return parseResponse(res);
}

export async function uploadDocuments(files) {
  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));
  const res = await fetch(`${API_BASE}/documents/upload`, {
    method: 'POST',
    body: formData,
  });
  return parseResponse(res);
}

export async function deleteDocument(sourceName) {
  const res = await fetch(`${API_BASE}/documents/${encodeURIComponent(sourceName)}`, {
    method: 'DELETE',
  });
  return parseResponse(res);
}

export async function clearDocuments() {
  const res = await fetch(`${API_BASE}/documents`, {
    method: 'DELETE',
  });
  return parseResponse(res);
}

export async function fetchDatasets() {
  const res = await fetch(`${API_BASE}/datasets`);
  return parseResponse(res);
}

export async function deleteDataset(tableName) {
  const res = await fetch(`${API_BASE}/datasets/${encodeURIComponent(tableName)}`, {
    method: 'DELETE',
  });
  return parseResponse(res);
}

export async function fetchSessions() {
  const res = await fetch(`${API_BASE}/sessions`);
  return parseResponse(res);
}

export async function createSession(title = 'New Research Session') {
  const res = await fetch(`${API_BASE}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  return parseResponse(res);
}

export async function fetchSession(sessionId) {
  const res = await fetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}`);
  return parseResponse(res);
}

export async function deleteSession(sessionId) {
  const res = await fetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
  return parseResponse(res);
}

export async function searchDocuments({
  query,
  mode = 'hybrid',
  sourceFilter = [],
  topK = 10,
  minSimilarity = 0,
  includeWeb = false,
}) {
  const res = await fetch(`${API_BASE}/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      mode,
      source_filter: sourceFilter,
      top_k: topK,
      min_similarity: minSimilarity,
      include_web: includeWeb,
    }),
  });
  return parseResponse(res);
}

export async function fetchSqlSchema() {
  const res = await fetch(`${API_BASE}/sql/schema`);
  return parseResponse(res);
}

export async function runSql({ question = null, sql = null }) {
  const res = await fetch(`${API_BASE}/sql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, sql }),
  });
  return parseResponse(res);
}

export async function fetchAnalyticsHistory() {
  const res = await fetch(`${API_BASE}/analytics/history`);
  return parseResponse(res);
}

export async function queryAssistant({
  question,
  chatHistory = [],
  forceComparison = false,
  useMultiAgent = true,
  enableWebSearch = false,
  sessionId = null,
}) {
  const res = await fetch(`${API_BASE}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      chat_history: chatHistory.map((item) => ({
        question: item.question,
        answer: item.answer,
      })),
      force_comparison: forceComparison,
      use_multi_agent: useMultiAgent,
      enable_web_search: enableWebSearch,
      session_id: sessionId,
    }),
  });
  return parseResponse(res);
}
