import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ api: vi.fn(), upload: vi.fn(), token: 'session-a' }));
vi.mock('../lib/api', () => ({ api: mocks.api, session: { get: () => mocks.token } }));
vi.mock('@vercel/blob/client', () => ({ upload: mocks.upload }));

beforeEach(() => {
  vi.resetModules();
  mocks.api.mockReset();
  mocks.upload.mockReset().mockResolvedValue({});
  mocks.token = 'session-a';
});

describe('ingestion transport', () => {
  it('keeps local multipart uploads', async () => {
    mocks.api.mockResolvedValue({ direct: false });
    const { ingestionBody } = await import('../lib/uploads');
    const file = new File(['variants'], 'sample.vcf');
    const body = await ingestionBody({ file, options: { genomeBuild: 'GRCh38' } });
    expect(body).toBeInstanceOf(FormData);
    expect(body.get('file').name).toBe('sample.vcf');
    expect(JSON.parse(body.get('options'))).toEqual({ genomeBuild: 'GRCh38' });
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('uploads large files privately once and reuses tickets across ingestion steps', async () => {
    mocks.api.mockImplementation(async path => path === '/uploads/config'
      ? { direct: true } : { pathname: 'uploads/owner/file/sample.vcf', ticket: 'signed-ticket' });
    const { ingestionBody } = await import('../lib/uploads');
    const file = new File([new Uint8Array(5_000_000)], 'sample.vcf');
    const first = await ingestionBody({ file });
    const second = await ingestionBody({ file, options: { selectedSample: 'sample' } });
    expect(first).toEqual({ file: { ticket: 'signed-ticket' }, options: {} });
    expect(second.file).toEqual(first.file);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.upload.mock.calls[0][2]).toMatchObject({
      access: 'private', multipart: true, headers: { Authorization: 'Bearer session-a' },
    });
    mocks.token = 'session-b';
    await ingestionBody({ file });
    expect(mocks.upload).toHaveBeenCalledTimes(2);
  });

  it('does not reuse an interrupted upload', async () => {
    mocks.api.mockImplementation(async path => path === '/uploads/config'
      ? { direct: true } : { pathname: 'uploads/owner/file/sample.vcf', ticket: 'signed-ticket' });
    mocks.upload.mockRejectedValueOnce(new Error('Upload interrupted'));
    const { ingestionBody } = await import('../lib/uploads');
    const file = new File(['variants'], 'sample.vcf');
    await expect(ingestionBody({ file })).rejects.toThrow('interrupted');
    await expect(ingestionBody({ file })).resolves.toMatchObject({ file: { ticket: 'signed-ticket' } });
    expect(mocks.upload).toHaveBeenCalledTimes(2);
  });
});
