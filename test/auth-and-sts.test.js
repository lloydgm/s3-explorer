const test = require('node:test');
const assert = require('node:assert/strict');
const { identityFromRequest, isAllowed } = require('../src/auth');
const { createStsService, sessionPolicy } = require('../src/sts');

test('takes and normalizes the configured authenticated identity header', () => {
  const request = { get: (name) => name === 'x-auth-request-email' ? ' Analyst@Example.COM ' : undefined };
  assert.equal(identityFromRequest(request, { OAUTH_USER_HEADER: 'x-auth-request-email' }), 'analyst@example.com');
  assert.equal(isAllowed('analyst@example.com', ['ANALYST@example.com']), true);
});

test('rejects a request without an oauth identity', () => {
  assert.throws(() => identityFromRequest({ get: () => undefined }, {}), { status: 401 });
});

test('uses a configurable JWT claim when the identity header is absent', () => {
  const encoded = Buffer.from(JSON.stringify({ preferred_username: 'JWT.User@example.com' })).toString('base64url');
  const request = { get: (name) => name === 'x-auth-request-access-token' ? `header.${encoded}.signature` : undefined };
  assert.equal(identityFromRequest(request, { OAUTH_JWT_CLAIM: 'preferred_username' }), 'jwt.user@example.com');
});

test('supports an explicit local-only auth bypass', () => {
  assert.equal(identityFromRequest({ get: () => undefined }, { AUTH_DISABLED: 'true', AUTH_DISABLED_USER: 'developer' }), 'developer');
});

test('limits STS session policy to configured buckets', () => {
  const policy = JSON.parse(sessionPolicy(['one-bucket']));
  assert.deepEqual(policy.Statement[0].Resource, ['arn:aws:s3:::one-bucket']);
  assert.deepEqual(policy.Statement[1].Resource, ['arn:aws:s3:::one-bucket/*']);
  assert.throws(() => sessionPolicy([]), { status: 503 });
});

test('assumes the role ARN injected for the service account', async () => {
  let input;
  const client = {
    send: async (command) => {
      input = command.input;
      return { Credentials: { AccessKeyId: 'temporary' } };
    }
  };
  const service = createStsService(client, {
    AWS_ROLE_ARN: ' arn:aws:iam::123456789012:role/S3DownloadPortalPodRole '
  });

  const credentials = await service.credentialsFor('analyst@example.com', {
    durationSeconds: 1800,
    allowedBuckets: ['one-bucket']
  });

  assert.equal(input.RoleArn, 'arn:aws:iam::123456789012:role/S3DownloadPortalPodRole');
  assert.equal(input.RoleSessionName, 's3-portal-analyst@example.com');
  assert.equal(input.SourceIdentity, 'analyst@example.com');
  assert.equal(input.DurationSeconds, 1800);
  assert.equal(credentials.AccessKeyId, 'temporary');
});

test('rejects CLI credential requests when AWS_ROLE_ARN is unavailable', async () => {
  const service = createStsService({ send: async () => assert.fail('STS should not be called') }, {});
  await assert.rejects(
    service.credentialsFor('analyst@example.com', { allowedBuckets: ['one-bucket'] }),
    { message: 'AWS_ROLE_ARN was not injected into the application pod', status: 503 }
  );
});
