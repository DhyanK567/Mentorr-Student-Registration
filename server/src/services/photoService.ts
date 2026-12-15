import crypto from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { AppError } from '../utils/errors.js';

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_INPUT_PIXELS = 25_000_000;
const MAX_DIMENSION_PX = 1024;

export interface ProcessedPhoto {
  buffer: Buffer;
  filename: string;
  contentType: 'image/jpeg' | 'image/png';
}

/**
 * Validates photo bytes with file-type (JPEG/PNG only), decodes and re-encodes
 * with sharp (strips EXIF/GPS metadata, caps dimensions at 1024x1024, guards
 * against decompression bombs), and assigns a random UUID filename.
 */
export async function processUploadedPhoto(rawBuffer: Buffer): Promise<ProcessedPhoto> {
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new AppError('VALIDATION_ERROR', 400, 'Profile photo is required.', {
      photo: 'Profile photo is required.',
    });
  }

  if (rawBuffer.length > MAX_PHOTO_BYTES) {
    throw new AppError('VALIDATION_ERROR', 400, 'File exceeds 2 MB. Try a smaller image.', {
      photo: 'File exceeds 2 MB. Try a smaller image.',
    });
  }

  const detected = await fileTypeFromBuffer(rawBuffer);
  if (!detected || (detected.mime !== 'image/jpeg' && detected.mime !== 'image/png')) {
    throw new AppError('VALIDATION_ERROR', 400, 'Only valid JPG and PNG images are allowed.', {
      photo: 'Only valid JPG and PNG images are allowed.',
    });
  }

  try {
    const pipeline = sharp(rawBuffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize(MAX_DIMENSION_PX, MAX_DIMENSION_PX, {
        fit: 'inside',
        withoutEnlargement: true,
      });

    if (detected.mime === 'image/png') {
      const buffer = await pipeline.png({ compressionLevel: 9 }).toBuffer();
      return {
        buffer,
        filename: `${crypto.randomUUID()}.png`,
        contentType: 'image/png',
      };
    }

    const buffer = await pipeline.jpeg({ quality: 88 }).toBuffer();
    return {
      buffer,
      filename: `${crypto.randomUUID()}.jpg`,
      contentType: 'image/jpeg',
    };
  } catch {
    throw new AppError('VALIDATION_ERROR', 400, 'Only valid JPG and PNG images are allowed.', {
      photo: 'Only valid JPG and PNG images are allowed.',
    });
  }
}
