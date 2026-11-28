import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { ThemeMode } from '@/shared/types/domain';
import { useBranding } from './BrandingProvider';

export const THEME_STORAGE_KEY = 'loopchat_theme';

interface ThemeContextValue {
  theme: ThemeMode;
  hasUserOverride: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  resetToDefaultTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  hasUserOverride: false,
  setTheme: () => {},
  toggleTheme: () => {},
  resetToDefaultTheme: () => {},
});

const DARK_CSS_KEYS = [
  '--bg-canvas',
  '--bg-surface',
  '--bg-elevated',
  '--border-subtle',
  '--text-primary',
  '--text-secondary',
  '--btn-primary-bg',
];

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { branding } = useBranding();

  const [hasUserOverride, setHasUserOverride] = useState<boolean>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' || saved === 'dark';
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return 'dark';
  });

  useEffect(() => {
    if (!hasUserOverride && branding.default_theme) {
      setThemeState(branding.default_theme);
    }
  }, [hasUserOverride, branding.default_theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);

    if (theme === 'dark') {
      root.style.setProperty('--bg-canvas', branding.bg_color);
      root.style.setProperty('--bg-surface', branding.surface_color);
      root.style.setProperty('--bg-elevated', branding.elevated_surface_color);
      root.style.setProperty('--border-subtle', branding.border_color);
      root.style.setProperty('--text-primary', branding.primary_color);
      root.style.setProperty('--text-secondary', branding.secondary_text_color);
      root.style.setProperty('--btn-primary-bg', branding.accent_color);
    } else {
      for (const key of DARK_CSS_KEYS) {
        root.style.removeProperty(key);
      }
    }
  }, [theme, branding]);

  const setTheme = (mode: ThemeMode) => {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
    setHasUserOverride(true);
    setThemeState(mode);
  };

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const resetToDefaultTheme = () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    setHasUserOverride(false);
    setThemeState(branding.default_theme);
  };

  return (
    <ThemeContext.Provider value={{ theme, hasUserOverride, setTheme, toggleTheme, resetToDefaultTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
