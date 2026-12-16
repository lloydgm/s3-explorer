const { STSClient, AssumeRoleCommand } = require('@aws-sdk/client-sts');
const { awsHttpsOptions } = require('./aws-https');

function sessionPolicy(buckets) {
  if (!Array.isArray(buckets) || buckets.length === 0) throw Object.assign(new Error('CLI allowedBuckets must not be empty'), { status: 503 });
  return JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: ['s3:ListBucket'], Resource: buckets.map((bucket) => `arn:aws:s3:::${bucket}`) }, { Effect: 'Allow', Action: ['s3:GetObject'], Resource: buckets.map((bucket) => `arn:aws:s3:::${bucket}/*`) }] });
}

function createStsService(client = new STSClient({
  region: process.env.AWS_REGION || 'us-east-1',
  endpoint: process.env.STS_ENDPOINT || undefined,
  ...awsHttpsOptions()
}), env = process.env) {
  return {
    async credentialsFor(user, config) {
      const roleArn = env.AWS_ROLE_ARN?.trim();
      if (!roleArn) throw Object.assign(new Error('AWS_ROLE_ARN was not injected into the application pod'), { status: 503 });
      const duration = Math.min(Math.max(Number(config.durationSeconds) || 3600, 900), 3600);
      const safeName = user.replace(/[^A-Za-z0-9+=,.@_-]/g, '_').slice(0, 48);
      const result = await client.send(new AssumeRoleCommand({
        RoleArn: roleArn,
        RoleSessionName: `s3-explorer-${safeName}`,
        SourceIdentity: safeName,
        DurationSeconds: duration,
        Policy: sessionPolicy(config.allowedBuckets || [])
      }));
      return result.Credentials;
    }
  };
}

module.exports = { createStsService, sessionPolicy };
