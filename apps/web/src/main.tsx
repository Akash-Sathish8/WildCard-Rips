import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './design/base.css';
import './design/components.css';
import './app/shell.css';
import { App } from './app/App';
import { AppProvider } from './app/model';
import { followTextSize } from './design/textSize';
import { applyParity } from './app/parity';
import { ErrorBoundary } from './app/ErrorBoundary';
import { installPreloadRecovery } from './app/recovery';
import { installProblemReports } from './app/problems';
import { installViewportVars } from './design/viewport';
import { rememberCreator } from './lib/creator';
import { takeEarly } from './app/early';
import { api, API_BASE, catalogIsShared } from './api/client';

installPreloadRecovery();
// Before anything can move on from the address the visitor arrived at.
rememberCreator(location.search);
// From the first script on: a resource the site's policy blocks is reported, not just missing.
installProblemReports();
applyParity();
installViewportVars();
followTextSize();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: 1 },
  },
});

// The shelf's packs are asked for with the page, not once the Packs screen's own script is in.
if (location.pathname === '/' || location.pathname.startsWith('/packs')) {
  void queryClient.prefetchQuery({ queryKey: ['packs'], queryFn: async () => (await takeEarly('packs', window.__early, API_BASE, catalogIsShared())) ?? api.packs() }).then(() => {
    // The list comes with the categories: what an item is called is right from the first frame.
    const list = queryClient.getQueryData<Awaited<ReturnType<typeof api.packs>>>(['packs']);
    if (list?.categories?.length) queryClient.setQueryData(['categories'], (had: unknown) => had ?? list.categories);
    // A link straight to a pack: its own page is asked for as soon as the list gives its id, not
    // once the screen's script is in too.
    const slug = /^\/packs\/([^/]+)\/?$/.exec(location.pathname)?.[1];
    const pack = slug && list?.packs.find((p) => encodeURIComponent(p.slug) === slug);
    if (pack) void queryClient.prefetchQuery({ queryKey: ['pack', pack.id], queryFn: async () => (await takeEarly('pack', window.__early, API_BASE, catalogIsShared()).then((p) => (p?.id === pack.id ? p : null))) ?? api.pack(pack.id) });
  });
}
// And the screen's own code, alongside the session check rather than after it (the app shows
// nothing until /me answers, and only then would the lazy screen ask for its chunk).
if (/^\/(packs\/?)?$/.test(location.pathname)) import('./features/packs/PacksView').catch(() => {});
else if (/^\/packs\/[^/]+\/?$/.test(location.pathname)) import('./features/packs/PackDetailView').catch(() => {});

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
