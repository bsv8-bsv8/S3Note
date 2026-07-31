import { describe, expect, it } from 'vitest';
import { createS3ObjectStore } from './s3ObjectStore';
import type { S3Client } from '@aws-sdk/client-s3';

function fakeClient(responses: unknown[]) {
  const inputs: unknown[] = [];
  const options: unknown[] = [];
  let destroyCount = 0;
  const client = { send: async (command: { input: unknown }, option?: unknown) => { inputs.push(command.input); options.push(option); return responses.shift() ?? {}; }, destroy: () => { destroyCount += 1; } } as unknown as S3Client;
  return { client, inputs, options, get destroyCount() { return destroyCount; } };
}

describe('S3 object store requests', () => {
  it('consumes all list pages and returns a complete directory listing', async () => {
    const fake = fakeClient([
      { CommonPrefixes: [{ Prefix: 'notes/folder/' }], Contents: [{ Key: 'notes/a.s3note', Size: 3 }], NextContinuationToken: 'next' },
      { Contents: [{ Key: 'notes/b.s3note', Size: 4 }] }
    ]);
    const store = createS3ObjectStore({ client: fake.client, providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' });
    const listing = await store.listDirectory('');
    expect(listing.directories.map(item => item.key)).toEqual(['notes/folder/']);
    expect(listing.files.map(item => item.key)).toEqual(['notes/a.s3note', 'notes/b.s3note']);
    expect(fake.inputs).toHaveLength(2);
    expect((fake.inputs[1] as { ContinuationToken?: string }).ContinuationToken).toBe('next');
  });

  it('continues directory listings beyond two pages without restarting at page one', async () => {
    const fake = fakeClient([
      { Contents: [{ Key: 'notes/a.s3note', Size: 1 }], NextContinuationToken: 'page-2' },
      { Contents: [{ Key: 'notes/b.s3note', Size: 1 }], NextContinuationToken: 'page-3' },
      { Contents: [{ Key: 'notes/c.s3note', Size: 1 }] }
    ]);
    const store = createS3ObjectStore({ client: fake.client, providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' });
    const listing = await store.listDirectory('');
    expect(listing.files.map(item => item.key)).toEqual(['notes/a.s3note', 'notes/b.s3note', 'notes/c.s3note']);
    expect(fake.inputs.map(input => (input as { ContinuationToken?: string }).ContinuationToken)).toEqual([undefined, 'page-2', 'page-3']);
  });

  it('uses marker MIME, copy source and abort signal', async () => {
    const fake = fakeClient([{}, {}]);
    const store = createS3ObjectStore({ client: fake.client, providerLabel: 'fake', bucket: 'bucket', rootPrefix: '' });
    const controller = new AbortController();
    await store.createDirectory('folder/', 'empty', { abortSignal: controller.signal });
    await store.copyObject('folder/a.s3note', 'other/a.s3note', { abortSignal: controller.signal });
    expect((fake.inputs[0] as { ContentType?: string }).ContentType).toBe('application/x-directory');
    expect((fake.inputs[1] as { CopySource?: string; Key?: string }).CopySource).toBe('bucket/folder/a.s3note');
    expect((fake.inputs[1] as { Key?: string }).Key).toBe('other/a.s3note');
    expect(fake.options[1]).toEqual({ abortSignal: controller.signal });
  });
  it('stops before issuing an AWS request when already aborted', async () => {
    const fake = fakeClient([]);
    const store = createS3ObjectStore({ client: fake.client, providerLabel: 'fake', bucket: 'bucket', rootPrefix: '' });
    const controller = new AbortController();
    controller.abort();
    await expect(store.probe({ abortSignal: controller.signal })).rejects.toThrow();
    expect(fake.inputs).toHaveLength(0);
  });

  it('checks an exact object key with HEAD and distinguishes not-found', async () => {
    const missing = Object.assign(new Error('missing'), { name: 'NotFound' });
    const fake = fakeClient([{}, Promise.reject(missing)]);
    const store = createS3ObjectStore({ client: fake.client, providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' });
    await expect(store.hasObject('notes/existing.s3note')).resolves.toBe(true);
    await expect(store.hasObject('notes/missing.s3note')).resolves.toBe(false);
    expect((fake.inputs[0] as { Key?: string }).Key).toBe('notes/existing.s3note');
    expect((fake.inputs[1] as { Key?: string }).Key).toBe('notes/missing.s3note');
  });

  it('disposes the client once and rejects object keys outside the root prefix', async () => {
    const fake = fakeClient([]);
    const store = createS3ObjectStore({ client: fake.client, providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' });
    store.dispose();
    store.dispose();
    expect(fake.destroyCount).toBe(1);
    await expect(store.deleteObject('other/note.s3note')).rejects.toThrow('object_key_outside_root');
    await expect(store.copyObject('notes/a.s3note', 'notes/../escape.s3note')).rejects.toThrow('object_key_outside_root');
    expect(fake.inputs).toHaveLength(0);
  });
});
