type Item = { id: string; folder: string; own: string[] };
export function borrow(site: string, items: Item[], web?: string, get?: (url: string, init?: RequestInit) => Promise<Response>): Promise<{ got: number; without: number }>;
