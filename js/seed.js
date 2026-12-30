/* 合成演示数据：虚构人员 + 两个学期的值班 / 讲解 / 公益劳动示例记录
   —— 所有姓名、编号、单位、活动、评语、照片占位图均为合成，不代表任何真实组织或个人。
   —— 固定随机种子生成，仅用于演示系统流程；服务端首次启动时自动导入，不随仓库提交运行数据。 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util;

  /* 仅单机演示模式（浏览器本地存储）使用的模拟口令；服务端模式不使用此值。 */
  var LOCAL_DEMO_PASSWORD = 'local-demo-only';

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* 全部为虚构参观单位；UI 与报表中都会直接显示“（虚构）”。 */
  var UNITS = ['河港小学（虚构）', '云杉中学（虚构）', '青禾读书会（虚构）', '柳岸社区（虚构）',
    '星光志愿队（虚构）', '海湾中学（虚构）', '松林小学（虚构）', '桥西文化站（虚构）',
    '晨星书院（虚构）', '滨河图书馆（虚构）', '山谷中学（虚构）', '银杏社区（虚构）'];

  var GUIDES = [
    { name: '小舟（虚构）', sid: 'DEMO-G001', join: '2025-2026-1' },
    { name: '小岚（虚构）', sid: 'DEMO-G002', join: '2025-2026-1' },
    { name: '阿澈（虚构）', sid: 'DEMO-G003', join: '2025-2026-1' },
    { name: '小满（虚构）', sid: 'DEMO-G004', join: '2025-2026-1' },
    { name: '南星（虚构）', sid: 'DEMO-G005', join: '2025-2026-1' },
    { name: '小原（虚构）', sid: 'DEMO-G006', join: '2025-2026-2' },
    { name: '秋实（虚构）', sid: 'DEMO-G007', join: '2025-2026-2' },
    { name: '山茶（虚构）', sid: 'DEMO-G008', join: '2025-2026-2' },
    { name: '远山（虚构）', sid: 'DEMO-G009', join: '2025-2026-2' },
    { name: '冬青（虚构）', sid: 'DEMO-G010', join: '2026-2027-1', training: false }
  ];

  /* 虚构演示角色在两个学期的示例业务量，用于造出有梯度的统计样本 */
  var PROFILES = {
    '小舟（虚构）': { past: { duty: 18, tour: 12, labor: 2 }, now: { duty: 6, tour: 4, labor: 0 } },
    '小岚（虚构）': { past: { duty: 12, tour: 9, labor: 2 }, now: { duty: 5, tour: 3, labor: 0 } },
    '阿澈（虚构）': { past: { duty: 8, tour: 5, labor: 1 }, now: { duty: 4, tour: 2, labor: 0 } },
    '小满（虚构）': { past: { duty: 11, tour: 7, labor: 2 }, now: { duty: 5, tour: 3, labor: 0 } },
    '南星（虚构）': { past: { duty: 7, tour: 4, labor: 1 }, now: { duty: 4, tour: 2, labor: 0 } },
    '小原（虚构）': { past: { duty: 9, tour: 6, labor: 1 }, now: { duty: 4, tour: 2, labor: 0 } },
    '秋实（虚构）': { past: { duty: 6, tour: 3, labor: 1 }, now: { duty: 3, tour: 2, labor: 1 } },
    '山茶（虚构）': { past: { duty: 10, tour: 8, labor: 2 }, now: { duty: 5, tour: 3, labor: 0 } },
    '远山（虚构）': { past: { duty: 5, tour: 2, labor: 0 }, now: { duty: 3, tour: 1, labor: 0 } },
    '冬青（虚构）': { past: { duty: 0, tour: 0, labor: 0 }, now: { duty: 0, tour: 0, labor: 0 } }
  };

  var imgSeq = 0;
  var photoQueue = [];

  function photo(ownerName, kind, label, dateStr) {
    imgSeq += 1;
    var id = 'img-seed-' + imgSeq;
    photoQueue.push({ id: id, kind: kind, label: label, owner: ownerName, date: dateStr });
    return { id: id, kind: kind, name: label };
  }

  function iso(dateStr, hh, mm) {
    var p = dateStr.split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), hh || 9, mm || 0, 0).toISOString();
  }

  function addDays(dateStr, n) {
    var p = dateStr.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    d.setDate(d.getDate() + n);
    return U.toDateInput(d);
  }

  function build() {
    var rnd = mulberry32(20260101);
    imgSeq = 0; photoQueue = [];
    var db = {
      version: 4,
      createdAt: U.now(),
      settings: JSON.parse(JSON.stringify(G.Rules.DEFAULT_SETTINGS)),
      users: [], records: [], activities: [], signups: [], shifts: [], disputes: [], messages: [], logs: [], semesterStatus: {}
    };
    db.settings.semesters = ['2025-2026-2', '2026-2027-1'];
    db.settings.currentSemester = '2026-2027-1';
    var PAST = '2025-2026-2', NOW = '2026-2027-1';

    /* ---------- 虚构用户 ---------- */
    db.users.push({
      id: 'u-admin', name: '明台（虚构）', studentId: 'DEMO-ADMIN-01', role: 'admin',
      title: '演示管理员（虚构）', password: LOCAL_DEMO_PASSWORD, trainingCompleted: true, joinSemester: '2024-2025-1'
    });
    db.users.push({
      id: 'u-teacher', name: '青禾（虚构）', studentId: '', role: 'teacher',
      title: '演示指导老师（虚构）', password: LOCAL_DEMO_PASSWORD, trainingCompleted: true, joinSemester: '2020-2021-1'
    });
    GUIDES.forEach(function (g, i) {
      db.users.push({
        id: 'u-' + (i + 1), name: g.name, studentId: g.sid, role: 'guide', title: '示例记忆馆讲解员（虚构）',
        password: LOCAL_DEMO_PASSWORD, trainingCompleted: g.training === undefined ? true : g.training,
        trainingAt: g.training === undefined ? iso('2025-09-10', 9, 0) : null,
        joinSemester: g.join, violationCount: 0, violationIds: [], warned: false
      });
    });
    var guides = db.users.filter(function (u) { return u.role === 'guide'; });
    var byName = {};
    guides.forEach(function (u) { byName[u.name] = u; });

    /* ---------- 纯虚构的公益劳动示例活动 ---------- */
    var acts = [
      { sem: PAST, title: '示例活动：展示板边角清洁（合成演示）', date: '2026-03-21', cap: 4, desc: '合成演示任务：模拟擦拭展示板边角，不涉及任何真实场馆或藏品。', closed: true },
      { sem: PAST, title: '示例活动：导览卡片分类（合成演示）', date: '2026-04-18', cap: 4, desc: '合成演示任务：将虚构颜色的示例导览卡分类装袋，不对应真实资料。', closed: true },
      { sem: PAST, title: '示例活动：指引标识整理（合成演示）', date: '2026-05-23', cap: 4, desc: '合成演示任务：整理虚构的参观指引牌，不涉及真实馆务。', closed: true },
      { sem: NOW, title: '示例活动：演示物料整理（合成演示）', date: '2026-09-05', cap: 4, desc: '合成演示任务：将虚构的演示物料分盒，仅用于展示学时流水。', closed: false },
      { sem: NOW, title: '示例活动：虚构导览页装订（合成演示）', date: '2026-09-19', cap: 4, desc: '合成演示任务：装订无真实内容的虚构导览页，仅用于功能演示。', closed: false }
    ];
    acts.forEach(function (a) {
      db.activities.push({
        id: U.uid('act'), semester: a.sem, title: a.title, date: a.date, capacity: a.cap,
        desc: a.desc, closed: a.closed, createdBy: 'u-admin', createdAt: iso(a.date, 8, 0)
      });
    });

    function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
    function ri(min, max) { return min + Math.floor(rnd() * (max - min + 1)); }

    /* ---------- 记录生成（全部为合成演示值） ---------- */
    function genDuty(user, semester, count, baseDate, spanDays, opts) {
      var o = opts || {};
      for (var i = 0; i < count; i++) {
        var day = addDays(baseDate, Math.floor(spanDays * (i + rnd() * 0.8) / Math.max(1, count)));
        var startH = ri(9, 15), startM = pick([0, 30]);
        var minutes = o.minutes || pick([120, 150, 180, 210, 240, 240, 270]);
        var endTotal = startH * 60 + startM + minutes;
        var endH = Math.floor(endTotal / 60), endM = endTotal % 60;
        var isLast = endH >= 17;
        var photos = [photo(user.name, 'duty', '合成演示：值班签到示意', day)];
        var status = 'approved', violation = false, reviewNote = '';
        if (o.forceViolation && i === o.forceViolation.index) {
          violation = true; status = 'approved';
          reviewNote = o.forceViolation.note || '合成演示：假定演示工时超出示例范围，该条不算入演示学时。';
        } else if (rnd() < o.pendingRate) { status = 'pending'; }
        db.records.push({
          id: U.uid('rec'), type: 'duty', userId: user.id, semester: semester, date: day,
          checkIn: iso(day, startH, startM), checkOut: iso(day, endH, endM), photos: photos,
          isLastShift: isLast, roomCleared: isLast ? (rnd() < 0.75) : null, note: '',
          status: status, violation: violation,
          reviewedBy: status === 'approved' || violation ? 'u-admin' : null,
          reviewedAt: status === 'approved' || violation ? iso(day, 20, 0) : null,
          reviewNote: reviewNote,
          createdAt: iso(day, endH, endM + 5 > 59 ? 59 : endM + 5)
        });
      }
    }

    function genTour(user, semester, count, baseDate, spanDays, opts) {
      var o = opts || {};
      for (var i = 0; i < count; i++) {
        var day = addDays(baseDate, Math.floor(spanDays * (i + rnd() * 0.9) / Math.max(1, count)));
        var h = ri(9, 16);
        var minutes = o.minutes || pick([30, 40, 45, 50, 60, 60, 75]);
        var unit = pick(UNITS);
        var visitors = ri(12, 90);
        var missSignin = (o.missingSigninFrom !== undefined && i >= o.missingSigninFrom);
        var photos = [photo(user.name, 'scene', '合成演示：讲解现场示意', day)];
        var hasVisitorSign = true;
        if (missSignin) {
          hasVisitorSign = false;
        } else if (rnd() < 0.08) {
          hasVisitorSign = true;
        } else {
          photos.push(photo(user.name, 'signin', '合成演示：访客签到表示意', day));
        }
        var status = 'approved', violation = false, reviewNote = '';
        if (o.forceViolationTour && i === o.forceViolationTour.index) {
          violation = true; status = 'approved';
          reviewNote = o.forceViolationTour.note || '合成演示：假定演示讲解时长超出示例范围，该条不算入演示学时。';
        } else if (missSignin) { status = 'pending'; } else if (rnd() < o.pendingRate) { status = 'pending'; }
        db.records.push({
          id: U.uid('rec'), type: 'tour', userId: user.id, semester: semester, date: day,
          startAt: iso(day, h, 0), durationMin: minutes, unit: unit, visitors: visitors,
          photos: photos, hasVisitorSign: hasVisitorSign, note: '', status: status, violation: violation,
          reviewedBy: (status === 'approved' || violation) ? 'u-admin' : null,
          reviewedAt: (status === 'approved' || violation) ? iso(day, 21, 0) : null,
          reviewNote: reviewNote, createdAt: iso(day, h + 1, 10)
        });
      }
    }

    function genLabor(user, semester, count, semActs, opts) {
      var o = opts || {};
      for (var i = 0; i < count && i < semActs.length; i++) {
        var act = semActs[i];
        var day = act.date;
        var minutes = o.minutes || pick([90, 120, 150, 180]);
        var cardOk = !(o.cardMissingFrom !== undefined && i >= o.cardMissingFrom);
        var photos = [
          photo(user.name, 'register', '合成演示：示例报名记录', addDays(day, -2)),
          photo(user.name, 'scene', '合成演示：劳动现场示意', day)
        ];
        var status = rnd() < (o.pendingRate === undefined ? 0.15 : o.pendingRate) ? 'pending' : 'approved';
        db.signups.push({ id: U.uid('sgn'), activityId: act.id, userId: user.id, at: iso(addDays(day, -3), 10, 0) });
        db.records.push({
          id: U.uid('rec'), type: 'labor', userId: user.id, semester: semester,
          activityId: act.id, activityTitle: act.title, date: day, durationMin: minutes, photos: photos,
          cardIssued: cardOk, note: '', status: status, violation: false,
          reviewedBy: status === 'approved' ? 'u-admin' : null,
          reviewedAt: status === 'approved' ? iso(day, 21, 30) : null,
          reviewNote: '', createdAt: iso(day, 17, 0)
        });
      }
    }

    var pastActs = db.activities.filter(function (a) { return a.semester === PAST; });
    var nowActs = db.activities.filter(function (a) { return a.semester === NOW; });
    guides.forEach(function (u) {
      var p = PROFILES[u.name];
      if (!p) return;
      var pastOpts = { pendingRate: 0.04 };
      var nowOpts = { pendingRate: 0.34 };
      if (u.name === '阿澈（虚构）') {
        pastOpts.forceViolation = { index: 2, note: '合成演示：假设值班时长与演示记录不符，该条不计学时并记演示违规 1 次。' };
        nowOpts.forceViolationTour = { index: 1, note: '合成演示：假设讲解时长与示例记录不符，该条不计学时与讲解分，并记演示违规 1 次。' };
      }
      if (u.name === '远山（虚构）') { nowOpts.pendingRate = 0.5; }
      if (u.name === '南星（虚构）') { nowOpts.missingSigninFrom = 1; }
      if (u.name === '秋实（虚构）') { nowOpts.cardMissingFrom = 0; pastOpts.cardMissingFrom = 1; }
      if (u.name === '山茶（虚构）') { nowOpts.pendingRate = 0.6; }
      genDuty(u, PAST, p.past.duty, '2026-03-02', 108, pastOpts);
      genTour(u, PAST, p.past.tour, '2026-03-05', 105, pastOpts);
      genLabor(u, PAST, p.past.labor, pastActs, pastOpts);
      genDuty(u, NOW, p.now.duty, '2026-09-01', 12, nowOpts);
      genTour(u, NOW, p.now.tour, '2026-09-01', 12, nowOpts);
      genLabor(u, NOW, p.now.labor, nowActs, nowOpts);
    });

    /* ---------- 虚构排班计划（演示用） ---------- */
    var shiftPlan = [
      ['2026-09-14', '09:00', '12:00', '小舟（虚构）'],
      ['2026-09-14', '14:00', '17:00', '小岚（虚构）'],
      ['2026-09-15', '09:00', '12:00', '小满（虚构）'],
      ['2026-09-16', '14:00', '17:00', '小原（虚构）'],
      ['2026-09-18', '09:00', '12:00', '山茶（虚构）'],
      ['2026-09-19', '09:00', '12:00', '秋实（虚构）']
    ];
    shiftPlan.forEach(function (s) {
      db.shifts.push({
        id: U.uid('shf'), semester: NOW, date: s[0], start: s[1], end: s[2],
        userId: byName[s[3]] ? byName[s[3]].id : '', createdBy: 'u-admin', createdAt: U.now()
      });
    });

    /* ---------- 纯合成的异议 / 申诉场景 ---------- */
    var recAche = db.records.filter(function (r) { return r.userId === byName['阿澈（虚构）'].id && r.violation; })[0];
    var recXiaolan = db.records.filter(function (r) { return r.userId === byName['小岚（虚构）'].id && r.type === 'duty'; })[0];
    db.disputes.push({
      id: U.uid('dsp'), kind: 'objection', status: 'open', recordId: recAche ? recAche.id : '',
      submitterId: byName['南星（虚构）'].id,
      reason: '【合成演示】假设对一条示例值班记录有疑问，提交给演示管理员核对；不指向任何真实人员或事件。',
      photos: [photo('南星（虚构）', 'duty', '合成演示：示例异议材料', '2026-03-14')],
      at: iso('2026-09-08', 15, 20)
    });
    db.disputes.push({
      id: U.uid('dsp'), kind: 'appeal', status: 'open', recordId: recXiaolan ? recXiaolan.id : '',
      submitterId: byName['小岚（虚构）'].id,
      reason: '【合成演示】假设对一条示例记录的填报内容有疑问，申请演示管理员按示例流程核对。',
      photos: [], at: iso('2026-09-10', 20, 5)
    });
    db.disputes.push({
      id: U.uid('dsp'), kind: 'objection', status: 'closed', recordId: recAche ? recAche.id : '',
      submitterId: byName['小满（虚构）'].id,
      reason: '【合成演示】假设对一条示例讲解记录的时长有疑问。',
      photos: [], at: iso('2026-06-20', 10, 0), handledBy: 'u-admin', handledAt: iso('2026-06-21', 9, 30),
      handleNote: '合成演示：管理员已按示例流程标记为演示违规，该条不计演示学时。', result: 'violation'
    });

    /* ---------- 演示消息 ---------- */
    db.messages.push({
      id: U.uid('msg'), userId: '*', cat: 'rule', title: '《通用示例规则（合成演示）》已启用',
      body: '本系统使用完全虚构的示例规则与合成数据，所有计算结果仅用于功能演示，不代表任何真实制度或真实评价。请在“通用示例规则”页查看演示说明。',
      at: iso('2026-09-01', 8, 0), read: true
    });
    guides.forEach(function (u) {
      var issues = G.Rules.userStats(db, u.id, db.settings).materialsIssues;
      if (issues.length) {
        db.messages.push({
          id: U.uid('msg'), userId: u.id, cat: 'material', title: '有 ' + issues.length + ' 条示例记录材料待补全',
          body: issues[0].issues.join('；') + '。这是合成演示消息，可在“我的记录”体验补传流程。',
          link: '#/mine', at: iso('2026-09-11', 9, 15), read: false
        });
      }
      if (!u.trainingCompleted) {
        db.messages.push({
          id: U.uid('msg'), userId: u.id, cat: 'training', title: '示例岗前培训未完成，暂不能填报',
          body: '这是合成演示账号：请先体验演示培训确认流程，演示管理员确认后才可提交示例记录。',
          link: '#/dashboard', at: iso('2026-09-02', 9, 0), read: false
        });
      }
      if (u.warned) {
        db.messages.push({
          id: U.uid('msg'), userId: u.id, cat: 'warn', title: '合成演示预警：已累计 ' + u.violationCount + ' 次示例违规',
          body: '根据通用示例规则（合成演示），达到示例阈值会触发演示预警；该结果完全虚构，不指向任何真实人员。',
          at: iso('2026-09-09', 10, 0), read: false
        });
      }
    });
    db.messages.push({
      id: U.uid('msg'), userId: 'u-admin', cat: 'audit', title: '有 ' + db.records.filter(function (r) { return r.status === 'pending'; }).length + ' 条示例记录待审核',
      body: '合成演示：请体验“审核中心”的待审核列表，逾期未审核的示例记录不计入演示统计。',
      link: '#/review', at: iso('2026-09-12', 8, 30), read: false
    });
    db.messages.push({
      id: U.uid('msg'), userId: 'u-admin', cat: 'dispute', title: '有 2 条示例异议/申诉待处理',
      body: '合成演示：包含 1 条示例异议、1 条示例申诉，请核实虚构材料后体验处理流程。',
      link: '#/disputes', at: iso('2026-09-10', 20, 10), read: false
    });
    db.messages.push({
      id: U.uid('msg'), userId: 'u-teacher', cat: 'semester', title: '合成演示：上学期（2025-2026-2）示例结果已生成',
      body: '这是合成演示通知：请查阅虚构报表并体验学期确认流程，数据不对应任何真实组织。',
      link: '#/reports', at: iso('2026-09-07', 11, 0), read: false
    });

    /* ---------- 演示操作台账 ---------- */
    db.logs = [
      { id: U.uid('log'), at: iso('2026-09-12', 8, 30), action: '系统初始化', detail: '导入合成演示数据：10 名虚构讲解员、2 个学期的示例业务数据', actorId: 'u-admin', actorName: '明台（虚构）' },
      { id: U.uid('log'), at: iso('2026-09-07', 11, 0), action: '学期结果确认', detail: '演示指导老师确认 2025-2026-2 学期示例结果（合成演示）', actorId: 'u-teacher', actorName: '青禾（虚构）' }
    ];
    db.semesterStatus = {
      '2025-2026-2': { confirmed: true, confirmedBy: 'u-teacher', confirmedAt: iso('2026-09-07', 11, 0) },
      '2026-2027-1': { confirmed: false }
    };

    var warnAt = db.settings.warningViolationCount || 2;
    db.users.forEach(function (u) {
      var vids = db.records.filter(function (r) { return r.userId === u.id && r.violation; }).map(function (r) { return r.id; });
      u.violationIds = vids; u.violationCount = vids.length; u.warned = vids.length >= warnAt;
    });
    db.seedPhotoQueue = photoQueue;
    db.flagSeedImages = false;
    return db;
  }

  /* 生成带“合成演示占位图”标识的 SVG，绝不是真实照片或真实佐证材料 */
  function svgFor(item) {
    var palette = {
      scene: ['#8c1d2c', '#c25a68'], signin: ['#1f5f8b', '#4a93c0'],
      duty: ['#7a5a1a', '#c8a45c'], register: ['#1f8a52', '#54b881'],
      visitor: ['#4a3f7a', '#8a7fc0'], labor: ['#6b3a1a', '#b8783f']
    };
    var c = palette[item.kind] || ['#555', '#999'];
    var label = U.esc(item.label || '合成演示材料');
    var owner = U.esc(item.owner || '虚构演示角色');
    var date = U.esc(item.date || '');
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320">'
      + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0%" stop-color="' + c[0] + '"/><stop offset="100%" stop-color="' + c[1] + '"/></linearGradient></defs>'
      + '<rect width="480" height="320" fill="url(#g)"/>'
      + '<g fill="#ffffff" opacity="0.14"><circle cx="392" cy="66" r="46"/><circle cx="86" cy="270" r="70"/></g>'
      + '<rect x="24" y="24" width="432" height="272" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="2" rx="10"/>'
      + '<text x="42" y="140" fill="#ffffff" font-size="24" font-family="Microsoft YaHei,sans-serif">' + label + '</text>'
      + '<text x="42" y="184" fill="#ffffff" opacity="0.9" font-size="16" font-family="Microsoft YaHei,sans-serif">' + owner + (date ? ' · ' + date : '') + '</text>'
      + '<text x="42" y="226" fill="#ffffff" opacity="0.85" font-size="14" font-family="Microsoft YaHei,sans-serif">合成演示占位图 · 非真人照片</text>'
      + '<text x="42" y="256" fill="#ffffff" opacity="0.75" font-size="12" font-family="Microsoft YaHei,sans-serif">不构成任何真实证明或评价</text>'
      + '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function seedImages(db) {
    var queue = db.seedPhotoQueue || [];
    if (db.flagSeedImages) return Promise.resolve(0);
    var seq = Promise.resolve();
    var n = 0;
    queue.forEach(function (item) {
      seq = seq.then(function () {
        return G.Images.putDataUrl(svgFor(item), item.label, item.kind, item.id);
      }).then(function () { n += 1; });
    });
    return seq.then(function () {
      if (G.Images.memoryOnly && G.Images.memoryOnly()) return n;
      db.flagSeedImages = true; delete db.seedPhotoQueue; G.Store.save(); return n;
    });
  }

  G.Seed = { build: build, seedImages: seedImages, SVG: svgFor, UNITS: UNITS, LOCAL_DEMO_PASSWORD: LOCAL_DEMO_PASSWORD };
})(window);