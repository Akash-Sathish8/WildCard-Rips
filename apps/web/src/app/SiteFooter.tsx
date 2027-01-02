/** The foot of every page on a wide screen: who we are and the policies. On a phone they are in Profile. */
import { LINKS } from '../features/auth/links';
import { useLocation } from 'react-router';
import './siteFooter.css';

export function SiteFooter() {
  // The 3D viewer fills the window.
  if (/^\/(3d|joker)\/?$/.test(useLocation().pathname)) return null;
  return (
    <footer className="site-footer" aria-label="Wildcard">
      <div className="site-footer-row">
        <p>© {new Date().getFullYear()} Wildcard Inc. For adults 18+. Availability varies by state.</p>
        <nav aria-label="Help and policies">
          <a href={LINKS.support}>Help</a>
          <a href={LINKS.terms}>Terms</a>
          <a href={LINKS.privacy}>Privacy</a>
        </nav>
      </div>
    </footer>
  );
}
