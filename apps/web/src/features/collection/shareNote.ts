/** What Share's fallback did, said as it is: never "saved" or "copied" unless it was. */
export function shareNote(saved: boolean, copied: boolean): string {
  if (saved && copied) return 'Card saved. Link copied.';
  if (copied) return 'Link copied.';
  if (saved) return 'Card saved.';
  return 'Can’t share from here. Open the site in your browser.';
}
