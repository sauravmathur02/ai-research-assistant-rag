import { Database, Search } from 'lucide-react';
import { navigate } from '../../app/routes';
import SearchTab from '../../components/SearchTab';
import SqlTab from '../../components/SqlTab';
import { useWorkspace } from '../../state/WorkspaceContext';
import { PageHeader, SegmentedTabs } from '../../ui/primitives';

const TABS = [
  { id: 'search', label: 'Search', icon: Search },
  { id: 'sql', label: 'SQL', icon: Database },
];

const SUBTITLES = {
  search: 'Query the index directly, without the language model. Compare hybrid, semantic and keyword retrieval.',
  sql: 'Run read-only SQL on your datasets and app tables, or describe what you want in plain English.',
};

export default function ExplorePage({ tab = 'search' }) {
  const ws = useWorkspace();
  const active = tab === 'sql' ? 'sql' : 'search';
  return (
    <div className="page">
      <PageHeader
        title="Explore"
        subtitle={SUBTITLES[active]}
        actions={<SegmentedTabs tabs={TABS} value={active} onChange={(id) => navigate(`/app/explore/${id}`)} label="Explore tools" />}
      />
      {active === 'search' ? <SearchTab documents={ws.documents} /> : <SqlTab onDatasetDeleted={ws.refresh} />}
    </div>
  );
}
