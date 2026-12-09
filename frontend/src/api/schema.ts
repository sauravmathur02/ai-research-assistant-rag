// Auto-generated from FastAPI OpenAPI schema via `python -m scripts.gen_api_types`.
// Do not edit manually.

export interface Body_preview_documents_api_documents_preview_post {
  files: Array<string>;
}

export interface Body_upload_documents_api_documents_upload_post {
  files: Array<string>;
}

export interface Body_upload_documents_async_api_documents_upload_async_post {
  files: Array<string>;
}

export interface ChatTurn {
  question: string;
  answer: string;
}

export interface FeedbackRequest {
  value: -1 | 0 | 1;
  reason?: string | null;
}

export interface GuestRequest {
  turnstile_token?: string | null;
}

export interface HTTPValidationError {
  detail?: Array<ValidationError>;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface QueryRequest {
  question: string;
  chat_history?: Array<ChatTurn>;
  force_comparison?: boolean;
  use_multi_agent?: boolean;
  enable_web_search?: boolean;
  session_id?: string | null;
}

export interface RefreshRequest {
  refresh_token: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  display_name?: string;
  turnstile_token?: string | null;
}

export interface SearchRequest {
  query: string;
  mode?: "hybrid" | "semantic" | "keyword";
  source_filter?: Array<string>;
  top_k?: number;
  min_similarity?: number;
  include_web?: boolean;
}

export interface SessionCreateRequest {
  title?: string;
}

export interface SessionRenameRequest {
  title: string;
}

export interface SqlRequest {
  question?: string | null;
  sql?: string | null;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type?: string;
  expires_in: number;
  user: Record<string, unknown>;
}

export interface ValidationError {
  loc: Array<string | number>;
  msg: string;
  type: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
}
