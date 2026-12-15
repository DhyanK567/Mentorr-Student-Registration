import { isValidMentorId } from '../config/appConfig';

export type QrParseResult =
  | { kind: 'registration_url'; mentorId: string; url: string; raw: string }
  | { kind: 'numeric_id'; mentorId: string; raw: string }
  | { kind: 'external_url'; url: string; raw: string }
  | { kind: 'unrecognized'; raw: string };

/**
 * Classifies a decoded QR payload into:
 * - Case A: Complete registration URL (/register?mentor=<id>)
 * - Case B: Plain numeric teacher ID (e.g. "9")
 * - Case D: External HTTP/HTTPS URL (never auto-opened)
 * - Case C: Unrecognized text / unsafe scheme
 */
export function parseQrPayload(rawValue: string): QrParseResult {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { kind: 'unrecognized', raw: '' };
  }

  // Case B: Plain numeric teacher ID (e.g. "9")
  if (/^\d{1,64}$/.test(trimmed) && isValidMentorId(trimmed)) {
    return { kind: 'numeric_id', mentorId: trimmed, raw: trimmed };
  }

  let parsed: URL;
  try {
    if (trimmed.startsWith('/')) {
      parsed = new URL(trimmed, 'https://register.local');
    } else {
      parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { kind: 'unrecognized', raw: trimmed };
      }
    }
  } catch {
    return { kind: 'unrecognized', raw: trimmed };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  const mentorId = parsed.searchParams.get('mentor')?.trim() ?? '';

  if (normalizedPath === '/register' && mentorId && isValidMentorId(mentorId)) {
    return {
      kind: 'registration_url',
      mentorId,
      url: trimmed.startsWith('/') ? `${parsed.pathname}${parsed.search}` : parsed.toString(),
      raw: trimmed,
    };
  }

  // Case D: Any other http(s) URL (never treat as a verified mentor registration)
  if (!trimmed.startsWith('/')) {
    return {
      kind: 'external_url',
      url: parsed.toString(),
      raw: trimmed,
    };
  }

  return { kind: 'unrecognized', raw: trimmed };
}

/**
 * Extracts and validates the `mentor` query parameter from a scanned QR code URL.
 * Returns null for non-URLs, wrong paths, missing mentor params, or invalid mentor IDs.
 * Never trusts any other fields or teacher info embedded in the QR payload.
 */
export function extractMentorIdFromQr(rawValue: string): string | null {
  const result = parseQrPayload(rawValue);
  return result.kind === 'registration_url' ? result.mentorId : null;
}

/**
 * Builds a complete registration URL for a verified teacher ID.
 * Validates baseUrl is http:// or https://.
 */
export function buildRegistrationUrl(mentorId: string, baseUrl: string): string | null {
  const cleanId = mentorId.trim();
  if (!isValidMentorId(cleanId)) return null;

  let parsedBase: URL;
  try {
    parsedBase = new URL(baseUrl.trim());
    if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }

  const origin = parsedBase.origin;
  return `${origin}/register?mentor=${encodeURIComponent(cleanId)}`;
}
