export function carryOver(dist: string, site: string, get?: (url: string, init?: RequestInit) => Promise<Response>): Promise<number>;
export function writeManifest(dist: string): Record<string, string>;
