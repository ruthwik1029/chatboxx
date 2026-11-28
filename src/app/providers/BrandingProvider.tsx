import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppBranding, BrandMarkStyle } from '@/shared/types/domain';

export const DEFAULT_BRANDING: AppBranding = {
  app_name: 'LOOP CHAT',
  welcome_title: 'LOOP CHAT',
  welcome_subtitle: 'Private, minimal, real-time messaging.',
  brand_mark_style: 'dot',
  default_theme: 'dark',
  primary_color: '#FAFAFA',
  secondary_text_color: '#A1A1AA',
  accent_color: '#D4D4D8',
  bg_color: '#050505',
  surface_color: '#0C0C0E',
  elevated_surface_color: '#141417',
  border_color: '#1F1F24',
};

interface BrandingContextValue {
  branding: AppBranding;
  loading: boolean;
  refreshBranding: () => Promise<void>;
}

const BrandingContext = createContext<BrandingContextValue>({
  branding: DEFAULT_BRANDING,
  loading: false,
  refreshBranding: async () => {},
});

function normalizeBranding(row: Record<string, unknown>): AppBranding {
  const mark = row.brand_mark_style as BrandMarkStyle;
  return {
    app_name: typeof row.app_name === 'string' && row.app_name ? row.app_name : DEFAULT_BRANDING.app_name,
    welcome_title:
      typeof row.welcome_title === 'string' && row.welcome_title
        ? row.welcome_title
        : DEFAULT_BRANDING.welcome_title,
    welcome_subtitle:
      typeof row.welcome_subtitle === 'string' && row.welcome_subtitle
        ? row.welcome_subtitle
        : DEFAULT_BRANDING.welcome_subtitle,
    brand_mark_style: ['dot', 'square', 'ring', 'monogram'].includes(mark) ? mark : 'dot',
    default_theme: row.default_theme === 'light' ? 'light' : 'dark',
    primary_color: typeof row.primary_color === 'string' ? row.primary_color : DEFAULT_BRANDING.primary_color,
    secondary_text_color:
      typeof row.secondary_text_color === 'string'
        ? row.secondary_text_color
        : DEFAULT_BRANDING.secondary_text_color,
    accent_color: typeof row.accent_color === 'string' ? row.accent_color : DEFAULT_BRANDING.accent_color,
    bg_color: typeof row.bg_color === 'string' ? row.bg_color : DEFAULT_BRANDING.bg_color,
    surface_color: typeof row.surface_color === 'string' ? row.surface_color : DEFAULT_BRANDING.surface_color,
    elevated_surface_color:
      typeof row.elevated_surface_color === 'string'
        ? row.elevated_surface_color
        : DEFAULT_BRANDING.elevated_surface_color,
    border_color: typeof row.border_color === 'string' ? row.border_color : DEFAULT_BRANDING.border_color,
  };
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<AppBranding>(DEFAULT_BRANDING);
  const [loading, setLoading] = useState(true);

  const fetchBranding = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/manage?resource=settings', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (data?.settings) {
          setBranding(normalizeBranding(data.settings as Record<string, unknown>));
        }
      }
    } catch {
      // Fallback gracefully to DEFAULT_BRANDING
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchBranding();
  }, [fetchBranding]);

  useEffect(() => {
    document.title = branding.app_name;
  }, [branding.app_name]);

  return (
    <BrandingContext.Provider value={{ branding, loading, refreshBranding: fetchBranding }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
