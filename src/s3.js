const { S3Client, ListObjectsV2Command, GetObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { awsHttpsOptions } = require('./aws-https');

function createS3Service(client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  endpoint: process.env.S3_ENDPOINT || undefined,
  forcePathStyle: Boolean(process.env.S3_ENDPOINT),
  ...awsHttpsOptions()
})) {
  // A browser outside Docker cannot resolve a Compose service name. Keep request
  // traffic internal while allowing local presigned links to use localhost.
  const signingClient = process.env.S3_PRESIGN_ENDPOINT
    ? new S3Client({ region: process.env.AWS_REGION || 'us-east-1', endpoint: process.env.S3_PRESIGN_ENDPOINT, forcePathStyle: true, ...awsHttpsOptions() })
    : client;
  return {
    async listObjects(bucket, prefix, continuationToken) {
      const result = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix || undefined, Delimiter: '/', ContinuationToken: continuationToken || undefined, MaxKeys: 100 }));
      return {
        prefixes: (result.CommonPrefixes || []).map((item) => item.Prefix),
        objects: (result.Contents || []).filter((item) => item.Key !== prefix).map((item) => ({ key: item.Key, size: item.Size, lastModified: item.LastModified })),
        nextToken: result.NextContinuationToken
      };
    },
    async downloadUrl(bucket, key, filename) {
      const safeFilename = (filename || key.split('/').pop()).replace(/["\r\n]/g, '');
      return getSignedUrl(signingClient, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentDisposition: `attachment; filename="${safeFilename}"` }), { expiresIn: 300 });
    },
    async objectMetadata(bucket, key) {
      const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return { size: result.ContentLength };
    },
    async objectStream(bucket, key, abortSignal) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal });
      return result.Body;
    },
    async objectsUnderPrefix(bucket, prefix, objectLimit, byteLimit) {
      const objects = [];
      let totalBytes = 0;
      let continuationToken;
      do {
        const result = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: continuationToken, MaxKeys: 1000 }));
        for (const object of result.Contents || []) {
          if (!object.Key) continue;
          objects.push({ key: object.Key, size: Number(object.Size) || 0 });
          totalBytes += Number(object.Size) || 0;
          if (objects.length >= objectLimit || totalBytes >= byteLimit) return objects;
        }
        continuationToken = result.NextContinuationToken;
      } while (continuationToken);
      return objects;
    }
  };
}

module.exports = { createS3Service };
