import type { Page } from '@playwright/test';

export function watchLeaving(page: Page): {
  leave<T>(go: () => Promise<T>): Promise<T>;
  isDropped(message: string): boolean;
};
