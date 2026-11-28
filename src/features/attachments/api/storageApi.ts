import { sanitizeFileName } from '@/shared/lib/validators';

export const ATTACHMENT_BUCKET = 'chat-attachments';

interface CachedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedUrl>();

export function buildAttachmentPath({
  conversationId,
  senderId,
  messageId,
  attachmentId,
  fileName,
}: {
  conversationId: string;
  senderId: string;
  messageId: string;
  attachmentId: string;
  fileName: string;
}): string {
  return `${conversationId}/${senderId}/${messageId}/${attachmentId}_${sanitizeFileName(fileName)}`;
}

export async function uploadAttachmentWithProgress({
  file,
  storagePath,
  onProgress,
}: {
  file: File;
  storagePath: string;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const conversationId = storagePath.split('/')[0];
  const res = await fetch('/api/attachments', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversationId,
      storagePath,
      mimeType: file.type || 'application/octet-stream',
      fileSize: file.size,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.signedUrl) {
    throw new Error(data.error || 'Unable to initiate file upload.');
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', data.signedUrl, true);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'false');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Upload failed with status ${xhr.status}.`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during file upload.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(file);
  });
}

export async function deleteStorageObject(storagePath: string): Promise<void> {
  await fetch('/api/attachments', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', storagePath }),
  });
}

export async function getSignedAttachmentUrl(storagePath: string): Promise<string> {
  const cached = signedUrlCache.get(storagePath);
  const now = Date.now();
  if (cached && cached.expiresAt > now + 30_000) {
    return cached.url;
  }

  const qs = new URLSearchParams({ path: storagePath });
  const res = await fetch(`/api/attachments?${qs.toString()}`, { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.signedUrl) {
    throw new Error(data.error || 'Unable to authorize attachment access.');
  }

  signedUrlCache.set(storagePath, {
    url: data.signedUrl,
    expiresAt: now + 300_000,
  });

  return data.signedUrl as string;
}
