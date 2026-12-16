const test = require('node:test');
const assert = require('node:assert/strict');
const { downloadLimits, resolveSelection } = require('../src/download-policy');

test('download limits default to 2 GiB and low-cost store mode', () => {
  const limits = downloadLimits({});
  assert.equal(limits.maxBytes, 2 * 1024 * 1024 * 1024);
  assert.equal(limits.maxConcurrentArchives, 2);
  assert.equal(limits.compressionLevel, 0);
});

test('a single object is planned as a direct download', async () => {
  const s3 = { objectMetadata: async () => ({ size: 20 * 1024 * 1024 }) };
  const result = await resolveSelection({ s3, bucket: 'data', requestedKeys: ['published/file.csv'], prefixes: [], basePrefix: 'published/', limits: downloadLimits({}) });
  assert.equal(result.direct, true);
  assert.equal(result.entries.get('published/file.csv').path, 'file.csv');
});

test('a download larger than the configured limit requires the CLI', async () => {
  const s3 = { objectMetadata: async () => ({ size: 101 }) };
  await assert.rejects(
    resolveSelection({ s3, bucket: 'data', requestedKeys: ['large.bin'], prefixes: [], basePrefix: '', limits: downloadLimits({ MAX_DOWNLOAD_BYTES: '100' }) }),
    { status: 413, code: 'CLI_REQUIRED' }
  );
});

test('folder entries retain paths below the current browser prefix', async () => {
  const s3 = { objectsUnderPrefix: async () => [{ key: 'published/2026/data.csv', size: 25 }] };
  const result = await resolveSelection({ s3, bucket: 'data', requestedKeys: [], prefixes: ['published/2026/'], basePrefix: 'published/', limits: downloadLimits({}) });
  assert.equal(result.entries.get('published/2026/data.csv').path, '2026/data.csv');
});
