import { useState } from 'react';
import { useBranding } from '@/app/providers/BrandingProvider';
import type { BrandMarkStyle } from '@/shared/types/domain';

export function BrandGlyph({
  style,
  appName,
}: {
  style: BrandMarkStyle;
  appName: string;
}) {
  if (style === 'square') {
    return <span className="h-2 w-2 rounded-[2px] bg-[var(--text-primary)]" />;
  }
  if (style === 'ring') {
    return <span className="h-2.5 w-2.5 rounded-full border-2 border-[var(--text-primary)]" />;
  }
  if (style === 'monogram') {
    return (
      <span className="font-mono-id text-[10px] font-semibold text-[var(--text-primary)]">
        {appName.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return <span className="h-2 w-2 rounded-full bg-[var(--text-primary)]" />;
}

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const { branding } = useBranding();
  const [taps, setTaps] = useState(0);
  const [whisper, setWhisper] = useState(false);

  const handleTap = () => {
    const next = taps + 1;
    if (next >= 5) {
      setTaps(0);
      setWhisper(true);
      window.setTimeout(() => setWhisper(false), 2600);
    } else {
      setTaps(next);
    }
  };

  const textSize =
    size === 'lg' ? 'text-lg tracking-[0.18em]' : size === 'sm' ? 'text-xs tracking-[0.16em]' : 'text-sm tracking-[0.16em]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <button
        type="button"
        onClick={handleTap}
        className="group inline-flex items-center gap-2.5 text-left focus:outline-none"
        title={branding.app_name}
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] transition-transform duration-300 group-hover:rotate-90">
          <BrandGlyph style={branding.brand_mark_style} appName={branding.app_name} />
        </span>
        <span className={`font-semibold uppercase text-[var(--text-primary)] ${textSize}`}>
          {branding.app_name}
        </span>
      </button>
      {whisper && (
        <span className="animate-page-in font-mono-id text-[10px] text-[var(--text-muted)]">
          // signal clean
        </span>
      )}
    </div>
  );
}
