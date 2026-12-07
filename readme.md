# AI Research Assistant

A Multi-Agent, Multi-Document Retrieval-Augmented Generation (RAG) & SQL Analytics Platform built with React, Vite, FastAPI, LangGraph, ChromaDB, SQLite, Sentence Transformers, and Google Gemini.

## Overview

AI Research Assistant enables users to upload documents (PDF, DOCX, TXT) and structured datasets (CSV, SQLite/DB), perform direct hybrid/semantic/keyword search, run Text-to-SQL or read-only SQL queries, orchestrate multi-agent workflows with LangGraph, and inspect execution traces and grounded citations.

---

## Features

### LangGraph Multi-Agent Workflow
* **Planner Agent**: Rewrites follow-up queries, routes between RAG, SQL, Comparison, and Web tools, and builds an explicit execution plan.
* **RAG Retriever Agent**: Hybrid semantic + keyword retrieval with partitioned cross-document balancing.
* **SQL Analyst Agent**: Read-only Text-to-SQL with automatic syntax self-correction over uploaded datasets & app metrics.
* **Web Researcher Agent**: Optional DuckDuckGo web search fallback/augmentation (`ddgs`).
* **Synthesizer & Verifier Agents**: Grounded citation synthesis plus automatic retry loop when local context is insufficient and Web Search is enabled.

### Knowledge-Base Search & SQL Explorer
* Dedicated **Search** tab with `Hybrid`, `Semantic`, and `Keyword` modes, document filters, similarity threshold slider, matched term highlights, and optional live web results.
* Dedicated **SQL Explorer** tab with schema browser (`documents`, `sessions`, `messages`, `agent_runs`, and `ds_*` datasets), Text-to-SQL generator, read-only SQL editor, and CSV export.
* Persistent **SQLite Sessions** (`./data/assistant.db`) saving chat history, agent traces, and latency telemetry.

### Web UI (React + CSS + Dark/Light Theme)
* 6-tab workspace: **Documents**, **Search**, **Research Assistant**, **SQL Explorer**, **RAG Analytics**, and **Cross-Document Analysis**.
* Resizable sidebar with session switcher, live health status, and persistent Dark/Light theme toggle.

---

## Tech Stack

* **Frontend**: React 19, Vite, CSS3 (`data-theme` dark/light variables), `react-markdown` + `remark-gfm`, `lucide-react`
* **Backend**: FastAPI, Uvicorn, LangGraph, SQLite3, Pandas, `ddgs`
* **RAG & AI**: ChromaDB, Sentence Transformers (`all-MiniLM-L6-v2`), LangChain Text Splitters, Google Gemini (`gemini-2.5-flash-lite`)

---

## Local Setup & Run

### 1. Backend & Python Environment
```bash
cd ai-research-assistant-rag
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

Copy `.env.example` to `.env` and set your Gemini API key:
```env
GEMINI_API_KEY=your_gemini_api_key_here
SQLITE_DB_PATH=./data/assistant.db
```

### 2. Build Frontend & Run Single Server
```bash
cd frontend
npm install
npm run build
cd ..
uvicorn api:app --host 0.0.0.0 --port 8000
```
Open `http://localhost:8000`.

### 3. Development Mode (Hot Reload)
```bash
# Terminal 1 — FastAPI backend
uvicorn api:app --reload --port 8000

# Terminal 2 — Vite React frontend
cd frontend
npm run dev
```
Open `http://localhost:5173`.

---

## Tests & Evaluation

```bash
pytest -v
python -m eval.evaluate
```

---

## Docker Deployment

```bash
docker compose up --build
```
Open `http://localhost:8000`.
