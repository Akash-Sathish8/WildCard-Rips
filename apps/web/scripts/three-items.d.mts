export const ITEM_DIRS: string[];
export const OWN_FILE: RegExp;
export function itemFile(name: string): string | undefined;
export function forSite(json: string): string;
export function ownFiles(id: string, json?: string): string[];
export function comesBoxed(id: string): boolean;
export function passedItems(): { id: string; title: string }[];
export const OFF_BY_DEFAULT: string[];
export function shippedItems(production: boolean): { id: string; title: string }[];
