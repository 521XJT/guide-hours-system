/* 合成演示用学时学分计算引擎
   —— 下方所有参数仅为完全虚构的通用示例规则（demo-1.0），不是任何真实组织制度。
   核心区分：原始学时（原始出勤口径） vs 上报学时（课程实践演示学口径）。 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util;

  var DEFAULT_SETTINGS = {
    currentSemester: '2026-2027-1',
    semesters: ['2025-2026-2', '2026-2027-1'],
    minutesPerHour: 30,            // 合成示例：30 分钟 = 1 学时
    dutyBaseHours: 1,              // 合成示例：每次值班基础 1 学时
    tourPoint: 0.5,                // 合成示例：每次讲解任务 0.5 演示积分
    pointsThreshold: 3,            // 合成示例：演示积分累计满 3 分
    doubleScope: 'tour',           // 翻倍范围：tour=仅讲解学时 / all=值班+讲解
    pointsScope: 'cumulative',     // 讲解分是否累计判定：cumulative / semester
    hoursPerCredit: 20,            // 合成示例：20 学时 = 1 学分
    creditCapSemester: 1.0,        // 合成示例：单学期演示学分上限
    creditCapTotal: 2,             // 合成示例：累计两学期演示学分上限
    creditNeedDutyHours: 24,       // 合成示例：演示值班学时条件
    laborCountsInReport: true,     // 合成示例：劳动学时是否计入上报学时
    laborMaxPerActivity: 4,        // 合成示例：每次活动人数上限
    warningViolationCount: 2,      // 合成示例：违规次数达到该值触发演示预警
    ruleVersion: 'demo-1.0'
  };

  var STATUS_TEXT = {
    active: '值班中',
    pending: '待审核',
    approved: '已通过',
    rejected: '已驳回',
    incomplete: '材料不全'
  };

  var TYPE_TEXT = { duty: '值班', tour: '讲解任务', labor: '公益劳动' };

  var PHOTO_KINDS = {
    duty: [{ kind: 'duty', label: '值班材料（合成演示：签到本示意）' }],
    tour: [
      { kind: 'scene', label: '讲解现场图（合成演示占位图）', required: true },
      { kind: 'visitor', label: '访客参观示意图（合成演示）' },
      { kind: 'signin', label: '访客签到表示意（合成演示）' }
    ],
    labor: [
      { kind: 'register', label: '报名记录图（合成演示）', required: true },
      { kind: 'scene', label: '劳动现场示意图（合成演示）', required: true }
    ]
  };

  /* ------------------------------------------------------------------
     单条记录计算
     ------------------------------------------------------------------ */
  function materialsOf(record) {
    var photos = record.photos || [];
    var has = function (kind) { return photos.some(function (p) { return p.kind === kind; }); };
    var issues = [];

    if (record.type === 'tour') {
      // 示例校验：无现场图（或访客参观示意图）时演示材料不全
      if (!has('scene') && !has('visitor')) issues.push('缺少讲解现场图或访客参观示意图');
      // 硬性校验：无访客签到记录不予认定
      if (!has('signin') && !record.hasVisitorSign) issues.push('缺少访客签到示意材料或演示管理员核验标记');
    } else if (record.type === 'labor') {
      if (!has('register')) issues.push('缺少报名记录示意图');
      if (!has('scene')) issues.push('缺少劳动现场示意图');
      if (!record.cardIssued) issues.push('劳动确认卡尚未确认');
    }
    return { ok: issues.length === 0, issues: issues, photos: photos.length };
  }

  function rawMinutes(record) {
    if (record.type === 'duty') return U.minutesBetween(record.checkIn, record.checkOut);
    return U.num(record.durationMin, 0);
  }

  /* 返回单条记录的完整判定结果 */
  function computeRecord(record, settings) {
    var s = settings || DEFAULT_SETTINGS;
    var minutes = Math.max(0, rawMinutes(record));
    var mats = materialsOf(record);
    var base = 0, hours = 0, points = 0;

    if (record.type === 'duty') {
      base = U.num(s.dutyBaseHours, 1);
      hours = base + minutes / s.minutesPerHour;      // 合成演示：值班学时 = 基础学时 + 实际时长换算学时
    } else if (record.type === 'tour') {
      hours = minutes / s.minutesPerHour;             // 讲解学时同值班换算规则
      points = U.num(s.tourPoint, 0.5);               // 合成演示：每次讲解任务记示例积分
    } else if (record.type === 'labor') {
      hours = minutes / s.minutesPerHour;
    }

    var countable = record.status === 'approved' && !record.violation && mats.ok;
    return {
      minutes: minutes,
      baseHours: U.round(base, 2),
      rawHours: U.round(hours, 2),
      points: countable ? U.round(points, 2) : 0,
      materials: mats,
      countable: countable,
      excludedReason: record.violation ? '违规记录，已取消学时学分'
        : record.status === 'rejected' ? '管理员驳回'
          : record.status === 'pending' ? '待管理员审核'
            : (!mats.ok ? '演示材料不全：' + mats.issues.join('；') : '')
    };
  }

  /* ------------------------------------------------------------------
     学期统计
     ------------------------------------------------------------------ */
  function recordsOf(db, userId, semester) {
    return (db.records || []).filter(function (r) {
      return r.userId === userId && (!semester || r.semester === semester);
    });
  }

  function compareSemester(a, b) {
    var pa = String(a).split('-'), pb = String(b).split('-');
    if (pa[0] !== pb[0]) return Number(pa[0]) - Number(pb[0]);
    return Number(pa[2] || 0) - Number(pb[2] || 0);
  }

  /* 计算用户在单一学期的统计（不含翻倍与学分上限，先算原始量） */
  function semesterStats(db, userId, semester, settings) {
    var s = settings || (db.settings || DEFAULT_SETTINGS);
    var recs = recordsOf(db, userId, semester);
    var out = {
      semester: semester,
      userId: userId,
      counts: { duty: 0, tour: 0, labor: 0, active: 0, approved: 0, pending: 0, rejected: 0, violation: 0, incomplete: 0, countable: 0, total: recs.length },
      dutyMinutes: 0, tourMinutes: 0, laborMinutes: 0,
      dutyHours: 0, tourHours: 0, laborHours: 0,
      baseHours: 0, points: 0,
      pendingRawHours: 0, rejectedRawHours: 0,
      materialsIssues: []
    };

    recs.forEach(function (r) {
      var c = computeRecord(r, s);
      if (out.counts[r.type] === undefined) out.counts[r.type] = 0;
      out.counts[r.type] += 1;
      if (out.counts[r.status] !== undefined) out.counts[r.status] += 1;
      if (r.violation) out.counts.violation += 1;
      if (!c.materials.ok && r.status !== 'rejected') {
        out.counts.incomplete += 1;
        out.materialsIssues.push({ record: r, issues: c.materials.issues });
      }
      if (c.countable) {
        if (r.type === 'duty') { out.dutyMinutes += c.minutes; out.dutyHours += c.rawHours; out.baseHours += c.baseHours; }
        else if (r.type === 'tour') { out.tourMinutes += c.minutes; out.tourHours += c.rawHours; out.points += c.points; }
        else if (r.type === 'labor') { out.laborMinutes += c.minutes; out.laborHours += c.rawHours; }
        out.counts.countable += 1;
      } else if (r.status === 'rejected' || r.violation) {
        out.rejectedRawHours += c.rawHours;
      } else {
        out.pendingRawHours += c.rawHours;
      }
    });

    out.dutyHours = U.round(out.dutyHours, 2);
    out.tourHours = U.round(out.tourHours, 2);
    out.laborHours = U.round(out.laborHours, 2);
    out.baseHours = U.round(out.baseHours, 2);
    out.points = U.round(out.points, 2);
    out.pendingRawHours = U.round(out.pendingRawHours, 2);
    out.rejectedRawHours = U.round(out.rejectedRawHours, 2);
    // 原始学时：值班原始 + 讲解原始（不含劳动、不含翻倍）
    out.rawHours = U.round(out.dutyHours + out.tourHours, 2);
    return out;
  }

  /* 全部学期统计（含翻倍、学分换算与上限） */
  function userStats(db, userId, settings) {
    var s = settings || (db.settings || DEFAULT_SETTINGS);
    var semesters = U.semesterSortDesc(s.semesters && s.semesters.length ? s.semesters : [s.currentSemester]);
    var map = {};
    semesters.forEach(function (sem) { map[sem] = semesterStats(db, userId, sem, s); });

    // 逐个学期按“截至该学期的累计演示积分”判断是否翻倍
    var accPoints = 0;
    var ordered = semesters.slice().sort(compareSemester);
    ordered.forEach(function (sem) {
      var st = map[sem];
      accPoints = U.round(accPoints + st.points, 2);
      var thresholdOk = (s.pointsScope === 'semester') ? (st.points >= s.pointsThreshold) : (accPoints >= s.pointsThreshold);
      var doubled = 0;
      if (thresholdOk) {
        var scopeHours = (s.doubleScope === 'all') ? (st.dutyHours + st.tourHours) : st.tourHours;
        doubled = U.round(scopeHours, 2);      // 翻倍 = 在原始学时基础上再加一份
      }
      st.accPoints = accPoints;
      st.doubled = thresholdOk ? doubled : 0;
      st.doubledApplied = thresholdOk;
      st.reportHours = U.round(st.rawHours + st.doubled + (s.laborCountsInReport ? st.laborHours : 0), 2);
      st.creditRaw = U.round(st.reportHours / s.hoursPerCredit, 3);
      st.credit = U.round(Math.min(st.creditRaw, s.creditCapSemester), 3);
      st.creditCapped = st.creditRaw > s.creditCapSemester;
    });

    var totals = {
      userId: userId,
      semesters: semesters,
      bySemester: map,
      dutyHours: 0, tourHours: 0, laborHours: 0, rawHours: 0,
      points: 0, doubled: 0, reportHours: 0,
      creditRaw: 0, credit: 0,
      dutyMinutes: 0, tourMinutes: 0, laborMinutes: 0,
      counts: { duty: 0, tour: 0, labor: 0, active: 0, approved: 0, pending: 0, rejected: 0, violation: 0, incomplete: 0, countable: 0, total: 0 },
      pendingRawHours: 0, rejectedRawHours: 0,
      materialsIssues: [],
      creditCapped: false
    };
    semesters.forEach(function (sem) {
      var st = map[sem];
      totals.dutyHours += st.dutyHours; totals.tourHours += st.tourHours; totals.laborHours += st.laborHours;
      totals.rawHours += st.rawHours; totals.points += st.points; totals.doubled += st.doubled;
      totals.reportHours += st.reportHours; totals.creditRaw += st.creditRaw; totals.credit += st.credit;
      totals.dutyMinutes += st.dutyMinutes; totals.tourMinutes += st.tourMinutes; totals.laborMinutes += st.laborMinutes;
      totals.pendingRawHours += st.pendingRawHours; totals.rejectedRawHours += st.rejectedRawHours;
      Object.keys(totals.counts).forEach(function (k) { totals.counts[k] += (st.counts[k] || 0); });
      st.materialsIssues.forEach(function (x) { totals.materialsIssues.push(x); });
    });
    ['dutyHours', 'tourHours', 'laborHours', 'rawHours', 'points', 'doubled', 'reportHours', 'creditRaw', 'credit', 'pendingRawHours', 'rejectedRawHours']
      .forEach(function (k) { totals[k] = U.round(totals[k], 2); });

    // 累计两学期上限取 settings.creditCapTotal
    totals.creditBeforeCap = totals.credit;
    totals.creditCapped = totals.credit > s.creditCapTotal;
    totals.credit = U.round(Math.min(totals.credit, s.creditCapTotal), 3);

    totals.meetsPoints = totals.points >= s.pointsThreshold;
    totals.meetsDutyHours = totals.dutyHours >= s.creditNeedDutyHours;
    totals.meetsCreditCondition = totals.meetsPoints && totals.meetsDutyHours;
    totals.creditProgress = U.round(totals.dutyHours / s.creditNeedDutyHours, 4);
    totals.pointsProgress = U.round(totals.points / s.pointsThreshold, 4);
    return totals;
  }

  /* ------------------------------------------------------------------
     排名（两套口径）
     ------------------------------------------------------------------ */
  function buildRows(db, semester, settings) {
    var s = settings || (db.settings || DEFAULT_SETTINGS);
    var guides = (db.users || []).filter(function (u) { return u.role === 'guide'; });
    return guides.map(function (u) {
      var totals = userStats(db, u.id, s);
      var st = totals.bySemester[semester] || semesterStats(db, u.id, semester, s);
      return {
        user: u,
        userId: u.id,
        name: u.name,
        studentId: u.studentId,
        semester: st,
        totals: totals,
        violationCount: u.violationIds && u.violationIds.length ? u.violationIds.length : U.num(u.violationCount, 0),
        warned: !!u.warned,
        trainingCompleted: !!u.trainingCompleted
      };
    });
  }

  /* 学分排名：本学期待上报学分（含劳动、含翻倍，受单学期上限约束） */
  function rankByCredit(rows) {
    return U.rankBy(rows, function (r) { return r.semester.credit; });
  }
  /* 原始学时排名：仅值班原始 + 讲解原始，不含翻倍与学分转换 */
  function rankByHours(rows) {
    return U.rankBy(rows, function (r) { return r.semester.rawHours; });
  }

  /* 合并两套排名结果 */
  function rankings(db, semester, settings) {
    var rows = buildRows(db, semester, settings);
    var byCredit = rankByCredit(rows.slice());
    var byHours = rankByHours(rows.slice());
    var creditRank = {}, hoursRank = {};
    byCredit.forEach(function (r) { creditRank[r.userId] = r.__rank; });
    byHours.forEach(function (r) { hoursRank[r.userId] = r.__rank; });
    rows.forEach(function (r) {
      r.creditRank = creditRank[r.userId];
      r.hoursRank = hoursRank[r.userId];
    });
    return { rows: rows, byCredit: byCredit, byHours: byHours };
  }

  G.Rules = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    STATUS_TEXT: STATUS_TEXT,
    TYPE_TEXT: TYPE_TEXT,
    PHOTO_KINDS: PHOTO_KINDS,
    computeRecord: computeRecord,
    materialsOf: materialsOf,
    rawMinutes: rawMinutes,
    semesterStats: semesterStats,
    userStats: userStats,
    buildRows: buildRows,
    rankings: rankings,
    compareSemester: compareSemester,
    recordsOf: recordsOf
  };
})(window);
