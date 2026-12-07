import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Database,
  FlaskConical,
  FolderOpen,
  Menu,
  MessageSquare,
  Moon,
  Scale,
  Search,
  Sun,
} from 'lucide-react';
import {
  clearDocuments,
  createSession,
  deleteDataset,
  deleteDocument,
  deleteSession,
  fetchAnalyticsHistory,
  fetchDocuments,
  fetchHealth,
  fetchMe,
  fetchSession,
  fetchSessions,
  getStoredUser,
  isAuthenticated,
  onAuthChange,
  queryAssistant,
  streamQuery,
} from './api/client';
import AccountMenu from './components/AccountMenu';
import AnalyticsTab from './components/AnalyticsTab';
import AuthScreen from './components/AuthScreen';
import ChatTab from './components/ChatTab';
import CompareTab from './components/CompareTab';
import DocumentsTab from './components/DocumentsTab';
import SearchTab from './components/SearchTab';
import Sidebar from './components/Sidebar';
import SqlTab from './components/SqlTab';

const TABS = [
  { id: 'docs', label: 'Documents', icon: FolderOpen },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'chat', label: 'Research Assistant', icon: MessageSquare },
  { id: 'sql', label: 'SQL Explorer', icon: Database },
  { id: 'analytics', label: 'RAG Analytics', icon: BarChart3 },
  { id: 'compare', label: 'Cross-Document Analysis', icon: Scale },
];

export default function App() {
  const [user, setUser] = useState(() => (isAuthenticated() ? getStoredUser() : null));
  const [authMode, setAuthMode] = useState(null);

  useEffect(() => onAuthChange((t) => setUser(t?.user || null)), []);

  if (!user || authMode) {
    return (
      <AuthScreen
        initialMode={authMode || 'welcome'}
        onCancel={authMode ? () => setAuthMode(null) : undefined}
        onAuthenticated={(u) => {
          setAuthMode(null);
          setUser(u);
        }}
      />
    );
  }
  return <Workspace key={user.id} user={user} onSignedOut={() => setUser(null)} onUpgrade={() => setAuthMode('register')} />;
}

