import { Suspense, lazy, useEffect } from 'react';
import AuthDialog from '../features/auth/AuthDialog';
import LandingPage from '../features/landing/LandingPage';
import WakeUpScreen from '../features/landing/WakeUpScreen';
import { useServerStatus } from '../hooks/useServerStatus';
import { AuthProvider, useAuth } from '../state/AuthContext';
import { ToastProvider } from '../state/ToastContext';
import { navigate, useHashRoute } from './routes';

const Workspace = lazy(() => import('./Workspace'));
const AboutPage = lazy(() => import('../features/about/AboutPage'));

function PageLoader() {
  return (
    <div className="page-loader" role="status" aria-label="Loading">
      <span className="spinner" />
    </div>
  );
}

/** The workspace needs a live API; show the wake-up screen while the free Space starts. */
function ServerGate({ children }) {
  const { status } = useServerStatus();
  if (status === 'ready') return children;
  return <WakeUpScreen />;
}

function Router() {
  const path = useHashRoute();
  const { user } = useAuth();
  const inApp = path.startsWith('/app');

  useEffect(() => {
    if (inApp && !user) navigate('/');
  }, [inApp, user]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  if (path.startsWith('/about')) return <AboutPage />;
  if (inApp && user) {
    return (
      <ServerGate>
        <Workspace key={user.id} path={path} />
      </ServerGate>
    );
  }
  return <LandingPage />;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Suspense fallback={<PageLoader />}>
          <Router />
        </Suspense>
        <AuthDialog />
      </AuthProvider>
    </ToastProvider>
  );
}
