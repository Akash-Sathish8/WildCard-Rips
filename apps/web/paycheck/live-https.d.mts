export const EDGE_HTTPS: {
  alwaysUseHttps: string;
  hsts: { enabled: boolean; max_age: number; include_subdomains: boolean; preload: boolean; nosniff: boolean };
};
export const PATHS: string[];
export function checkHttps(
  host: string,
  options?: { address?: string; httpPort?: number; httpsPort?: number; path?: string; timeoutMs?: number },
): Promise<string[]>;
