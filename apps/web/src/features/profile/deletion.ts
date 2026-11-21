import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { DeletionPreview } from '../../api/types';

/**
 * What deleting the account gives up, fetched fresh each time the confirmation opens (never the
 * cached balance). The dialog sends exactly this back with the delete.
 */
export function useDeletionPreview(open: boolean) {
  const [preview, setPreview] = useState<DeletionPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async (): Promise<DeletionPreview | null> => {
    setFailed(false);
    try {
      const p = await api.deletionPreview();
      setPreview(p);
      return p;
    } catch {
      setFailed(true);
      return null;
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    setPreview(null);
    void reload();
  }, [open, reload]);
  return { preview, failed, reload };
}

export const PREVIEW_LOADING = 'Checking your balance…';
export const PREVIEW_FAILED = "Couldn't load your balance. Try again.";
