import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanText, detectImageType, isAllowedExtension } from './validators.js';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_BODY_BYTES = 8 * 1024 * 1024;

// Checks and stores one picture sent as { filename, data_base64 }.
// Returns { url } or { error, status }.
export function saveUploadedImage(uploadsDir, body) {
  const filename = cleanText(body?.filename, 140);
  let b64 = typeof body?.data_base64 === 'string' ? body.data_base64.trim() : '';
  const commaIdx = b64.indexOf(',');
  if (b64.startsWith('data:') && commaIdx !== -1) {
    b64 = b64.slice(commaIdx + 1);
  }
  if (!filename || !b64) {
    return { status: 400, error: 'Image filename and base64 payload are required.' };
  }

  const buf = Buffer.from(b64, 'base64');
  if (buf.length === 0) return { status: 400, error: 'Empty image file.' };
  if (buf.length > MAX_UPLOAD_BYTES) return { status: 413, error: 'Image exceeds the 5 MB file size limit.' };

  const detected = detectImageType(buf);
  if (!detected || !isAllowedExtension(filename, detected)) {
    return { status: 400, error: 'Invalid image file. Only genuine JPEG, PNG, or WebP files up to 5 MB are allowed.' };
  }

  fs.mkdirSync(uploadsDir, { recursive: true });
  const storedName = `${crypto.randomUUID()}.${detected}`;
  fs.writeFileSync(path.join(uploadsDir, storedName), buf);
  return { url: `/uploads/${storedName}` };
}

export function deleteUploadedImage(uploadsDir, url) {
  if (!url || !url.startsWith('/uploads/')) return;
  try {
    fs.unlinkSync(path.join(uploadsDir, path.basename(url)));
  } catch {
    // ignore missing file
  }
}
