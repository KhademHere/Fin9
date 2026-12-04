/**
 * Persistent Light / Dark Theme Manager (`src/design/theme.ts`)
 *
 * Manages the `data-theme="light" | "dark"` attribute on `document.documentElement`,
 * persists explicit user preference in `localStorage`, respects the OS
 * `prefers-color-scheme` preference on initial load, and keeps `<meta name="theme-color">`
 * synchronized with the active canvas color (`#FAF6FA` in light mode, `#0E103D` in dark mode).
 */

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'fs-theme-mode';

export const THEME_CANVAS_HEX: Record<ThemeMode, string> = {
  light: '#FAF6FA',
  dark: '#0E103D',
};

export interface ThemeTokens {
  bgCanvas: string;
  bgSurface: string;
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
}

/**
 * Canonical Light & Dark theme token maps built strictly from the 5-color brand palette:
 * Pale Lavender (#F2D7EE), Dusty Rose (#D3BCC0), Orchid Mauve (#A5668B),
 * Deep Plum (#69306D), and Midnight Indigo (#0E103D).
 */
export const THEME_TOKENS: Record<ThemeMode, ThemeTokens> = {
  light: {
    bgCanvas: '#FAF6FA',
    bgSurface: '#FFFFFF',
    bgSurfaceHighlight: '#F2D7EE',
    bgGlass: 'rgba(255, 255, 255, 0.82)',
    borderSubtle: '#D3BCC0',
    borderStrong: '#A5668B',
    textPrimary: '#0E103D',
    textSecondary: '#433E5E',
    textAccent: '#69306D',
    accentPrimary: '#69306D',
    accentPrimaryFg: '#FFFFFF',
    accentPrimaryHover: '#A5668B',
    accentSecondary: '#A5668B',
    focusOutline: '#69306D',
  },
  dark: {
    bgCanvas: '#0E103D',
    bgSurface: '#16184D',
    bgSurfaceHighlight: '#211D59',
    bgGlass: 'rgba(14, 16, 61, 0.78)',
    borderSubtle: 'rgba(211, 188, 192, 0.18)',
    borderStrong: '#A5668B',
    textPrimary: '#F2D7EE',
    textSecondary: '#D3BCC0',
    textAccent: '#F2D7EE',
    accentPrimary: '#69306D',
    accentPrimaryFg: '#F2D7EE',
    accentPrimaryHover: '#A5668B',
    accentSecondary: '#A5668B',
    focusOutline: '#F2D7EE',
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
