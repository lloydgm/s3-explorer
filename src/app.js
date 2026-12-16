const express = require('express');
const path = require('node:path');
const { promisify } = require('node:util');
const { default: ZipStream } = require('zip-stream');
const { identityFromRequest, isAllowed } = require('./auth');
const { downloadLimits, resolveSelection } = require('./download-policy');
const { requestLogger, write } = require('./logger');

function makeApp({ s3, sts, mailer, config, env = process.env, lifecycle = { ready: true } }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestLogger);
  app.get('/healthz', (req, res) => res.status(200).json({ status: 'ok' }));
  app.get('/readyz', (req, res) => lifecycle.ready
    ? res.status(200).json({ status: 'ready' })
    : res.status(503).json({ status: 'draining' }));
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use((req, res, next) => {
    try { req.user = identityFromRequest(req, env); next(); }
    catch (error) { next(error); }
  });
  const configuredBucket = (name) => typeof name === 'string' && Object.hasOwn(config.bucketConfig.buckets, name);
  const detailsFor = (name) => configuredBucket(name) ? config.bucketConfig.buckets[name] : { label: name };
  // The bucket configuration is the presentation allowlist. AWS IAM remains the
  // authorization boundary and must independently permit each configured bucket.
  const validBucketName = (name) => configuredBucket(name) && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name);
  const validPrefix = (bucket, prefix) => {
    const prefixes = detailsFor(bucket).prefixes;
    return typeof prefix === 'string' && (!prefixes || prefix === '' || prefixes.some((allowed) => prefix.startsWith(allowed)));
  };

  const cliCredentialsAllowed = (user) => env.AUTH_DISABLED !== 'true' || env.ALLOW_CLI_WITH_AUTH_DISABLED === 'true'
    ? isAllowed(user, config.cliConfig.users) : false;
  const limits = downloadLimits(env);
  let activeArchives = 0;
  const lastAccessRequest = new Map();
  const timestamp = () => new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const directFilename = (bucket, key) => {
    const basename = key.split('/').pop();
    const dot = basename.indexOf('.');
    return `${bucket}-${timestamp()}${dot > 0 ? basename.slice(dot) : ''}`;
  };
  const parseDownload = (body) => ({
    bucket: body.bucket,
    requestedKeys: Array.isArray(body.key) ? body.key : [body.key].filter(Boolean),
    prefixes: Array.isArray(body.prefix) ? body.prefix : [body.prefix].filter(Boolean),
    basePrefix: body.basePrefix || ''
  });
  const invalidDownload = ({ bucket, requestedKeys, prefixes, basePrefix }) => !validBucketName(bucket) || !validPrefix(bucket, basePrefix)
    || (!requestedKeys.length && !prefixes.length)
    || requestedKeys.some((key) => typeof key !== 'string' || !key || !key.startsWith(basePrefix) || !validPrefix(bucket, key))
    || prefixes.some((prefix) => typeof prefix !== 'string' || !prefix || !prefix.startsWith(basePrefix) || !validPrefix(bucket, prefix));
  app.get('/api/me', (req, res) => res.json({ user: req.user, cliCredentialsAllowed: cliCredentialsAllowed(req.user) }));
  app.get('/api/buckets', (req, res) => {
    const allowed = Object.keys(config.bucketConfig.buckets);
    res.json(allowed.sort().map((name) => ({ name, ...detailsFor(name) })));
  });
  app.get('/api/objects', async (req, res, next) => {
    const { bucket, prefix = '', token } = req.query;
    if (!validBucketName(bucket) || !validPrefix(bucket, prefix)) return res.status(403).json({ error: 'Bucket or prefix is not available' });
    // Do not reveal unapproved root-level keys when a presentation mapping also
    // restricts this bucket to selected prefixes.
    if (prefix === '' && detailsFor(bucket).prefixes) return res.json({ prefixes: detailsFor(bucket).prefixes, objects: [], nextToken: undefined });
    try { res.json(await s3.listObjects(bucket, prefix, token)); } catch (error) { next(error); }
  });
  app.get('/api/download', async (req, res, next) => {
    const { bucket, key } = req.query;
    if (!validBucketName(bucket) || typeof key !== 'string' || !key || !validPrefix(bucket, key)) return res.status(403).json({ error: 'Object is not available' });
    try {
      await resolveSelection({ s3, bucket, requestedKeys: [key], prefixes: [], basePrefix: '', limits });
      res.redirect(302, await s3.downloadUrl(bucket, key, directFilename(bucket, key)));
    } catch (error) { next(error); }
  });
  app.post('/api/download-plan', async (req, res, next) => {
    const selection = parseDownload(req.body);
    if (invalidDownload(selection)) return res.status(400).json({ error: `Select between 1 and ${limits.maxObjects} available objects` });
    try {
      const resolved = await resolveSelection({ s3, ...selection, limits });
      if (resolved.direct) {
        const key = selection.requestedKeys[0];
        return res.json({ type: 'direct', url: await s3.downloadUrl(selection.bucket, key, directFilename(selection.bucket, key)), objectCount: 1, totalBytes: resolved.totalBytes });
      }
      if (activeArchives >= limits.maxConcurrentArchives) {
        write('warn', 'archive_capacity_denied', { requestId: req.requestId, user: req.user, activeArchives, limit: limits.maxConcurrentArchives });
        res.set('Retry-After', '15');
        return res.status(503).json({ error: 'The server is already preparing the maximum number of archives. Try again shortly.' });
      }
      res.json({ type: 'archive', objectCount: resolved.entries.size, totalBytes: resolved.totalBytes });
    } catch (error) {
      if (error.code === 'CLI_REQUIRED') write('warn', 'web_download_too_large', { requestId: req.requestId, user: req.user, totalBytes: error.totalBytes, limitBytes: error.limitBytes });
      next(error);
    }
  });
  app.post('/api/download-archive', async (req, res, next) => {
    const selection = parseDownload(req.body);
    if (invalidDownload(selection)) return res.status(400).json({ error: `Select between 1 and ${limits.maxObjects} available objects` });
    try {
      const resolved = await resolveSelection({ s3, ...selection, limits });
      if (resolved.direct) {
        const key = selection.requestedKeys[0];
        return res.redirect(303, await s3.downloadUrl(selection.bucket, key, directFilename(selection.bucket, key)));
      }
      if (activeArchives >= limits.maxConcurrentArchives) {
        write('warn', 'archive_capacity_denied', { requestId: req.requestId, user: req.user, activeArchives, limit: limits.maxConcurrentArchives });
        res.set('Retry-After', '15');
        return res.status(503).json({ error: 'The server is already preparing the maximum number of archives. Try again shortly.' });
      }
      activeArchives += 1;
      let released = false;
      let currentStream;
      const controller = new AbortController();
      const archiveOptions = limits.compressionLevel === 0 ? { store: true } : { zlib: { level: limits.compressionLevel } };
      const archive = new ZipStream(archiveOptions);
      const addEntry = promisify(archive.entry.bind(archive));
      const release = () => { if (!released) { released = true; activeArchives -= 1; } };
      res.once('finish', release);
      res.once('close', () => {
        release();
        if (!res.writableFinished) {
          controller.abort();
          if (currentStream?.destroy) currentStream.destroy(new Error('Client disconnected'));
          archive.destroy();
          write('warn', 'archive_download_cancelled', { requestId: req.requestId, user: req.user });
        }
      });
      res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${selection.bucket}-${timestamp()}.zip"`, 'Cache-Control': 'no-store' });
      archive.on('error', (error) => {
        if (res.headersSent) res.destroy(error);
        else next(error);
      });
      archive.pipe(res);
      write('info', 'archive_download_started', { requestId: req.requestId, user: req.user, objectCount: resolved.entries.size, totalBytes: resolved.totalBytes, compressionLevel: limits.compressionLevel });
      for (const [key, entry] of resolved.entries) {
        if (controller.signal.aborted) break;
        currentStream = await s3.objectStream(selection.bucket, key, controller.signal);
        // Finish writing the ZIP entry before opening the next S3 stream.
        await addEntry(currentStream, { name: entry.path });
        currentStream = undefined;
      }
      if (controller.signal.aborted) return;
      archive.finalize();
    } catch (error) {
      if (error.name === 'AbortError' || error.message === 'Client disconnected') return;
      if (error.code === 'CLI_REQUIRED') write('warn', 'web_download_too_large', { requestId: req.requestId, user: req.user, totalBytes: error.totalBytes, limitBytes: error.limitBytes });
      if (res.headersSent) res.destroy(error);
      else next(error);
    }
  });
  app.post('/api/cli-credentials', async (req, res, next) => {
    if (!cliCredentialsAllowed(req.user)) {
      write('warn', 'cli_credentials_denied', { requestId: req.requestId, user: req.user, reason: 'not_allowlisted' });
      return res.status(403).json({ error: 'You are not allowed to request CLI credentials' });
    }
    try {
      const credentials = await sts.credentialsFor(req.user, config.cliConfig);
      write('info', 'cli_credentials_issued', { requestId: req.requestId, user: req.user, expiresAt: credentials.Expiration });
      res.set('Cache-Control', 'no-store').json({
        accessKeyId: credentials.AccessKeyId, secretAccessKey: credentials.SecretAccessKey,
        sessionToken: credentials.SessionToken, expiration: credentials.Expiration,
        profileSnippet: `[profile s3-explorer]\naws_access_key_id = ${credentials.AccessKeyId}\naws_secret_access_key = ${credentials.SecretAccessKey}\naws_session_token = ${credentials.SessionToken}`,
        allowedBuckets: config.cliConfig.allowedBuckets
      });
    } catch (error) { next(error); }
  });
  app.post('/api/access-requests', async (req, res, next) => {
    if (cliCredentialsAllowed(req.user)) return res.status(409).json({ error: 'You already have permission to request CLI credentials' });
    const { email, firstName, lastName, reason } = req.body;
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof firstName !== 'string' || !firstName.trim() || firstName.length > 100 || typeof lastName !== 'string' || !lastName.trim() || lastName.length > 100 || typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 4000) {
      return res.status(400).json({ error: 'Enter a valid name, email address, and reason of at least 10 characters' });
    }
    const cooldownMs = Math.max(0, Number(env.ACCESS_REQUEST_COOLDOWN_SECONDS) || 300) * 1000;
    const previous = lastAccessRequest.get(req.user) || 0;
    if (Date.now() - previous < cooldownMs) return res.status(429).json({ error: 'An access request was already sent recently' });
    try {
      await mailer.sendAccessRequest({ email: email.trim(), firstName: firstName.trim(), lastName: lastName.trim(), reason: reason.trim(), identity: req.user });
      lastAccessRequest.set(req.user, Date.now());
      write('info', 'access_request_sent', { requestId: req.requestId, user: req.user, requestedFor: email.trim() });
      res.status(202).json({ message: 'Your access request was sent to the administrator' });
    } catch (error) { next(error); }
  });
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use((error, req, res, next) => {
    write('error', 'request_error', { requestId: req.requestId, method: req.method, path: req.path, user: req.user || null, error: error.message });
    if (res.headersSent) return next(error);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Internal server error', code: error.code });
  });
  return app;
}
module.exports = { makeApp };
