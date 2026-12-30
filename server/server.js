/* 示例记忆馆讲解员学时学分统计系统（合成演示） —— 本地演示后端
   零依赖：只使用 Node 内置模块（node:http / node:sqlite / node:crypto）
   启动：node server/server.js [端口]；默认只监听 127.0.0.1，仅用于本机演示。 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { open: openDb } = require('./db');
const api = require('./api');
const { sendError } = require('./util');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || process.argv[2] || 8787);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv; charset=utf-8'
};

const db = openDb();

function serveStatic(req, res, pathname) {
  const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  const target = path.join(ROOT, rel);
  // 目录穿越防护：解析后的绝对路径必须仍在项目目录内
  if (!target.startsWith(ROOT + path.sep) && target !== path.join(ROOT, 'index.html')) {
    return sendError(res, 403, '禁止访问');
  }
  if (/[\\/]server[\\/]?/.test(rel) && !/^\/?$/.test(rel)) {
    return sendError(res, 403, '服务端目录不对外提供');
  }
  fs.stat(target, function (err, stat) {
    if (err || !stat.isFile()) return sendError(res, 404, '文件不存在');
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
    });
    fs.createReadStream(target).pipe(res);
  });
}

const server = http.createServer(function (req, res) {
  const pathname = (req.url || '/').split('?')[0];
  if (pathname.indexOf('/api/') === 0) {
    Promise.resolve()
      .then(function () { return api.handle(req, res, { db: db }); })
      .catch(function (e) {
        const status = e && e.statusCode ? e.statusCode : 500;
        if (status >= 500) console.error('[API]', e);
        if (!res.headersSent) sendError(res, status, (e && e.message) || '服务器内部错误');
      });
    return;
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, HOST, function () {
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const records = db.prepare('SELECT (SELECT COUNT(*) FROM duty_records)+(SELECT COUNT(*) FROM tour_records)+(SELECT COUNT(*) FROM labor_records) AS n').get().n;
  console.log('');
  console.log('  ╔══════════════════════════════════════════════════════════╗');
  console.log('  ║   示例记忆馆学时统计（合成演示） · 本地服务已启动          ║');
  console.log('  ╚══════════════════════════════════════════════════════════╝');
  console.log('   本机访问：  http://localhost:' + PORT + '/');
  if (HOST === '0.0.0.0') console.log('   注意：已通过 HOST 显式监听全部网卡，仅限受信任本机网络演示。');
  console.log('   数据：      本机合成的演示数据库（默认位于 server/data，可用 GHS_DATA_DIR 修改）');
  console.log('   已入库：    ' + users + ' 名人员 / ' + records + ' 条业务记录');
  console.log('   演示账号：  均为虚构合成账号；口令见首次初始化日志或环境变量 GHS_DEMO_PASSWORD');
  console.log('   停止服务：  在本窗口按 Ctrl + C');
  console.log('');
  /* 自检模式：确认能正常启动后立即退出（供启动器/环境自检使用，不常驻） */
  if (process.env.GHS_SELFTEST === '1') {
    setTimeout(function () {
      console.log('   （自检模式：启动正常，测试结束）');
      process.exit(0);
    }, 800);
    return;
  }
  openBrowser('http://localhost:' + PORT + '/');
});

/* 服务就绪后自动打开浏览器；设 GHS_NO_BROWSER=1 可关闭（服务器/无桌面环境用） */
function openBrowser(url) {
  if (process.env.GHS_NO_BROWSER === '1') return;
  try {
    const { spawn } = require('node:child_process');
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (e) {
    console.log('   （未能自动打开浏览器，请手动访问上面的地址）');
  }
}

server.on('error', function (e) {
  if (e && e.code === 'EADDRINUSE') {
    console.error('\n  [启动失败] 端口 ' + PORT + ' 已被占用。');
    console.error('  可能已有一个服务在运行：请先关闭原窗口，或换端口启动，例如：');
    console.error('      node server\\server.js 8899\n');
    process.exit(1);
  }
  throw e;
});

process.on('SIGINT', function () {
  console.log('\n正在停止服务…');
  server.close(function () { process.exit(0); });
});

process.on('uncaughtException', function (e) {
  console.error('服务异常：', e);
});
