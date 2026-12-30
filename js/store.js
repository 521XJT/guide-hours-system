/* 数据层：本地数据库（localStorage）+ 影像库（IndexedDB）+ 会话、消息、操作台账 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util;
  var DB_KEY = 'ghs.db.v4';
  var SESSION_KEY = 'ghs.session.v4';

  var Store = {
    db: null,
    session: null,

    /* ---------------- 初始化 ---------------- */
    load: function () {
      var raw = null;
      try { raw = localStorage.getItem(DB_KEY); } catch (e) { raw = null; }
      if (raw) {
        try { Store.db = JSON.parse(raw); } catch (e) { Store.db = null; }
      }
      if (!Store.db || Store.db.version !== 4) {
        Store.db = G.Seed.build();
        Store.save();
      }
      try { Store.session = localStorage.getItem(SESSION_KEY) || null; } catch (e) { Store.session = null; }
      Store.recountViolations();
      return Store.db;
    },

    save: function () {
      try {
        localStorage.setItem(DB_KEY, JSON.stringify(Store.db));
        return true;
      } catch (e) {
        if (G.UI && G.UI.toast) G.UI.toast('本地存储空间不足，请清理历史照片后重试', 'err');
        return false;
      }
    },

    reset: function () {
      Store.db = G.Seed.build();
      Store.session = null;
      try { localStorage.removeItem(SESSION_KEY); } catch (e) { }
      Store.save();
    },

    /* ---------------- 会话 ---------------- */
    login: function (userId) {
      Store.session = userId;
      try { localStorage.setItem(SESSION_KEY, userId); } catch (e) { }
    },
    logout: function () {
      Store.session = null;
      try { localStorage.removeItem(SESSION_KEY); } catch (e) { }
    },
    currentUser: function () {
      return Store.user(Store.session);
    },

    /* ---------------- 查询 ---------------- */
    user: function (id) {
      return (Store.db.users || []).filter(function (u) { return u.id === id; })[0] || null;
    },
    users: function (role) {
      return (Store.db.users || []).filter(function (u) { return !role || u.role === role; });
    },
    records: function (filter) {
      var f = filter || {};
      return (Store.db.records || []).filter(function (r) {
        if (f.userId && r.userId !== f.userId) return false;
        if (f.semester && r.semester !== f.semester) return false;
        if (f.type && r.type !== f.type) return false;
        if (f.status && r.status !== f.status) return false;
        if (f.violation && !r.violation) return false;
        return true;
      });
    },
    record: function (id) {
      return (Store.db.records || []).filter(function (r) { return r.id === id; })[0] || null;
    },
    activity: function (id) {
      return (Store.db.activities || []).filter(function (a) { return a.id === id; })[0] || null;
    },
    signupsOf: function (activityId) {
      return (Store.db.signups || []).filter(function (s) { return s.activityId === activityId; });
    },
    mySignup: function (activityId, userId) {
      return Store.signupsOf(activityId).filter(function (s) { return s.userId === userId; })[0] || null;
    },
    messagesOf: function (userId) {
      return (Store.db.messages || [])
        .filter(function (m) { return m.userId === userId || m.userId === '*'; })
        .sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
    },
    unreadCount: function (userId) {
      return Store.messagesOf(userId).filter(function (m) { return !m.read; }).length;
    },
    pendingReviewCount: function () {
      return (Store.db.records || []).filter(function (r) { return r.status === 'pending'; }).length;
    },
    openDisputes: function () {
      return (Store.db.disputes || []).filter(function (d) { return d.status === 'open'; });
    },

    /* ---------------- 写入 ---------------- */
    addRecord: function (record) {
      record.id = record.id || U.uid('rec');
      record.createdAt = record.createdAt || U.now();
      Store.db.records.push(record);
      Store.save();
      return record;
    },
    updateRecord: function (id, patch) {
      var r = Store.record(id);
      if (!r) return null;
      Object.keys(patch).forEach(function (k) { r[k] = patch[k]; });
      Store.save();
      return r;
    },
    removeRecord: function (id) {
      Store.db.records = (Store.db.records || []).filter(function (r) { return r.id !== id; });
      Store.save();
    },
    addActivity: function (a) {
      a.id = a.id || U.uid('act');
      a.createdAt = a.createdAt || U.now();
      Store.db.activities.push(a);
      Store.save();
      return a;
    },
    addSignup: function (activityId, userId) {
      var a = Store.activity(activityId);
      if (!a) return { ok: false, msg: '活动不存在' };
      var list = Store.signupsOf(activityId);
      if (list.some(function (s) { return s.userId === userId; })) return { ok: false, msg: '你已报名该活动' };
      if (list.length >= (a.capacity || 6)) return { ok: false, msg: '报名人数已满（上限 ' + (a.capacity || 6) + ' 人）' };
      Store.db.signups.push({ id: U.uid('sgn'), activityId: activityId, userId: userId, at: U.now() });
      Store.save();
      return { ok: true };
    },
    removeSignup: function (activityId, userId) {
      Store.db.signups = (Store.db.signups || []).filter(function (s) {
        return !(s.activityId === activityId && s.userId === userId);
      });
      Store.save();
    },
    addShift: function (s) {
      s.id = s.id || U.uid('shf');
      Store.db.shifts.push(s);
      Store.save();
      return s;
    },
    removeShift: function (id) {
      Store.db.shifts = (Store.db.shifts || []).filter(function (s) { return s.id !== id; });
      Store.save();
    },
    notifyShift: function (id) {
      var s = (Store.db.shifts || []).filter(function (x) { return x.id === id; })[0];
      if (!s || !s.userId) return false;
      Store.addMessage(s.userId, {
        cat: 'system', title: '值班提醒',
        body: '请于 ' + s.date + ' ' + s.start + '-' + s.end + ' 到示例记忆馆值班室值班，并线上签到。', link: '#/duty'
      });
      return true;
    },
    updateActivity: function (id, patch) {
      var a = Store.activity(id);
      if (!a) return null;
      Object.keys(patch).forEach(function (k) { a[k] = patch[k]; });
      Store.save();
      return a;
    },
    removeActivity: function (id) {
      Store.db.activities = (Store.db.activities || []).filter(function (a) { return a.id !== id; });
      Store.db.signups = (Store.db.signups || []).filter(function (s) { return s.activityId !== id; });
      Store.save();
    },
    addDispute: function (d) {
      d.id = d.id || U.uid('dsp');
      d.at = d.at || U.now();
      d.status = d.status || 'open';
      Store.db.disputes.push(d);
      Store.save();
      return d;
    },
    /* 管理员处理异议/申诉（本地模式实现；服务端模式由 store-server.js 覆盖） */
    handleDispute: function (disputeId, payload) {
      var d = (Store.db.disputes || []).filter(function (x) { return x.id === disputeId; })[0];
      if (!d) return null;
      var me = Store.currentUser();
      var r = d.recordId ? Store.record(d.recordId) : null;
      var o = payload || {};
      var note = String(o.note || '').trim();
      var result = o.result || 'keep';
      if (r && result === 'adjust') {
        var patch = { reviewedBy: me.id, reviewedAt: U.now(), reviewNote: '异议处理：' + note, status: 'approved' };
        var newMin = Number(o.minutes);
        if (newMin > 0) {
          if (r.type === 'duty') patch.checkOut = new Date(new Date(r.checkIn).getTime() + newMin * 60000).toISOString();
          else patch.durationMin = newMin;
        }
        Store.updateRecord(r.id, patch);
      }
      if (r && result === 'violation') {
        Store.updateRecord(r.id, {
          violation: true, status: 'approved', reviewedBy: me.id, reviewedAt: U.now(), reviewNote: note
        });
        Store.recountViolations();
        var u = Store.user(r.userId);
        Store.addMessage(r.userId, {
          cat: 'warn', title: '记录被认定违规，学时学分已取消',
          body: note + '。当前累计违规 ' + (u ? u.violationCount : 1) + ' 次'
            + (u && u.warned ? '，已触发违规预警，取消本学期评优资格' : '') + '。', link: '#/mine'
        });
      }
      var resultText = {
        keep: '维持原认定，异议/申诉不成立',
        adjust: '已核实并调整记录后维持认定',
        violation: '认定违规，取消该条学时学分并记违规 1 次'
      }[result] || '已处理';
      d.status = 'closed';
      d.handledBy = me.id;
      d.handledAt = U.now();
      d.result = result;
      d.resultText = resultText;
      d.handleNote = note;
      Store.addMessage(d.submitterId, {
        cat: 'dispute', title: '你提交的' + (d.kind === 'objection' ? '异议' : '申诉') + '已处理',
        body: '处理结论：' + resultText + '。' + note, link: '#/disputes?status=closed'
      });
      if (r && r.userId !== d.submitterId) {
        Store.addMessage(r.userId, { cat: 'dispute', title: '你的一条记录被核实处理', body: '结论：' + resultText + '。' + note, link: '#/mine' });
      }
      Store.log('处理' + (d.kind === 'objection' ? '异议' : '申诉'), resultText + '：' + note, me);
      Store.save();
      return d;
    },
    addMessage: function (userId, msg) {
      msg.id = msg.id || U.uid('msg');
      msg.userId = userId;
      msg.at = msg.at || U.now();
      msg.read = false;
      Store.db.messages.push(msg);
      Store.save();
      return msg;
    },
    notifyRole: function (role, msg) {
      Store.users(role).forEach(function (u) {
        var m = JSON.parse(JSON.stringify(msg));
        m.id = null;
        Store.addMessage(u.id, m);
      });
    },
    markRead: function (id, read) {
      var m = (Store.db.messages || []).filter(function (x) { return x.id === id; })[0];
      if (m) { m.read = read === undefined ? true : !!read; Store.save(); }
    },
    markAllRead: function (userId) {
      (Store.db.messages || []).forEach(function (m) { if (m.userId === userId) m.read = true; });
      Store.save();
    },
    /* 人员与规则参数 */
    addUser: function (u) {
      if (!u || !u.password || String(u.password).length < 8) throw new Error('请设置至少 8 位演示口令');
      var nu = Object.assign({
        id: U.uid('u'), role: 'guide', title: '示例记忆馆讲解员（虚构）',
        violationCount: 0, violationIds: [], warned: false
      }, u);
      Store.db.users.push(nu);
      Store.addMessage(nu.id, {
        cat: 'training', title: nu.trainingCompleted ? '欢迎加入示例记忆馆讲解员团队' : '请完成岗前培训',
        body: nu.trainingCompleted ? '你的填报权限已开通，可开始提交值班与讲解任务。'
          : '请参加岗前培训并通过考核，由演示管理员确认后即可填报任务。', link: '#/dashboard'
      });
      Store.log('新增讲解员', nu.name + '（' + nu.studentId + '）', Store.currentUser());
      Store.save();
      return nu;
    },
    setTraining: function (userId, done) {
      var u = Store.user(userId);
      if (!u) return null;
      u.trainingCompleted = !!done;
      u.trainingAt = done ? U.now() : null;
      Store.addMessage(u.id, {
        cat: 'training', title: done ? '岗前培训已完成，填报权限已开通' : '岗前培训状态被取消',
        body: done ? '你已通过岗前培训考核，现在可以提交值班与讲解任务记录。'
          : '管理员取消了你的岗前培训状态，填报功能已暂停，请联系演示管理员。', link: '#/dashboard'
      });
      Store.log(done ? '确认岗前培训' : '取消岗前培训', u.name, Store.currentUser());
      Store.save();
      return u;
    },
    updateSettings: function (patch) {
      Store.db.settings = Object.assign({}, Store.db.settings, patch);
      Store.log('修改规则参数', Object.keys(patch || {}).map(function (k) { return k + '=' + patch[k]; }).join('，'), Store.currentUser());
      Store.save();
    },
    resetSettings: function () {
      var d = JSON.parse(JSON.stringify(G.Rules.DEFAULT_SETTINGS));
      ['minutesPerHour', 'dutyBaseHours', 'tourPoint', 'pointsThreshold', 'doubleScope', 'pointsScope',
        'hoursPerCredit', 'creditCapSemester', 'creditCapTotal', 'creditNeedDutyHours', 'laborCountsInReport',
        'laborMaxPerActivity', 'warningViolationCount'].forEach(function (k) { Store.db.settings[k] = d[k]; });
      Store.log('恢复默认规则参数', '按合成演示规则 demo-1.0 默认值重置', Store.currentUser());
      Store.save();
    },
    addSemester: function (code) {
      if ((Store.db.settings.semesters || []).indexOf(code) >= 0) return { ok: false, msg: '该学期已存在' };
      Store.db.settings.semesters.push(code);
      Store.log('新增学期', code, Store.currentUser());
      Store.save();
      return { ok: true };
    },
    log: function (action, detail, actor) {
      Store.db.logs = Store.db.logs || [];
      Store.db.logs.unshift({
        id: U.uid('log'),
        at: U.now(),
        action: action,
        detail: detail || '',
        actorId: actor ? actor.id : (Store.session || ''),
        actorName: actor ? actor.name : ((Store.currentUser() || {}).name || '系统')
      });
      if (Store.db.logs.length > 600) Store.db.logs.length = 600;
      Store.save();
    },

    /* 违规台账重算：以记录为准，回写用户违规次数与预警标记 */
    recountViolations: function () {
      var s = (Store.db.settings || {}).warningViolationCount || 2;
      (Store.db.users || []).forEach(function (u) {
        var vids = (Store.db.records || []).filter(function (r) {
          return r.userId === u.id && r.violation;
        }).map(function (r) { return r.id; });
        u.violationIds = vids;
        u.violationCount = vids.length;
        u.warned = vids.length >= s;
      });
    },

    semesterStatus: function (sem) {
      Store.db.semesterStatus = Store.db.semesterStatus || {};
      return Store.db.semesterStatus[sem] || {};
    },
    setSemesterStatus: function (sem, patch) {
      Store.db.semesterStatus = Store.db.semesterStatus || {};
      Store.db.semesterStatus[sem] = Object.assign({}, Store.semesterStatus(sem), patch);
      Store.save();
    }
  };

  /* ==================================================================
     影像库（IndexedDB）：照片与记录绑定，长期留痕
     ================================================================== */
  var IMG_DB = 'ghs.images.v4';
  var imgDbPromise = null;
  var urlCache = {};
  var metaCache = {};
  var memOnly = false;      // IndexedDB 不可用时的降级模式（照片仅本次会话有效）

  function openImgDb() {
    if (imgDbPromise) return imgDbPromise;
    imgDbPromise = new Promise(function (resolve, reject) {
      if (!global.indexedDB) return reject(new Error('当前浏览器不支持 IndexedDB'));
      var req = indexedDB.open(IMG_DB, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return imgDbPromise;
  }

  function tx(mode, fn) {
    return openImgDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction('images', mode);
        var store = t.objectStore('images');
        var out = fn(store);
        t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }

  var Images = {
    loaded: 0,
    memoryOnly: function () { return memOnly; },

    init: async function () {
      try {
        var all = await tx('readonly', function (store) { return store.getAll(); });
        (all || []).forEach(function (item) {
          metaCache[item.id] = item;
          urlCache[item.id] = URL.createObjectURL(item.blob);
        });
        Images.loaded = (all || []).length;
      } catch (e) {
        memOnly = true;
        console.warn('影像库（IndexedDB）不可用，已切换为本次会话内存模式：', e);
      }
      return Images.loaded;
    },

    url: function (id) {
      if (!id) return '';
      if (!urlCache[id]) {
        var m = metaCache[id];
        if (m && m.blob) urlCache[id] = URL.createObjectURL(m.blob);
      }
      return urlCache[id] || '';
    },
    meta: function (id) { return metaCache[id] || null; },
    has: function (id) { return !!urlCache[id] || !!metaCache[id]; },

    putBlob: async function (blob, name, kind, explicitId) {
      var id = explicitId || U.uid('img');
      var item = { id: id, blob: blob, name: name || '照片', kind: kind || '', size: blob.size, at: U.now() };
      if (!memOnly) {
        try {
          await tx('readwrite', function (store) { store.put(item); });
        } catch (e) {
          memOnly = true;
          console.warn('照片写入 IndexedDB 失败，已转为内存模式：', e);
        }
      }
      metaCache[id] = item;
      urlCache[id] = URL.createObjectURL(blob);
      return id;
    },

    /* 由 dataURL 写入（用于演示数据） */
    putDataUrl: async function (dataUrl, name, kind) {
      var res = await fetch(dataUrl);
      var blob = await res.blob();
      return Images.putBlob(blob, name, kind);
    },

    /* 读取本地文件 -> 等比压缩 -> 入库，返回 id */
    fromFile: async function (file, opts) {
      var o = opts || {};
      var maxSide = o.maxSide || 1280;
      var quality = o.quality || 0.74;
      var blob = file;
      try {
        if (/^image\//.test(file.type) && file.type !== 'image/gif') {
          blob = await compress(file, maxSide, quality);
        }
      } catch (e) {
        console.warn('照片压缩失败，按原图保存：', e);
        blob = file;
      }
      return Images.putBlob(blob, file.name, o.kind);
    },

    remove: async function (id) {
      try { await tx('readwrite', function (store) { store.delete(id); }); } catch (e) { }
      if (urlCache[id]) { URL.revokeObjectURL(urlCache[id]); delete urlCache[id]; }
      delete metaCache[id];
    },

    stats: async function () {
      var list = Object.keys(metaCache).map(function (k) { return metaCache[k]; });
      return { count: list.length, bytes: U.sum(list, function (x) { return x.size || 0; }) };
    },

    clearAll: async function () {
      try { await tx('readwrite', function (store) { store.clear(); }); } catch (e) { }
      Object.keys(urlCache).forEach(function (k) { URL.revokeObjectURL(urlCache[k]); });
      urlCache = {}; metaCache = {};
    }
  };

  function compress(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        var scale = Math.min(1, maxSide / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement('canvas');
        canvas.width = cw; canvas.height = ch;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        canvas.toBlob(function (blob) {
          URL.revokeObjectURL(url);
          if (blob) resolve(blob); else reject(new Error('压缩失败'));
        }, 'image/jpeg', quality);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('图片读取失败')); };
      img.src = url;
    });
  }

  Store.Images = Images;
  G.Store = Store;
  G.Images = Images;
})(window);
