import jsQR from 'jsqr';

export const MAX_QR_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_QR_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const ALLOWED_QR_EXTENSIONS = /\.(png|jpe?g|webp)$/i;

/**
 * Validates an uploaded QR image file's type and size.
 * Returns an error message string or null if valid.
 */
export function validateQrImageFile(file: File): string | null {
  if (!file || file.size === 0) {
    return 'The selected file is empty. Please upload a PNG, JPG, JPEG, or WEBP QR code image.';
  }
  if (file.size > MAX_QR_IMAGE_BYTES) {
    return 'Image file exceeds 10 MB. Please upload a smaller QR code image.';
  }
  const hasAllowedMime = file.type ? ALLOWED_QR_MIME_TYPES.has(file.type.toLowerCase()) : false;
  const hasAllowedExt = ALLOWED_QR_EXTENSIONS.test(file.name);
  if (!hasAllowedMime && !hasAllowedExt) {
    return 'Unsupported file format. Please upload a PNG, JPG, JPEG, or WEBP image.';
  }
  return null;
}

/**
 * Decodes a QR code from raw ImageData using jsQR with both normal and inverted attempts.
 */
export function decodeQrFromImageData(imageData: ImageData): string | null {
  const code = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return code?.data?.trim() ? code.data : null;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to read image file.'));
    img.src = src;
  });
}

function renderAndDecode(
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  padding = 0,
): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth + padding * 2;
  canvas.height = targetHeight + padding * 2;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  if (padding > 0) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, padding, padding, targetWidth, targetHeight);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decodeQrFromImageData(imageData);
}

/**
 * Decodes a QR code locally from an uploaded image File (PNG, JPG, JPEG, WEBP).
 * Tries native/bounded scale first, then a white-padded pass for zero-margin QR screenshots.
 */
export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (naturalW <= 0 || naturalH <= 0) {
      throw new Error('Invalid image dimensions.');
    }

    const maxDim = 1400;
    const scale = Math.max(naturalW, naturalH) > maxDim
      ? maxDim / Math.max(naturalW, naturalH)
      : 1;
    const w = Math.max(1, Math.round(naturalW * scale));
    const h = Math.max(1, Math.round(naturalH * scale));

    // Pass 1: standard decode
    const direct = renderAndDecode(img, w, h, 0);
    if (direct) return direct;

    // Pass 2: add white quiet-zone padding (helps with tightly cropped QR screenshots)
    const pad = Math.max(24, Math.round(Math.min(w, h) * 0.1));
    const padded = renderAndDecode(img, w, h, pad);
    if (padded) return padded;

    // Pass 3: upscale small QR images (e.g., < 240px)
    if (Math.max(naturalW, naturalH) < 320) {
      const upScale = 480 / Math.max(naturalW, naturalH);
      const uw = Math.round(naturalW * upScale);
      const uh = Math.round(naturalH * upScale);
      const upscaled = renderAndDecode(img, uw, uh, 32);
      if (upscaled) return upscaled;
    }

    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
