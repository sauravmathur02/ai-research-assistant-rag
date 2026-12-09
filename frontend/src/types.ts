// Shapes returned by the FastAPI backend (see src/api/routes in the Python project).

export interface User {
  id: string;
  email: string | null;
  display_name: string;
  is_guest: boolean;
  expires_at: string | null;
}

export interface Tokens {
  access_token: string;
  refresh_token: string;
  user?: User;
}

export interface Quota {
  daily_queries_limit: number;
  daily_queries_used: number;
}

export interface DocumentItem {
  name: string;
  chunks: number;
  size_bytes: number;
}

export interface Column {
  name: string;
  type: string;
}

export interface Dataset {
  source_name: string;
  table_name: string;
  row_count: number;
  columns: Column[];
  uploaded_at: string;
}

export interface DocumentsPayload {
  documents: DocumentItem[];
  datasets: Dataset[];
  chunks_count: number;
  documents_count: number;
  datasets_count: number;
}

export interface Session {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

export interface Source {
  source: string;
  chunk_index: number;
  content: string;
  similarity: number;
  keyword_score?: number;
  rerank_score?: number;
}

export interface AgentStep {
  agent: string;
  status: 'completed' | 'retry' | 'error' | string;
  latency_ms: number;
  summary?: string;
  node?: string;
}

export interface SqlResult {
  sql: string;
  columns: string[];
  rows: unknown[][];
  row_count: number;
  error: string | null;
  mode?: string;
}

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}

export interface AnswerStats {
  comparison_mode?: boolean;
  fallback_used?: boolean;
  intent?: string;
  verification_notes?: string;
  docs_involved_count?: number;
}

export interface QueryResponse {
  answer: string;
  sources: Source[];
  retrieval_time: number;
  generation_time: number;
  total_response_time: number;
  standalone_query: string;
  plan_steps: string[];
  agent_trace: AgentStep[];
  sql_result: SqlResult | null;
  web_results: WebResult[];
  stats: AnswerStats;
  session_id: string | null;
  message_id: number | null;
}

/** A finished question/answer turn as the chat UI stores it. */
export interface ChatMessage {
  id: number | string;
  question: string;
  answer: string;
  sources: Source[];
  stats: AnswerStats;
  agent_trace: AgentStep[];
  plan_steps: string[];
  sql_result: SqlResult | null;
  web_results: WebResult[];
  standalone_query: string;
  retrieval_time: number;
  generation_time: number;
  created_at: string;
  feedback: 1 | -1 | null;
}

export interface SendOptions {
  compare?: boolean;
  web?: boolean;
  singlePass?: boolean;
}
