const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,24}$/;
const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'system',
  'support',
  'root',
  'null',
  'undefined',
  'me',
]);

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export function normalizeUsernameInput(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function validateUsername(raw: string): string | null {
  const trimmed = normalizeUsernameInput(raw);
  if (!trimmed) return 'Username is required.';
  if (!USERNAME_REGEX.test(trimmed)) {
    return 'Use 3–24 characters: letters, numbers, or underscores (optional @ prefix).';
  }
  if (RESERVED_USERNAMES.has(trimmed.toLowerCase())) {
    return 'This username is reserved.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  return null;
}

export function isImageMime(mime: string): boolean {
  return ALLOWED_IMAGE_MIMES.has(mime.toLowerCase());
}

export function validateAttachmentFile(file: File): string | null {
  const mime = file.type.toLowerCase();
  if (ALLOWED_IMAGE_MIMES.has(mime)) {
    if (file.size <= 0) return 'File is empty.';
    if (file.size > MAX_IMAGE_BYTES) return `${file.name} exceeds the 10 MB image limit.`;
    return null;
  }

  if (ALLOWED_DOCUMENT_MIMES.has(mime)) {
    if (file.size <= 0) return 'File is empty.';
    if (file.size > MAX_DOCUMENT_BYTES) return `${file.name} exceeds the 25 MB document limit.`;
    return null;
  }

  return `${file.name}: unsupported file type. Allowed: JPG, PNG, WEBP, GIF, PDF, TXT, ZIP, DOCX.`;
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return cleaned.slice(0, 120) || 'file';
}

export function isValidHexColor(value: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(value.trim());
}
