const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { makeApp } = require('../src/app');

async function startApp({ lifecycle = { ready: true }, env = {} } = {}) {
  const config = {
    bucketConfig: {
      buckets: {
        'z-data': { label: 'Z data' },
        'a-data': { label: 'A data', description: 'Allowed bucket' }
      }
    },
    cliConfig: { users: [], allowedBuckets: [] }
  };
  const unavailable = async () => { throw new Error('Unexpected service call'); };
  const app = makeApp({
    s3: { listBuckets: unavailable },
    sts: { credentialsFor: unavailable },
    mailer: { sendAccessRequest: unavailable },
    config,
    env,
    lifecycle
  });
  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  return { server, url: `http://127.0.0.1:${address.port}` };
}

test('health endpoints do not require an authenticated identity', async (t) => {
  const lifecycle = { ready: true };
  const { server, url } = await startApp({ lifecycle });
  t.after(() => server.close());

  const health = await fetch(`${url}/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const ready = await fetch(`${url}/readyz`);
  assert.equal(ready.status, 200);
  lifecycle.ready = false;
  const draining = await fetch(`${url}/readyz`);
  assert.equal(draining.status, 503);
  assert.deepEqual(await draining.json(), { status: 'draining' });
});

test('bucket endpoint returns only configured buckets without calling ListBuckets', async (t) => {
  const { server, url } = await startApp({ env: { AUTH_DISABLED: 'true' } });
  t.after(() => server.close());

  const response = await fetch(`${url}/api/buckets`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [
    { name: 'a-data', label: 'A data', description: 'Allowed bucket' },
    { name: 'z-data', label: 'Z data' }
  ]);

  const unconfigured = await fetch(`${url}/api/objects?bucket=not-allowed&prefix=`);
  assert.equal(unconfigured.status, 403);
});

test('credential endpoint returns the allowed buckets used by CLI examples', async (t) => {
  const unavailable = async () => { throw new Error('Unexpected service call'); };
  const app = makeApp({
    s3: { listBuckets: unavailable },
    sts: {
      credentialsFor: async () => ({
        AccessKeyId: 'temporary',
        SecretAccessKey: 'secret',
        SessionToken: 'token',
        Expiration: new Date('2026-10-08T12:00:00.000Z')
      })
    },
    mailer: { sendAccessRequest: unavailable },
    config: {
      bucketConfig: { buckets: { 'example-data-lake': {} } },
      cliConfig: { users: ['local-user'], allowedBuckets: ['example-data-lake'] }
    },
    env: { AUTH_DISABLED: 'true', ALLOW_CLI_WITH_AUTH_DISABLED: 'true' }
  });
  const server = app.listen(0);
  await once(server, 'listening');
  t.after(() => server.close());

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/cli-credentials`, { method: 'POST' });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(body.allowedBuckets, ['example-data-lake']);
  assert.match(body.profileSnippet, /^\[profile s3-explorer\]/);
});
