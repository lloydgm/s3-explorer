const fs = require('node:fs');
const nodemailer = require('nodemailer');

function enabled(value) { return String(value).toLowerCase() === 'true'; }

function smtpOptions(env = process.env) {
  const secure = enabled(env.SMTP_SECURE);
  const options = {
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || (secure ? 465 : 587)),
    secure,
    requireTLS: enabled(env.SMTP_REQUIRE_TLS),
    ignoreTLS: enabled(env.SMTP_DISABLE_STARTTLS),
    tls: { rejectUnauthorized: env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false' }
  };
  if (env.SMTP_TLS_SERVERNAME) options.tls.servername = env.SMTP_TLS_SERVERNAME;
  if (env.SMTP_CA_BUNDLE) options.tls.ca = fs.readFileSync(env.SMTP_CA_BUNDLE);
  if (env.SMTP_USER) options.auth = { user: env.SMTP_USER, pass: env.SMTP_PASSWORD || '' };
  return options;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function createMailer(env = process.env, transport) {
  return {
    async sendAccessRequest(request) {
      if (!env.ACCESS_REQUEST_ADMIN_EMAIL || !env.SMTP_HOST) {
        throw Object.assign(new Error('Access request email is not configured'), { status: 503 });
      }
      const client = transport || nodemailer.createTransport(smtpOptions(env));
      const fullName = `${request.firstName} ${request.lastName}`;
      await client.sendMail({
        from: env.ACCESS_REQUEST_FROM_EMAIL || env.ACCESS_REQUEST_ADMIN_EMAIL,
        to: env.ACCESS_REQUEST_ADMIN_EMAIL,
        replyTo: request.email,
        subject: `S3 CLI access request from ${fullName.replace(/[\r\n]/g, ' ')}`,
        text: `S3 CLI access request\n\nName: ${fullName}\nEmail: ${request.email}\nAuthenticated identity: ${request.identity}\n\nReason:\n${request.reason}\n`,
        html: `<h2>S3 CLI access request</h2><p><strong>Name:</strong> ${escapeHtml(fullName)}<br><strong>Email:</strong> ${escapeHtml(request.email)}<br><strong>Authenticated identity:</strong> ${escapeHtml(request.identity)}</p><p><strong>Reason:</strong></p><p>${escapeHtml(request.reason).replace(/\n/g, '<br>')}</p>`
      });
    }
  };
}

module.exports = { createMailer, smtpOptions };
