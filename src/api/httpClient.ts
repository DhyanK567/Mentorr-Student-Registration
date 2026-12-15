import { APP_CONFIG } from '../config/appConfig';

export type ApiErrorCode =
  | 'NOT_FOUND'
  | 'DUPLICATE_USN'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT';

export interface ServerErrorBody {
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, string>;
  };
}

const KNOWN_CODES = new Set<ApiErrorCode>([
  'NOT_FOUND',
  'DUPLICATE_USN',
  'VALIDATION_ERROR',
  'RATE_LIMITED',
  'SERVER_ERROR',
  'NETWORK_ERROR',
  'TIMEOUT',
]);

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status?: number;
  readonly fields?: Record<string, string>;

  constructor(code: ApiErrorCode, status?: number, fields?: Record<string, string>) {
    super(code);
    this.name = code;
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

const REQUEST_TIMEOUT_MS = 15_000;

function mapStatusToErrorCode(status: number): ApiErrorCode {
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'DUPLICATE_USN';
  if (status === 400 || status === 422) return 'VALIDATION_ERROR';
  if (status === 429) return 'RATE_LIMITED';
  return 'SERVER_ERROR';
}

function sanitizeFields(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim().length > 0 && v.length <= 200) {
      out[k] = v.trim();
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function httpRequest<T>(path: string, init?: RequestInit): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError('NETWORK_ERROR');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const base = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');
    const response = await fetch(`${base}${path}`, {
      ...init,
      signal: controller.signal,
    });

    if (!response.ok) {
      let parsedCode = mapStatusToErrorCode(response.status);
      let parsedFields: Record<string, string> | undefined;

      try {
        const body = (await response.json()) as ServerErrorBody;
        const bodyCode = body?.error?.code as ApiErrorCode | undefined;
        if (bodyCode && KNOWN_CODES.has(bodyCode)) {
          parsedCode = bodyCode;
        }
        parsedFields = sanitizeFields(body?.error?.fields);
      } catch {
        // Ignore non-JSON error bodies and fall back to HTTP status mapping
      }

      throw new ApiError(parsedCode, response.status, parsedFields);
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError('TIMEOUT');
    }
    throw new ApiError('NETWORK_ERROR');
  } finally {
    clearTimeout(timeoutId);
  }
}
