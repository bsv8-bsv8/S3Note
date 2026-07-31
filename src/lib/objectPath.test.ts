import { describe, expect, it } from 'vitest';
import { assertValidName, normalizePrefix, normalizeRelativeKeySegments } from './objectPath';

describe('S3 paths', () => {
  it('normalizes an optional prefix without inventing an app directory', () => {
    expect(normalizePrefix('notes//team/ ')).toBe('notes/team/');
    expect(normalizePrefix('')).toBe('');
  });
  it('rejects unsafe object names and path segments', () => {
    expect(() => assertValidName('CON')).toThrow('name_reserved_windows');
    expect(() => assertValidName('a/b')).toThrow('name_must_not_contain_slash');
    expect(() => normalizeRelativeKeySegments('a/../b')).toThrow('path_reserved_segment');
  });
});
