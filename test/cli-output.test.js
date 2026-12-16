const test = require('node:test');
const assert = require('node:assert/strict');
const { formatCredentialOutput, shellQuote } = require('../public/cli-output');

const credentials = {
  profileSnippet: '[profile s3-explorer]\naws_access_key_id = temporary',
  expiration: '2026-10-08T12:00:00.000Z',
  allowedBuckets: ['example-data-lake']
};

test('CLI output includes setup, verification, browsing, and object download commands', () => {
  const output = formatCredentialOutput(credentials, {
    bucket: 'example-data-lake',
    prefix: 'published/2026/',
    selectedItem: { type: 'key', value: 'published/2026/report.csv' }
  });

  assert.match(output, /Add this profile to ~\/\.aws\/config/);
  assert.match(output, /aws sts get-caller-identity --profile s3-explorer/);
  assert.match(output, /aws s3 ls 's3:\/\/example-data-lake\/published\/2026\/' --profile s3-explorer/);
  assert.match(output, /aws s3 cp 's3:\/\/example-data-lake\/published\/2026\/report\.csv' \. --profile s3-explorer/);
  assert.match(output, /# Expires: 2026-10-08T12:00:00\.000Z/);
});

test('CLI output provides a recursive command for a selected folder', () => {
  const output = formatCredentialOutput(credentials, {
    bucket: 'example-data-lake',
    selectedItem: { type: 'prefix', value: 'published/2026/' }
  });

  assert.match(output, /aws s3 cp 's3:\/\/example-data-lake\/published\/2026\/' '\.\/2026\/' --recursive --profile s3-explorer/);
});

test('shell quoting prevents S3 keys from becoming additional shell commands', () => {
  assert.equal(shellQuote("reports/'$(touch unsafe)'/"), `'reports/'"'"'$(touch unsafe)'"'"'/'`);
});
