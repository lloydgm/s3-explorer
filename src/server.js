const { loadConfig } = require('./config');
const { createS3Service } = require('./s3');
const { createStsService } = require('./sts');
const { createMailer } = require('./mailer');
const { makeApp } = require('./app');
const { write } = require('./logger');

const config = loadConfig();
const port = process.env.PORT || 3000;
const lifecycle = { ready: true };
const app = makeApp({ s3: createS3Service(), sts: createStsService(), mailer: createMailer(), config, lifecycle });
const server = app.listen(port, () => write('info', 'server_started', { port: Number(port) }));
let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  lifecycle.ready = false;
  const timeoutMs = Math.max(1000, Number(process.env.SHUTDOWN_TIMEOUT_MS) || 25000);
  write('info', 'server_shutdown_started', { signal, timeoutMs });
  const forceClose = setTimeout(() => {
    write('warn', 'server_shutdown_forced', { signal, timeoutMs });
    server.closeAllConnections();
  }, timeoutMs);
  forceClose.unref();
  server.close((error) => {
    clearTimeout(forceClose);
    if (error) {
      write('error', 'server_shutdown_failed', { signal, error: error.message });
      process.exitCode = 1;
    } else {
      write('info', 'server_shutdown_complete', { signal });
    }
  });
}

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
