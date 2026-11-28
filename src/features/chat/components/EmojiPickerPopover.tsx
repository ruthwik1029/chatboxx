import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

interface EmojiEntry {
  char: string;
  name: string;
  category: 'Smileys' | 'Gestures' | 'Objects' | 'Symbols';
}

const EMOJI_CATALOG: EmojiEntry[] = [
  { char: '😀', name: 'grinning smile happy', category: 'Smileys' },
  { char: '😄', name: 'laugh smile joy', category: 'Smileys' },
  { char: '😅', name: 'sweat smile nervous', category: 'Smileys' },
  { char: '😂', name: 'tears joy laugh', category: 'Smileys' },
  { char: '🙂', name: 'slight smile', category: 'Smileys' },
  { char: '😉', name: 'wink', category: 'Smileys' },
  { char: '😊', name: 'blush smile', category: 'Smileys' },
  { char: '😍', name: 'heart eyes love', category: 'Smileys' },
  { char: '🤔', name: 'thinking hmm', category: 'Smileys' },
  { char: '😐', name: 'neutral face', category: 'Smileys' },
  { char: '😶', name: 'no mouth silent', category: 'Smileys' },
  { char: '🙄', name: 'eye roll', category: 'Smileys' },
  { char: '😴', name: 'sleeping tired', category: 'Smileys' },
  { char: '😎', name: 'sunglasses cool', category: 'Smileys' },
  { char: '🥳', name: 'party celebrate', category: 'Smileys' },
  { char: '😢', name: 'cry sad', category: 'Smileys' },
  { char: '👍', name: 'thumbs up ok yes', category: 'Gestures' },
  { char: '👎', name: 'thumbs down no', category: 'Gestures' },
  { char: '👋', name: 'wave hello bye', category: 'Gestures' },
  { char: '👏', name: 'clap applause', category: 'Gestures' },
  { char: '🙌', name: 'raised hands', category: 'Gestures' },
  { char: '🙏', name: 'pray thanks please', category: 'Gestures' },
  { char: '🤝', name: 'handshake deal', category: 'Gestures' },
  { char: '✌️', name: 'peace victory', category: 'Gestures' },
  { char: '🤞', name: 'crossed fingers luck', category: 'Gestures' },
  { char: '💪', name: 'muscle strong', category: 'Gestures' },
  { char: '🔥', name: 'fire hot lit', category: 'Objects' },
  { char: '✨', name: 'sparkles magic', category: 'Objects' },
  { char: '🎉', name: 'confetti party', category: 'Objects' },
  { char: '☕', name: 'coffee tea', category: 'Objects' },
  { char: '💻', name: 'laptop code work', category: 'Objects' },
  { char: '📱', name: 'phone mobile', category: 'Objects' },
  { char: '📎', name: 'paperclip attach', category: 'Objects' },
  { char: '🔒', name: 'lock private secure', category: 'Objects' },
  { char: '📌', name: 'pin', category: 'Objects' },
  { char: '📝', name: 'memo note', category: 'Objects' },
  { char: '❤️', name: 'heart love', category: 'Symbols' },
  { char: '🖤', name: 'black heart', category: 'Symbols' },
  { char: '🤍', name: 'white heart', category: 'Symbols' },
  { char: '✅', name: 'check done', category: 'Symbols' },
  { char: '❌', name: 'cross cancel no', category: 'Symbols' },
  { char: '⚡', name: 'lightning fast', category: 'Symbols' },
  { char: '💯', name: '100 hundred', category: 'Symbols' },
  { char: '♾️', name: 'infinity loop', category: 'Symbols' },
];

const RECENT_KEY = 'loopchat_recent_emojis';
const CATEGORIES = ['Frequent', 'Smileys', 'Gestures', 'Objects', 'Symbols'] as const;

function loadRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return ['👍', '🙂', '🔥', '🖤', '✅', '🙏'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 16) : [];
  } catch {
    return ['👍', '🙂', '🔥', '🖤', '✅', '🙏'];
  }
}

export function EmojiPickerPopover({
  onSelect,
}: {
  onSelect: (emoji: string) => void;
}) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('Frequent');
  const [search, setSearch] = useState('');
  const [recent, setRecent] = useState<string[]>(loadRecentEmojis);

  const visibleEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return EMOJI_CATALOG.filter((e) => e.name.includes(q)).map((e) => e.char);
    }
    if (category === 'Frequent') {
      return recent;
    }
    return EMOJI_CATALOG.filter((e) => e.category === category).map((e) => e.char);
  }, [category, recent, search]);

  const handlePick = (char: string) => {
    const nextRecent = [char, ...recent.filter((c) => c !== char)].slice(0, 16);
    setRecent(nextRecent);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecent));
    } catch {
      // Ignore storage quota errors
    }
    onSelect(char);
  };

  return (
    <div
      role="dialog"
      aria-label="Emoji picker"
      className="animate-modal-in w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 shadow-xl"
    >
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search emoji"
          aria-label="Search emoji"
          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
        />
      </div>

      {!search.trim() && (
        <div className="mb-2 flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] pb-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-medium transition-colors ${
                category === cat
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      <div className="grid max-h-44 grid-cols-8 gap-1 overflow-y-auto">
        {visibleEmojis.length === 0 ? (
          <p className="col-span-8 py-6 text-center text-[11px] text-[var(--text-muted)]">
            No matching emojis
          </p>
        ) : (
          visibleEmojis.map((char) => (
            <button
              key={char}
              type="button"
              onClick={() => handlePick(char)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-base transition-transform duration-100 hover:bg-[var(--bg-hover)] active:scale-90"
            >
              {char}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

