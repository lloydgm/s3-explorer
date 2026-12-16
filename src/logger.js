const { randomUUID } = require('node:crypto');

function write(level, event, fields = {}) {
  const record = { timestamp: new Date().toISOString(), level, event, ...fields };
  const output = JSON.stringify(record);
  if (level === 'error') console.error(output);
  else if (level === 'warn') console.warn(output);
  else console.log(output);
}

function requestLogger(req, res, next) {
  const suppliedId = req.get('x-request-id');
  req.requestId = suppliedId && /^[A-Za-z0-9._-]{1,128}$/.test(suppliedId) ? suppliedId : randomUUID();
  res.set('X-Request-Id', req.requestId);
  const started = process.hrtime.bigint();
  res.on('finish', () => write('info', 'http_request', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    status: res.statusCode,
    durationMs: Number(process.hrtime.bigint() - started) / 1e6,
    user: req.user || null
  }));
  next();
}

module.exports = { requestLogger, write };
