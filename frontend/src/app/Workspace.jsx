import ChatPage from '../features/chat/ChatPage';
import ExplorePage from '../features/explore/ExplorePage';
import InsightsPage from '../features/insights/InsightsPage';
import KnowledgePage from '../features/knowledge/KnowledgePage';
import { WorkspaceProvider } from '../state/WorkspaceContext';
import AppShell from './AppShell';

const SECTIONS = ['chat', 'knowledge', 'explore', 'insights'];

// Loaded lazily: the landing and About pages never download the chat/markdown bundle.
export default function Workspace({ path }) {
  const [, , rawSection, sub] = path.split('/'); // "/app/explore/sql" -> ["", "app", "explore", "sql"]
  const section = SECTIONS.includes(rawSection) ? rawSection : 'chat';

  return (
    <WorkspaceProvider>
      <AppShell section={section}>
        {section === 'chat' && <ChatPage />}
        {section === 'knowledge' && <KnowledgePage />}
        {section === 'explore' && <ExplorePage tab={sub} />}
        {section === 'insights' && <InsightsPage />}
      </AppShell>
    </WorkspaceProvider>
  );
}
