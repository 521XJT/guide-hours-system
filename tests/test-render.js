/* 视图渲染冒烟测试：用可记录事件的 DOM 桩执行全部页面与主要按钮回调，捕捉运行时错误 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const JS_DIR = path.join(__dirname, '..', 'js');
const noop = () => { };
let captured = [];       // 记录被赋值的回调

const NOOP_PROPS = ['addEventListener', 'removeEventListener', 'setAttribute', 'appendChild', 'remove', 'focus',
  'click', 'contains', 'getContext', 'toBlob', 'setSelectionRange', 'observe', 'disconnect', 'load', 'revokeObjectURL'];

function makeStub(tag) {
  const meta = { tag: tag, kind: 'root', sel: '', present: true, html: '', value: '', checked: false };
  const children = new Map();
  const target = function () { return proxy; };

  function presence(sel) {
    const key = String(sel).replace(/^[#.\[]/, '').replace(/[\]="'>.].*$/, '');
    return meta.html.indexOf(key) >= 0;
  }
  function child(sel) {
    if (!children.has(sel)) {
      const c = makeStub(tag + '|' + sel);
      c.__meta.kind = 'child';
      c.__meta.sel = String(sel);
      children.set(sel, c);
    }
    const c = children.get(sel);
    c.__meta.present = presence(sel);
    return c;
  }

  const proxy = new Proxy(target, {
    get(t, prop) {
      if (prop === '__meta') return meta;
      if (prop === Symbol.toPrimitive) return () => '';
      if (prop === 'then') return undefined;
      if (prop === 'classList') return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (prop === 'style') return {};
      if (prop === 'dataset') return {};
      if (prop === 'value') return meta.value;
      if (prop === 'checked') return meta.checked;
      if (prop === 'files') return [];
      if (prop === 'childElementCount') return 0;
      if (prop === 'length') return 0;
      if (prop === 'innerHTML' || prop === 'textContent' || prop === 'className') return meta.html;
      if (prop === 'querySelector' || prop === 'closest') return (sel) => child(sel);
      if (prop === 'querySelectorAll') return () => [];
      if (prop === 'getAttribute') return () => '';
      if (typeof prop === 'string' && /^on[a-z]+$/.test(prop)) return undefined;
      if (NOOP_PROPS.indexOf(prop) >= 0) return noop;
      if (typeof prop === 'symbol') return undefined;
      return proxy;
    },
    set(t, prop, value) {
      if (prop === 'innerHTML') { meta.html = String(value); return true; }
      if (prop === 'value') { meta.value = value; return true; }
      if (prop === 'checked') { meta.checked = value; return true; }
      if (typeof prop === 'string' && /^on[a-z]+$/.test(prop)) captured.push({ meta: meta, type: prop, fn: value });
      return true;
    },
    apply() { return proxy; }
  });
  return proxy;
}
const stubRoot = makeStub('root');
const el = (t) => makeStub(t);

const sandbox = {
  console, TextEncoder, Blob, setTimeout, clearTimeout, setInterval, clearInterval, URL,
  fetch: async () => ({ blob: async () => new Blob(['x']) }),
  localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
  location: { hash: '' },
  scrollTo: noop, print: noop,
  document: {
    readyState: 'loading', addEventListener: noop, removeEventListener: noop,
    getElementById: () => stubRoot, createElement: (t) => el(t),
    querySelector: () => stubRoot, querySelectorAll: () => [], body: stubRoot
  },
  MutationObserver: class { observe() { } disconnect() { } },
  FileReader: class { readAsText() { } },
  Image: function () { },
  indexedDB: undefined
};
sandbox.window = sandbox; sandbox.self = sandbox;
vm.createContext(sandbox);

['util.js', 'xlsx.js', 'rules.js', 'ai-core.js', 'store.js', 'api.js', 'store-server.js', 'seed.js', 'ui.js',
  'views-common.js', 'views-guide.js', 'views-admin.js', 'ai.js', 'app.js']
  .forEach(f => vm.runInContext(fs.readFileSync(path.join(JS_DIR, f), 'utf8'), sandbox, { filename: f }));

const G = sandbox.GHS;
G.Store.load();   // 生成并载入演示数据库
const db = G.Store.db;

let errors = [], renders = 0, clicks = 0, skipped = 0;
const SEM = db.settings.currentSemester;

function tryRun(label, fn) {
  try { fn(); }
  catch (e) {
    const loc = (String(e.stack || '').split('\n').find(l => /(views-guide|views-admin|views-common|app|ui|store|util|rules|seed|xlsx)\.js/.test(l)) || '').trim().replace(/^at\s+/, '');
    errors.push(label + '：' + e.message + (loc ? '  @ ' + loc : ''));
  }
}

const scenarios = [
  ['guide · 小舟（虚构）', 'u-1'], ['guide · 未培训', 'u-10'], ['guide · 违规', 'u-3'],
  ['admin · 明台（虚构）', 'u-admin'], ['teacher · 青禾（虚构）', 'u-teacher']
];

const routeQueries = {
  dashboard: [''], duty: [''], tour: [''], labor: [''],
  mine: ['', 'filter=issue', 'filter=pending', 'filter=violation', 'semester=2025-2026-2'],
  ranking: ['', 'mode=credit', 'mode=hours&hideViolation=0', 'mode=credit&hideViolation=1'],
  messages: ['', 'cat=audit', 'cat=material'],
  review: ['', 'tab=issue', 'tab=violation', 'tab=approved', 'tab=rejected', 'tab=pending&type=tour'],
  disputes: ['', 'status=closed', 'status=all'],
  members: ['', 'warn=1', 'kw=王'],
  overview: ['', 'tab=credit', 'tab=award', 'tab=violation', 'sort=credit', 'kw=李'],
  schedule: [''], reports: ['', 'tab=award'], rules: [''], settings: ['']
};

const ROLE_ROUTES = {
  guide: ['dashboard', 'duty', 'tour', 'labor', 'mine', 'ranking', 'messages', 'disputes', 'rules'],
  admin: ['dashboard', 'duty', 'tour', 'labor', 'ranking', 'messages', 'review', 'disputes', 'members', 'overview', 'schedule', 'reports', 'rules', 'settings'],
  teacher: ['dashboard', 'ranking', 'messages', 'overview', 'reports', 'rules']
};

/* 1) 逐视图渲染 */
scenarios.forEach(function (sc) {
  const user = G.Store.user(sc[1]);
  ROLE_ROUTES[user.role].forEach(function (route) {
    (routeQueries[route] || ['']).forEach(function (q) {
      const query = {};
      q.split('&').filter(Boolean).forEach(kv => { const i = kv.indexOf('='); query[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
      const before = captured.length;
      captured = [];
      tryRun('渲染 ' + sc[0] + ' → ' + route + (q ? '?' + q : ''), function () {
        G.Views[route](stubRoot, { user: user, semester: query.sem || SEM, query: query, db: db });
        renders++;
      });
      /* 执行该页面上注册的点击处理函数（闭合事件对象） */
      /* 只执行真实 DOM 中确实存在的元素上的回调（子元素桩带自身存在性标记） */
      const all = captured.filter(x => typeof x.fn === 'function');
      const handlers = all.filter(x => (x.meta.kind !== 'child' || x.meta.present));
      skipped += all.length - handlers.length;
      handlers.slice(0, 60).forEach(function (h, i) {
        tryRun('点击 ' + sc[0] + ' → ' + route + (q ? '?' + q : '') + ' #' + i,
          function () { h.fn({ stopPropagation: noop, preventDefault: noop, target: stubRoot, currentTarget: stubRoot, key: 'Enter' }); clicks++; });
      });
      captured = captured.slice(0, before);
      captured = [];
    });
  });
});

/* 2) 关键弹窗与流程（记录详情 / 审核 / 异议 / 补材料） */
captured = [];
G.Store.login('u-admin');
const sample = db.records.filter(r => r.status === 'pending').slice(0, 3)
  .concat(db.records.filter(r => r.violation).slice(0, 2))
  .concat(db.records.filter(r => r.type === 'labor').slice(0, 2));
sample.forEach(function (r) {
  tryRun('记录详情弹窗（' + r.type + '）', function () { G.Views.recordDetail(r.id); });
  tryRun('补传材料弹窗（' + r.type + '）', function () { G.Views.uploadMaterials(r); });
  tryRun('申诉/异议弹窗（' + r.type + '）', function () { G.Views.disputeModal('objection', r); });
});

/* 3) 登录页渲染 */
tryRun('登录页渲染', function () { G.App.renderLogin(); renders++; });

/* 4) 主界面渲染（含侧边栏、徽标、角色） */
scenarios.forEach(function (sc) {
  const user = G.Store.user(sc[1]);
  Object.keys(ROLE_ROUTES).forEach(function (role) { });
  ROLE_ROUTES[user.role].forEach(function (route) {
    tryRun('主界面 ' + sc[0] + ' → ' + route, function () {
      G.App.state.user = user;
      G.App.state.semester = SEM;
      sandbox.location.hash = '#/' + route;
      G.App.render();
      renders++;
    });
  });
});

/* 5) 导出能力 */
tryRun('Excel 导出构建', function () {
  const blob = G.XLSX.build([{ name: '测试表', rows: [['姓名', '学时'], ['小舟（虚构）', 44.5]] }]);
  if (!blob || typeof blob.arrayBuffer !== 'function') throw new Error('未生成有效 Blob');
});
tryRun('CSV 导出构建', function () {
  const blob = G.Util.csvBlob([['姓名', '学时'], ['小舟（虚构）', 44.5]]);
  if (!blob) throw new Error('未生成 Blob');
});

console.log('\n渲染次数：' + renders + '，执行点击回调：' + clicks + ' 次（跳过未渲染元素上的回调 ' + skipped + ' 个）');
if (errors.length) {
  console.log('\n❌ 发现 ' + errors.length + ' 个运行时问题：');
  const seen = new Set();
  errors.forEach(e => { const k = e.split('：').slice(1).join('：'); if (!seen.has(k)) { seen.add(k); console.log('  · ' + e); } });
  process.exit(1);
} else {
  console.log('\n✅ 全部页面与交互回调执行无异常');
}