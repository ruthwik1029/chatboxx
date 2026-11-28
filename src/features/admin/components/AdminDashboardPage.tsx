import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BarChart3,
  Check,
  LayoutDashboard,
  Loader2,
  LogOut,
  Palette,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sparkles,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useAuth } from '@/app/providers/AuthProvider';
import { DEFAULT_BRANDING, useBranding } from '@/app/providers/BrandingProvider';
import { useTheme } from '@/app/providers/ThemeProvider';
import { Avatar } from '@/shared/components/Avatar';
import { BrandGlyph } from '@/shared/components/BrandMark';
import { ThemeToggle } from '@/shared/components/ThemeToggle';
import { isValidHexColor } from '@/shared/lib/validators';
import type { AdminStats, AdminUserRecord, AppBranding, BrandMarkStyle } from '@/shared/types/domain';
import {
  fetchAdminStats,
  fetchAdminUsers,
  setAdminUserSuspended,
  updateAppSettings,
} from '../api/adminApi';

type AdminSection = 'overview' | 'branding' | 'appearance' | 'users' | 'platform' | 'analytics';

const NAV_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'branding', label: 'Branding', icon: Sparkles },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'platform', label: 'Platform', icon: Settings },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

const MONOCHROME_SWATCHES = [
  '#000000',
  '#050505',
  '#0C0C0E',
  '#141417',
  '#1F1F24',
  '#2E2E36',
  '#52525B',
  '#A1A1AA',
  '#D4D4D8',
  '#FAFAFA',
  '#FFFFFF',
];

const MARK_STYLES: Array<{ id: BrandMarkStyle; label: string }> = [
  { id: 'dot', label: 'Dot' },
  { id: 'square', label: 'Square' },
  { id: 'ring', label: 'Ring' },
  { id: 'monogram', label: 'Monogram' },
];

