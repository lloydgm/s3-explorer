const DEFAULT_MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024;

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function downloadLimits(env = process.env) {
  const requestedCompression = Number(env.ZIP_COMPRESSION_LEVEL);
  return {
    maxBytes: positiveInteger(env.MAX_DOWNLOAD_BYTES, DEFAULT_MAX_DOWNLOAD_BYTES),
    maxObjects: positiveInteger(env.MAX_ARCHIVE_OBJECTS, 100),
    maxConcurrentArchives: positiveInteger(env.MAX_CONCURRENT_ARCHIVES, 2),
    compressionLevel: Math.min(9, Math.max(0, Number.isFinite(requestedCompression) ? Math.trunc(requestedCompression) : 0))
  };
}

function humanBytes(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  return `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
}

function limitError(totalBytes, limitBytes) {
  const error = new Error(`This download is ${humanBytes(totalBytes)}, which exceeds the ${humanBytes(limitBytes)} web-download limit. Use the AWS CLI with temporary credentials for large downloads.`);
  error.status = 413;
  error.code = 'CLI_REQUIRED';
  error.totalBytes = totalBytes;
  error.limitBytes = limitBytes;
  return error;
}

function safeArchivePath(value) {
  return value.split('/').filter((part) => part && part !== '.' && part !== '..').join('/') || 'object';
}

function estimatedZipBytes(entries) {
  let bytes = 22; // End-of-central-directory record.
  for (const entry of entries.values()) bytes += entry.size + 160 + Buffer.byteLength(entry.path);
  return bytes;
}

async function resolveSelection({ s3, bucket, requestedKeys, prefixes, basePrefix, limits }) {
  if (requestedKeys.length > limits.maxObjects) {
    throw Object.assign(new Error(`Select no more than ${limits.maxObjects} objects`), { status: 400, code: 'TOO_MANY_OBJECTS' });
  }
  const entries = new Map();
  for (const key of requestedKeys) {
    const metadata = await s3.objectMetadata(bucket, key);
    entries.set(key, { size: Number(metadata.size) || 0, path: safeArchivePath(key.slice(basePrefix.length) || key.split('/').pop()) });
    const totalBytes = [...entries.values()].reduce((sum, entry) => sum + entry.size, 0);
    if (totalBytes > limits.maxBytes) throw limitError(totalBytes, limits.maxBytes);
  }
  for (const prefix of prefixes) {
    const found = await s3.objectsUnderPrefix(bucket, prefix, limits.maxObjects + 1, limits.maxBytes + 1);
    const archiveBase = prefix.startsWith(basePrefix) ? basePrefix : prefix;
    for (const object of found) entries.set(object.key, { size: Number(object.size) || 0, path: safeArchivePath(object.key.slice(archiveBase.length) || object.key.split('/').pop()) });
    if (entries.size > limits.maxObjects) throw Object.assign(new Error(`Select no more than ${limits.maxObjects} objects`), { status: 400, code: 'TOO_MANY_OBJECTS' });
    const totalBytes = [...entries.values()].reduce((sum, entry) => sum + entry.size, 0);
    if (totalBytes > limits.maxBytes) throw limitError(totalBytes, limits.maxBytes);
  }
  if (!entries.size) throw Object.assign(new Error('The selected folder contains no objects'), { status: 400, code: 'EMPTY_SELECTION' });
  const direct = requestedKeys.length === 1 && prefixes.length === 0;
  const totalBytes = [...entries.values()].reduce((sum, entry) => sum + entry.size, 0);
  const estimatedBytes = direct ? totalBytes : estimatedZipBytes(entries);
  if (estimatedBytes > limits.maxBytes) throw limitError(estimatedBytes, limits.maxBytes);
  return { entries, totalBytes, estimatedBytes, direct };
}

module.exports = { DEFAULT_MAX_DOWNLOAD_BYTES, downloadLimits, humanBytes, resolveSelection, safeArchivePath };
