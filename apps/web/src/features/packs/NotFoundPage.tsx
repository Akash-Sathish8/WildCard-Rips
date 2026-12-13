/** An address the app doesn't have: a page that says so, with the way to the packs (desktop-06). */
import { NotFound } from './shared';
import './packs.css';

export default function NotFoundPage() {
  return (
    <main className="page">
      <NotFound title="Page not found" />
    </main>
  );
}
