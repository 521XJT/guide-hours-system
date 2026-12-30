/* AI 助手的共享核心：数据洞察 / 提示词上下文 / 离线规则问答 / 一句话解析
   —— 浏览器（单机模式）与服务端（server/engine.js）加载同一份，保证两种模式的回答口径一致。
   依赖：G.Rules（计算引擎）、G.Util（工具）；数据库对象结构为 users / records / activities / signups / disputes / settings。 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};

  function R() { return G.Rules; }
  function U() { return G.Util; }

  function roleText(role) {
    return { guide: '讲解员', admin: '演示管理员', teacher: '指导老师' }[role] || role;
  }

  function statusText(r) {
    if (r.violation) return '违规已取消';
    return { active: '值班中', pending: '待审核', approved: '已通过', rejected: '已驳回' }[r.status] || r.status;
  }

  function recTitle(r) {
    if (r.type === 'duty') return '值班 ' + r.date + (r.isLastShift ? '（末班）' : '');
    if (r.type === 'tour') return '讲解 ' + (r.unit || '') + ' ' + r.visitors + ' 人 ' + r.durationMin + ' 分钟';
    return '公益劳动 ' + (r.activityTitle || '') + ' ' + r.durationMin + ' 分钟';
  }

  function ruleSummary(s) {
    return '合成演示规则：' + s.minutesPerHour + '分钟=1学时；值班学时=基础' + s.dutyBaseHours + '学时+实际时长折算；每次讲解' + s.tourPoint
      + '示例积分；累计积分满' + s.pointsThreshold + '分后讲解上报学时翻倍（仅上报口径）；' + s.hoursPerCredit
      + '学时=1学分；单学期学分≤' + s.creditCapSemester + '，两学期累计≤' + s.creditCapTotal
      + '；演示学分条件=积分≥' + s.pointsThreshold + '且累计值班学时≥' + s.creditNeedDutyHours
      + '；原始学时榜只看值班原始+讲解原始，不含翻倍与公益劳动';
  }

  function buildInsight(db, viewer) {
    var Rules = R(), Util = U();
    var settings = db.settings;
    var sem = settings.currentSemester;
    var rank = Rules.rankings(db, sem, settings);
    var isPriv = viewer.role === 'admin' || viewer.role === 'teacher';
    var me = (db.users || []).filter(function (u) { return u.id === viewer.id; })[0] || viewer;
    var totals = Rules.userStats(db, viewer.id, settings);
    var st = totals.bySemester[sem] || Rules.semesterStats(db, viewer.id, sem, settings);
    var myRow = rank.rows.filter(function (r) { return r.userId === viewer.id; })[0];
    var myRecs = (db.records || []).filter(function (r) { return r.userId === viewer.id; });

    var insight = {
      semester: sem,
      settings: settings,
      semesterLabel: Util.semesterLabel(sem),
      ruleText: ruleSummary(settings),
      viewer: { id: viewer.id, name: viewer.name, role: viewer.role, roleText: roleText(viewer.role) },
      me: {
        rawHours: st.rawHours, reportHours: st.reportHours, credit: st.credit, doubled: st.doubled,
        dutyHours: st.dutyHours, tourHours: st.tourHours, laborHours: st.laborHours,
        points: totals.points, dutyTotal: totals.dutyHours, creditTotal: totals.credit,
        meetsCredit: totals.meetsCreditCondition,
        pending: myRecs.filter(function (r) { return r.status === 'pending'; }).length,
        issues: totals.materialsIssues.length,
        rejected: myRecs.filter(function (r) { return r.status === 'rejected'; }).length,
        violations: myRecs.filter(function (r) { return r.violation; }).length,
        warned: !!me.warned,
        trainingCompleted: !!me.trainingCompleted,
        hoursRank: myRow ? myRow.hoursRank : null,
        creditRank: myRow ? myRow.creditRank : null,
        totalPeople: rank.rows.length,
        recent: myRecs.slice()
          .sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); })
          .slice(0, 8)
          .map(function (r) {
            var c = Rules.computeRecord(r, settings);
            return {
              date: r.date, type: Rules.TYPE_TEXT[r.type], title: recTitle(r),
              status: statusText(r), hours: c.rawHours,
              issue: c.materials.ok ? '' : c.materials.issues.join('；')
            };
          })
      }
    };

    if (isPriv) {
      insight.all = {
        people: rank.rows.length,
        pendingAll: (db.records || []).filter(function (r) { return r.status === 'pending'; }).length,
        openDisputes: (db.disputes || []).filter(function (d) { return d.status === 'open'; }).length,
        violations: (db.records || []).filter(function (r) { return r.violation; }).length,
        warnedPeople: rank.rows.filter(function (r) { return r.warned; }),
        needCreditPeople: rank.rows.filter(function (r) { return r.totals.meetsCreditCondition; }),
        noTraining: (db.users || []).filter(function (u) { return u.role === 'guide' && !u.trainingCompleted; }),
        rows: rank.byHours.map(function (r) {
          return {
            rank: r.__rank, name: r.name, studentId: r.studentId,
            duty: r.semester.dutyHours, tour: r.semester.tourHours, raw: r.semester.rawHours,
            doubled: r.semester.doubled, labor: r.semester.laborHours, report: r.semester.reportHours,
            credit: r.semester.credit, points: r.totals.points,
            meets: r.totals.meetsCreditCondition, violations: r.violationCount, warned: r.warned,
            pending: (db.records || []).filter(function (x) { return x.userId === r.userId && x.status === 'pending'; }).length,
            issues: r.totals.materialsIssues.length
          };
        }),
        activities: (db.activities || []).map(function (a) {
          return {
            title: a.title, date: a.date, capacity: a.capacity, closed: a.closed,
            signed: (db.signups || []).filter(function (s) { return s.activityId === a.id; }).length
          };
        })
      };
    }

    /* 公开榜单：与排名榜页面口径一致（只有姓名与学时，不含学号） */
    insight.rankTop = rank.byHours.slice(0, 5).map(function (r) {
      return { rank: r.__rank, name: r.name, raw: r.semester.rawHours };
    });
    return insight;
  }

  function contextText(ins) {
    var Util = U();
    var L = [];
    L.push('当前学期：' + ins.semesterLabel + '（' + ins.semester + '）');
    L.push('规则：' + ins.ruleText);
    L.push('提问人：' + ins.viewer.name + '（' + ins.viewer.roleText + '）');
    var m = ins.me;
    L.push('【我的本学期】原始学时 ' + m.rawHours + '（值班 ' + m.dutyHours + ' + 讲解 ' + m.tourHours + '）'
      + '；上报学时 ' + m.reportHours + '（含翻倍 ' + m.doubled + '、公益劳动 ' + m.laborHours + '）'
      + '；可申报学分 ' + m.credit + '；讲解分 ' + m.points);
    L.push('【我的累计】讲解分 ' + m.points + '；值班学时 ' + m.dutyTotal + '；可申报学分 ' + m.creditTotal
      + '；是否满足2学分条件：' + (m.meetsCredit ? '满足' : '未满足'));
    L.push('【我的进度】原始学时排名 第' + (m.hoursRank || '-') + '名/共' + m.totalPeople + '人；学分排名 第' + (m.creditRank || '-') + '名'
      + '；待审核 ' + m.pending + ' 条；材料不全 ' + m.issues + ' 条；被驳回 ' + m.rejected + ' 条；违规 ' + m.violations + ' 条'
      + '；岗前培训 ' + (m.trainingCompleted ? '已完成' : '未完成'));
    if (m.recent.length) {
      L.push('【我的最近记录】');
      m.recent.forEach(function (r) {
        L.push('  ' + r.date + ' ' + r.title + ' → ' + r.status + '，原始学时 ' + r.hours + (r.issue ? '（' + r.issue + '）' : ''));
      });
    }
    if (ins.all) {
      var a = ins.all;
      L.push('【全班概况】讲解员 ' + a.people + ' 人；待审核 ' + a.pendingAll + ' 条；待处理异议 ' + a.openDisputes
        + ' 条；违规记录 ' + a.violations + ' 条；违规预警 ' + a.warnedPeople.length + ' 人；满足2学分条件 '
        + a.needCreditPeople.length + ' 人；未完成岗前培训 ' + a.noTraining.length + ' 人');
      L.push('【逐人数据（原始学时排名）】');
      a.rows.forEach(function (r) {
        L.push('  ' + r.rank + '. ' + r.name + '（' + r.studentId + '）原始' + r.raw + '（值班' + r.duty + '+讲解' + r.tour
          + '）上报' + r.report + ' 学分' + r.credit + ' 讲解分' + r.points + ' 公益劳动' + r.labor
          + (r.meets ? ' [满足2学分]' : '') + (r.violations ? ' [违规' + r.violations + '次]' : '')
          + (r.warned ? ' [预警]' : '') + (r.pending ? ' [待审核' + r.pending + ']' : '')
          + (r.issues ? ' [材料不全' + r.issues + ']' : ''));
      });
      if (a.activities.length) {
        L.push('【公益劳动活动】');
        a.activities.forEach(function (x) {
          L.push('  ' + x.date + ' ' + x.title + '，报名 ' + x.signed + '/' + x.capacity + (x.closed ? '（已结束）' : '（报名中）'));
        });
      }
    }
    L.push('【公开榜单前五】' + ins.rankTop.map(function (r) { return r.rank + '.' + r.name + ' ' + r.raw + '学时'; }).join('；'));
    return L.join('\n');
  }

  var QUICK_QUESTIONS = {
    guide: ['我这学期有多少学时和学分？', '我的讲解分够翻倍了吗？', '我还有哪些记录没通过？', '评优排名我第几？', '怎么填报讲解任务？'],
    admin: ['现在有哪些待办？', '谁还没完成岗前培训？', '哪些人满足2学分条件？', '本学期整体情况怎么样？', '有哪些记录需要重点核实？'],
    teacher: ['本学期整体情况怎么样？', '哪些人满足2学分条件？', '评优排名前五是谁？', '还有多少记录没审核？']
  };

  /* 离线规则问答：未配置模型时也能回答常见问题 */
  function localAnswer(question, ins) {
    var Util = U();
    var s = ins.settings || R().DEFAULT_SETTINGS;
    var q = String(question || '').toLowerCase();
    var m = ins.me;
    var a = ins.all;
    function has() {
      for (var i = 0; i < arguments.length; i++) if (q.indexOf(arguments[i]) >= 0) return true;
      return false;
    }

    if (has('怎么算', '如何计算', '规则', '通用示例规则', '换算')) {
      return '学时学分规则（通用示例规则（合成演示））：\n· ' + s.minutesPerHour + ' 分钟 = 1 学时；值班学时 = 基础 ' + s.dutyBaseHours + ' 学时 + 实际值班时长折算\n'
        + '· 每次讲解任务 +' + s.tourPoint + ' 示例积分；累计满 ' + s.pointsThreshold + ' 分后讲解上报学时翻倍（仅用于演示学分）\n'
        + '· ' + s.hoursPerCredit + ' 学时 = 1 学分；单学期学分 ≤ ' + s.creditCapSemester + '，两学期累计 ≤ ' + s.creditCapTotal + '\n'
        + '· 演示学分认定条件：累计积分 ≥ ' + s.pointsThreshold + ' 且 累计值班学时 ≥ ' + s.creditNeedDutyHours + '\n'
        + '· 原始学时榜只看值班原始 + 讲解原始，翻倍部分与公益劳动不计入。';
    }
    if (has('怎么填', '如何填', '怎么报', '填写', '操作', '不会用')) {
      if (ins.viewer.role === 'guide') {
        return '填报要点：\n· 值班：到岗点「立即签到」，离岗点「签退」；忘记可补录（需佐证照片）\n'
          + '· 讲解：必须上传现场照片（讲解员与访客同框）+ 访客签到表照片，缺一不予认定\n'
          + '· 公益劳动：先报名，结束后提交报名截图与现场照片；劳动确认卡由老师办理后管理员审核\n'
          + '· 记录被驳回或标记违规，可在「我的记录」提交申诉。';
      }
      return '审核要点：现场照片与访客签到缺一不可；公益劳动需劳动确认卡已办理；'
        + '材料不全的记录先让本人补传，补传后会自动回到待审核；材料齐全的可在「审核中心」批量通过。';
    }
    if (has('学时', '学分', '多少', '我的数据', '进度') && !has('谁', '哪些人', '全班')) {
      return '你的数据（' + ins.semesterLabel + '）：\n'
        + '· 原始学时 ' + m.rawHours + '（值班 ' + m.dutyHours + ' + 讲解 ' + m.tourHours + '）— 原始学时口径\n'
        + '· 上报学时 ' + m.reportHours + '（含翻倍 ' + m.doubled + '、公益劳动 ' + m.laborHours + '）— 学分口径\n'
        + '· 可申报学分 ' + m.credit + '；累计讲解分 ' + m.points + '；累计值班学时 ' + m.dutyTotal + '\n'
        + '· 2 学分演示认定条件：' + (m.meetsCredit ? '已满足' : '未满足（需累计积分≥' + s.pointsThreshold + ' 且 累计值班学时≥' + s.creditNeedDutyHours + '）');
    }
    if (has('排名', '第几', '名次')) {
      return '你的排名（' + ins.semesterLabel + '，共 ' + m.totalPeople + ' 人）：\n'
        + '· 原始学时排名（演示）：第 ' + (m.hoursRank || '-') + ' 名，' + m.rawHours + ' 学时\n'
        + '· 学分排名（参考）：第 ' + (m.creditRank || '-') + ' 名，' + m.credit + ' 学分\n'
        + '· 提醒：原始学时榜只看原始学时，翻倍部分不计入。';
    }
    if (has('待审核', '没通过', '待办', '驳回')) {
      return '你的待办：\n· 待审核 ' + m.pending + ' 条\n· 材料不全 ' + m.issues + ' 条（不计学时，请到「我的记录」补传）\n'
        + '· 被驳回 ' + m.rejected + ' 条（可在「我的记录」提交申诉）\n· 违规 ' + m.violations + ' 条'
        + (m.warned ? '（已触发演示预警）' : '');
    }
    if (has('翻倍', '讲解分')) {
      return '演示积分：累计 ' + m.points + ' 分（每次讲解任务 ' + s.tourPoint + ' 分）。\n'
        + (m.points >= s.pointsThreshold
          ? '已达到 ' + s.pointsThreshold + ' 分，本学期讲解上报学时已翻倍（只影响演示学分口径，不影响原始学时）。'
          : '距离 ' + s.pointsThreshold + ' 分还差 ' + Util.round(s.pointsThreshold - m.points, 2) + ' 分（约 ' + Math.ceil((s.pointsThreshold - m.points) / s.tourPoint) + ' 次讲解），满 ' + s.pointsThreshold + ' 分后讲解学时翻倍。');
    }
    if (has('材料不全', '缺照片', '补传')) {
      return m.issues
        ? '你有 ' + m.issues + ' 条材料不全的记录，未计入学时。请到「我的记录 → 材料不全」补传，补传后自动回到待审核，管理员复核通过即可认定。'
        : '你当前没有材料不全的记录。';
    }

    if (a) {
      if (has('岗前', '培训', '新人')) {
        return a.noTraining.length
          ? '未完成岗前培训 ' + a.noTraining.length + ' 人：' + a.noTraining.map(function (u) { return u.name; }).join('、')
          + '\n演示流程：未完成岗前培训不能填报任务；可在「人员与违规台账」确认培训状态。'
          : '所有讲解员均已完成岗前培训。';
      }
      if (has('2学分', '满足', '认定条件', '学分条件')) {
        return a.needCreditPeople.length
          ? '满足演示学分认定条件（累计积分≥' + s.pointsThreshold + ' 且 累计值班学时≥' + s.creditNeedDutyHours + '）共 ' + a.needCreditPeople.length + ' 人：\n'
          + a.needCreditPeople.map(function (r) {
            return '· ' + r.name + '：原始学时 ' + r.semester.rawHours + '，讲解分 ' + r.totals.points;
          }).join('\n')
          : '当前暂无人满足 2 学分认定条件。';
      }
      if (has('违规', '预警', '谎报')) {
        return (a.violations || a.warnedPeople.length)
          ? '违规情况：违规记录 ' + a.violations + ' 条，预警人员 ' + a.warnedPeople.length + ' 人'
          + (a.warnedPeople.length ? '（' + a.warnedPeople.map(function (r) { return r.name + ' ' + r.violationCount + ' 次'; }).join('、') + '）' : '')
          + '\n原始学时榜可在「排名榜」勾选“过滤违规人员”。'
          : '当前没有违规记录。';
      }
      if (has('风险', '可疑', '异常', '重点核实', '审核建议')) {
        var risky = a.rows.filter(function (r) { return r.pending || r.issues; }).slice(0, 6);
        return risky.length
          ? '需要优先处理的记录：\n' + risky.map(function (r) {
            return '· ' + r.name + '：' + (r.pending ? '待审核 ' + r.pending + ' 条' : '') + (r.issues ? ' 材料不全 ' + r.issues + ' 条' : '');
          }).join('\n') + '\n在「审核中心」逐条核对照片与签到记录，或点审核弹窗里的「AI 风险提示」。'
          : '当前没有待处理或材料不全的记录。';
      }
      if (has('活动', '公益劳动')) {
        return a.activities.length
          ? '公益劳动活动：\n' + a.activities.map(function (x) {
            return '· ' + x.date + ' ' + x.title + '：报名 ' + x.signed + '/' + x.capacity + (x.closed ? '（已结束）' : '（报名中）');
          }).join('\n')
          : '当前没有公益劳动活动，可在「排班与活动」发布。';
      }
      if (has('谁', '哪些', '名单', '前几', '前五') && has('学时', '排名', '前')) {
        return '原始学时排名（评优口径）：\n' + ins.rankTop.map(function (r) {
          return '· 第' + r.rank + '名 ' + r.name + '：' + r.raw + ' 学时';
        }).join('\n') + '\n完整榜单见「排名榜」页面。';
      }
      if (has('待办', '待审核', '待处理', '要做什么', '要做')) {
        return '当前待办：\n· 待审核记录 ' + a.pendingAll + ' 条\n· 待处理异议/申诉 ' + a.openDisputes + ' 条\n'
          + '· 材料不全 ' + a.rows.reduce(function (n, r) { return n + r.issues; }, 0) + ' 条\n'
          + '· 违规预警 ' + a.warnedPeople.length + ' 人\n入口：「审核中心」「异议与申诉」。';
      }
      if (has('整体', '概况', '总览', '情况', '总结')) {
        var sum = a.rows.reduce(function (o, r) { o.raw += r.raw; o.report += r.report; o.credit += r.credit; return o; }, { raw: 0, report: 0, credit: 0 });
        return ins.semesterLabel + ' 整体情况：\n· 讲解员 ' + a.people + ' 人；原始学时合计 ' + Util.round(sum.raw, 2)
          + '，上报学时合计 ' + Util.round(sum.report, 2) + '，可申报学分合计 ' + Util.round(sum.credit, 3) + '\n'
          + '· 待审核 ' + a.pendingAll + ' 条；待处理异议 ' + a.openDisputes + ' 条；违规记录 ' + a.violations + ' 条\n'
          + '· 满足 2 学分条件 ' + a.needCreditPeople.length + ' 人；未完成培训 ' + a.noTraining.length + ' 人\n'
          + '· 原始学时第一：' + (ins.rankTop[0] ? ins.rankTop[0].name + '（' + ins.rankTop[0].raw + ' 学时）' : '—');
      }
    }

    return '我可以帮你查这些：\n'
      + '· 你的数据：' + ins.viewer.name + '，原始学时 ' + m.rawHours + '，上报学时 ' + m.reportHours
      + '，可申报学分 ' + m.credit + '，讲解分 ' + m.points + '\n'
      + '· 你的排名：原始学时第 ' + (m.hoursRank || '-') + ' 名；学分第 ' + (m.creditRank || '-') + ' 名\n'
      + (a ? '· 全班：待审核 ' + a.pendingAll + ' 条，满足2学分条件 ' + a.needCreditPeople.length + ' 人，违规预警 ' + a.warnedPeople.length + ' 人\n' : '')
      + '\n可以试着问我：' + (QUICK_QUESTIONS[ins.viewer.role] || QUICK_QUESTIONS.guide).slice(0, 3).join(' / ');
  }

  function shiftDate(dateStr, days) {
    var p = String(dateStr).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    d.setDate(d.getDate() + days);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* 一句话填报的离线解析（AI 不可用时的兜底） */
  /* 中文/阿拉伯数字转数值：支持 十、十二、二十、一点半 等常见写法 */
  function cnNum(s) {
    var str = String(s == null ? '' : s).trim();
    if (/^\d+$/.test(str)) return Number(str);
    var map = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
    if (str === '十') return 10;
    if (/^十[一二三四五六七八九]$/.test(str)) return 10 + map[str[1]];
    if (/^[一二两三四五六七八九]十$/.test(str)) return map[str[0]] * 10;
    if (/^[一二两三四五六七八九]$/.test(str)) return map[str];
    return NaN;
  }

  var UNIT_SUFFIX = '(?:中学|小学|大学|学院|学校|幼儿园|党校|档案馆|博物馆|图书馆|科技馆|社区|中心|公司|集团|医院|单位|局)';

  /* 从「今天上午十点给河港小学（虚构） 15 人」里取出虚构参观单位 */
  function extractUnit(text) {
    var re = new RegExp('([\\u4e00-\\u9fa5A-Za-z0-9]{2,20}?' + UNIT_SUFFIX + ')');
    var m = re.exec(text);
    if (!m) return null;
    var u = m[1];
    u = u.replace(/^.*?(?:给|为|向|带|领|接待|陪同|邀请|组织|迎接|讲解给|讲给)/, '');   // 去掉“今天上午十点给”
    u = u.replace(/^(?:今天|昨天|前天|上午|下午|晚上|中午|早上|刚刚|我)+/, '');              // 去掉时间前缀
    u = u.replace(/^[0-9一二两三四五六七八九十]+(?:点|时|分|个)?/, '');                    // 去掉残留数字
    return u.length >= 2 ? u : m[1];
  }

  /* 从口语里取出开始时间：支持「上午十点」「下午3点」「10:30」「晚上七点半」 */
  function extractTime(text) {
    var colon = /(\d{1,2})[:：](\d{2})/.exec(text);
    if (colon) {
      var h0 = Number(colon[1]);
      if (/下午|晚上/.test(text) && h0 < 12) h0 += 12;
      return String(h0).padStart(2, '0') + ':' + String(Number(colon[2])).padStart(2, '0');
    }
    var hm = /(上午|早上|下午|晚上|中午)?\s*([0-9]{1,2}|[一二两三四五六七八九十]{1,3})\s*[点时](半|[0-9一二两三四五六七八九十]{1,3}\s*分)?/.exec(text);
    if (!hm) return null;
    var hh = cnNum(hm[2]);
    if (isNaN(hh)) return null;
    var mm = 0;
    if (hm[3]) mm = hm[3].indexOf('半') >= 0 ? 30 : (cnNum(String(hm[3]).replace(/分/g, '').trim()) || 0);
    var period = hm[1] || '';
    if (/下午|晚上/.test(period) && hh < 12) hh += 12;
    else if (/中午/.test(period) && hh <= 2) hh += 12;
    if (hh > 23 || mm > 59) return null;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function localParse(text, today) {
    var t = String(text || '');
    var out = { unit: null, visitors: null, durationMin: null, date: today, time: null, note: t.slice(0, 120) };
    out.unit = extractUnit(t);
    var v = /([0-9]{1,4}|[一二两三四五六七八九十]{1,3})\s*(?:名|位|个)?\s*(?:人|游客|访客|同学|师生)/.exec(t);
    if (!v) v = /(?:参观|接待|来了|来了约)\s*([0-9]{1,4}|[一二两三四五六七八九十]{1,3})/.exec(t);
    if (v) out.visitors = cnNum(v[1]);
    var d = /([0-9]{1,3}|[一二两三四五六七八九十]{1,3})\s*(?:分钟|min)/i.exec(t);
    if (d) out.durationMin = cnNum(d[1]);
    else {
      var h = /([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:小时|h)/i.exec(t);
      if (h) out.durationMin = Math.round(cnNum(h[1]) * 60);
    }
    out.time = extractTime(t);
    if (/前天/.test(t)) out.date = shiftDate(today, -2);
    else if (/昨天/.test(t)) out.date = shiftDate(today, -1);
    return out;
  }

  var AICore = {
    roleText: roleText,
    statusText: statusText,
    recTitle: recTitle,
    ruleSummary: ruleSummary,
    buildInsight: buildInsight,
    contextText: contextText,
    localAnswer: localAnswer,
    localParse: localParse,
    extractUnit: extractUnit,
    extractTime: extractTime,
    cnNum: cnNum,
    shiftDate: shiftDate,
    QUICK_QUESTIONS: QUICK_QUESTIONS
  };
  G.AICore = AICore;
  if (typeof module !== 'undefined' && module.exports) module.exports = AICore;
})(typeof window !== 'undefined' ? window : globalThis);
