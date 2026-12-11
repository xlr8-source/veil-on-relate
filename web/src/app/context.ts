// The two things every page reads from the shell: the Backend seam and the theme. They live here, not in shell.tsx, so a page can import
// them without importing the shell that imports the page.
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Backend } from '../backend/types';

export const BackendContext = createContext<Backend | null>(null);

/** Pages call this and nothing else to reach data. */
export function useBackend(): Backend {
  const b = useContext(BackendContext);
  if (!b) throw new Error('useBackend needs a BackendContext provider (the App component supplies it)');
  return b;
}

export type Theme = 'light' | 'dark';

/** The theme the shell has set on the root. Light is the default, dark is the demo theme. */
export const ThemeContext = createContext<Theme>('light');
export const useTheme = (): Theme => useContext(ThemeContext);
