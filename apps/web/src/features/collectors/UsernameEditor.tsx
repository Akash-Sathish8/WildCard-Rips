/**
 * OWNER: collection (collectors). Port of apps/ios/Rip/Features/Collectors/UsernameEditor.swift:
 * choose or change the @username (PUT /me/username, USERNAME_TAKEN / USERNAME_NOT_ALLOWED copy).
 * Rendered as a page at /profile/username and from the collection's "Choose a username" prompt.
 * Stub until the port lands; the props are the contract.
 */
export interface UsernameEditorProps {
  /** Saved or cancelled. */
  onDone: () => void;
}

export function UsernameEditor(_props: UsernameEditorProps) {
  return null;
}
