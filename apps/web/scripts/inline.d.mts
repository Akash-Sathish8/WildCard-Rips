export const INLINED: string[];
export function inlineText(file: string): string;
export function cspHash(text: string): string;
export function missingHashes(): { file: string; hash: string }[];
