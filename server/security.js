import crypto from 'node:crypto';

/**
 * Security headers applied to every Express response.
 */
export function applySecurityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

/**
 * Constant-time comparison for local cron / automation x-admin-secret header.
 */
export function isValidAdminSecret(req, adminApiSecret) {
  if (!adminApiSecret || adminApiSecret.length < 16) return false;
  const rawHeader = req.headers['x-admin-secret'];
  const provided = Array.isArray(rawHeader) ? String(rawHeader[0] || '') : String(rawHeader || '');
  if (!provided) return false;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(adminApiSecret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
