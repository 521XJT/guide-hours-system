/* 鉴权：scrypt 口令散列 + 服务端会话令牌（Bearer / HttpOnly Cookie 双通道） */
'use strict';
const crypto = require('node:crypto');
const { nz } = require('./util');

const SESSION_DAYS = 7;
const COOKIE_NAME = 'ghs_session';

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return 'scrypt$' + salt + '$' + hash;
}

function verifyPassword(plain, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = parts[1];
  const expect = Buffer.from(parts[2], 'hex');
  let actual;
  try {
    actual = crypto.scryptSync(String(plain), salt, expect.length);
  } catch (e) {
    return false;
  }
  return actual.length === expect.length && crypto.timingSafeEqual(actual, expect);
}

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const exp = new Date(now.getTime() + SESSION_DAYS * 24 * 3600 * 1000);
  db.prepare('INSERT INTO sessions (token,user_id,created_at,expires_at) VALUES (?,?,?,?)')
    .run(token, userId, now.toISOString(), exp.toISOString());
  return { token, expiresAt: exp.toISOString() };
}

function dropSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function sessionUser(db, token) {
  if (!token) return null;
  const row = db.prepare('SELECT s.token, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i < 0) return;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function cookieHeader(token, maxAgeSec) {
  return COOKIE_NAME + '=' + encodeURIComponent(token)
    + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + (maxAgeSec || SESSION_DAYS * 24 * 3600);
}

function clearCookieHeader() {
  return COOKIE_NAME + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
}

/* 取令牌：优先 Authorization: Bearer（前端 JS 调用），其次 HttpOnly Cookie（<img> 加载照片） */
function tokenOf(req) {
  const auth = req.headers['authorization'] || '';
  if (auth.indexOf('Bearer ') === 0) return auth.slice(7).trim();
  return parseCookies(req.headers['cookie'])[COOKIE_NAME] || null;
}

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  createSession,
  dropSession,
  sessionUser,
  parseCookies,
  cookieHeader,
  clearCookieHeader,
  tokenOf,
  nz
};