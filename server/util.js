/* 服务端小工具 */
'use strict';
const crypto = require('node:crypto');

/* 让值适配 node:sqlite：undefined -> null，布尔 -> 0/1 */
function nz(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && !isFinite(v)) return null;
  return v;
}

function uid(prefix) {
  return (prefix || 'id') + crypto.randomBytes(8).toString('hex');
}

function nowIso() {
  return new Date().toISOString();
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function round(n, d) {
  const f = Math.pow(10, d === undefined ? 2 : d);
  return Math.round((Number(n) || 0) * f) / f;
}

/* 读取请求体（带大小上限，防止内存被打爆） */
function readBody(req, limitBytes) {
  const limit = limitBytes || 12 * 1024 * 1024;
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch (e) {
    throw Object.assign(new Error('请求体不是合法 JSON'), { statusCode: 400 });
  }
}

function sendJson(res, status, obj, extraHeaders) {
  const body = Buffer.from(JSON.stringify(obj === undefined ? null : obj), 'utf8');
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  }, extraHeaders || {});
  res.writeHead(status, headers);
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { ok: false, error: message });
}

module.exports = { nz, uid, nowIso, sha256, round, readBody, readJson, sendJson, sendError };