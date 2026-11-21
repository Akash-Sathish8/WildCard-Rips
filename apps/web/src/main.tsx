import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './design/base.css';
import './design/components.css';
import './app/shell.css';
import { App } from './app/App';
import { AppProvider } from './app/model';
import { applyParity } from './app/parity';
import { ErrorBoundary } from './app/ErrorBoundary';
import { installPreloadRecovery } from './app/recovery';

installPreloadRecovery();
applyParity();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: 1 },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ErrorBoundary>
          <AppProvider>
            <App />
          </AppProvider>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
