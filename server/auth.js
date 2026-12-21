'use strict';
/* JOWDA — passwords, sessions, email tokens and the outbox.
 *
 * Passwords: scrypt with a random 16-byte salt, constant-time compare.
 * Sessions: a random 32-byte token goes to the browser in an HttpOnly cookie;
 * only its SHA-256 is stored, so a database copy cannot be replayed.
 * Email: there is no mail provider wired yet (that needs Hosny's account
 * approval). Every message is written to the outbox table, which is the single
 * place a provider adapter has to plug into — see docs/DEPLOY.md.
 */
const crypto = require('node:crypto');
const { uid, nowIso } = require('./db');

const SESSION_DAYS = 30;
const SCRYPT_N = 16384;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, 64, { N: SCRYPT_N, r: 8, p: 1 });
  return `scrypt$${SCRYPT_N}$${salt}$${key.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
  const [, n, salt, hex] = parts;
  const expected = Buffer.from(hex, 'hex');
  const key = crypto.scryptSync(password, salt, expected.length, { N: Number(n), r: 8, p: 1 });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 86400000);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run(hashToken(token), userId, created.toISOString(), expires.toISOString());
  return { token, expiresAt: expires.toISOString(), maxAge: SESSION_DAYS * 86400 };
}

function sessionUser(db, token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE token = ?').get(hashToken(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
    return null;
  }
  return db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) || null;
}

function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
}

function issueEmailToken(db, userId, purpose) {
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO email_tokens (token, user_id, purpose, created_at) VALUES (?,?,?,?)')
    .run(token, userId, purpose, nowIso());
  return token;
}

function consumeEmailToken(db, token, purpose) {
  const row = db.prepare('SELECT * FROM email_tokens WHERE token = ?').get(token);
  if (!row || row.used_at || row.purpose !== purpose) return null;
  db.prepare('UPDATE email_tokens SET used_at = ? WHERE token = ?').run(nowIso(), token);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) || null;
}

function queueEmail(db, { to, subject, body, link = null }) {
  const id = uid('mail');
  db.prepare('INSERT INTO outbox (id, to_email, subject, body, link, created_at) VALUES (?,?,?,?,?,?)')
    .run(id, to, subject, body, link, nowIso());
  return id;
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    phone: user.phone,
    emailVerified: !!user.email_verified,
  };
}

module.exports = {
  hashPassword, verifyPassword, createSession, sessionUser, destroySession,
  issueEmailToken, consumeEmailToken, queueEmail, publicUser, hashToken,
};
