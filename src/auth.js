function claimValue(payload, claim) {
  return claim.split('.').reduce((value, key) => value && value[key], payload);
}

function identityFromJwt(req, env) {
  const header = (env.OAUTH_JWT_HEADER || 'x-auth-request-access-token').toLowerCase();
  const rawToken = req.get(header);
  if (!rawToken) return undefined;
  const token = rawToken.replace(/^Bearer\s+/i, '');
  try {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('JWT must have three parts');
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const value = claimValue(payload, env.OAUTH_JWT_CLAIM || 'email');
    return typeof value === 'string' ? value.trim().toLowerCase() : undefined;
  } catch {
    const error = new Error('OAuth JWT is invalid');
    error.status = 401;
    throw error;
  }
}

function identityFromRequest(req, env = process.env) {
  if (env.AUTH_DISABLED === 'true') return (env.AUTH_DISABLED_USER || 'local-user').trim().toLowerCase();
  const header = (env.OAUTH_USER_HEADER || 'x-auth-request-email').toLowerCase();
  const identity = req.get(header);
  // This header is trustworthy only when the pod can be reached exclusively via oauth2-proxy.
  if (identity) return identity.trim().toLowerCase();
  const jwtIdentity = identityFromJwt(req, env);
  if (!jwtIdentity) {
    const error = new Error('Authenticated identity header is missing');
    error.status = 401;
    throw error;
  }
  return jwtIdentity;
}

function isAllowed(user, users) {
  return users.some((candidate) => candidate.trim().toLowerCase() === user);
}

module.exports = { identityFromRequest, identityFromJwt, isAllowed };
