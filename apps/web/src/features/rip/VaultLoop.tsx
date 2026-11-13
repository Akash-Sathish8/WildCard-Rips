/**
 * OWNER: rip. The small, silent, looping vault the How it works page 2 shows (HowItWorksView.swift
 * uses a miniature VaultOpening). Stub until the port lands; the props are the contract.
 */
export interface VaultLoopProps {
  /** Rendered size in CSS pixels (square). */
  size: number;
}

export function VaultLoop({ size }: VaultLoopProps) {
  return <div style={{ width: size, height: size }} aria-hidden="true" />;
}
