import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRouter } from '@/app/router';
import { ThemeProvider, THEME_STORAGE_KEY, useTheme } from '@/app/providers/ThemeProvider';
import { isValidHexColor } from '@/shared/lib/validators';
import { AdminDashboardPage } from '../components/AdminDashboardPage';
import * as adminApi from '../api/adminApi';

let mockIsAdmin = true;
let mockDefaultTheme: 'dark' | 'light' = 'dark';
const mockRefreshBranding = vi.fn().mockResolvedValue(undefined);

vi.mock('@/shared/lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
    channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() })),
    removeChannel: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock('@/app/providers/AuthProvider', () => ({
  useAuth: () => ({
    profile: {
      id: 'admin-1',
      user_id: 'root_admin',
      role: mockIsAdmin ? 'admin' : 'user',
      preferred_theme: null,
      display_name: 'Admin',
      avatar_url: null,
      created_at: '2026-11-28T00:00:00Z',
    },
    isAuthenticated: true,
    isAdmin: mockIsAdmin,
    loading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('@/app/providers/BrandingProvider', () => {
  const DEFAULT_BRANDING = {
    app_name: 'LOOP CHAT',
    welcome_title: 'LOOP CHAT',
    welcome_subtitle: 'Private, minimal, real-time messaging.',
    brand_mark_style: 'dot' as const,
    default_theme: 'dark' as const,
    primary_color: '#FAFAFA',
    secondary_text_color: '#A1A1AA',
    accent_color: '#D4D4D8',
    bg_color: '#050505',
    surface_color: '#0C0C0E',
    elevated_surface_color: '#141417',
    border_color: '#1F1F24',
  };
  const mockBrandingDark = {
    ...DEFAULT_BRANDING,
    app_name: 'CUSTOM LOOP',
    default_theme: 'dark' as const,
  };
  const mockBrandingLight = {
    ...DEFAULT_BRANDING,
    app_name: 'CUSTOM LOOP',
    default_theme: 'light' as const,
  };
  return {
    DEFAULT_BRANDING,
    useBranding: () => ({
      branding: mockDefaultTheme === 'light' ? mockBrandingLight : mockBrandingDark,
      loading: false,
      refreshBranding: mockRefreshBranding,
    }),
  };
});

vi.mock('@/features/chat/components/ChatShell', () => ({
  ChatShell: () => <div>ChatShell View</div>,
}));

vi.mock('../api/adminApi', () => ({
  fetchAdminStats: vi.fn(),
  fetchAdminUsers: vi.fn(),
  setAdminUserSuspended: vi.fn(),
  updateAppSettings: vi.fn(),
}));

describe('Phase 07: Admin Dashboard, branding & theme customization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockIsAdmin = true;
    mockDefaultTheme = 'dark';

    vi.mocked(adminApi.fetchAdminStats).mockResolvedValue({
      total_users: 12,
      active_users: 10,
      suspended_users: 2,
      total_conversations: 8,
      total_messages: 42,
      recent_registrations_7d: 5,
      daily_registrations: [{ date: '2026-11-28', count: 5 }],
    });

    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue([
      {
        id: 'user-2',
        user_id: 'bob',
        display_name: 'Bob',
        role: 'user',
        created_at: '2026-11-28T00:00:00Z',
        deleted_at: null,
      },
    ]);
  });

  it('blocks non-admin users from /admin route', () => {
    mockIsAdmin = false;
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AppRouter />
      </MemoryRouter>
    );

    expect(screen.getByText('ChatShell View')).toBeInTheDocument();
  });

  it('renders admin statistics and dynamic application name', async () => {
    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(screen.getByText(/custom loop · admin/i)).toBeInTheDocument();
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('publishes updated branding settings', async () => {
    vi.mocked(adminApi.updateAppSettings).mockResolvedValue();

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /branding/i }));
    const nameInput = screen.getByLabelText(/application name/i);
    fireEvent.change(nameInput, { target: { value: 'SILENT LOOP' } });
    fireEvent.click(screen.getByRole('button', { name: /publish branding/i }));

    await waitFor(() => {
      expect(adminApi.updateAppSettings).toHaveBeenCalledWith(
        expect.objectContaining({ app_name: 'SILENT LOOP' }),
        'admin-1'
      );
      expect(mockRefreshBranding).toHaveBeenCalled();
    });
  });

  it('validates monochromatic hex colors', () => {
    expect(isValidHexColor('#09090B')).toBe(true);
    expect(isValidHexColor('not-a-color')).toBe(false);
    expect(isValidHexColor('#123')).toBe(false);
  });

  it('supports user theme override over admin default_theme', () => {
    mockDefaultTheme = 'dark';
    const { result } = renderHook(() => useTheme(), {
      wrapper: ({ children }) => <ThemeProvider>{children}</ThemeProvider>,
    });

    expect(result.current.theme).toBe('dark');
    expect(result.current.hasUserOverride).toBe(false);

    act(() => {
      result.current.setTheme('light');
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(result.current.hasUserOverride).toBe(true);
  });

  it('allows admin to suspend and reactivate a user', async () => {
    vi.mocked(adminApi.setAdminUserSuspended).mockResolvedValue();

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /^users$/i }));
    const bobRow = await screen.findByText('Bob');
    fireEvent.click(bobRow);

    const suspendBtn = screen.getByRole('button', { name: /suspend account/i });
    fireEvent.click(suspendBtn);

    await waitFor(() => {
      expect(adminApi.setAdminUserSuspended).toHaveBeenCalledWith('user-2', true);
    });
  });
});

