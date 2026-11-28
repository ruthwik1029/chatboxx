import type { ReactNode } from 'react';
import { BrandMark } from '@/shared/components/BrandMark';
import { ThemeToggle } from '@/shared/components/ThemeToggle';
import { useBranding } from '@/app/providers/BrandingProvider';

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { branding } = useBranding();

  return (
    <div className="relative flex min-h-full flex-col justify-between bg-[var(--bg-canvas)] px-4 py-6 sm:px-6">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <BrandMark size="md" />
        <ThemeToggle />
      </header>

      <main className="animate-page-in mx-auto my-auto w-full max-w-[380px] py-12">
        <div className="mb-8 space-y-2">
          <p className="font-mono-id text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
            {branding.welcome_title}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {subtitle}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          {children}
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl items-center justify-between text-xs text-[var(--text-muted)]">
        <span>{branding.welcome_subtitle}</span>
        <span className="font-mono-id">1:1 · private</span>
      </footer>
    </div>
  );
}

