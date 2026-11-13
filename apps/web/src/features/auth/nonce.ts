/**
 * Port of SignInNonce (apps/ios/Rip/Features/Auth/SocialAuth.swift): a one-time value tying an ID
 * token to this sign-in. The raw value goes to our server; Google sees only its sha256 (hex) and
 * echoes that inside the token.
 */
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function randomNonce(bytes = 32): string {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(s: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
}
