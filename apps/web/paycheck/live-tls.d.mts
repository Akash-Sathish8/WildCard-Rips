export const EDGE_TLS: { minTlsVersion: string; ciphers: string[] };
export const HOSTS: string[];
export function handshake(
  host: string,
  port: number,
  offer: { min: string; max: string; ciphers?: string },
  timeoutMs?: number,
): Promise<{ protocol: string | null; cipher: string | undefined } | null>;
export function checkHost(host: string, options?: { port?: number; timeoutMs?: number; gaps?: string[] }): Promise<string[]>;
