const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9'
]);

export function normalizePrefix(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.startsWith('/')) {
    throw new Error('prefix_must_not_start_with_slash');
  }
  const segments = trimmed.split('/').filter(Boolean);
  return segments.length ? `${segments.join('/')}/` : '';
}

export function assertValidName(name: string): string {
  if (!name.trim()) {
    throw new Error('name_required');
  }
  if (name !== name.trim()) {
    throw new Error('name_whitespace');
  }
  if (name === '.' || name === '..') {
    throw new Error('name_reserved');
  }
  if (name.includes('/') || name.includes('\\')) {
    throw new Error('name_must_not_contain_slash');
  }
  if (/[<>:"|?*\u0000]/.test(name)) {
    throw new Error('name_contains_invalid_character');
  }
  if (name.endsWith(' ') || name.endsWith('.')) {
    throw new Error('name_trailing_space_or_dot');
  }
  const normalizedBase = name.split('.')[0]?.toUpperCase() ?? '';
  if (WINDOWS_RESERVED_NAMES.has(normalizedBase)) {
    throw new Error('name_reserved_windows');
  }
  return name;
}

export function joinPrefix(prefix: string, name: string, isDirectory = false): string {
  const safePrefix = normalizePrefix(prefix);
  const safeName = assertValidName(name);
  return `${safePrefix}${safeName}${isDirectory ? '/' : ''}`;
}

export function assertLocalPathSegment(segment: string): string {
  return assertValidName(segment);
}

export function assertOutputRootName(name: string): string {
  return assertValidName(name);
}

export function normalizeRelativePathSegments(input: string): string[] {
  return normalizeRelativeSegmentsStrict(input, false);
}

export function normalizeRelativeKeySegments(input: string): string[] {
  return normalizeRelativeSegmentsStrict(input, true);
}

export function buildPrefixFromSegments(basePrefix: string, segments: string[]): string {
  const normalizedBase = normalizePrefix(basePrefix);
  if (!segments.length) {
    return normalizedBase;
  }
  return `${normalizedBase}${segments.map((segment) => assertValidName(segment)).join('/')}/`;
}

export function getParentPrefix(prefix: string): string {
  const normalized = normalizePrefix(prefix);
  if (!normalized) {
    return '';
  }
  const withoutTrailing = normalized.slice(0, -1);
  const index = withoutTrailing.lastIndexOf('/');
  if (index === -1) {
    return '';
  }
  return `${withoutTrailing.slice(0, index + 1)}`;
}

export function splitPath(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

export function formatPrefixLabel(prefix: string): string {
  const normalized = normalizePrefix(prefix);
  return normalized ? `/${normalized}` : '/';
}

function normalizeRelativeSegmentsStrict(input: string, allowTrailingSlash: boolean): string[] {
  if (!input.trim()) {
    throw new Error('path_required');
  }
  if (input !== input.trim()) {
    throw new Error('path_whitespace');
  }
  if (input.includes('\\')) {
    throw new Error('path_contains_backslash');
  }
  const segments = input.split('/');
  if (!allowTrailingSlash && segments.some((segment) => segment.length === 0)) {
    throw new Error('path_contains_empty_segment');
  }
  if (allowTrailingSlash && segments.at(-1) === '') {
    segments.pop();
  }
  if (!segments.length || segments.some((segment) => segment.length === 0)) {
    throw new Error('path_contains_empty_segment');
  }
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error('path_reserved_segment');
  }
  return segments.map((segment) => assertLocalPathSegment(segment));
}
