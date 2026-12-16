const test = require('node:test');
const assert = require('node:assert/strict');
const { createMailer, smtpOptions } = require('../src/mailer');

test('SMTP options support port 25 without TLS', () => {
  assert.deepEqual(smtpOptions({ SMTP_HOST: 'relay.internal', SMTP_PORT: '25', SMTP_DISABLE_STARTTLS: 'true' }), {
    host: 'relay.internal', port: 25, secure: false, requireTLS: false, ignoreTLS: true,
    tls: { rejectUnauthorized: true }
  });
});

test('SMTP options default implicit TLS to port 465', () => {
  const options = smtpOptions({ SMTP_HOST: 'smtp.example.com', SMTP_SECURE: 'true', SMTP_USER: 'user', SMTP_PASSWORD: 'secret' });
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.deepEqual(options.auth, { user: 'user', pass: 'secret' });
});

test('access request is addressed to the configured administrator', async () => {
  let message;
  const transport = { sendMail: async (value) => { message = value; } };
  const mailer = createMailer({ SMTP_HOST: 'smtp.example.com', ACCESS_REQUEST_ADMIN_EMAIL: 'admin@example.com' }, transport);
  await mailer.sendAccessRequest({ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', identity: 'ada@example.com', reason: 'I need to download research data.' });
  assert.equal(message.to, 'admin@example.com');
  assert.equal(message.replyTo, 'ada@example.com');
  assert.match(message.text, /research data/);
});
