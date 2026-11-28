import { Download, X } from 'lucide-react';

export function AttachmentPreviewModal({
  imageUrl,
  fileName,
  onClose,
}: {
  imageUrl: string | null;
  fileName: string;
  onClose: () => void;
}) {
  if (!imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in relative flex max-h-[90vh] max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
          <span className="truncate text-xs font-medium text-[var(--text-primary)]">{fileName}</span>
          <div className="flex items-center gap-1.5">
            <a
              href={imageUrl}
              download={fileName}
              target="_blank"
              rel="noreferrer"
              aria-label="Download image"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Download className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-center overflow-auto bg-black p-2">
          <img src={imageUrl} alt={fileName} className="max-h-[78vh] max-w-full rounded object-contain" />
        </div>
      </div>
    </div>
  );
}

