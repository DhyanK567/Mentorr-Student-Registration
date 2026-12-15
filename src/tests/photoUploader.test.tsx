import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { PhotoUploader } from '../components/ui/PhotoUploader';

describe('PhotoUploader security and URL revocation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects PDF files', async () => {
    const onError = vi.fn();
    const { container } = render(<PhotoUploader onValidationError={onError} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'doc.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(input, { target: { files: [pdf] } });

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith('Only valid JPG and PNG images are allowed.');
    });
  });

  it('rejects files larger than 2 MB', async () => {
    const onError = vi.fn();
    const { container } = render(<PhotoUploader onValidationError={onError} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const bigFile = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(input, { target: { files: [bigFile] } });

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith('File exceeds 2 MB. Try a smaller image.');
    });
  });

  it('rejects a fake .jpg with wrong magic bytes', async () => {
    const onError = vi.fn();
    const { container } = render(<PhotoUploader onValidationError={onError} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const fakeJpg = new File([new Uint8Array([0x3c, 0x73, 0x76, 0x67])], 'fake.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(input, { target: { files: [fakeJpg] } });

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith('Only valid JPG and PNG images are allowed.');
    });
  });

  it('accepts valid JPEG and PNG files', async () => {
    const onSelect = vi.fn();
    const { container } = render(<PhotoUploader onFileSelect={onSelect} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const validJpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'ok.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(input, { target: { files: [validJpg] } });

    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith(validJpg);
    });

    const validPng = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'ok.png',
      { type: 'image/png' },
    );
    fireEvent.change(input, { target: { files: [validPng] } });

    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith(validPng);
    });
  });
});
