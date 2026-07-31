import { describe, expect, it } from 'vitest';
import { stableErrorCode } from './errorCode';

describe('stableErrorCode', () => {
  it('keeps stable codes and transport/provider names', () => {
    expect(stableErrorCode(new Error('s3note_target_exists'), 'fallback')).toBe('s3note_target_exists');
    expect(stableErrorCode(Object.assign(new Error('details'), { code: 'AccessDenied' }), 'fallback')).toBe('AccessDenied');
  });
  it('does not expose arbitrary provider messages', () => {
    expect(stableErrorCode(new Error('RequestId=abc secret=value https://bucket.example'), 'directory_read_failed')).toBe('directory_read_failed');
    expect(stableErrorCode('not an error', 'directory_read_failed')).toBe('directory_read_failed');
  });
});
