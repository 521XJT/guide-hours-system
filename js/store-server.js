/* 服务端模式适配层
   只在通过后端访问（http://…）时接管数据层：鉴权、读写、审核、统计、照片全部走服务端 API。
   双击 index.html（file://）时本文件不生效，系统仍以「单机演示模式」运行。
   关键约定：每个被覆盖的方法都先判断运行模式，本地模式一律回落到 Store 的原始实现。 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var S = G.Store, R = G.Rules, U = G.Util;

  function server() { return !!(G.Api && G.Api.mode === 'server'); }
  function toast(msg, type) { if (G.UI && G.UI.toast) G.UI.toast(msg, type); }
  function refresh() { if (G.App && G.App.render && G.App.state && G.App.state.user) G.App.render(); }

  /* 备份原始实现（单机模式回落到它） */
  var ORIG = {};
  Object.keys(S).forEach(function (k) { if (typeof S[k] === 'function') ORIG[k] = S[k]; });
  function local(name) { return ORIG[name].apply(S, Array.prototype.slice.call(arguments, 1)); }

  /* 应用服务端返回的最新快照（服务端是唯一真相） */
  function applySnapshot(snap) {
    if (!snap) return S.db;
    S.db = snap;
    if (snap.me && G.App && G.App.state) {
      G.App.state.user = snap.me;
      if (snap.settings && snap.settings.currentSemester && !G.App.state.semester) {
        G.App.state.semester = snap.settings.currentSemester;
      }
    }
    refresh();
    return S.db;
  }
  S.applySnapshot = applySnapshot;

  S.sync = function () {
    if (!server()) return Promise.resolve(S.db);
    return G.Api.get('snapshot').then(function (r) {
      applySnapshot(r && r.snapshot);
      return S.db;
    }).catch(function () { return S.db; });
  };

  /* 写操作统一包装：调用服务端 → 用返回的快照覆盖本地视图 → 失败提示并回滚 */
  function push(promise, opts) {
    var o = opts || {};
    return promise.then(function (res) {
      if (res && res.snapshot) applySnapshot(res.snapshot);
      else S.sync();
      if (o.success) toast(o.success, 'ok');
      return res;
    }).catch(function (e) {
      toast((o.errorPrefix || '') + (e && e.message ? e.message : '操作失败'), 'err');
      S.sync();
      return null;
    });
  }
  G.ServerMode = { applySnapshot: applySnapshot, push: push, isServer: server };

  /* ==================================================================
     生命周期
     ================================================================== */
  S.load = function () {
    if (!server()) return local('load');
    S.db = {
      version: 4, serverMode: true,
      settings: JSON.parse(JSON.stringify(R.DEFAULT_SETTINGS)),
      users: [], records: [], activities: [], signups: [], shifts: [],
      disputes: [], messages: [], logs: [], stats: {}, semesterStatus: {}
    };
    return S.db;
  };
  S.save = function () {
    if (!server()) return local('save');
    return false;                                   // 服务端模式下不写本地库
  };
  S.reset = function () {
    if (!server()) return local('reset');
    return push(G.Api.post('admin/reset'), { success: '已重置为演示数据' });
  };
  S.login = function () {
    if (!server()) return local('login', arguments[0]);   // 服务端登录由 app.js 调接口
  };
  S.logout = function () {
    if (!server()) return local('logout');
    G.Api.setToken(null);
    return G.Api.post('logout').catch(function () { });
  };
  S.currentUser = function () {
    if (!server()) return local('currentUser');
    return (S.db && S.db.me) || null;
  };

  /* ==================================================================
     记录
     ================================================================== */
  S.addRecord = function (record) {
    if (!server()) return local('addRecord', record);
    record.id = record.id || U.uid('rec');
    record.createdAt = record.createdAt || U.now();
    record.userId = (S.db.me || {}).id || record.userId;
    S.db.records.push(record);                       // 乐观插入：页面立即有反馈
    push(G.Api.post('records', { record: JSON.parse(JSON.stringify(record)) }), { errorPrefix: '提交失败：' });
    return record;
  };
  S.updateRecord = function (id, patch) {
    if (!server()) return local('updateRecord', id, patch);
    var r = S.record(id);
    if (r) Object.keys(patch).forEach(function (k) { r[k] = patch[k]; });
    push(G.Api.patch('records/' + encodeURIComponent(id), { patch: JSON.parse(JSON.stringify(patch)) }), { errorPrefix: '操作失败：' });
    return r;
  };
  S.removeRecord = function (id) {
    if (!server()) return local('removeRecord', id);
    S.db.records = (S.db.records || []).filter(function (r) { return r.id !== id; });
    push(G.Api.del('records/' + encodeURIComponent(id)), { errorPrefix: '删除失败：' });
  };

  /* ==================================================================
     公益劳动活动 / 报名 / 排班
     ================================================================== */
  S.addActivity = function (a) {
    if (!server()) return local('addActivity', a);
    a.id = a.id || U.uid('act');
    a.createdAt = a.createdAt || U.now();
    S.db.activities.push(a);
    push(G.Api.post('activities', { activity: a }), { errorPrefix: '发布失败：' });
    return a;
  };
  S.updateActivity = function (id, patch) {
    if (!server()) return local('updateActivity', id, patch);
    var a = S.activity(id);
    if (a) Object.keys(patch).forEach(function (k) { a[k] = patch[k]; });
    push(G.Api.patch('activities/' + encodeURIComponent(id), patch), { errorPrefix: '操作失败：' });
    return a;
  };
  S.removeActivity = function (id) {
    if (!server()) return local('removeActivity', id);
    S.db.activities = (S.db.activities || []).filter(function (a) { return a.id !== id; });
    S.db.signups = (S.db.signups || []).filter(function (s) { return s.activityId !== id; });
    push(G.Api.del('activities/' + encodeURIComponent(id)), { errorPrefix: '删除失败：' });
  };
  S.addSignup = function (activityId, userId) {
    if (!server()) return local('addSignup', activityId, userId);
    var a = S.activity(activityId);
    if (!a) return { ok: false, msg: '活动不存在' };
    var list = S.signupsOf(activityId);
    if (list.some(function (s) { return s.userId === userId; })) return { ok: false, msg: '你已报名该活动' };
    if (list.length >= (a.capacity || 6)) return { ok: false, msg: '报名人数已满（上限 ' + (a.capacity || 6) + ' 人）' };
    S.db.signups.push({ id: U.uid('sgn'), activityId: activityId, userId: userId, at: U.now() });
    push(G.Api.post('activities/' + encodeURIComponent(activityId) + '/signup'), { errorPrefix: '报名失败：' });
    return { ok: true };
  };
  S.removeSignup = function (activityId, userId) {
    if (!server()) return local('removeSignup', activityId, userId);
    S.db.signups = (S.db.signups || []).filter(function (s) { return !(s.activityId === activityId && s.userId === userId); });
    push(G.Api.del('activities/' + encodeURIComponent(activityId) + '/signup'), { errorPrefix: '取消失败：' });
  };
  S.addShift = function (s) {
    if (!server()) return local('addShift', s);
    s.id = s.id || U.uid('shf');
    S.db.shifts.push(s);
    push(G.Api.post('shifts', { shift: s }), { errorPrefix: '排班失败：' });
    return s;
  };
  S.removeShift = function (id) {
    if (!server()) return local('removeShift', id);
    S.db.shifts = (S.db.shifts || []).filter(function (s) { return s.id !== id; });
    push(G.Api.del('shifts/' + encodeURIComponent(id)), { errorPrefix: '删除失败：' });
  };
  S.notifyShift = function (id) {
    if (!server()) return local('notifyShift', id);
    push(G.Api.post('shifts/' + encodeURIComponent(id) + '/notify'), { success: '已发送提醒' });
    return true;
  };

  /* ==================================================================
     异议与申诉
     ================================================================== */
  S.addDispute = function (d) {
    if (!server()) return local('addDispute', d);
    d.id = d.id || U.uid('dsp');
    d.at = d.at || U.now();
    d.status = 'open';
    S.db.disputes.push(d);
    push(G.Api.post('disputes', {
      kind: d.kind, recordId: d.recordId, reason: d.reason, photos: d.photos
    }), { errorPrefix: '提交失败：' });
    return d;
  };
  S.handleDispute = function (disputeId, payload) {
    if (!server()) return local('handleDispute', disputeId, payload);
    return push(G.Api.post('disputes/' + encodeURIComponent(disputeId) + '/handle', payload || {}), { success: '处理完成' });
  };

  /* ==================================================================
     消息与台账：服务端生成，前端不再自行写入
     ================================================================== */
  S.addMessage = function () { return server() ? null : local('addMessage', arguments[0], arguments[1]); };
  S.notifyRole = function () { return server() ? null : local('notifyRole', arguments[0], arguments[1]); };
  S.log = function () { return server() ? null : local('log', arguments[0], arguments[1], arguments[2]); };
  S.recountViolations = function () { return server() ? null : local('recountViolations'); };
  S.markRead = function (id, read) {
    if (!server()) return local('markRead', id, read);
    var m = (S.db.messages || []).filter(function (x) { return x.id === id; })[0];
    if (m) m.read = true;
    G.Api.post('messages/read', { id: id }).catch(function () { });
  };
  S.markAllRead = function (userId) {
    if (!server()) return local('markAllRead', userId);
    (S.db.messages || []).forEach(function (m) { if (m.userId === userId) m.read = true; });
    push(G.Api.post('messages/read-all')).then(refresh);
  };

  /* ==================================================================
     人员 / 规则参数 / 学期
     ================================================================== */
  S.addUser = function (u) {
    if (!server()) return local('addUser', u);
    return push(G.Api.post('users', { user: u }), { success: '已添加讲解员' });
  };
  S.setTraining = function (userId, done) {
    if (!server()) return local('setTraining', userId, done);
    var u = S.user(userId);
    if (u) { u.trainingCompleted = !!done; u.trainingAt = done ? U.now() : null; }
    return push(G.Api.patch('users/' + encodeURIComponent(userId), { trainingCompleted: !!done }), { success: '已更新培训状态' });
  };
  S.updateSettings = function (patch) {
    if (!server()) return local('updateSettings', patch);
    S.db.settings = Object.assign({}, S.db.settings, patch);
    return push(G.Api.patch('settings', { settings: patch }), { success: '规则参数已保存，统计与排名已重新计算' });
  };
  S.resetSettings = function () {
    if (!server()) return local('resetSettings');
    return push(G.Api.post('settings/reset'), { success: '已恢复通用示例规则（合成演示）默认参数' });
  };
  S.addSemester = function (code) {
    if (!server()) return local('addSemester', code);
    if ((S.db.settings.semesters || []).indexOf(code) >= 0) return { ok: false, msg: '该学期已存在' };
    S.db.settings.semesters.push(code);
    push(G.Api.post('semesters', { code: code }), { success: '学期已添加' });
    return { ok: true };
  };
  S.setSemesterStatus = function (sem, patch) {
    if (!server()) return local('setSemesterStatus', sem, patch);
    S.db.semesterStatus = S.db.semesterStatus || {};
    S.db.semesterStatus[sem] = Object.assign({}, S.db.semesterStatus[sem], patch);
    var body = {};
    if (patch.confirmed !== undefined) body.confirmed = !!patch.confirmed;
    if (patch.isCurrent !== undefined) body.isCurrent = !!patch.isCurrent;
    return push(G.Api.patch('semesters/' + encodeURIComponent(sem), body), { success: '学期状态已更新' });
  };

  /* ==================================================================
     影像：服务端存储 + 鉴权访问（Cookie 自动携带，<img> 可直接加载）
     ================================================================== */
  var IMG = G.Images;
  if (IMG) {
    var ORIGIMG = {
      init: IMG.init, url: IMG.url, has: IMG.has, remove: IMG.remove,
      putBlob: IMG.putBlob, stats: IMG.stats, clearAll: IMG.clearAll, memoryOnly: IMG.memoryOnly
    };
    IMG.init = function () {
      if (!server()) return ORIGIMG.init();
      return Promise.resolve(0);
    };
    IMG.url = function (id) {
      if (!server()) return ORIGIMG.url(id);
      return id ? G.Api.photoUrl(id) : '';
    };
    IMG.has = function (id) {
      if (!server()) return ORIGIMG.has(id);
      return !!id;
    };
    IMG.remove = function (id) {
      if (!server()) return ORIGIMG.remove(id);
      return Promise.resolve();                     // 佐证材料属留痕资料，不因前端操作而删除
    };
    IMG.putBlob = function (blob, name, kind) {
      if (!server()) return ORIGIMG.putBlob(blob, name, kind);
      return G.Api.upload(blob, kind).then(function (r) { return (r && r.id) || null; });
    };
    IMG.stats = function () {
      if (!server()) return ORIGIMG.stats();
      var ids = {};
      (S.db.records || []).concat(S.db.disputes || []).forEach(function (r) {
        (r.photos || []).forEach(function (p) { ids[p.id] = 1; });
      });
      return Promise.resolve({ count: Object.keys(ids).length, bytes: 0, server: true });
    };
    IMG.clearAll = function () {
      if (!server()) return ORIGIMG.clearAll();
      return push(G.Api.post('admin/clear-photos'), { success: '照片库已清空' });
    };
    IMG.memoryOnly = function () { return server() ? false : ORIGIMG.memoryOnly(); };
  }

  /* ==================================================================
     统计：直接读服务端算好的结果（服务端与前端共用同一份 js/rules.js）
     ================================================================== */
  var origUserStats = R.userStats;
  R.userStats = function (db, userId, settings) {
    if (server() && db && db.stats && db.stats[userId]) return db.stats[userId];
    return origUserStats(db, userId, settings);
  };
  var origSemesterStats = R.semesterStats;
  R.semesterStats = function (db, userId, semester, settings) {
    if (server() && db && db.stats && db.stats[userId] && db.stats[userId].bySemester[semester]) {
      return db.stats[userId].bySemester[semester];
    }
    return origSemesterStats(db, userId, semester, settings);
  };
})(window);