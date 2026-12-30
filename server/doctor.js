/* 环境自检：一键排查"启动闪退/打不开"的问题
   用法：node server/doctor.js
   全部检查都会打印结果，任何一项失败都会给出具体解决办法。 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');

const APP = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || process.argv[2] || 8787);
let problems = 0;

function line(s) { console.log(s === undefined ? '' : s); }
function title(s) { line(); line('  ── ' + s + ' ' + '─'.repeat(Math.max(2, 58 - s.length))); }
function ok(s, extra) { line('   ✅ ' + s + (extra ? '   ' + extra : '')); }
function bad(s, fix) { problems++; line('   ❌ ' + s); if (fix) line('      → ' + fix); }
function warn(s, fix) { line('   ⚠️  ' + s); if (fix) line('      → ' + fix); }

line('');
line('  ╔════════════════════════════════════════════════════════════╗');
line('  ║   示例记忆馆学时统计（合成演示） · 本地环境自检                       ║');
line('  ╚════════════════════════════════════════════════════════════╝');
line('   项目目录：' + APP);
line('   运行环境：' + process.platform + ' / Node ' + process.version);
line('   当前目录：' + process.cwd());
line('   系统时区：' + (Intl.DateTimeFormat().resolvedOptions().timeZone || '未知'));

/* ---------------- 1. Node 版本 ---------------- */
title('1. Node.js 版本');
const parts = process.versions.node.split('.').map(Number);
if (parts[0] > 22 || (parts[0] === 22 && parts[1] >= 5)) {
  ok('版本满足要求（需要 22.5 或更高）', 'Node ' + process.versions.node);
} else {
  bad('Node 版本过低：' + process.versions.node + '，后端依赖的 node:sqlite 需要 22.5+',
    '到 https://nodejs.org 安装 Node 22.5 或更高版本（推荐 24 LTS）后重试');
}
try {
  require('node:sqlite');
  ok('node:sqlite 模块可用');
} catch (e) {
  bad('无法加载 node:sqlite：' + e.message, '升级 Node.js 到 22.5+（这是启动闪退最常见的原因）');
}

/* ---------------- 2. 文件完整性 ---------------- */
title('2. 程序文件');
[
  ['index.html', '前端入口'],
  ['server\\server.js', '服务端入口'],
  ['server\\db.js', '数据库初始化'],
  ['server\\api.js', '接口层'],
  ['server\\repo.js', '数据访问层'],
  ['server\\engine.js', '规则引擎加载器'],
  ['server\\ai.js', 'AI 助手模块'],
  ['server\\schema.sql', '表结构'],
  ['js\\rules.js', '学时学分计算引擎'],
  ['js\\app.js', '前端路由'],
  ['js\\ai.js', '前端 AI 助手'],
  ['css\\style.css', '样式']
].forEach(function (f) {
  const p = path.join(APP, f[0]);
  if (fs.existsSync(p)) ok(f[0], '(' + f[1] + ')');
  else bad('缺少文件 ' + f[0] + '（' + f[1] + '）', '确认整个项目文件夹完整，server 与 js 子目录没有被移动或删除');
});

/* ---------------- 3. 规则引擎能否加载 ---------------- */
title('3. 规则引擎');
try {
  const G = require('./engine').G;
  if (G && G.Rules && G.Util && G.XLSX) {
    ok('前端规则引擎已在服务端加载成功', '（前后端共用同一份 rules.js）');
    const s = G.Rules.DEFAULT_SETTINGS;
    line('      规则：' + s.minutesPerHour + ' 分钟=1 学时，值班基础 ' + s.dutyBaseHours + ' 学时，讲解 ' + s.tourPoint
      + ' 分/次，满 ' + s.pointsThreshold + ' 分翻倍，单学期≤' + s.creditCapSemester + '、累计≤' + s.creditCapTotal + ' 学分');
  } else {
    bad('规则引擎加载不完整', '缺少 js/rules.js 或 js/util.js，请恢复完整项目文件');
  }
  if (G && G.AICore) ok('AI 共享核心已加载', '（js/ai-core.js）');
  else warn('AI 共享核心未加载', '缺少 js/ai-core.js，AI 助手将不可用（不影响其他功能）');
} catch (e) {
  bad('规则引擎加载失败：' + e.message, '检查 js 目录下的 rules.js / util.js / xlsx.js 是否完整');
}

