import { useEffect, useState } from 'react';
import {
  getActiveTheme,
  initTheme,
  subscribeTheme,
  toggleTheme,
  type ThemeMode,
} from '../design/theme.js';

export interface ThemeToggleProps {
  className?: string;
  compact?: boolean;
  onChange?: (theme: ThemeMode) => void;
}

/**
 * Persistent Light / Dark Mode toggle control adhering to the 5-color brand palette.
 * Synchronizes across both React views and the StoryPlayer top bar via `src/design/theme.ts`.
 */
export function ThemeToggle({ className = '', compact = false, onChange }: ThemeToggleProps) {
  const [theme, setTheme] = useState<ThemeMode>(() => getActiveTheme());

  useEffect(() => {
    const initial = initTheme();
    setTheme(initial);
    return subscribeTheme((next) => {
      setTheme(next);
      onChange?.(next);
    });
  }, [onChange]);

  const isDark = theme === 'dark';
  const nextLabel = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';

  return (
    <button
      type="button"
      className={`fs-theme-toggle${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}
      data-testid="theme-toggle-btn"
      aria-pressed={isDark}
      aria-label={nextLabel}
      title={nextLabel}
      onClick={() => {
        toggleTheme();
      }}
    >
      <span className="fs-theme-toggle-icon" aria-hidden="true">
        {isDark ? (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2" />
            <path d="M12 20v2" />
            <path d="m4.93 4.93 1.41 1.41" />
            <path d="m17.66 17.66 1.41 1.41" />
            <path d="M2 12h2" />
            <path d="M20 12h2" />
            <path d="m6.34 17.66-1.41 1.41" />
            <path d="m19.07 4.93-1.41 1.41" />
          </svg>
        ) : (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </svg>
        )}
      </span>
      {!compact ? <span className="fs-theme-toggle-label">{isDark ? 'Light' : 'Dark'}</span> : null}
    </button>
  );
}

export default ThemeToggle;
