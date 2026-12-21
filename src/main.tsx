import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { attemptChunkRecoveryReload, isChunkLoadError } from './lib/lazyRetry';
import { CANONICAL_PUBLIC_ORIGIN } from './lib/publicLinks';

if (typeof window !== 'undefined') {
  const currentUrl = new URL(window.location.href);
  if (currentUrl.hostname.startsWith('ais-pre-')) {
    window.location.replace(
      `${CANONICAL_PUBLIC_ORIGIN}${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`
    );
  }
  if (currentUrl.searchParams.has('_r')) {
    currentUrl.searchParams.delete('_r');
    window.history.replaceState(null, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
  }
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    attemptChunkRecoveryReload();
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (isChunkLoadError(event.reason)) {
      attemptChunkRecoveryReload();
      return;
    }
    const reasonMsg =
      event.reason instanceof Error
        ? event.reason.message
        : typeof event.reason === 'string'
          ? event.reason
          : '';
    if (reasonMsg.toLowerCase().includes('target id already exists')) {
      event.preventDefault();
    }
  });
  (window as unknown as { __nxpMounted?: boolean }).__nxpMounted = true;
}

createRoot(document.getElementById('root')!).render(<App />);
