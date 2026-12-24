import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthContext';
import { NexaPlayProvider } from './context/NexaPlayContext';
import { AppShell } from './components/AppShell';
import { PwaInstallPrompt } from './components/PwaInstallPrompt';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <NexaPlayProvider>
          <AppShell />
          <PwaInstallPrompt />
        </NexaPlayProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
