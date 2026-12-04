/**
 * Persistent Light / Dark Theme Manager (`src/design/theme.ts`)
 *
 * Manages the `data-theme="light" | "dark"` attribute on `document.documentElement`,
 * persists explicit user preference in `localStorage` (`fs-theme-mode`), respects the
 * OS `prefers-color-scheme` preference on initial load, and keeps `<meta name="theme-color">`
 * synchronized with the active canvas color (`#F8F9FB` in light mode, `#0B0F17` in dark mode).
 */

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'fs-theme-mode';

export const THEME_CANVAS_HEX: Record<ThemeMode, string> = {
  light: '#F8F9FB',
  dark: '#0B0F17',
};

export interface ThemeTokens {
  bgCanvas: string;
  bgSurface: string;
  bgSurfaceSubtle: string;
  bgSurfaceHighlight: string;
  bgGlass: string;
  borderSubtle: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textAccent: string;
  accentPrimary: string;
  accentPrimaryFg: string;
  accentPrimaryHover: string;
  accentSecondary: string;
  focusOutline: string;
  statusSuccess: string;
  statusWarning: string;
  statusError: string;
  statusInfo: string;
}

/**
 * Calm neutral foundation (90% of the UI) paired with the application's restrained
 * Deep Plum brand accent (#69306D light / #7C3A82 dark) and standard semantic hues.
 */
export const THEME_TOKENS: Record<ThemeMode, ThemeTokens> = {
  light: {
    bgCanvas: '#F8F9FB',
    bgSurface: '#FFFFFF',
    bgSurfaceSubtle: '#F1F5F9',
    bgSurfaceHighlight: '#F6EFF7',
    bgGlass: 'rgba(255, 255, 255, 0.92)',
    borderSubtle: '#E2E8F0',
    borderStrong: '#CBD5E1',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textAccent: '#69306D',
    accentPrimary: '#69306D',
    accentPrimaryFg: '#FFFFFF',
    accentPrimaryHover: '#58265C',
    accentSecondary: '#8B5A8E',
    focusOutline: '#69306D',
    statusSuccess: '#15803D',
    statusWarning: '#B45309',
    statusError: '#B91C1C',
    statusInfo: '#1D4ED8',
  },
  dark: {
    bgCanvas: '#0B0F17',
    bgSurface: '#161B26',
    bgSurfaceSubtle: '#1E2534',
    bgSurfaceHighlight: '#241E30',
    bgGlass: 'rgba(22, 27, 38, 0.92)',
    borderSubtle: 'rgba(255, 255, 255, 0.09)',
    borderStrong: 'rgba(255, 255, 255, 0.16)',
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    textAccent: '#D8A8DC',
    accentPrimary: '#7C3A82',
    accentPrimaryFg: '#FFFFFF',
    accentPrimaryHover: '#914A98',
    accentSecondary: '#C493C8',
    focusOutline: '#D8A8DC',
    statusSuccess: '#86EFAC',
    statusWarning: '#FCD34D',
    statusError: '#FCA5A5',
    statusInfo: '#93C5FD',
  },
};

type ThemeListener = (theme: ThemeMode) => void;

const listeners = new Set<ThemeListener>();
let systemMediaBound = false;

function isValidTheme(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark';
}

export function getStoredTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidTheme(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function getSystemPreferredTheme(): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/**
 * Resolves the initial theme by preferring an explicit stored user override,
 * then falling back to the OS `prefers-color-scheme` preference.
 */
export function resolveInitialTheme(): ThemeMode {
  return getStoredTheme() ?? getSystemPreferredTheme();
}

export function getActiveTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (isValidTheme(attr)) {
      return attr;
    }
  }
  return resolveInitialTheme();
}

function notifyListeners(theme: ThemeMode): void {
  listeners.forEach((listener) => {
    try {
      listener(theme);
    } catch {
      // Ignore individual subscriber errors to keep theme switching resilient.
    }
  });
}

/**
 * Applies `data-theme="light" | "dark"` to the root element, updates
 * `<meta name="theme-color">`, optionally persists to `localStorage`,
 * and notifies subscribed UI controls.
 */
export function applyTheme(theme: ThemeMode, options?: { persist?: boolean }): ThemeMode {
  const persist = options?.persist ?? true;

  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;

    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_CANVAS_HEX[theme]);
    }
  }

  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }

  notifyListeners(theme);
  return theme;
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = getActiveTheme() === 'dark' ? 'light' : 'dark';
  return applyTheme(next, { persist: true });
}

export function subscribeTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Initializes the document theme on startup without forcing a localStorage override
 * (so system theme changes continue to take effect until the user explicitly toggles).
 */
export function initTheme(): ThemeMode {
  const initial = resolveInitialTheme();
  applyTheme(initial, { persist: false });

  if (!systemMediaBound && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    systemMediaBound = true;
    try {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const handleSystemChange = (event: MediaQueryListEvent) => {
        if (getStoredTheme() === null) {
          applyTheme(event.matches ? 'dark' : 'light', { persist: false });
        }
      };
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleSystemChange);
      }
    } catch {
      // Ignore matchMedia listener errors in test environments.
    }
  }

  return initial;
}
