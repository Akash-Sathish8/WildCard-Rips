/**
 * Coming soon (a category that isn't launched, `CategoryManifest.comingSoon`): its packs stay on
 * the shelves, dimmed, with this tag, and don't open.
 */
import { ClockIcon } from '../../design/icons';

export function SoonTag({ className }: { className?: string }) {
  return (
    <span className={`soon-tag${className ? ` ${className}` : ''}`}>
      <ClockIcon size={14} aria-hidden="true" />
      Coming soon
    </span>
  );
}
