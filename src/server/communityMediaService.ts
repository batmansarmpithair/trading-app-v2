import fs from 'node:fs/promises';
import path from 'node:path';
import { getMediaRootDir } from './courseMediaService.ts';

const ALLOWED_COMMUNITY_IMAGE_MIMES = new Map<string, string>([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

function detectImageMagic(buffer: Buffer): '.png' | '.jpg' | '.webp' | '.gif' | null {
  if (buffer.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return '.png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return '.jpg';
  }
  // GIF: GIF87a / GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return '.gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return '.webp';
  }
  return null;
}

export function validateCommunityImageUpload(params: {
  mimeType: string;
  originalName: string;
  buffer: Buffer;
  maxImageMb?: number;
}): { ok: true; ext: string; mimeType: string } | { ok: false; error: string } {
  const maxMb = Math.min(15, Math.max(1, params.maxImageMb ?? 5));
  const maxBytes = maxMb * 1024 * 1024;
  const mime = params.mimeType.toLowerCase().trim();
  const baseName = path.basename(params.originalName || 'chart.png');
  const rawExt = path.extname(baseName).toLowerCase();

  if (params.buffer.byteLength === 0 || params.buffer.byteLength > maxBytes) {
    return {
      ok: false,
      error: `Image size must be between 1 byte and ${maxMb} MB.`,
    };
  }

  const extFromMime = ALLOWED_COMMUNITY_IMAGE_MIMES.get(mime);
  if (!extFromMime) {
    return {
      ok: false,
      error: 'Only PNG, JPEG, WebP, and GIF chart images are allowed.',
    };
  }

  if (
    rawExt &&
    !['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(rawExt)
  ) {
    return { ok: false, error: 'Unsupported image file extension.' };
  }

  const magicExt = detectImageMagic(params.buffer);
  if (!magicExt) {
    return {
      ok: false,
      error: 'Uploaded file is not a valid PNG, JPEG, WebP, or GIF image.',
    };
  }

  const normalizedMime =
    magicExt === '.png'
      ? 'image/png'
      : magicExt === '.jpg'
        ? 'image/jpeg'
        : magicExt === '.webp'
          ? 'image/webp'
          : 'image/gif';

  return { ok: true, ext: magicExt, mimeType: normalizedMime };
}

export async function saveCommunityMediaBuffer(params: {
  userId: string;
  assetId: string;
  ext: string;
  buffer: Buffer;
}): Promise<string> {
  const root = getMediaRootDir();
  const safeUser = params.userId.replace(/[^a-zA-Z0-9_-]/g, '') || 'user';
  const safeAsset = params.assetId.replace(/[^a-zA-Z0-9_-]/g, '');
  const storageKey = path.posix.join('community', safeUser, `${safeAsset}${params.ext}`);
  const fullPath = path.resolve(root, storageKey);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new Error('Invalid community media path.');
  }
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.buffer);
  return storageKey;
}

export function resolveCommunityMediaPath(storageKey: string): string | null {
  const root = getMediaRootDir();
  const fullPath = path.resolve(root, storageKey);
  if (!fullPath.startsWith(root + path.sep)) {
    return null;
  }
  return fullPath;
}
