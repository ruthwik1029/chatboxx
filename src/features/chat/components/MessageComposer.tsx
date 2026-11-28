import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { FileText, Paperclip, Send, Smile, X } from 'lucide-react';
import { formatFileSize } from '@/shared/lib/formatters';
import { isImageMime, MAX_MESSAGE_LENGTH, validateAttachmentFile } from '@/shared/lib/validators';
import { EmojiPickerPopover } from './EmojiPickerPopover';

interface PendingFile {
  id: string;
  file: File;
  previewUrl?: string;
}

export function MessageComposer({
  disabled = false,
  onSend,
  onTyping,
  onStopTyping,
}: {
  disabled?: boolean;
  onSend: (text: string, files: File[]) => Promise<void> | void;
  onTyping?: () => void;
  onStopTyping?: () => void;
}) {
  const [text, setText] = useState('');
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const emojiWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (emojiWrapperRef.current && !emojiWrapperRef.current.contains(e.target as Node)) {
        setEmojiOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const chosen = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (chosen.length === 0) return;

    const next: PendingFile[] = [];
    for (const file of chosen) {
      const err = validateAttachmentFile(file);
      if (err) {
        setFileError(err);
        continue;
      }
      next.push({
        id: crypto.randomUUID(),
        file,
        previewUrl: isImageMime(file.type) ? URL.createObjectURL(file) : undefined,
      });
    }

    if (next.length > 0) {
      setPendingFiles((prev) => [...prev, ...next].slice(0, 5));
    }
  };

  const removePendingFile = (id: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleEmojiSelect = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => (prev + emoji).slice(0, MAX_MESSAGE_LENGTH));
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = (text.slice(0, start) + emoji + text.slice(end)).slice(0, MAX_MESSAGE_LENGTH);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = Math.min(start + emoji.length, MAX_MESSAGE_LENGTH);
      el.setSelectionRange(pos, pos);
    });
  };

  const submit = async () => {
    if (disabled || sending) return;
    const cleanText = text.trim();
    if (!cleanText && pendingFiles.length === 0) return;

    const filesToSend = pendingFiles.map((p) => p.file);
    pendingFiles.forEach((p) => {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    });

    setText('');
    setPendingFiles([]);
    setFileError(null);
    setEmojiOpen(false);
    onStopTyping?.();
    setSending(true);

    try {
      await onSend(cleanText, filesToSend);
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const canSend = (text.trim().length > 0 || pendingFiles.length > 0) && !disabled && !sending;

  return (
    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-3 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-2">
        {fileError && (
          <div
            role="alert"
            className="animate-page-in flex items-center justify-between rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <span>{fileError}</span>
            <button type="button" onClick={() => setFileError(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {pendingFiles.length > 0 && (
          <div className="flex flex-wrap gap-2 pb-1">
            {pendingFiles.map((item) => (
              <div
                key={item.id}
                className="animate-modal-in group relative flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-1.5 pr-7"
              >
                {item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="h-10 w-10 rounded object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 items-center justify-center rounded bg-[var(--bg-elevated)]">
                    <FileText className="h-4 w-4 text-[var(--text-secondary)]" />
                  </div>
                )}
                <div className="max-w-[140px]">
                  <p className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                    {item.file.name}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    {formatFileSize(item.file.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removePendingFile(item.id)}
                  aria-label={`Remove ${item.file.name}`}
                  className="absolute right-1 top-1 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="relative flex items-end gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 transition-colors focus-within:border-[var(--border-strong)]">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,.pdf,.txt,.zip,.docx"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            disabled={disabled || sending}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach file"
            title="Attach image or document"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <div ref={emojiWrapperRef} className="relative">
            <button
              type="button"
              disabled={disabled || sending}
              onClick={() => setEmojiOpen((prev) => !prev)}
              aria-label="Open emoji picker"
              title="Emoji"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <Smile className="h-4 w-4" />
            </button>
            {emojiOpen && (
              <div className="absolute bottom-11 left-0 z-30">
                <EmojiPickerPopover onSelect={handleEmojiSelect} />
              </div>
            )}
          </div>

          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            maxLength={MAX_MESSAGE_LENGTH}
            disabled={disabled}
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value.trim()) {
                onTyping?.();
              } else {
                onStopTyping?.();
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder="Message…"
            aria-label="Message input"
            className="max-h-32 min-h-[32px] flex-1 resize-none bg-transparent py-1.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {text.length > 3500 && (
            <span className="font-mono-id self-center px-1 text-[10px] text-[var(--text-muted)]">
              {text.length}/{MAX_MESSAGE_LENGTH}
            </span>
          )}

          <button
            type="button"
            disabled={!canSend}
            onClick={() => void submit()}
            aria-label="Send message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] transition-all duration-150 hover:bg-[var(--btn-primary-hover)] active:scale-95 disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

