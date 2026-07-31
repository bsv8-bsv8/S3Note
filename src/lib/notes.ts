/** Shared editor rules. S3 is the only note/file persistence layer. */

export const NOTE_CONTENT_TYPE = 'keymaster.notes.markdown.v1';
export const MAX_TAGS_PER_NOTE = 24;
export const MAX_TAG_LENGTH = 32;

export interface TitleValidationFailure { code: 'empty'; message: string; }
export type TitleValidationResult = { ok: true; title: string } | { ok: false; failure: TitleValidationFailure };

export function validateTitle(raw: string): TitleValidationResult {
  const title = (raw ?? '').trim();
  return title ? { ok: true, title } : { ok: false, failure: { code: 'empty', message: 'Title is empty.' } };
}

export function normalizeTitle(raw: string): string { return (raw ?? '').trim(); }

export function normalizeTags(raw: string[] | string | undefined | null): string[] {
  const values = Array.isArray(raw) ? raw : splitTagTokens(raw ?? '');
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const tag = value.trim().toLowerCase();
    if (!tag || tag.length > MAX_TAG_LENGTH || seen.has(tag)) continue;
    seen.add(tag); result.push(tag);
    if (result.length >= MAX_TAGS_PER_NOTE) break;
  }
  return result;
}

export function splitTagTokens(raw: string): string[] { return raw ? raw.split(/[,，\s\n\t]+/) : []; }

export interface NoteDraft {
  noteId: string | null;
  title: string;
  tags: string[];
  markdown: string;
  decryptFailed: boolean;
}

export function emptyDraft(): NoteDraft { return { noteId: null, title: '', tags: [], markdown: '', decryptFailed: false }; }