function Workspace({ user, onSignedOut, onUpgrade }) {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('rag_theme');
    return saved === 'light' || saved === 'dark' ? saved : 'dark';
  });
  const [activeTab, setActiveTab] = useState('docs');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [health, setHealth] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [datasets, setDatasets] = useState([]);
  const [chunksCount, setChunksCount] = useState(0);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(() => localStorage.getItem('rag_session_id') || null);
  const [processing, setProcessing] = useState(false);

  const [useMultiAgent, setUseMultiAgent] = useState(true);
  const [enableWebSearch, setEnableWebSearch] = useState(false);

  const [chatHistory, setChatHistory] = useState([]);
  const [lastMetrics, setLastMetrics] = useState(null);
  const [historyAnalytics, setHistoryAnalytics] = useState(null);
  const [lastComparison, setLastComparison] = useState(null);
  const [quota, setQuota] = useState(null);
  const [liveAnswer, setLiveAnswer] = useState(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('rag_theme', theme);
  }, [theme]);

  const refreshState = useCallback(async () => {
    try {
      const [h, d, s, hist, me] = await Promise.all([
        fetchHealth(),
        fetchDocuments(),
        fetchSessions(),
        fetchAnalyticsHistory(),
        fetchMe(),
      ]);
      setHealth(h);
      setQuota(me.quota);
      setDocuments(d.documents || []);
      setDatasets(d.datasets || []);
      setChunksCount(d.chunks_count || 0);
      setSessions(s.sessions || []);
      setHistoryAnalytics(hist);
      return s.sessions || [];
    } catch {
      return [];
    }
  }, []);

  const loadSessionMessages = useCallback(async (sid) => {
    if (!sid) {
      setChatHistory([]);
      return;
    }
    try {
      const data = await fetchSession(sid);
      setChatHistory(data.messages || []);
      setActiveSessionId(sid);
      localStorage.setItem('rag_session_id', sid);
    } catch {
      setActiveSessionId(null);
      localStorage.removeItem('rag_session_id');
      setChatHistory([]);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const sessList = await refreshState();
      const savedId = localStorage.getItem('rag_session_id');
      if (savedId && sessList.some((x) => x.id === savedId)) {
        await loadSessionMessages(savedId);
      } else if (sessList.length > 0) {
        await loadSessionMessages(sessList[0].id);
      }
    })();
  }, [refreshState, loadSessionMessages]);

  function toggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  function handleDocumentsUpdated(payload) {
    setDocuments(payload.documents || []);
    setDatasets(payload.datasets || []);
    setChunksCount(payload.chunks_count || 0);
    refreshState();
  }

  async function handleCreateSession() {
    try {
      const res = await createSession('New Research Session');
      const sid = res.session?.id;
      if (sid) {
        setActiveSessionId(sid);
        localStorage.setItem('rag_session_id', sid);
        setChatHistory([]);
        await refreshState();
        setActiveTab('chat');
      }
    } catch {
      // ignore
    }
  }

  async function handleDeleteSession(sid) {
    try {
      const res = await deleteSession(sid);
      const remaining = res.sessions || [];
      setSessions(remaining);
      if (sid === activeSessionId) {
        if (remaining.length > 0) {
          await loadSessionMessages(remaining[0].id);
        } else {
          setActiveSessionId(null);
          localStorage.removeItem('rag_session_id');
          setChatHistory([]);
        }
      }
      await refreshState();
    } catch {
      // ignore
    }
  }

  async function handleDeleteDocument(sourceName) {
    setProcessing(true);
    try {
      const payload = await deleteDocument(sourceName);
      setDocuments(payload.documents || []);
      setDatasets(payload.datasets || []);
      setChunksCount(payload.chunks_count || 0);
      if ((payload.chunks_count || 0) === 0) {
        setLastComparison(null);
      }
      await refreshState();
    } finally {
      setProcessing(false);
    }
  }

  async function handleDeleteDataset(tableName) {
    setProcessing(true);
    try {
      await deleteDataset(tableName);
      await refreshState();
    } finally {
      setProcessing(false);
    }
  }

  async function handleClearDatabase() {
    setProcessing(true);
    try {
      const payload = await clearDocuments();
      setDocuments(payload.documents || []);
      setDatasets(payload.datasets || []);
      setChunksCount(payload.chunks_count || 0);
      setSessions([]);
      setActiveSessionId(null);
      localStorage.removeItem('rag_session_id');
      setChatHistory([]);
      setLastMetrics(null);
      setLastComparison(null);
      await refreshState();
    } finally {
      setProcessing(false);
    }
  }

  async function runQuery(question, { forceComparison = false } = {}) {
    setProcessing(true);
    try {
      let sid = activeSessionId;
      if (!sid) {
        const created = await createSession(question.slice(0, 48));
        sid = created.session?.id || null;
        if (sid) {
          setActiveSessionId(sid);
          localStorage.setItem('rag_session_id', sid);
        }
      }

      const params = { question, chatHistory, forceComparison, useMultiAgent, enableWebSearch, sessionId: sid };
      let res;
      if (useMultiAgent) {
        setLiveAnswer({ question, text: '', steps: [] });
        res = await streamQuery(params, {
          onStep: (step) => setLiveAnswer((prev) => prev && { ...prev, steps: [...prev.steps, step] }),
          onToken: (t) => setLiveAnswer((prev) => prev && { ...prev, text: prev.text + t }),
          onReset: () => setLiveAnswer((prev) => prev && { ...prev, text: '' }),
          onReplace: (t) => setLiveAnswer((prev) => prev && { ...prev, text: t }),
        });
      } else {
        res = await queryAssistant(params);
      }

      const entry = {
        question,
        answer: res.answer,
        sources: res.sources || [],
        stats: res.stats || {},
        agent_trace: res.agent_trace || [],
        plan_steps: res.plan_steps || [],
        sql_result: res.sql_result || null,
        web_results: res.web_results || [],
      };

      setChatHistory((prev) => [...prev, entry]);
      setLastMetrics({
        retrievalTime: res.retrieval_time,
        generationTime: res.generation_time,
        totalResponseTime: res.total_response_time,
        sourcesCount: (res.sources || []).length,
        standaloneQuery: res.standalone_query,
        stats: res.stats || {},
      });

      if (forceComparison) {
        setLastComparison(entry);
      }

      await refreshState();
      return res;
    } finally {
      setLiveAnswer(null);
      setProcessing(false);
    }
  }

  return (
    <div className="app-shell">
      <Sidebar
        health={health}
        documents={documents}
        datasets={datasets}
        chunksCount={chunksCount}
        sessions={sessions}
        activeSessionId={activeSessionId}
        processing={processing}
        onSelectSession={loadSessionMessages}
        onCreateSession={handleCreateSession}
        onDeleteSession={handleDeleteSession}
        onClearDatabase={handleClearDatabase}
        theme={theme}
        onToggleTheme={toggleTheme}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="main-workspace">
        <header className="top-header">
          <div className="header-left">
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open sidebar"
              onClick={() => setMobileSidebarOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div className="page-hdr-logo">
              <FlaskConical size={22} />
            </div>
            <div>
              <div className="page-hdr-t1">AI Research Assistant</div>
              <div className="page-hdr-t2">
                LangGraph Multi-Agent RAG · pgvector Hybrid Search · Read-Only SQL Sandbox
              </div>
            </div>
          </div>

          <div className="header-actions">
            <AccountMenu user={user} quota={quota} onSignedOut={onSignedOut} onUpgrade={onUpgrade} />
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>

        <main className="content-container">
          <nav className="tab-bar" role="tablist" aria-label="Workspace tabs">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`tab-btn ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon size={16} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {activeTab === 'docs' && (
            <DocumentsTab
              documents={documents}
              datasets={datasets}
              processing={processing}
              setProcessing={setProcessing}
              onDocumentsUpdated={handleDocumentsUpdated}
              onDeleteDocument={handleDeleteDocument}
              onDeleteDataset={handleDeleteDataset}
            />
          )}

          {activeTab === 'search' && <SearchTab documents={documents} />}

          {activeTab === 'chat' && (
            <ChatTab
              documents={documents}
              datasets={datasets}
              chunksCount={chunksCount}
              chatHistory={chatHistory}
              liveAnswer={liveAnswer}
              processing={processing}
              useMultiAgent={useMultiAgent}
              setUseMultiAgent={setUseMultiAgent}
              enableWebSearch={enableWebSearch}
              setEnableWebSearch={setEnableWebSearch}
              onSendMessage={(q) => runQuery(q, { forceComparison: false })}
              onClearChat={() => {
                setChatHistory([]);
                setLastComparison(null);
              }}
            />
          )}

          {activeTab === 'sql' && <SqlTab onDatasetDeleted={refreshState} />}

          {activeTab === 'analytics' && (
            <AnalyticsTab
              lastMetrics={lastMetrics}
              historyAnalytics={historyAnalytics}
              chatHistory={chatHistory}
              documents={documents}
              datasets={datasets}
              chunksCount={chunksCount}
              health={health}
            />
          )}

          {activeTab === 'compare' && (
            <CompareTab
              chunksCount={chunksCount}
              processing={processing}
              lastComparison={lastComparison}
              onRunComparison={(q) => runQuery(q, { forceComparison: true })}
            />
          )}
        </main>
      </div>
    </div>
  );
}
