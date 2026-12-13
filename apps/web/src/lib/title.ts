/**
 * The tab's title by page (12 Dec 2026 user test, desktop-07: every page was "Wildcard"). The web
 * worker writes the same into the HTML for link previews (deploy/worker.ts previewFor).
 */
import { useEffect } from 'react';

export function sectionTitle(pathname: string): string {
  const section = /^\/(packs|collection|wallet|profile)\b/.exec(pathname)?.[1];
  return section ? `${section[0]!.toUpperCase()}${section.slice(1)} · Wildcard` : 'Wildcard';
}

/** A page's own title while it's open (a pack's name); the section's again when it closes. */
export function usePageTitle(title: string | null): void {
  useEffect(() => {
    if (!title) return;
    document.title = `${title} · Wildcard`;
    // Closed: the title of wherever the visitor went (this cleanup runs after the shell set it).
    return () => {
      document.title = sectionTitle(location.pathname);
    };
  }, [title]);
}
