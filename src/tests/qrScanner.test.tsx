import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { ApiError } from '../api/httpClient';
import * as mentorsApi from '../api/mentors';
import { resolvePublicAppBaseUrl } from '../config/appConfig';
import { MentorProvider } from '../context/MentorContext';
import { RegistrationProvider } from '../context/RegistrationContext';
import { RegisterLandingPage } from '../pages/RegisterLandingPage';
import { StartPage } from '../pages/StartPage';
import { buildRegistrationUrl, extractMentorIdFromQr, parseQrPayload } from '../utils/qrParser';

vi.mock('jsqr', () => ({
  default: vi.fn(() => null),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(async () => 'data:image/png;base64,MOCK_QR_PNG'),
  },
}));

function makeMockStream() {
  const stopFn = vi.fn();
  const track = {
    stop: stopFn,
    getCapabilities: () => ({}),
  } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stopFn };
}

function renderAppFlow(initialPath = '/') {
  return render(
    <MentorProvider>
      <RegistrationProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/" element={<StartPage />} />
            <Route path="/register" element={<RegisterLandingPage />} />
          </Routes>
        </MemoryRouter>
      </RegistrationProvider>
    </MentorProvider>,
  );
}

describe('QR parser, scanner, image upload, and teacher QR generator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(jsQR).mockReturnValue(null);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      fillStyle: '',
      font: '',
      textAlign: 'center',
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16), width: 2, height: 2 })),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,MOCK_CARD_PNG',
    );
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:http://localhost/mock-qr');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/mock-qr');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }

    // Mock Image onload for decodeQrFromImageFile & PNG download
    vi.stubGlobal(
      'Image',
      class MockImage {
        naturalWidth = 200;
        naturalHeight = 200;
        width = 200;
        height = 200;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_val: string) {
          setTimeout(() => this.onload?.(), 0);
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('classifies registration URLs, plain numeric IDs, external URLs, and unrecognized text', () => {
    expect(extractMentorIdFromQr('https://register.example.edu/register?mentor=T001')).toBe('T001');
    expect(extractMentorIdFromQr('http://localhost:5173/register?mentor=1')).toBe('1');
    expect(extractMentorIdFromQr('/register?mentor=T_42')).toBe('T_42');
    expect(extractMentorIdFromQr('https://register.example.edu/other?mentor=T001')).toBeNull();
    expect(extractMentorIdFromQr('https://register.example.edu/register')).toBeNull();
    expect(extractMentorIdFromQr('https://register.example.edu/register?mentor=bad$id')).toBeNull();
    expect(extractMentorIdFromQr('not a url')).toBeNull();

    expect(parseQrPayload('9')).toEqual({ kind: 'numeric_id', mentorId: '9', raw: '9' });
    expect(parseQrPayload('https://register.example.edu/register?mentor=9')).toEqual({
      kind: 'registration_url',
      mentorId: '9',
      url: 'https://register.example.edu/register?mentor=9',
      raw: 'https://register.example.edu/register?mentor=9',
    });
    expect(parseQrPayload('https://untrusted.example.com/phishing')).toEqual({
      kind: 'external_url',
      url: 'https://untrusted.example.com/phishing',
      raw: 'https://untrusted.example.com/phishing',
    });
    expect(parseQrPayload('hello world')).toEqual({
      kind: 'unrecognized',
      raw: 'hello world',
    });
    expect(buildRegistrationUrl('9', 'https://mentorr.example.edu/')).toBe(
      'https://mentorr.example.edu/register?mentor=9',
    );
  });

  it('shows Start Scanner without requesting camera on load, and stops tracks on Close', async () => {
    const { stream, stopFn } = makeMockStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const user = userEvent.setup();
    renderAppFlow('/');

    const openBtn = screen.getByRole('button', { name: /Open Camera/i });
    expect(openBtn).toBeInTheDocument();
    expect(getUserMedia).not.toHaveBeenCalled();

    await user.click(openBtn);
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    expect(await screen.findByLabelText('Live camera preview')).toBeInTheDocument();
    expect(screen.getByText(/Scanning for QR code/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Close Camera/i }));
    expect(stopFn).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Open Camera/i })).toBeInTheDocument();
  });

  it('falls back to generic video constraint and allows switching cameras', async () => {
    const { stream } = makeMockStream();
    const overErr = new Error('Overconstrained');
    overErr.name = 'OverconstrainedError';
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(overErr)
      .mockResolvedValue(stream);
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'cam-1', label: 'Integrated Webcam' },
      { kind: 'videoinput', deviceId: 'cam-2', label: 'External USB Camera' },
    ]);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });

    const user = userEvent.setup();
    renderAppFlow('/');
    await user.click(screen.getByRole('button', { name: /Open Camera/i }));

    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    expect(getUserMedia).toHaveBeenNthCalledWith(2, { video: true, audio: false });

    const select = await screen.findByLabelText('Select camera');
    await user.selectOptions(select, 'cam-2');

    await waitFor(() =>
      expect(getUserMedia).toHaveBeenLastCalledWith({
        video: {
          deviceId: { exact: 'cam-2' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      }),
    );
  });

  it('displays permission instructions and Retry Camera on NotAllowedError', async () => {
    const deniedErr = new Error('Permission denied');
    deniedErr.name = 'NotAllowedError';
    const getUserMedia = vi.fn().mockRejectedValue(deniedErr);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const user = userEvent.setup();
    renderAppFlow('/');
    await user.click(screen.getByRole('button', { name: /Open Camera/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Camera permission was denied/i);
    expect(screen.getByRole('button', { name: /Retry Camera/i })).toBeInTheDocument();
  });

  it('detects valid registration URL via camera, verifies teacher, and navigates on Continue to Registration', async () => {
    const { stream, stopFn } = makeMockStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });

    vi.mocked(jsQR).mockReturnValue({
      data: 'https://register.example.edu/register?mentor=T001',
    } as unknown as ReturnType<typeof jsQR>);

    const user = userEvent.setup();
    renderAppFlow('/');
    await user.click(screen.getByRole('button', { name: /Open Camera/i }));

    const video = (await screen.findByLabelText('Live camera preview')) as HTMLVideoElement;
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 320 });
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 240 });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 240));
    });

    expect(stopFn).toHaveBeenCalled();
    expect(await screen.findByText('Teacher Verified Successfully')).toBeInTheDocument();
    expect(screen.getByText('Dr. Meera Sharma')).toBeInTheDocument();
    expect(screen.getByText('Computer Science & Engineering')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Continue to Registration' }));
    expect(await screen.findByRole('button', { name: /Confirm & Continue/i })).toBeInTheDocument();
  });

  it('handles external URL safely without auto-opening and rejects unrecognized text', async () => {
    const { stream, stopFn } = makeMockStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    vi.mocked(jsQR).mockReturnValue({
      data: 'https://untrusted.example.com/phishing',
    } as unknown as ReturnType<typeof jsQR>);

    const user = userEvent.setup();
    renderAppFlow('/');
    await user.click(screen.getByRole('button', { name: /Open Camera/i }));

    const video = (await screen.findByLabelText('Live camera preview')) as HTMLVideoElement;
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 320 });
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 240 });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 240));
    });

    expect(stopFn).toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(/External URL detected/i);
    const openLink = screen.getByRole('link', { name: /Open Link/i });
    expect(openLink).toHaveAttribute('href', 'https://untrusted.example.com/phishing');
    expect(openLink).toHaveAttribute('rel', 'noopener noreferrer');

    // Now scan unrecognized plain text
    vi.mocked(jsQR).mockReturnValue({
      data: 'random text not a qr',
    } as unknown as ReturnType<typeof jsQR>);
    await user.click(screen.getByRole('button', { name: /Scan Again/i }));
    const video2 = (await screen.findByLabelText('Live camera preview')) as HTMLVideoElement;
    Object.defineProperty(video2, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video2, 'videoWidth', { configurable: true, value: 320 });
    Object.defineProperty(video2, 'videoHeight', { configurable: true, value: 240 });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 240));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This QR code is not a valid Mentor registration QR code.',
    );
  });

  it('decodes uploaded PNG, JPG, and WEBP QR images (including plain numeric ID "9") and handles invalid/missing QR images', async () => {
    const getMentorSpy = vi.spyOn(mentorsApi, 'getMentor').mockImplementation(async (id) => {
      if (id === '9') {
        return { id: '9', name: 'Test Teacher', department: 'Information Science & Engineering' };
      }
      throw new ApiError('NOT_FOUND', 404);
    });

    const user = userEvent.setup();
    renderAppFlow('/');
    await user.click(screen.getByRole('button', { name: /Upload QR Code/i }));

    // 1. Upload PNG with numeric ID "9"
    vi.mocked(jsQR).mockReturnValueOnce({ data: '9' } as unknown as ReturnType<typeof jsQR>);
    const input = screen.getByLabelText('Upload QR code image file') as HTMLInputElement;
    await user.upload(input, new File(['png-bytes'], 'qr.png', { type: 'image/png' }));

    expect(await screen.findByText('Teacher Verified Successfully')).toBeInTheDocument();
    expect(getMentorSpy).toHaveBeenCalledWith('9');
    expect(screen.getByText('Test Teacher')).toBeInTheDocument();

    // 2. Upload JPG with invalid numeric ID "9999" -> Teacher Not Found
    await user.click(screen.getByRole('button', { name: /Scan Again/i }));
    vi.mocked(jsQR).mockReturnValueOnce({ data: '9999' } as unknown as ReturnType<typeof jsQR>);
    const input2 = screen.getByLabelText('Upload QR code image file') as HTMLInputElement;
    await user.upload(input2, new File(['jpg-bytes'], 'qr.jpg', { type: 'image/jpeg' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Teacher Not Found. Please Scan a Valid Teacher QR Code.',
    );

    // 3. Upload WEBP with registration URL -> Verified
    await user.click(screen.getByRole('button', { name: /Scan Again/i }));
    vi.mocked(jsQR).mockReturnValueOnce({
      data: 'https://mentorr.example.edu/register?mentor=9',
    } as unknown as ReturnType<typeof jsQR>);
    const input3 = screen.getByLabelText('Upload QR code image file') as HTMLInputElement;
    await user.upload(input3, new File(['webp-bytes'], 'qr.webp', { type: 'image/webp' }));
    expect(await screen.findByText('Teacher Verified Successfully')).toBeInTheDocument();

    // 4. Upload image without QR code -> clear error
    await user.click(screen.getByRole('button', { name: /Scan Again/i }));
    vi.mocked(jsQR).mockReturnValue(null);
    const input4 = screen.getByLabelText('Upload QR code image file') as HTMLInputElement;
    await user.upload(input4, new File(['empty-qr'], 'blank.png', { type: 'image/png' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /No QR code could be detected in this image/i,
    );
  });

  it('generates, copies, and downloads a verified Teacher QR code and blocks unverified teacher IDs', async () => {
    vi.spyOn(mentorsApi, 'getMentor').mockImplementation(async (id) => {
      if (id === '9') {
        return { id: '9', name: 'Test Teacher', department: 'Information Science & Engineering' };
      }
      throw new ApiError('NOT_FOUND', 404);
    });

    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderAppFlow('/');
    await user.click(screen.getByRole('button', { name: /Teacher QR Code Generator/i }));

    const idInput = screen.getByLabelText('Teacher ID');
    const baseUrlInput = screen.getByLabelText('Application URL');
    await user.clear(baseUrlInput);
    await user.type(baseUrlInput, 'https://mentorr.example.edu');

    // Unverified ID -> blocked
    await user.type(idInput, '999');
    await user.click(screen.getByRole('button', { name: /Generate QR Code/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Teacher Not Found/i);

    // Verified ID 9 -> QR generated with teacher name label & URL
    await user.clear(idInput);
    await user.type(idInput, '9');
    await user.click(screen.getByRole('button', { name: /Generate QR Code/i }));

    expect(
      await screen.findByAltText('Registration QR code for Test Teacher'),
    ).toBeInTheDocument();
    expect(QRCode.toDataURL).toHaveBeenCalledWith(
      'https://mentorr.example.edu/register?mentor=9',
      expect.objectContaining({
        width: 600,
        margin: 4,
        color: { dark: '#000000', light: '#FFFFFF' },
      }),
    );
    expect(screen.getByText('https://mentorr.example.edu/register?mentor=9')).toBeInTheDocument();

    // Copy link
    await user.click(screen.getByRole('button', { name: /Copy Registration Link/i }));
    expect(writeText).toHaveBeenCalledWith('https://mentorr.example.edu/register?mentor=9');
    expect(await screen.findByText('Copied!')).toBeInTheDocument();

    // Download PNG triggers without throwing
    await user.click(screen.getByRole('button', { name: /Download QR Code as PNG/i }));
  });

  it('resolves environment-aware QR base URLs for development and production', () => {
    expect(
      resolvePublicAppBaseUrl({
        isProd: false,
        publicAppUrl: 'https://mentorr.onrender.com',
        windowOrigin: 'http://localhost:5173',
      }),
    ).toBe('http://localhost:5173');

    expect(
      resolvePublicAppBaseUrl({
        isProd: true,
        publicAppUrl: 'https://mentorr.onrender.com/register',
        windowOrigin: 'http://localhost:5173',
      }),
    ).toBe('https://mentorr.onrender.com');

    expect(
      resolvePublicAppBaseUrl({
        isProd: true,
        publicAppUrl: '',
        windowOrigin: 'https://mentorr-web.onrender.com',
      }),
    ).toBe('https://mentorr-web.onrender.com');
  });

  it('surfaces distinct backend connectivity and timeout errors during QR verification', async () => {
    vi.spyOn(mentorsApi, 'getMentor')
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR'))
      .mockRejectedValueOnce(new ApiError('TIMEOUT'));

    const user = userEvent.setup();
    renderAppFlow('/');
    await user.click(screen.getByRole('button', { name: /Upload QR Code/i }));

    vi.mocked(jsQR).mockReturnValueOnce({
      data: 'https://mentorr.example.edu/register?mentor=T001',
    } as unknown as ReturnType<typeof jsQR>);
    const input1 = screen.getByLabelText('Upload QR code image file') as HTMLInputElement;
    await user.upload(input1, new File(['png-bytes'], 'qr.png', { type: 'image/png' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Cannot reach the verification server/i,
    );

    await user.click(screen.getByRole('button', { name: /Retry Verification/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Teacher verification timed out/i,
    );
  });
});
