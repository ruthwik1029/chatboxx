import { describe, expect, it } from 'vitest';
import {
  MAX_DOCUMENT_BYTES,
  MAX_IMAGE_BYTES,
  sanitizeFileName,
  validateAttachmentFile,
  validatePassword,
  validateUsername,
} from '../validators';

describe('validators', () => {
  it('accepts valid usernames', () => {
    expect(validateUsername('alice_01')).toBeNull();
    expect(validateUsername('LoopUser')).toBeNull();
  });

  it('rejects invalid or reserved usernames', () => {
    expect(validateUsername('')).toBeTruthy();
    expect(validateUsername('ab')).toBeTruthy();
    expect(validateUsername('bad user!')).toBeTruthy();
    expect(validateUsername('admin')).toBeTruthy();
  });

  it('validates password length', () => {
    expect(validatePassword('1234567')).toBeTruthy();
    expect(validatePassword('securepass123')).toBeNull();
  });

  it('validates image and document attachment limits and MIME types', () => {
    const validImg = new File(['abc'], 'photo.png', { type: 'image/png' });
    expect(validateAttachmentFile(validImg)).toBeNull();

    const oversizedImg = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'huge.jpg', { type: 'image/jpeg' });
    expect(validateAttachmentFile(oversizedImg)).toMatch(/10 MB/i);

    const validPdf = new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' });
    expect(validateAttachmentFile(validPdf)).toBeNull();

    const oversizedDoc = new File([new Uint8Array(10)], 'big.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversizedDoc, 'size', { value: MAX_DOCUMENT_BYTES + 1 });
    expect(validateAttachmentFile(oversizedDoc)).toMatch(/25 MB/i);

    const svgFile = new File(['<svg/>'], 'xss.svg', { type: 'image/svg+xml' });
    expect(validateAttachmentFile(svgFile)).toMatch(/unsupported file type/i);
  });

  it('sanitizes unsafe attachment filenames', () => {
    expect(sanitizeFileName('my report (final)!.pdf')).toBe('my_report_final_.pdf');
  });
});
