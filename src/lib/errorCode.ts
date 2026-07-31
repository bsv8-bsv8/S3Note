const SAFE_ERROR_CODE = /^[A-Za-z][A-Za-z0-9_.-]{0,120}$/;

/**
 * Convert an unknown failure into a bounded, non-sensitive UI code.
 * Provider SDK messages can contain request details, URLs, or other values
 * that are not part of S3Note's stable error contract, so they never go into
 * the rendered banner.
 */
export function stableErrorCode(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const candidate = error as { code?: unknown; name?: unknown; message?: unknown };
    if (typeof candidate.code === 'string' && SAFE_ERROR_CODE.test(candidate.code)) return candidate.code;
    if (typeof candidate.name === 'string' && candidate.name !== 'Error' && SAFE_ERROR_CODE.test(candidate.name)) return candidate.name;
    if (typeof candidate.message === 'string' && SAFE_ERROR_CODE.test(candidate.message)) return candidate.message;
  }
  return SAFE_ERROR_CODE.test(fallback) ? fallback : 'unknown_error';
}
