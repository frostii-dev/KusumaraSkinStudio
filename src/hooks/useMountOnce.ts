import { useEffect, useState } from 'react';

/**
 * Returns `true` from the first time `open` is `true` onward, and stays `true`
 * after that (even when `open` returns to `false`).
 *
 * Used to lazy-mount dialogs: the dialog's code is only requested when it is first
 * opened, and once mounted it stays mounted so its internal state survives
 * close and reopen, as it did before lazy loading.
 */
export function useMountOnce(open: boolean): boolean {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  return mounted || open;
}
