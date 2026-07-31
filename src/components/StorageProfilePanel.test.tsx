import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StorageProfilePanel, type StorageProfileDraft } from './StorageProfilePanel';

const draft: StorageProfileDraft = {
  providerId: 'aws-s3',
  label: 'S3Note',
  bucket: '',
  region: 'us-east-1',
  endpoint: '',
  accountId: '',
  r2TokenKind: 'account-api-token',
  r2EndpointVariant: 'default',
  prefix: '',
  accessKeyId: '',
  secretAccessKey: '',
  forcePathStyle: false
};

describe('StorageProfilePanel', () => {
  it('blocks profile editing while the catalog is loading', () => {
    const html = renderToStaticMarkup(
      React.createElement(StorageProfilePanel, {
        catalog: null,
        draft,
        editingProfileId: null,
        error: '',
        loading: true,
        busy: true,
        onDraftChange: () => undefined,
        onSelect: () => undefined,
        onEdit: () => undefined,
        onRemove: () => undefined,
        onSave: () => undefined,
        onLogout: () => undefined
      })
    );
    expect(html).toContain('Reading Storage Profiles');
    expect(html).toMatch(/<input[^>]+disabled=""/);
    expect(html).toMatch(/<button[^>]+disabled=""/);
  });
});
