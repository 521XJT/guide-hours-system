/* 应用外壳：登录、导航、路由与启动 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util, UI = G.UI, S = G.Store, R = G.Rules;
  var esc = U.esc;

  var NAV = [
    {
      title: '业务办理', items: [
        { k: 'dashboard', label: '工作台', icon: '🏠', roles: ['guide', 'admin', 'teacher'] },
        { k: 'duty', label: '值班登记', icon: '🕘', roles: ['guide', 'admin'] },
        { k: 'tour', label: '讲解任务', icon: '🎤', roles: ['guide', 'admin'] },
        { k: 'labor', label: '公益劳动', icon: '🧹', roles: ['guide', 'admin'] }
      ]
    },
    {
      title: '个人数据', items: [
        { k: 'mine', label: '我的记录', icon: '📋', roles: ['guide'] },
        { k: 'ranking', label: '排名榜', icon: '🏆', roles: ['guide', 'admin', 'teacher'] },
        { k: 'messages', label: '消息中心', icon: '🔔', roles: ['guide', 'admin', 'teacher'], badge: 'unread' }
      ]
    },
    {
      title: '管理端', items: [
        { k: 'review', label: '审核中心', icon: '🧾', roles: ['admin'], badge: 'pending' },
        { k: 'disputes', label: '异议与申诉', icon: '⚖️', roles: ['admin', 'guide'], badge: 'disputes' },
        { k: 'members', label: '人员与违规台账', icon: '👥', roles: ['admin'] },
        { k: 'overview', label: '数据总览', icon: '📊', roles: ['admin', 'teacher'] },
        { k: 'schedule', label: '排班与活动', icon: '📅', roles: ['admin'] },
        { k: 'reports', label: '报表导出', icon: '📤', roles: ['admin', 'teacher'] }
      ]
    },
    {
      title: '制度与设置', items: [
        { k: 'rules', label: '通用示例规则', icon: '📖', roles: ['guide', 'admin', 'teacher'] },
        { k: 'settings', label: '系统设置', icon: '⚙️', roles: ['admin'] }
      ]
    }
  ];

  var ROUTES = {
    dashboard: { title: '工作台', roles: ['guide', 'admin', 'teacher'], view: 'dashboard' },
    duty: { title: '值班登记', roles: ['guide', 'admin'], view: 'duty' },
    tour: { title: '讲解任务登记', roles: ['guide', 'admin'], view: 'tour' },
    labor: { title: '公益劳动与劳动确认卡', roles: ['guide', 'admin'], view: 'labor' },
    mine: { title: '我的记录', roles: ['guide'], view: 'mine' },
    ranking: { title: '讲解员排名榜', roles: ['guide', 'admin', 'teacher'], view: 'ranking' },
    messages: { title: '消息中心', roles: ['guide', 'admin', 'teacher'], view: 'messages' },
    review: { title: '审核中心', roles: ['admin'], view: 'review' },
    disputes: { title: '异议与申诉', roles: ['admin', 'guide'], view: 'disputes' },
    members: { title: '人员与违规台账', roles: ['admin'], view: 'members' },
    overview: { title: '数据总览', roles: ['admin', 'teacher'], view: 'overview' },
    schedule: { title: '排班与活动', roles: ['admin'], view: 'schedule' },
    reports: { title: '报表导出与学期确认', roles: ['admin', 'teacher'], view: 'reports' },
    rules: { title: '《通用示例规则（合成演示）》', roles: ['guide', 'admin', 'teacher'], view: 'rules' },
    settings: { title: '系统设置', roles: ['admin'], view: 'settings' }
  };

  var App = G.App = {
    state: { user: null, semester: null, route: 'dashboard', query: {} },
    accounts: [],

    boot: function () {
      S.load();
      App.state.semester = S.db.settings.currentSemester;
      UI.bindLightbox();
      G.Api.onUnauthorized = function () {
        App.state.user = null;
        App.renderLogin();
        UI.toast('登录已过期，请重新登录', 'warn');
      };

      G.Api.detect().then(function (mode) {
        if (mode === 'server') return bootServer();
        return bootLocal();
      });

      global.addEventListener('hashchange', function () {
        if (!App.state.user) return;
        App.render();
      });
    },

    go: function (path, query) {
      var hash = '#/' + String(path || 'dashboard').replace(/^#?\/?/, '');
      if (query) hash += '?' + query;
      if (location.hash === hash) { App.render(); return; }
      location.hash = hash;
    },

    setSemester: function (sem) {
      App.state.semester = sem;
      S.db.settings.currentSemester = sem;
      S.save();
      App.render();
    },

    refresh: function () { App.render(); },

    /* ---------------- 登录页 ---------------- */
    renderLogin: function () {
      var root = document.getElementById('app');
      var serverMode = G.Api.mode === 'server';
      var users = serverMode ? (App.accounts || []) : S.db.users;
      var roleTabs = [
        { k: 'guide', label: '讲解员', icon: '🎤', desc: '填报值班、讲解、公益劳动' },
        { k: 'admin', label: '演示管理员', icon: '🧾', desc: '审核、统计、报表与台账' },
        { k: 'teacher', label: '指导老师', icon: '🎓', desc: '查看统计、确认学分结果' }
      ];
      var role = 'guide';

      root.innerHTML = '<div class="login-wrap">'
        + '<div class="login-brand">'
        + '<div class="crest">🏛</div>'
        + '<h1>示例记忆馆讲解员<br>学时学分统计系统</h1>'
        + '<div class="sub">合成演示 · 完全虚构的人员、规则与数据：线上填报 · 自动核算 · 材料留痕 · 审核管控 · 排名统计 · 报表导出。'
        + '仅用于本地功能展示，不代表任何真实组织制度。</div>'
        + '<div class="login-feats">'
        + '<div><b>示例规则</b><span>30分钟=1学时；值班含基础1学时；每次讲解+0.5示例积分；累计满3分后讲解上报学时翻倍；20学时=1学分；单学期≤1.0、累计≤2.0</span></div>'
        + '<div><b>两套口径</b><span>原始学时用于原始学时榜，上报学时（含翻倍）用于演示学分计算，严格区分互不干扰</span></div>'
        + '<div><b>演示流程</b><span>材料留痕、异议与申诉、示例违规台账与预警；全部数据与人物均为合成，不用于真实评价</span></div>'
        + '</div></div>'
        + '<div class="login-panel">'
        + '<h2>登录</h2>'
        + '<div class="muted">' + (serverMode ? '输入演示口令（首次启动时在控制台打印一次，或通过 GHS_DEMO_PASSWORD 设置）' : '单机演示模式：所有合成账号统一口令 local-demo-only') + '</div>'
        + '<div class="btn-group mb16" id="roleTabs" style="width:100%">' + roleTabs.map(function (t) {
          return '<button class="btn ' + (t.k === role ? 'active' : '') + '" data-role="' + t.k + '" style="flex:1;border-radius:8px;margin:0 4px 0 0;font-size:12.5px">'
            + t.icon + ' ' + t.label + '</button>';
        }).join('') + '</div>'
        + '<div class="muted small mb8" id="roleDesc">' + esc(roleTabs[0].desc) + '</div>'
        + '<div class="login-accounts" id="accList"></div>'
        + '<div class="field mb12"><label>演示口令</label><input type="password" id="pwd" value="' + (serverMode ? '' : 'local-demo-only') + '" placeholder="' + (serverMode ? '请输入演示口令' : '') + '"></div>'
        + '<button class="btn primary block" id="doLogin" style="padding:11px">登录系统</button>'
        + '<div class="login-hint">' + (serverMode
          ? '当前为 <b>服务端模式</b>（合成演示）：数据保存在本机 SQLite 数据库，演示照片存服务端磁盘并以 SHA-256 留痕，'
          + '登录鉴权、权限校验、审核与统计全部由服务端强制执行。<br>首次启动已导入演示数据：1 名演示管理员、'
          + '1 名指导老师、10 名讲解员与 2 个学期的业务记录。'
          : '当前为 <b>单机演示模式</b>（双击打开）：数据保存在本机浏览器。本机已预置演示数据：1 名演示管理员、'
          + '1 名指导老师、10 名讲解员，以及 2 个学期的值班 / 讲解 / 公益劳动记录（含待审核、材料不全、违规记录等典型场景）。'
          + '登录“系统设置”可一键重置。') + '</div>'
        + '</div></div>';

      var selected = null;
      var listEl = root.querySelector('#accList');

      function paint() {
        var list = users.filter(function (u) { return u.role === role; });
        if (serverMode && !users.length) {
          selected = { id: null, name: '' };
          listEl.innerHTML = '<div class="field"><label>学号或姓名</label>'
            + '<input type="text" id="accInput" placeholder="请输入学号（或管理员/老师姓名）" autocomplete="username"></div>';
          return;
        }
        if (!selected || selected.role !== role) selected = list[0] || null;
        listEl.innerHTML = list.map(function (u) {
          var extra = [];
          if (u.role === 'guide' && !u.trainingCompleted) extra.push('未完成岗前培训');
          if (u.role === 'guide' && u.violationCount) extra.push('违规 ' + u.violationCount + ' 次');
          if (u.studentId) extra.push(u.studentId);
          return '<button class="login-acc ' + (selected && selected.id === u.id ? 'active' : '') + '" data-uid="' + u.id + '" type="button">'
            + '<span class="avatar">' + esc(U.initials(u.name)) + '</span>'
            + '<span class="meta"><b>' + esc(u.name) + '</b><span>' + esc(u.title || UI.roleText(u.role)) + (extra.length ? ' · ' + esc(extra.join(' · ')) : '') + '</span></span>'
            + '</button>';
        }).join('');
        U.qsa('[data-uid]', listEl).forEach(function (b) {
          b.onclick = function () { selected = S.user(b.getAttribute('data-uid')); paint(); };
        });
      }

      U.qsa('[data-role]', root).forEach(function (b) {
        b.onclick = function () {
          role = b.getAttribute('data-role');
          U.qsa('[data-role]', root).forEach(function (x) { x.classList.toggle('active', x.getAttribute('data-role') === role); });
          root.querySelector('#roleDesc').textContent = (roleTabs.filter(function (t) { return t.k === role; })[0] || {}).desc || '';
          selected = null;
          paint();
        };
      });
      paint();

      function doLogin() {
        if (serverMode && (!users.length || !selected || !selected.id)) {
          var accEl = root.querySelector('#accInput');
          selected = { id: null, account: accEl ? accEl.value.trim() : '' };
          if (!selected.account) return UI.toast('请输入学号或姓名', 'warn');
        }
        if (!selected) return UI.toast('请选择账号', 'warn');
        var pwd = root.querySelector('#pwd').value;

        if (serverMode) {
          var btn = root.querySelector('#doLogin');
          btn.disabled = true;
          G.Api.post('login', { userId: selected.id || undefined, account: selected.account || undefined, password: pwd })
            .then(function (res) {
              G.Api.setToken(res.token);
              S.applySnapshot(res.snapshot);
              App.state.user = res.snapshot.me;
              App.state.semester = res.snapshot.settings.currentSemester;
              if (!location.hash) location.hash = '#/dashboard';
              else App.render();
              UI.toast('欢迎回来，' + res.snapshot.me.name, 'ok');
            })
            .catch(function (e) {
              btn.disabled = false;
              UI.toast(e.message || '登录失败', 'err');
            });
          return;
        }

        if (!UI.confirmPasswordOk(selected, pwd)) return UI.toast('演示口令错误（单机演示模式见登录页提示）', 'err');
        S.login(selected.id);
        App.state.user = selected;
        App.state.semester = S.db.settings.currentSemester;
        if (!location.hash) location.hash = '#/dashboard';
        App.render();
        UI.toast('欢迎回来，' + selected.name, 'ok');
      }
      root.querySelector('#doLogin').onclick = doLogin;
      root.querySelector('#pwd').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
    },

    /* ---------------- 主界面 ---------------- */
    render: function () {
      var me = App.state.user;
      if (!me) { App.renderLogin(); return; }
      var parsed = U.parseHash(location.hash || '#/dashboard');
      var routeKey = ROUTES[parsed.path] ? parsed.path : 'dashboard';
      var route = ROUTES[routeKey];
      if (route.roles.indexOf(me.role) < 0) {
        routeKey = me.role === 'guide' ? 'dashboard' : 'dashboard';
        route = ROUTES[routeKey];
        UI.toast('当前角色无权访问该页面', 'warn');
      }
      if (parsed.query.sem) App.state.semester = parsed.query.sem;
      var sem = App.state.semester || S.db.settings.currentSemester;
      if (S.db.settings.semesters.indexOf(sem) < 0) sem = S.db.settings.currentSemester;
      App.state.semester = sem;
      App.state.route = routeKey;
      App.state.query = parsed.query;

      var root = document.getElementById('app');
      var unread = S.unreadCount(me.id);
      var pending = S.pendingReviewCount();
      var disputes = S.openDisputes().length;
      var badgeOf = function (b) {
        if (b === 'unread') return unread;
        if (b === 'pending') return me.role === 'admin' ? pending : 0;
        if (b === 'disputes') return me.role === 'admin' ? disputes : 0;
        return 0;
      };

      var navHtml = NAV.map(function (group) {
        var items = group.items.filter(function (it) { return it.roles.indexOf(me.role) >= 0; });
        if (!items.length) return '';
        return '<div class="group-title">' + esc(group.title) + '</div>'
          + items.map(function (it) {
            var n = it.badge ? badgeOf(it.badge) : 0;
            return '<a class="nav-item ' + (it.k === routeKey ? 'active' : '') + '" href="#/' + it.k + '">'
              + '<span class="ico">' + it.icon + '</span><span>' + esc(it.label) + '</span>'
              + (n ? '<span class="pill">' + n + '</span>' : '') + '</a>';
          }).join('');
      }).join('');

      var shell = '<div class="sidebar-backdrop" id="backdrop"></div>'
        + '<div class="layout">'
        + '<aside class="sidebar" id="sidebar">'
        + '<div class="sidebar-head"><div class="logo"><div class="crest">🏛</div>'
        + '<div><b>示例记忆馆讲解员</b><span>学时学分统计系统 v1.0</span></div></div></div>'
        + '<nav class="sidebar-nav">' + navHtml + '</nav>'
        + '<div class="sidebar-foot">依据《通用示例规则（合成演示）》<br>数据本地存储 · 自动留痕</div>'
        + '</aside>'
        + '<div class="main">'
        + '<header class="topbar">'
        + '<button class="btn sm menu-toggle" id="menuBtn">☰</button>'
        + '<div><h2>' + esc(route.title) + '</h2><div class="crumb">' + esc(U.semesterLabel(sem)) + '</div></div>'
        + '<div class="spacer"></div>'
        + (G.Api.mode === 'server'
          ? '<span class="badge green" title="数据保存在服务端 SQLite，权限与审核由服务端强制执行">服务端模式</span>'
          : '<span class="badge gray" title="数据保存在本机浏览器；启动后端后会切换为服务端模式">单机演示模式</span>')
        + '<div class="sem-picker"><span>学期</span><select id="semPick">'
        + UI.options(S.db.settings.semesters.slice().sort(R.compareSemester).reverse().map(function (x) { return { value: x, label: U.semesterLabel(x) }; }), sem)
        + '</select></div>'
        + '<a class="btn sm" href="#/messages" title="消息中心">🔔' + (unread ? ' <span class="badge red">' + unread + '</span>' : '') + '</a>'
        + '<div class="userbox"><div class="meta"><b>' + esc(me.name) + '</b><span>' + esc(UI.roleText(me.role)) + '</span></div>'
        + '<div class="avatar">' + esc(U.initials(me.name)) + '</div>'
        + '<button class="btn sm" id="logout">退出</button></div>'
        + '</header>'
        + '<main class="content" id="content"></main>'
        + '</div></div>';

      root.innerHTML = shell;
      var content = root.querySelector('#content');
      var ctx = { user: me, semester: sem, query: parsed.query, db: S.db };
      try {
        G.Views[route.view](content, ctx);
      } catch (e) {
        console.error(e);
        content.innerHTML = UI.notice('danger', '⚠️', '页面渲染出错：' + esc(e.message));
      }
      if (G.Images.memoryOnly && G.Images.memoryOnly()) {
        content.insertAdjacentHTML('afterbegin', '<div class="mb16">' + UI.notice('warn', '⚠️',
          '当前浏览器未启用本地照片库（IndexedDB 不可用），<b>本次上传/生成的照片仅在当前会话中可见，刷新后不会保留</b>。'
          + '建议使用 Chrome / Edge 浏览器打开，或部署到 Web 服务器使用。') + '</div>');
      }

      root.querySelector('#semPick').onchange = function () { App.setSemester(this.value); };
      root.querySelector('#logout').onclick = function () {
        UI.confirm({ title: '退出登录', body: '确认退出当前账号？', okText: '退出' }).then(function (ok) {
          if (!ok) return;
          S.logout();
          App.state.user = null;
          if (G.AI && G.AI.unmount) G.AI.unmount();
          location.hash = '';
          App.renderLogin();
        });
      };
      var mb = root.querySelector('#menuBtn');
      mb.onclick = function () {
        root.querySelector('#sidebar').classList.toggle('open');
        root.querySelector('#backdrop').classList.toggle('show');
      };
      root.querySelector('#backdrop').onclick = function () {
        root.querySelector('#sidebar').classList.remove('open');
        root.querySelector('#backdrop').classList.remove('show');
      };
      U.qsa('.nav-item', root).forEach(function (a) {
        a.onclick = function () {
          root.querySelector('#sidebar').classList.remove('open');
          root.querySelector('#backdrop').classList.remove('show');
        };
      });
      /* 输入框搜索后保持焦点与光标位置 */
      if (App.focusAfterRender) {
        var fel = root.querySelector(App.focusAfterRender);
        if (fel && fel.value !== undefined) {
          var pos = fel.value.length;
          fel.focus();
          try { fel.setSelectionRange(pos, pos); } catch (e) { }
        }
        App.focusAfterRender = null;
      }
      /* AI 助手悬浮入口（登录后显示，重复渲染不会重复创建） */
      if (G.AI && G.AI.mount) G.AI.mount();
      window.scrollTo(0, 0);
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', App.boot);
  else App.boot();

  /* ==================================================================
     两种启动路径：单机演示模式（file://）/ 服务端模式（http://…）
     ================================================================== */
  function bootLocal() {
    return G.Images.init().catch(function (e) { console.warn(e); })
      .then(function () {
        return G.Seed.seedImages(S.db).catch(function (e) { console.warn('演示照片生成失败', e); });
      })
      .then(function () {
        var uid = S.session;
        var u = uid ? S.user(uid) : null;
        if (!u) { App.renderLogin(); return; }
        App.state.user = u;
        App.render();
      });
  }

  function bootServer() {
    return G.Api.get('accounts').then(function (r) {
      App.accounts = (r && r.accounts) || [];
    }).catch(function () {
      App.accounts = [];
    }).then(function () {
      if (!G.Api.token) { App.renderLogin(); return; }
      return G.Api.get('snapshot').then(function (r) {
        if (!r || !r.snapshot) { App.renderLogin(); return; }
        S.applySnapshot(r.snapshot);
        App.state.user = r.snapshot.me;
        App.state.semester = (r.snapshot.settings && r.snapshot.settings.currentSemester) || App.state.semester;
        App.render();
      }).catch(function () {
        App.renderLogin();
      });
    });
  }
})(window);
