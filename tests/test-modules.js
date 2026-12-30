/* 模块装载检查：在最小 DOM 桩下加载全部前端脚本，确认模块挂载与视图函数齐备 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const JS_DIR = path.join(__dirname, '..', 'js');
const noop = () => { };
const elStub = () => ({
  innerHTML: '', textContent: '', value: '', style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  appendChild: noop, addEventListener: noop, removeEventListener: noop, querySelector: () => null, querySelectorAll: () => [],
  setAttribute: noop, getAttribute: () => '', remove: noop, closest: () => null, focus: noop, click: noop, contains: () => false,
  childElementCount: 0, files: []
});
const sandbox = {
  console, TextEncoder, Blob, setTimeout, clearTimeout, setInterval, clearInterval, URL,
  fetch: async () => ({ blob: async () => new Blob(['x']) }),
  localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
  location: { hash: '' },
  document: {
    readyState: 'loading', addEventListener: noop, removeEventListener: noop,
    getElementById: () => elStub(), createElement: () => elStub(),
    querySelector: () => null, querySelectorAll: () => [], body: elStub()
  },
  MutationObserver: class { observe() { } disconnect() { } },
  FileReader: class { readAsText() { } },
  Image: class { },
  requestAnimationFrame: (fn) => setTimeout(fn, 0)
};
sandbox.window = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);

const FILES = ['util.js', 'xlsx.js', 'rules.js', 'ai-core.js', 'store.js', 'api.js', 'store-server.js', 'seed.js', 'ui.js',
  'views-common.js', 'views-guide.js', 'views-admin.js', 'ai.js', 'app.js'];

let failures = 0;
FILES.forEach(function (f) {
  try {
    vm.runInContext(fs.readFileSync(path.join(JS_DIR, f), 'utf8'), sandbox, { filename: f });
    console.log('  ✔ 已加载 ' + f);
  } catch (e) {
    failures++;
    console.log('  ✘ 加载失败 ' + f + '：' + e.message);
  }
});

const G = sandbox.GHS || {};
console.log('\n=== 模块挂载 ===');
[['G.Util', G.Util], ['G.UI', G.UI], ['G.Rules', G.Rules], ['G.Store', G.Store], ['G.Seed', G.Seed],
  ['G.XLSX', G.XLSX], ['G.App', G.App], ['G.Api', G.Api], ['G.ServerMode', G.ServerMode],
  ['G.AICore', G.AICore], ['G.AI', G.AI]]
  .forEach(function (p) {
    if (p[1]) console.log('  ✔ ' + p[0] + ' 已挂载');
    else { failures++; console.log('  ✘ 缺少 ' + p[0]); }
  });

console.log('\n=== 视图函数 ===');
const REQUIRED = ['dashboard', 'duty', 'tour', 'labor', 'mine', 'ranking', 'messages',
  'review', 'disputes', 'members', 'overview', 'schedule', 'reports', 'rules', 'settings'];
REQUIRED.forEach(function (k) {
  if (G.Views && typeof G.Views[k] === 'function') console.log('  ✔ Views.' + k);
  else { failures++; console.log('  ✘ 缺少 Views.' + k); }
});

console.log('\n=== UI 组件 ===');
['toast', 'modal', 'confirm', 'prompt', 'lightbox', 'bindLightbox', 'photoField', 'thumbs', 'statusBadge', 'stat', 'table', 'options'].forEach(function (k) {
  if (G.UI && typeof G.UI[k] === 'function') console.log('  ✔ UI.' + k);
  else { failures++; console.log('  ✘ 缺少 UI.' + k); }
});

console.log('\n=== Store 数据接口 ===');
['load', 'save', 'reset', 'login', 'logout', 'records', 'addRecord', 'updateRecord', 'addMessage',
  'notifyRole', 'recountViolations', 'setSemesterStatus', 'addSignup', 'addActivity', 'addDispute', 'log',
  'updateActivity', 'removeActivity', 'removeShift', 'notifyShift', 'handleDispute', 'addUser', 'setTraining',
  'updateSettings', 'resetSettings', 'addSemester', 'applySnapshot'].forEach(function (k) {
  if (G.Store && typeof G.Store[k] === 'function') console.log('  ✔ Store.' + k);
  else { failures++; console.log('  ✘ 缺少 Store.' + k); }
});

console.log('\n=== 路由覆盖 ===');
const routes = ['dashboard', 'duty', 'tour', 'labor', 'mine', 'ranking', 'messages', 'review', 'disputes', 'members', 'overview', 'schedule', 'reports', 'rules', 'settings'];
console.log('  导航与路由项：' + routes.length + ' 个');

console.log('\n' + (failures ? '❌ 失败 ' + failures + ' 项' : '✅ 模块装载与接口检查通过'));
process.exit(failures ? 1 : 0);