export function AdminDashboardPage() {
  const { profile, logoutAdmin } = useAuth();
  const { branding, refreshBranding } = useBranding();
  const { theme, hasUserOverride, resetToDefaultTheme } = useTheme();

  const [section, setSection] = useState<AdminSection>('overview');
  const [draft, setDraft] = useState<AppBranding>(branding);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<AdminUserRecord | null>(null);
  const [mutatingUserId, setMutatingUserId] = useState<string | null>(null);

  useEffect(() => {
    setDraft(branding);
  }, [branding]);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const data = await fetchAdminStats();
      setStats(data);
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : 'Unable to load statistics.');
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async (searchTerm = '') => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const list = await fetchAdminUsers(searchTerm);
      setUsers(list);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setUsersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
    void loadUsers();
  }, [loadStats, loadUsers]);

  const handleSaveSettings = async (patch: Partial<AppBranding>) => {
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      await updateAppSettings(patch, profile?.id);
      await refreshBranding();
      setSaveMessage('Settings published.');
      window.setTimeout(() => setSaveMessage(null), 2500);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleUserSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void loadUsers(userSearch);
  };

  const handleToggleSuspend = async (user: AdminUserRecord) => {
    const suspend = !user.deleted_at;
    setMutatingUserId(user.id);
    setUsersError(null);
    try {
      await setAdminUserSuspended(user.id, suspend);
      await Promise.all([loadUsers(userSearch), loadStats()]);
      if (selectedUser?.id === user.id) {
        setSelectedUser({
          ...user,
          deleted_at: suspend ? new Date().toISOString() : null,
        });
      }
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setMutatingUserId(null);
    }
  };

  const maxDailyCount = Math.max(1, ...(stats?.daily_registrations.map((d) => d.count) ?? [1]));

  return (
    <div className="flex min-h-full flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            to="/chat"
            aria-label="Back to chat"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-primary)]">
              {branding.app_name} · Admin
            </h1>
            <p className="font-mono-id text-[10px] text-[var(--text-muted)]">
              {profile ? `@${profile.user_id}` : 'Administrator Session'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {saveMessage && (
            <span className="animate-page-in inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--text-primary)]">
              <Check className="h-3 w-3" />
              {saveMessage}
            </span>
          )}
          <ThemeToggle compact />
          <button
            type="button"
            onClick={() => void logoutAdmin()}
            aria-label="Sign out admin"
            title="Sign out admin"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:flex-row">
        {/* Admin Navigation */}
        <nav aria-label="Admin sections" className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setSaveError(null);
                }}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content */}
        <main className="animate-page-in min-w-0 flex-1 space-y-6">
          {saveError && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]"
            >
              {saveError}
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <section className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">Platform Overview</h2>
                  <p className="text-xs text-[var(--text-muted)]">Real-time database aggregates.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadStats()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <RefreshCw className={`h-3 w-3 ${statsLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {statsError ? (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-xs text-[var(--text-secondary)]">
                  {statsError}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      { label: 'Total users', value: stats?.total_users ?? 0 },
                      { label: 'Active users', value: stats?.active_users ?? 0 },
                      { label: 'Suspended', value: stats?.suspended_users ?? 0 },
                      { label: 'Conversations', value: stats?.total_conversations ?? 0 },
                      { label: 'Messages', value: stats?.total_messages ?? 0 },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                      >
                        <p className="text-[11px] text-[var(--text-muted)]">{stat.label}</p>
                        <p className="font-mono-id mt-1.5 text-xl font-semibold text-[var(--text-primary)]">
                          {statsLoading ? '—' : stat.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <h3 className="text-xs font-medium text-[var(--text-primary)]">
                        Registrations (Last 7 days)
                      </h3>
                      <span className="font-mono-id text-[11px] text-[var(--text-muted)]">
                        +{stats?.recent_registrations_7d ?? 0} total
                      </span>
                    </div>
                    <div className="flex h-28 items-end gap-2">
                      {(stats?.daily_registrations ?? []).map((day) => {
                        const pct = Math.max(6, Math.round((day.count / maxDailyCount) * 100));
                        return (
                          <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                            <span className="font-mono-id text-[10px] text-[var(--text-muted)]">
                              {day.count}
                            </span>
                            <div className="flex h-16 w-full items-end">
                              <div
                                className="w-full rounded-t bg-[var(--text-secondary)] transition-all duration-300"
                                style={{ height: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono-id text-[9px] text-[var(--text-muted)]">
                              {day.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* BRANDING */}
          {section === 'branding' && (
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div>
                  <h2 className="text-sm font-semibold">Application Branding</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Dynamically updates title, auth screens, and chat headers.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="brand-app-name" className="block text-xs font-medium text-[var(--text-secondary)]">
                    Application name
                  </label>
                  <input
                    id="brand-app-name"
                    type="text"
                    maxLength={40}
                    value={draft.app_name}
                    onChange={(e) => setDraft({ ...draft, app_name: e.target.value })}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="brand-welcome-title" className="block text-xs font-medium text-[var(--text-secondary)]">
                    Welcome title
                  </label>
                  <input
                    id="brand-welcome-title"
                    type="text"
                    maxLength={80}
                    value={draft.welcome_title}
                    onChange={(e) => setDraft({ ...draft, welcome_title: e.target.value })}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="brand-welcome-sub" className="block text-xs font-medium text-[var(--text-secondary)]">
                    Welcome subtitle
                  </label>
                  <textarea
                    id="brand-welcome-sub"
                    rows={2}
                    maxLength={160}
                    value={draft.welcome_subtitle}
                    onChange={(e) => setDraft({ ...draft, welcome_subtitle: e.target.value })}
                    className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[var(--text-secondary)]">
                    Brand mark style
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {MARK_STYLES.map((ms) => (
                      <button
                        key={ms.id}
                        type="button"
                        onClick={() => setDraft({ ...draft, brand_mark_style: ms.id })}
                        className={`flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 text-[11px] transition-colors ${
                          draft.brand_mark_style === ms.id
                            ? 'border-[var(--text-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)]">
                          <BrandGlyph style={ms.id} appName={draft.app_name || 'L'} />
                        </span>
                        <span>{ms.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={saving || !draft.app_name.trim()}
                    onClick={() =>
                      void handleSaveSettings({
                        app_name: draft.app_name.trim(),
                        welcome_title: draft.welcome_title.trim(),
                        welcome_subtitle: draft.welcome_subtitle.trim(),
                        brand_mark_style: draft.brand_mark_style,
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 py-2 text-xs font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Publish branding</span>
                  </button>
                </div>
              </div>

              {/* Live Branding Preview */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <p className="font-mono-id mb-4 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Live Preview
                </p>
                <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center">
                  <div className="mb-5 inline-flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)]">
                      <BrandGlyph style={draft.brand_mark_style} appName={draft.app_name || 'L'} />
                    </span>
                    <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-primary)]">
                      {draft.app_name || 'LOOP CHAT'}
                    </span>
                  </div>
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">
                    {draft.welcome_title || draft.app_name}
                  </h3>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {draft.welcome_subtitle}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* APPEARANCE */}
          {section === 'appearance' && (
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold">Monochromatic Appearance</h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Configure dark-mode surface and text tokens.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, ...DEFAULT_BRANDING })}
                    className="text-[11px] text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--text-primary)]"
                  >
                    Reset defaults
                  </button>
                </div>

                {(
                  [
                    ['primary_color', 'Primary text'],
                    ['secondary_text_color', 'Secondary text'],
                    ['bg_color', 'Canvas background'],
                    ['surface_color', 'Surface'],
                    ['elevated_surface_color', 'Elevated surface'],
                    ['border_color', 'Border'],
                    ['accent_color', 'Accent / primary button'],
                  ] as Array<[keyof AppBranding, string]>
                ).map(([key, label]) => {
                  const val = draft[key] as string;
                  const valid = isValidHexColor(val);
                  return (
                    <div key={key} className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor={`color-${key}`} className="text-xs text-[var(--text-secondary)]">
                          {label}
                        </label>
                        <div className="flex items-center gap-2">
                          <span
                            className="h-4 w-4 rounded border border-[var(--border-strong)]"
                            style={{ backgroundColor: valid ? val : 'transparent' }}
                          />
                          <input
                            id={`color-${key}`}
                            type="text"
                            maxLength={7}
                            value={val}
                            onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                            className="font-mono-id w-24 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {MONOCHROME_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setDraft({ ...draft, [key]: hex })}
                            title={hex}
                            aria-label={`${label} ${hex}`}
                            className={`h-4 w-4 rounded-sm border transition-transform hover:scale-110 ${
                              val.toUpperCase() === hex ? 'border-[var(--text-primary)]' : 'border-[var(--border-subtle)]'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void handleSaveSettings({
                        primary_color: draft.primary_color,
                        secondary_text_color: draft.secondary_text_color,
                        bg_color: draft.bg_color,
                        surface_color: draft.surface_color,
                        elevated_surface_color: draft.elevated_surface_color,
                        border_color: draft.border_color,
                        accent_color: draft.accent_color,
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 py-2 text-xs font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Save appearance</span>
                  </button>
                </div>
              </div>

              {/* Live Appearance Preview */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <p className="font-mono-id mb-4 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Token Preview
                </p>
                <div
                  className="space-y-3 rounded-xl border p-5"
                  style={{
                    backgroundColor: draft.bg_color,
                    borderColor: draft.border_color,
                    color: draft.primary_color,
                  }}
                >
                  <div
                    className="rounded-lg border p-3"
                    style={{ backgroundColor: draft.surface_color, borderColor: draft.border_color }}
                  >
                    <p className="text-xs font-medium" style={{ color: draft.primary_color }}>
                      Incoming message bubble
                    </p>
                    <p className="mt-0.5 text-[11px]" style={{ color: draft.secondary_text_color }}>
                      Secondary metadata & timestamps
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <span
                      className="rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={{
                        backgroundColor: draft.accent_color,
                        color: draft.bg_color,
                      }}
                    >
                      Outgoing / Primary Action
                    </span>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* USER MANAGEMENT */}
          {section === 'users' && (
            <section className="space-y-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-sm font-semibold">User Management</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Search accounts, inspect status, and suspend or reactivate access.
                  </p>
                </div>
                <form onSubmit={handleUserSearchSubmit} className="flex gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Filter username…"
                      aria-label="Filter users"
                      className="font-mono-id rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                  >
                    Search
                  </button>
                </form>
              </div>

              {usersError && (
                <div role="alert" className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
                  {usersError}
                </div>
              )}

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-2">
                  {usersLoading ? (
                    <div className="flex h-40 items-center justify-center text-xs text-[var(--text-muted)]">
                      <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                  ) : users.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                      No matching users found.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {users.map((u) => {
                        const suspended = Boolean(u.deleted_at);
                        return (
                          <div
                            key={u.id}
                            onClick={() => setSelectedUser(u)}
                            className={`flex cursor-pointer items-center justify-between px-4 py-3 transition-colors hover:bg-[var(--bg-hover)] ${
                              selectedUser?.id === u.id ? 'bg-[var(--bg-active)]' : ''
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Avatar username={u.user_id} size="sm" />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {u.display_name || u.user_id}
                                </p>
                                <p className="font-mono-id truncate text-[10px] text-[var(--text-muted)]">
                                  @{u.user_id} · {u.role}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`font-mono-id rounded px-2 py-0.5 text-[10px] ${
                                suspended
                                  ? 'border border-[var(--border-strong)] text-[var(--text-muted)]'
                                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                              }`}
                            >
                              {suspended ? 'Suspended' : 'Active'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* User Details Inspector */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                  {selectedUser ? (
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Avatar username={selectedUser.user_id} size="lg" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {selectedUser.display_name || selectedUser.user_id}
                          </p>
                          <p className="font-mono-id text-xs text-[var(--text-muted)]">
                            @{selectedUser.user_id}
                          </p>
                        </div>
                      </div>

                      <dl className="space-y-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
                        <div className="flex justify-between">
                          <dt className="text-[var(--text-muted)]">Role</dt>
                          <dd className="font-mono-id">{selectedUser.role}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-[var(--text-muted)]">Status</dt>
                          <dd className="font-mono-id">
                            {selectedUser.deleted_at ? 'Suspended' : 'Active'}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-[var(--text-muted)]">Registered</dt>
                          <dd className="font-mono-id">
                            {new Date(selectedUser.created_at).toLocaleDateString()}
                          </dd>
                        </div>
                      </dl>

                      {selectedUser.id !== profile?.id && (
                        <button
                          type="button"
                          disabled={mutatingUserId === selectedUser.id}
                          onClick={() => void handleToggleSuspend(selectedUser)}
                          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
                        >
                          {mutatingUserId === selectedUser.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : selectedUser.deleted_at ? (
                            <UserCheck className="h-3.5 w-3.5" />
                          ) : (
                            <UserX className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {selectedUser.deleted_at ? 'Reactivate account' : 'Suspend account'}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex h-40 items-center justify-center text-center text-xs text-[var(--text-muted)]">
                      Select a user to inspect details.
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* PLATFORM SETTINGS */}
          {section === 'platform' && (
            <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div>
                <h2 className="text-sm font-semibold">Platform Theme & Security</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Control the default theme for new sessions. Manual user theme choices override this setting.
                </p>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div>
                  <p className="text-xs font-medium">Default application theme</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Current local theme: <span className="font-mono-id">{theme}</span>{' '}
                    {hasUserOverride ? '(user override active)' : '(following default)'}
                  </p>
                </div>
                <div className="flex gap-2">
                  {(['dark', 'light'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveSettings({ default_theme: mode })}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                        branding.default_theme === mode
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                          : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {hasUserOverride && (
                <button
                  type="button"
                  onClick={resetToDefaultTheme}
                  className="text-xs text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]"
                >
                  Clear my local theme override
                </button>
              )}

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <Shield className="h-3.5 w-3.5" />
                  <span>Server-Side Enforcement Active</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  All branding mutations, user suspensions, and statistics queries are gated by PostgreSQL <span className="font-mono-id">is_admin()</span> RLS policies and immutable role triggers.
                </p>
              </div>
            </section>
          )}

          {/* ANALYTICS */}
          {section === 'analytics' && (
            <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div>
                <h2 className="text-sm font-semibold">Platform Analytics</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Accurate engagement ratios derived from PostgreSQL aggregates.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                  <p className="text-[11px] text-[var(--text-muted)]">Active account rate</p>
                  <p className="font-mono-id mt-1 text-lg font-semibold">
                    {stats && stats.total_users > 0
                      ? `${Math.round((stats.active_users / stats.total_users) * 100)}%`
                      : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                  <p className="text-[11px] text-[var(--text-muted)]">Avg messages / conversation</p>
                  <p className="font-mono-id mt-1 text-lg font-semibold">
                    {stats && stats.total_conversations > 0
                      ? (stats.total_messages / stats.total_conversations).toFixed(1)
                      : '0.0'}
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                  <p className="text-[11px] text-[var(--text-muted)]">7-day new accounts</p>
                  <p className="font-mono-id mt-1 text-lg font-semibold">
                    {stats?.recent_registrations_7d ?? 0}
                  </p>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