/* ---------------- 4. 数据目录与数据库 ---------------- */
title('4. 数据目录与数据库');
const DATA_DIR = process.env.GHS_DATA_DIR ? path.resolve(process.env.GHS_DATA_DIR) : path.join(APP, 'server', 'data');
line('   数据目录：' + DATA_DIR);
try {
  fs.mkdirSync(path.join(DATA_DIR, 'photos'), { recursive: true });
  const probe = path.join(DATA_DIR, '.doctor-write-test');
  fs.writeFileSync(probe, 'ok');
  fs.unlinkSync(probe);
  ok('数据目录可读写');
} catch (e) {
  bad('数据目录不可写：' + e.message, '检查文件夹权限，或设置环境变量 GHS_DATA_DIR 指向其他可写目录');
}
try {
  const { DatabaseSync } = require('node:sqlite');
  const dbFile = path.join(DATA_DIR, 'ghs.db');
  if (fs.existsSync(dbFile)) {
    const db = new DatabaseSync(dbFile);
    const users = db.prepare('SELECT COUNT(*) n FROM users').get().n;
    const records = db.prepare('SELECT (SELECT COUNT(*) FROM duty_records)+(SELECT COUNT(*) FROM tour_records)+(SELECT COUNT(*) FROM labor_records) n').get().n;
    const photos = fs.existsSync(path.join(DATA_DIR, 'photos')) ? fs.readdirSync(path.join(DATA_DIR, 'photos')).length : 0;
    db.close();
    ok('数据库可正常打开', users + ' 名人员 / ' + records + ' 条记录 / ' + photos + ' 份照片');
  } else {
    warn('还没建库（首次启动会自动创建）', '这是正常的：第一次启动时会自动建库并导入演示数据');
  }
} catch (e) {
  bad('数据库打开失败：' + e.message, '数据库文件可能损坏或被其他程序占用；可备份后删除 server\\data\\ghs.db 重新生成');
}

/* ---------------- 5. 端口占用 ---------------- */
title('5. 端口 ' + PORT);
function checkPort(port) {
  return new Promise(function (resolve) {
    const srv = net.createServer();
    srv.once('error', function (e) { resolve(e.code); });
    srv.once('listening', function () { srv.close(function () { resolve(null); }); });
    srv.listen(port, '127.0.0.1');
  });
}

/* ---------------- 6. 启动一次真实服务（6 秒后自动关闭） ---------------- */
checkPort(PORT).then(function (err) {
  if (err === 'EADDRINUSE') {
    warn('端口 ' + PORT + ' 已被占用（可能已有一个服务在运行）',
      '先看看任务栏是否有已启动的服务窗口；或换端口启动：node server\\server.js 8899');
  } else if (err) {
    bad('端口检测异常：' + err, '可能是防火墙或安全软件拦截，尝试换端口');
  } else {
    ok('端口 ' + PORT + ' 空闲，可以启动');
  }

  title('6. 实际启动测试（6 秒后自动停止）');
  const { spawn } = require('node:child_process');
  const child = spawn(process.execPath, [path.join(APP, 'server', 'server.js'), String(PORT)], {
    cwd: APP,
    env: Object.assign({}, process.env, { GHS_NO_BROWSER: '1', PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  child.stdout.on('data', function (d) { out += d.toString(); });
  child.stderr.on('data', function (d) { out += d.toString(); });

  setTimeout(function () {
    const alive = child.exitCode === null;
    if (alive) {
      ok('服务端启动成功并保持运行');
    } else {
      bad('服务端启动后立即退出（退出码 ' + child.exitCode + '）', '请看下面的输出定位原因');
    }
    line('   ── 服务端输出 ──────────────────────────────');
    out.trim().split('\n').forEach(function (l) { line('   | ' + l); });
    line('   ────────────────────────────────────────────');
    try { child.kill(); } catch (e) { }

    title('结论');
    if (problems === 0) {
      line('   ✅ 环境正常。可运行 node server/server.js 启动本地演示服务。');
      line('      启动后控制台会打印本机与局域网地址，浏览器会自动打开 http://localhost:' + PORT + '/');
    } else {
      line('   ❌ 发现 ' + problems + ' 个问题，请按上面每条 ❌ 后面的「→ 建议」处理。');
      line('      处理完再运行 node server/doctor.js 复查。');
    }
    line('');
    line('   提示：本自检不会修改你的数据，测试用的服务进程已关闭。');
    line('');
    process.exit(problems ? 1 : 0);
  }, 6000);
}).catch(function (e) {
  bad('自检异常：' + e.message, '把完整输出发给管理员');
  process.exit(1);
});