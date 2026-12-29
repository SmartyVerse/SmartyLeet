import { useEffect } from 'react';
import type { ThemePreference } from '../types';

/** Applies the user's theme preference (`system` follows the OS live). */
export function useTheme(preference: ThemePreference | undefined): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const root = document.documentElement;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = (): void => {
      const dark =
        preference === 'dark' || ((!preference || preference === 'system') && Boolean(media?.matches));
      root.classList.toggle('dark', dark);
      root.style.colorScheme = dark ? 'dark' : 'light';
    };
    apply();
    if (!preference || preference === 'system') {
      media?.addEventListener?.('change', apply);
      return () => media?.removeEventListener?.('change', apply);
    }
    return undefined;
  }, [preference]);
}
