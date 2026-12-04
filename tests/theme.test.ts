import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getContrastRatio } from '../src/design/palette.js';
import {
  THEME_TOKENS,
  THEME_STORAGE_KEY,
  THEME_CANVAS_HEX,
  applyTheme,
  toggleTheme,
  initTheme,
  getActiveTheme,
  getStoredTheme,
  resolveInitialTheme,
  subscribeTheme,
} from '../src/design/theme.js';
import { ThemeToggle } from '../src/components/ThemeToggle.js';

interface MockDomHandle {
  storage: Map<string, string>;
  attrs: Map<string, string>;
  metaContent: string;
  setPrefersDark: (dark: boolean) => void;
  restore: () => void;
}

function installMockDom(prefersDarkInitial = false): MockDomHandle {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;

  const storage = new Map<string, string>();
  const attrs = new Map<string, string>();
  let prefersDark = prefersDarkInitial;
  let metaContent = '#F8F9FB';

  const mockMeta = {
    getAttribute: (name: string) => (name === 'content' ? metaContent : null),
    setAttribute: (name: string, val: string) => {
      if (name === 'content') metaContent = val;
    },
  };

  const mockDocument = {
    documentElement: {
      style: { colorScheme: '' },
      getAttribute: (name: string) => attrs.get(name) ?? null,
      setAttribute: (name: string, value: string) => {
        attrs.set(name, value);
      },
      removeAttribute: (name: string) => {
        attrs.delete(name);
      },
    },
    querySelector: (selector: string) =>
      selector === 'meta[name="theme-color"]' ? mockMeta : null,
  };

  const mockWindow = {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
      clear: () => {
        storage.clear();
      },
    },
    matchMedia: (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)' ? prefersDark : false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  };

  Object.defineProperty(globalThis, 'window', {
    value: mockWindow,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: mockDocument,
    configurable: true,
    writable: true,
  });

  return {
    storage,
    attrs,
    get metaContent() {
      return metaContent;
    },
    setPrefersDark: (dark: boolean) => {
      prefersDark = dark;
    },
    restore: () => {
      Object.defineProperty(globalThis, 'window', {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'document', {
        value: prevDocument,
        configurable: true,
        writable: true,
      });
    },
  };
}

describe('Neutral Foundation & Deep Plum Design Tokens (WCAG AA/AAA)', () => {
  it('defines calm Light Mode neutral and Deep Plum tokens', () => {
    expect(THEME_TOKENS.light.bgCanvas).toBe('#F8F9FB');
    expect(THEME_TOKENS.light.bgSurface).toBe('#FFFFFF');
    expect(THEME_TOKENS.light.bgSurfaceSubtle).toBe('#F1F5F9');
    expect(THEME_TOKENS.light.borderSubtle).toBe('#E2E8F0');
    expect(THEME_TOKENS.light.textPrimary).toBe('#0F172A');
    expect(THEME_TOKENS.light.textSecondary).toBe('#475569');
    expect(THEME_TOKENS.light.accentPrimary).toBe('#69306D');
    expect(THEME_TOKENS.light.accentPrimaryFg).toBe('#FFFFFF');
    expect(THEME_TOKENS.light.focusOutline).toBe('#69306D');
  });

  it('defines calm Dark Mode neutral and Deep Plum tokens', () => {
    expect(THEME_TOKENS.dark.bgCanvas).toBe('#0B0F17');
    expect(THEME_TOKENS.dark.bgSurface).toBe('#161B26');
    expect(THEME_TOKENS.dark.bgSurfaceSubtle).toBe('#1E2534');
    expect(THEME_TOKENS.dark.textPrimary).toBe('#F1F5F9');
    expect(THEME_TOKENS.dark.textSecondary).toBe('#94A3B8');
    expect(THEME_TOKENS.dark.accentPrimary).toBe('#7C3A82');
    expect(THEME_TOKENS.dark.accentPrimaryFg).toBe('#FFFFFF');
    expect(THEME_TOKENS.dark.focusOutline).toBe('#D8A8DC');
  });

  it('meets WCAG AAA (>= 7:1) for primary headings and critical controls in Light Mode', () => {
    const t = THEME_TOKENS.light;
    expect(getContrastRatio(t.textPrimary, t.bgCanvas)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.textPrimary, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.textPrimary, t.bgSurfaceSubtle)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.accentPrimaryFg, t.accentPrimary)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.textAccent, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
  });

  it('meets WCAG AA (>= 4.5:1) for secondary text and semantic statuses in Light Mode', () => {
    const t = THEME_TOKENS.light;
    expect(getContrastRatio(t.textSecondary, t.bgCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.textSecondary, t.bgSurface)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.textSecondary, t.bgSurfaceSubtle)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.statusSuccess, t.bgSurface)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.statusWarning, t.bgSurface)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.statusError, t.bgSurface)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.statusInfo, t.bgSurface)).toBeGreaterThanOrEqual(4.5);
  });

  it('meets WCAG AAA (>= 7:1) for primary headings and AA (>= 4.5:1) for secondary/status text in Dark Mode', () => {
    const t = THEME_TOKENS.dark;
    expect(getContrastRatio(t.textPrimary, t.bgCanvas)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.textPrimary, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.textPrimary, t.bgSurfaceSubtle)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.textSecondary, t.bgCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.textSecondary, t.bgSurface)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(t.textAccent, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.statusSuccess, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.statusWarning, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.statusError, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
    expect(getContrastRatio(t.statusInfo, t.bgSurface)).toBeGreaterThanOrEqual(7.0);
  });

  it('meets WCAG AA (>= 4.5:1) for primary CTA text in Dark Mode', () => {
    const t = THEME_TOKENS.dark;
    expect(getContrastRatio(t.accentPrimaryFg, t.accentPrimary)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Theme Manager Persistence & System Preference', () => {
  let dom: MockDomHandle;

  beforeEach(() => {
    dom = installMockDom(false);
  });

  afterEach(() => {
    dom.restore();
  });

  it('respects OS prefers-color-scheme: dark on initial load when no preference is stored', () => {
    dom.setPrefersDark(true);
    expect(resolveInitialTheme()).toBe('dark');

    const applied = initTheme();
    expect(applied).toBe('dark');
    expect(dom.attrs.get('data-theme')).toBe('dark');
    expect(getStoredTheme()).toBeNull();
    expect(dom.metaContent).toBe(THEME_CANVAS_HEX.dark);
  });

  it('persists explicit theme toggles in localStorage and notifies subscribers', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTheme(listener);

    applyTheme('light', { persist: true });
    expect(getActiveTheme()).toBe('light');
    expect(dom.storage.get(THEME_STORAGE_KEY)).toBe('light');

    const next = toggleTheme();
    expect(next).toBe('dark');
    expect(dom.attrs.get('data-theme')).toBe('dark');
    expect(dom.storage.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(dom.metaContent).toBe(THEME_CANVAS_HEX.dark);
    expect(listener).toHaveBeenCalledWith('dark');

    unsubscribe();
  });

  it('renders accessible ThemeToggle markup for both Light and Dark themes', () => {
    applyTheme('light', { persist: false });
    const lightHtml = renderToStaticMarkup(createElement(ThemeToggle));
    expect(lightHtml).toContain('data-testid="theme-toggle-btn"');
    expect(lightHtml).toContain('aria-pressed="false"');
    expect(lightHtml).toContain('Switch to Dark Mode');

    applyTheme('dark', { persist: false });
    const darkHtml = renderToStaticMarkup(createElement(ThemeToggle));
    expect(darkHtml).toContain('aria-pressed="true"');
    expect(darkHtml).toContain('Switch to Light Mode');
  });
});
