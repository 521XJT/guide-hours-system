/* 公共视图：工作台、我的记录、排名榜、消息中心、通用示例规则、记录详情 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util, UI = G.UI, R = G.Rules, S = G.Store;
  var esc = U.esc;
  var V = G.Views = G.Views || {};

  /* ==================================================================
     合成演示规则说明（全部为虚构示例，不代表任何真实组织制度）
     ================================================================== */
  var RULES_DOC = [
    '<h1>合成演示规则说明</h1>',
    '<div class="doc-sub">通用示例规则 demo-1.0 · 完全虚构的示例文本 · 仅用于软件功能演示</div>',
    '<div class="lead">本系统与下列规则均为合成演示：馆名、人员、活动、记录和评审结论全部虚构，不对应任何真实组织，不构成真实学时、学分、评优或奖惩依据。界面中的规则参数可以在系统设置中调整，页面动态计算结果以当前演示设置为准。</div>',
    '<h2>一、演示数据与角色</h2>',
    '<p>所有账号、学号、姓名、单位、评价与照片均为合成占位内容。演示管理员负责设置示例参数、人员与审核；演示指导老师可查看与审核；讲解员填报自己的演示记录。请勿向本演示系统录入真实个人资料。</p>',
    '<h2>二、示例参数（初始默认值）</h2>',
    '<ul><li><b>时间与值班</b>：30 分钟折算 1 学时；值班学时 = 基础 1 学时 + 实际时长折算学时。</li>',
    '<li><b>讲解积分</b>：每通过一条材料齐全的讲解记录获得 0.5 示例积分；累计达到 3 分后，讲解上报学时按 2 倍计入。</li>',
    '<li><b>学时口径</b>：原始学时只含值班与讲解原始时长，用于原始学时榜；上报学时 = 原始学时 + 讲解翻倍增量 + 公益劳动学时，用于演示学分计算。</li>',
    '<li><b>学分换算与上限</b>：20 学时折算 1 学分；单学期最多 1.0 学分，两学期累计最多 2.0 学分。</li>',
    '<li><b>完整认定条件</b>：累计演示积分达到 3 分，且累计值班学时达到 24 学时，仅用于展示双条件判定。</li>',
    '<li><b>活动与预警</b>：每次公益劳动活动默认最多 4 人；同一讲解员累计 2 次示例违规触发演示预警。</li></ul>',
    '<h2>三、功能流程（演示）</h2>',
    '<ul><li><b>岗前培训</b>：未在人员信息中确认完成培训的讲解员不能填报任务；该状态仅用于演示流程。</li>',
    '<li><b>值班</b>：演示签到、签退与补录；末班可勾选卫生确认。填写时长得到示例比值，并非真实考勤。</li>',
    '<li><b>讲解</b>：填写虚构参观单位、人数、分钟数与日期；上传讲解现场图、访客签到示意材料或提供管理员核验标记；示例材料不齐时不计学时与积分。</li>',
    '<li><b>公益劳动</b>：管理员发布虚构活动；参与者报名，填写活动编号、时长，附报名记录示意图、劳动现场示意图并勾选劳动确认卡；经审核后才计入上报学时。</li>',
    '<li><b>审核与异议</b>：演示管理员可审核、驳回或标记示例违规；讲解员可对演示记录提出异议。被标记违规的记录不计学时、积分和学分。</li></ul>',
    '<h2>四、榜单与免责声明</h2>',
    '<p>原始学时榜仅按原始值班与讲解学时排列，学分榜仅供参考；均非真实评优、学分或荣誉认定。请勿将本演示结果用于任何真实评审、申报或纪律处分。所有材料与统计仅用于验证软件逻辑，演示规则可随项目更新调整。</p>',
    '<p><b>版本：</b>demo-1.0（合成演示）。</p>'
  ].join('');

  /* ==================================================================
     工作台
     ================================================================== */
  V.dashboard = function (root, ctx) {
    var me = ctx.user;
    if (me.role === 'guide') return guideDash(root, ctx);
    if (me.role === 'admin') return adminDash(root, ctx);
    return teacherDash(root, ctx);
  };

  function quickActions(list) {
    return '<div class="row">' + list.map(function (x) {
      return '<a class="btn ' + (x.primary ? 'primary' : '') + '" href="#/' + x.route + '">' + x.icon + ' ' + esc(x.label) + '</a>';
    }).join('') + '</div>';
  }

  function creditConditionBlock(totals) {
    var s = ctx_settings();
    return '<div class="cond">'
      + condRow(totals.meetsPoints, '讲解分累计 ' + U.hours(totals.points) + ' / ' + s.pointsThreshold + ' 分')
      + condRow(totals.meetsDutyHours, '值班学时累计 ' + U.hours(totals.dutyHours) + ' / ' + s.creditNeedDutyHours + ' 学时')
      + '</div>';
  }
  function ctx_settings() { return G.Store.db.settings; }

  function condRow(ok, text) {
    return '<div class="cond-row"><span class="' + (ok ? 'ok' : 'no') + '">' + (ok ? '✔' : '✘') + '</span><span>' + esc(text) + '</span></div>';
  }

  function guideDash(root, ctx) {
    var me = ctx.user, sem = ctx.semester, s = S.db.settings;
    var totals = R.userStats(S.db, me.id, s);
    var st = totals.bySemester[sem] || R.semesterStats(S.db, me.id, sem, s);
    var rank = R.rankings(S.db, sem, s);
    var myRow = rank.rows.filter(function (r) { return r.userId === me.id; })[0] || {};
    var recs = R.recordsOf(S.db, me.id, sem).sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    var issues = totals.materialsIssues;
    var nextShift = (S.db.shifts || []).filter(function (x) { return x.userId === me.id && x.date >= U.toDateInput(new Date()); })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0];
    var openActs = (S.db.activities || []).filter(function (a) { return a.semester === sem && !a.closed; });

    var html = '';

    if (!me.trainingCompleted) {
      html += UI.notice('danger', '⛔', '<b>示例岗前培训未完成，暂不能填报演示任务。</b>这是合成演示账号，请联系演示管理员在“人员与违规台账”中确认演示培训状态。') + '<div class="mt16"></div>';
    }
    if (me.warned) {
      html += UI.notice('danger', '⚠️', '<b>演示预警：你已有 ' + me.violationCount + ' 次示例违规记录。</b>根据合成演示规则，达到阈值会触发演示预警；该结果完全虚构，不对应任何真实评价。') + '<div class="mt16"></div>';
    }
    if (issues.length) {
      html += UI.notice('warn', '📎', '<b>你有 ' + issues.length + ' 条记录材料不全，未认定学时学分。</b>' + esc(issues[0].issues.join('；')) +
        '。请到“我的记录”中补传材料，补传后由管理员重新审核。<div class="mt8"><a class="btn sm" href="#/mine?filter=issue">立即补传</a></div>') + '<div class="mt16"></div>';
    }

    html += '<div class="grid c4">'
      + UI.stat({ label: '本学期原始学时（评优口径）', value: U.hours(st.rawHours), unit: '学时', icon: '🏅', tone: 'info', foot: '值班 ' + U.hours(st.dutyHours) + ' + 讲解 ' + U.hours(st.tourHours) })
      + UI.stat({ label: '本学期上报学时（学分口径）', value: U.hours(st.reportHours), unit: '学时', icon: '📤', foot: '含翻倍 ' + U.hours(st.doubled) + (s.laborCountsInReport ? ' · 公益劳动 ' + U.hours(st.laborHours) : '') })
      + UI.stat({ label: '本学期演示学分', value: U.hours(st.credit), unit: '学分', icon: '🎓', tone: 'ok', foot: st.creditCapped ? '已达单学期上限 ' + s.creditCapSemester + ' 学分' : s.hoursPerCredit + ' 学时 = 1 学分（合成演示）' })
      + UI.stat({ label: '示例积分', value: U.hours(totals.points), unit: '分', icon: '🎤', tone: totals.meetsPoints ? 'ok' : '', foot: '每条讲解 +' + s.tourPoint + ' 分（合成演示）' })
      + '</div>';

    html += '<div class="grid c2 mt16">';

    html += '<div class="card"><div class="card-head"><h3>社会实践学分认定条件</h3><div class="spacer"></div>'
      + (totals.meetsCreditCondition ? '<span class="badge green">已满足 2 学分认定条件</span>' : '<span class="badge gray">未满足</span>') + '</div>'
      + '<div class="card-body">'
      + '<div class="muted mb8">演示学分认定条件（累计口径，可配置）：累计示例积分 ≥ ' + s.pointsThreshold + ' 分 <b>且</b> 累计值班学时 ≥ ' + s.creditNeedDutyHours + ' 学时。</div>'
      + creditConditionBlock(totals)
      + '<div class="mt12"><div class="row" style="justify-content:space-between"><span class="small muted">讲解分进度</span><span class="small mono">' + U.hours(totals.points) + ' / ' + S.db.settings.pointsThreshold + '</span></div>'
      + UI.progress(totals.pointsProgress, totals.meetsPoints ? 'ok' : '') + '</div>'
      + '<div class="mt12"><div class="row" style="justify-content:space-between"><span class="small muted">值班学时进度</span><span class="small mono">' + U.hours(totals.dutyHours) + ' / ' + S.db.settings.creditNeedDutyHours + '</span></div>'
      + UI.progress(totals.creditProgress, totals.meetsDutyHours ? 'ok' : '') + '</div>'
      + '<div class="notice brand mt16"><span class="ico">ℹ️</span><div>累计可申报学分（两学期合计，上限 ' + S.db.settings.creditCapTotal + ' 学分）：<b>' + U.hours(totals.credit) + ' 学分</b>'
      + (totals.creditCapped ? '（原始累计 ' + U.hours(totals.creditBeforeCap) + ' 学分，已按累计上限折算）' : '') + '</div></div>'
      + '</div></div>';

    html += '<div class="card"><div class="card-head"><h3>我的待办</h3><div class="spacer"></div><span class="muted">' + U.semesterLabel(sem) + '</span></div>'
      + '<div class="card-body">';
    var todos = [];
    if (!me.trainingCompleted) todos.push(['⛔', '完成岗前培训考核', '需管理员确认培训状态', '#/dashboard']);
    if (issues.length) todos.push(['📎', issues.length + ' 条记录材料不全', '缺照片/签到凭证，未认定学时', '#/mine?filter=issue']);
    if (st.counts.pending) todos.push(['⏳', st.counts.pending + ' 条记录待审核', '审核通过后方计入学时', '#/mine?filter=pending']);
    if (nextShift) todos.push(['📅', '下次值班：' + nextShift.date + ' ' + nextShift.start + '-' + nextShift.end, '请提前 10 分钟到岗并线上签到', '#/duty']);
    if (openActs.length) todos.push(['🧹', openActs.length + ' 个公益劳动活动可报名', openActs[0].title + '（' + openActs[0].date + '）', '#/labor']);
    if (!todos.length) todos.push(['✅', '暂无待办事项', '保持记录及时填报即可', '#/dashboard']);
    html += '<div class="timeline">' + todos.map(function (t) {
      return '<div class="tl-item' + (t[0] === '✅' ? ' done' : '') + '"><b>' + t[0] + ' ' + esc(t[1]) + '</b><div class="meta">' + esc(t[2]) +
        ' · <a href="' + t[3] + '">去处理</a></div></div>';
    }).join('') + '</div>';
    html += '</div></div>';

    html += '</div>';

    html += '<div class="card mt16"><div class="card-head"><h3>快捷填报</h3></div><div class="card-body">'
      + quickActions([
        { label: '值班签到 / 签退', route: 'duty', icon: '🕘', primary: true },
        { label: '上报讲解任务', route: 'tour', icon: '🎤', primary: true },
        { label: '公益劳动报名', route: 'labor', icon: '🧹' },
        { label: '查看我的记录', route: 'mine', icon: '📋' },
        { label: '查看排名榜', route: 'ranking', icon: '🏆' }
      ])
      + '</div></div>';

    html += '<div class="grid c2 mt16">';
    html += '<div class="card"><div class="card-head"><h3>我的排名位置</h3><div class="spacer"></div><a class="btn sm" href="#/ranking">完整榜单</a></div>'
      + '<div class="card-body"><div class="grid c2">'
      + '<div><div class="muted small">原始学时排名（评优专用）</div><div style="font-size:26px;font-weight:700">' + (myRow.hoursRank || '—') + '<small style="font-size:12px;font-weight:500;color:var(--ink-3);margin-left:4px">/ ' + rank.rows.length + ' 人</small></div>'
      + '<div class="muted small">' + U.hours(st.rawHours) + ' 原始学时</div></div>'
      + '<div><div class="muted small">学分排名（参考用）</div><div style="font-size:26px;font-weight:700">' + (myRow.creditRank || '—') + '<small style="font-size:12px;font-weight:500;color:var(--ink-3);margin-left:4px">/ ' + rank.rows.length + ' 人</small></div>'
      + '<div class="muted small">' + U.hours(st.credit) + ' 可申报学分</div></div>'
      + '</div><div class="mt12">' + UI.notice('info', 'ℹ️', '评优仅参考“原始学时排名”，学分排名仅供了解学分进度。') + '</div></div></div>';

    html += '<div class="card"><div class="card-head"><h3>最近填报记录</h3><div class="spacer"></div><a class="btn sm" href="#/mine">全部记录</a></div>'
      + '<div class="card-body tight">' + UI.table([
        { label: '类型', render: function (r) { return esc(R.TYPE_TEXT[r.type]); } },
        { label: '时间', render: function (r) { return esc(r.date || ''); } },
        { label: '内容', render: function (r) { return esc(recordTitle(r)); } },
        { label: '原始学时', cls: 'num', render: function (r) { return U.hours(R.computeRecord(r, s).rawHours); } },
        { label: '状态', render: function (r) { return UI.statusBadge(r); } }
      ], recs.slice(0, 6), { emptyIcon: '📝', emptyText: '本学期还没有填报记录' })
      + '</div></div>';
    html += '</div>';

    root.innerHTML = html;
    bindRecordLinks(root);
  }

  function adminDash(root, ctx) {
    var me = ctx.user, sem = ctx.semester, s = S.db.settings;
    var rows = R.buildRows(S.db, sem, s);
    var pending = S.db.records.filter(function (r) { return r.status === 'pending' && r.semester === sem; });
    var openDisputes = S.openDisputes();
    var warned = rows.filter(function (r) { return r.warned; });
    var issuesCount = rows.reduce(function (n, r) { return n + r.totals.materialsIssues.length; }, 0);
    var semRecs = S.db.records.filter(function (r) { return r.semester === sem; });
    var needCredit = rows.filter(function (r) { return r.totals.meetsCreditCondition; });

    var html = '<div class="grid c5">'
      + UI.stat({ label: '待审核记录', value: pending.length, unit: '条', icon: '🧾', tone: 'warn', href: '#/review' })
      + UI.stat({ label: '待处理异议/申诉', value: openDisputes.length, unit: '条', icon: '⚖️', tone: 'danger', href: '#/disputes' })
      + UI.stat({ label: '本学期填报记录', value: semRecs.length, unit: '条', icon: '📥', tone: 'info', href: '#/overview' })
      + UI.stat({ label: '违规预警人员', value: warned.length, unit: '人', icon: '🚩', tone: warned.length ? 'danger' : '', href: '#/members' })
      + UI.stat({ label: '材料不全记录', value: issuesCount, unit: '条', icon: '📎', tone: issuesCount ? 'warn' : '', href: '#/review?tab=issue' })
      + '</div>';

    html += '<div class="grid c2 mt16">';
    html += '<div class="card"><div class="card-head"><h3>待办事项</h3><div class="spacer"></div><span class="muted">' + U.semesterLabel(sem) + '</span></div><div class="card-body">';
    var todos = [];
    if (pending.length) todos.push(['🧾', pending.length + ' 条记录待审核', '审核通过后才计入学时学分', '#/review']);
    if (openDisputes.length) todos.push(['⚖️', openDisputes.length + ' 条异议/申诉待处理', '需核实证据并给出处理结论', '#/disputes']);
    if (issuesCount) todos.push(['📎', issuesCount + ' 条记录材料不全', '可提醒讲解员补传材料', '#/review?tab=issue']);
    if (warned.length) todos.push(['🚩', warned.length + ' 人触发违规预警', warned.map(function (x) { return x.name; }).join('、'), '#/members']);
    if (needCredit.length) todos.push(['🎓', needCredit.length + ' 人已满足 2 学分认定条件', needCredit.map(function (x) { return x.name; }).join('、'), '#/overview?tab=credit']);
    if (!todos.length) todos.push(['✅', '暂无待办事项', '系统运行正常', '#/dashboard']);
    html += '<div class="timeline">' + todos.map(function (t) {
      return '<div class="tl-item' + (t[0] === '✅' ? ' done' : '') + '"><b>' + t[0] + ' ' + esc(t[1]) + '</b><div class="meta">' + esc(t[2]) + ' · <a href="' + t[3] + '">去处理</a></div></div>';
    }).join('') + '</div></div></div>';

    var topHours = R.rankings(S.db, sem, s).byHours.filter(function (r) { return !r.warned; }).slice(0, 5);
    html += '<div class="card"><div class="card-head"><h3>本学期原始学时 Top 5（评优口径）</h3><div class="spacer"></div><a class="btn sm" href="#/ranking">完整榜单</a></div>'
      + '<div class="card-body tight">' + UI.table([
        { label: '名次', render: function (r) { return '<span class="rank rank-' + Math.min(r.__rank, 4) + '">' + r.__rank + '</span>'; } },
        { label: '姓名', render: function (r) { return esc(r.name); } },
        { label: '原始学时', cls: 'num', render: function (r) { return U.hours(r.semester.rawHours); } },
        { label: '讲解分', cls: 'num', render: function (r) { return U.hours(r.semester.points); } }
      ], topHours, { emptyText: '暂无数据' }) + '</div></div>';
    html += '</div>';

    html += '<div class="card mt16"><div class="card-head"><h3>管理中心快捷入口</h3></div><div class="card-body">'
      + quickActions([
        { label: '审核中心', route: 'review', icon: '🧾', primary: true },
        { label: '异议与申诉', route: 'disputes', icon: '⚖️' },
        { label: '人员与违规台账', route: 'members', icon: '👥' },
        { label: '数据总览', route: 'overview', icon: '📊' },
        { label: '排班与活动', route: 'schedule', icon: '📅' },
        { label: '报表导出', route: 'reports', icon: '📤' }
      ]) + '</div></div>';

    html += '<div class="grid c2 mt16">';
    html += '<div class="card"><div class="card-head"><h3>近期操作台账</h3></div><div class="card-body tight">'
      + UI.table([
        { label: '时间', render: function (l) { return esc(U.fmtDateTime(l.at)); } },
        { label: '操作人', render: function (l) { return esc(l.actorName); } },
        { label: '操作', render: function (l) { return esc(l.action); } },
        { label: '说明', render: function (l) { return '<span class="muted">' + esc(l.detail) + '</span>'; } }
      ], (S.db.logs || []).slice(0, 8), { emptyText: '暂无操作记录' }) + '</div></div>';

    html += '<div class="card"><div class="card-head"><h3>学期统计概览</h3></div><div class="card-body">'
      + '<div class="table-wrap"><table class="tbl"><tbody>'
      + overviewRow('讲解员总人数', rows.length + ' 人')
      + overviewRow('完成岗前培训', rows.filter(function (r) { return r.trainingCompleted; }).length + ' 人')
      + overviewRow('本学期原始学时合计', U.hours(U.sum(rows, function (r) { return r.semester.rawHours; })) + ' 学时')
      + overviewRow('本学期上报学时合计', U.hours(U.sum(rows, function (r) { return r.semester.reportHours; })) + ' 学时')
      + overviewRow('本学期可申报学分合计', U.hours(U.sum(rows, function (r) { return r.semester.credit; })) + ' 学分')
      + overviewRow('违规记录', S.db.records.filter(function (r) { return r.violation; }).length + ' 条')
      + '</tbody></table></div></div></div>';
    html += '</div>';

    root.innerHTML = html;
  }

  function overviewRow(k, v) {
    return '<tr><td style="width:60%;color:var(--ink-2)">' + esc(k) + '</td><td class="num mono">' + esc(v) + '</td></tr>';
  }

  function teacherDash(root, ctx) {
    var sem = ctx.semester, s = S.db.settings;
    var rows = R.buildRows(S.db, sem, s);
    var tot = R.rankings(S.db, sem, s);
    var status = S.semesterStatus(sem);
    var html = '<div class="grid c4">'
      + UI.stat({ label: '在岗讲解员', value: rows.length, unit: '人', icon: '👥', tone: 'info' })
      + UI.stat({ label: '本学期原始学时合计', value: U.hours(U.sum(rows, function (r) { return r.semester.rawHours; })), unit: '学时', icon: '🏅' })
      + UI.stat({ label: '本学期上报学时合计', value: U.hours(U.sum(rows, function (r) { return r.semester.reportHours; })), unit: '学时', icon: '📤' })
      + UI.stat({ label: '满足 2 学分条件', value: rows.filter(function (r) { return r.totals.meetsCreditCondition; }).length, unit: '人', icon: '🎓', tone: 'ok' })
      + '</div>';
    html += '<div class="mt16">' + (status.confirmed
        ? UI.notice('ok', '✅', '<b>' + esc(U.semesterLabel(sem)) + ' 演示结果已确认。</b>确认人：' + esc((S.user(status.confirmedBy) || {}).name || '演示账号') + '，确认时间：' + esc(U.fmtDateTime(status.confirmedAt)) + '。')
      : UI.notice('warn', '⏳', '<b>' + esc(U.semesterLabel(sem)) + ' 学分结果尚未最终确认。</b>请查阅上报报表与评优候选名单后，在“报表导出”页完成确认。')) + '</div>';

    html += '<div class="grid c2 mt16">';
    html += '<div class="card"><div class="card-head"><h3>原始学时排名（评优依据）</h3><div class="spacer"></div><a class="btn sm" href="#/ranking">完整榜单</a></div>'
      + '<div class="card-body tight">' + UI.table([
        { label: '名次', render: function (r) { return '<span class="rank rank-' + Math.min(r.__rank, 4) + '">' + r.__rank + '</span>'; } },
        { label: '姓名', render: function (r) { return esc(r.name); } },
        { label: '原始学时', cls: 'num', render: function (r) { return U.hours(r.semester.rawHours); } },
        { label: '值班 / 讲解', cls: 'num', render: function (r) { return U.hours(r.semester.dutyHours) + ' / ' + U.hours(r.semester.tourHours); } }
      ], tot.byHours.filter(function (r) { return !r.warned; }), { emptyText: '暂无数据' }) + '</div></div>';

    html += '<div class="card"><div class="card-head"><h3>学分上报概览</h3></div><div class="card-body tight">' + UI.table([
      { label: '姓名', render: function (r) { return esc(r.name); } },
      { label: '上报学时', cls: 'num', render: function (r) { return U.hours(r.semester.reportHours); } },
      { label: '可申报学分', cls: 'num', render: function (r) { return U.hours(r.semester.credit); } },
      { label: '认定条件', render: function (r) { return r.totals.meetsCreditCondition ? '<span class="badge green">满足</span>' : '<span class="badge gray">未满足</span>'; } }
    ], tot.byCredit, { emptyText: '暂无数据' }) + '</div></div>';
    html += '</div>';

    html += '<div class="card mt16"><div class="card-head"><h3>快捷入口</h3></div><div class="card-body">'
      + quickActions([
        { label: '数据总览', route: 'overview', icon: '📊', primary: true },
        { label: '报表导出与学期确认', route: 'reports', icon: '📤', primary: true },
        { label: '排名榜', route: 'ranking', icon: '🏆' },
        { label: '通用示例规则', route: 'rules', icon: '📖' }
      ]) + '</div></div>';
    root.innerHTML = html;
  }

  /* ==================================================================
     我的记录（个人中心）
     ================================================================== */
  V.mine = function (root, ctx) {
    var me = ctx.user, s = S.db.settings;
    if (me.role !== 'guide') { root.innerHTML = UI.notice('warn', 'ℹ️', '管理员请使用“数据总览”查看全部讲解员数据。'); return; }
    var filter = (ctx.query.filter || 'all');
    var recs = R.recordsOf(S.db, me.id, null)
      .sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    if (ctx.query.semester) recs = recs.filter(function (r) { return r.semester === ctx.query.semester; });
    if (filter === 'issue') recs = recs.filter(function (r) { return !R.computeRecord(r, s).materials.ok && r.status !== 'rejected'; });
    if (filter === 'pending') recs = recs.filter(function (r) { return r.status === 'pending'; });
    if (filter === 'violation') recs = recs.filter(function (r) { return r.violation; });

    var totals = R.userStats(S.db, me.id, s);
    var sem = ctx.semester;
    var st = totals.bySemester[sem] || R.semesterStats(S.db, me.id, sem, s);

    var html = '<div class="grid c4">'
      + UI.stat({ label: '本学期原始学时', value: U.hours(st.rawHours), unit: '学时', icon: '🏅', tone: 'info' })
      + UI.stat({ label: '本学期上报学时', value: U.hours(st.reportHours), unit: '学时', icon: '📤' })
      + UI.stat({ label: '累计可申报学分', value: U.hours(totals.credit), unit: '学分', icon: '🎓', tone: 'ok' })
      + UI.stat({ label: '累计讲解分', value: U.hours(totals.points), unit: '分', icon: '🎤' })
      + '</div>';

    html += '<div class="card mt16"><div class="card-head">'
      + '<h3>我的填报记录</h3><div class="spacer"></div>'
      + '<div class="btn-group">'
      + ['all:全部', 'pending:待审核', 'issue:材料不全', 'violation:违规'].map(function (x) {
        var kv = x.split(':');
        return '<a class="btn sm ' + (filter === kv[0] ? 'active' : '') + '" href="#/mine?filter=' + kv[0] + '">' + kv[1] + '</a>';
      }).join('')
      + '</div>'
      + '<select id="semSel" style="width:auto">' + UI.options([{ value: '', label: '全部学期' }].concat(S.db.settings.semesters.map(function (x) { return { value: x, label: U.semesterLabel(x) }; })), ctx.query.semester || '') + '</select>'
      + '</div><div class="card-body tight">'
      + UI.table([
        { label: '学期', render: function (r) { return '<span class="muted small">' + esc(U.semesterShort(r.semester)) + '</span>'; } },
        { label: '类型', render: function (r) { return esc(R.TYPE_TEXT[r.type]); } },
        { label: '日期', render: function (r) { return esc(r.date || ''); } },
        { label: '内容', render: function (r) { return esc(recordTitle(r)); } },
        { label: '时长', cls: 'num', render: function (r) { return U.dur(R.rawMinutes(r)); } },
        { label: '原始学时', cls: 'num', render: function (r) { return U.hours(R.computeRecord(r, s).rawHours); } },
        { label: '上报学时', cls: 'num', render: function (r) { return '<span class="mono">' + U.hours(recordReportHours(r, totals)) + '</span>'; } },
        { label: '材料', render: function (r) { return UI.thumbs(r.photos, { max: 3 }); } },
        { label: '状态', render: function (r) { return UI.statusBadge(r) + (r.violation ? '' : (R.computeRecord(r, s).materials.ok ? '' : ' <span class="badge amber">缺材料</span>')); } },
        { label: '操作', render: function (r) { return '<button class="btn sm ghost" data-rec="' + r.id + '">详情</button>'; } }
      ], recs, { emptyIcon: '📋', emptyText: '没有符合条件的记录', rowClass: function (r) { return r.violation ? 'row-violation' : ''; } })
      + '</div></div>';

    root.innerHTML = html;
    bindRecordLinks(root);
    var sel = root.querySelector('#semSel');
    if (sel) sel.onchange = function () {
      var q = 'filter=' + filter + (sel.value ? '&semester=' + sel.value : '');
      G.App.go('mine', q);
    };
  };

  /* 单条记录的上报学时（含翻倍口径） */
  function recordReportHours(r, totals) {
    var s = S.db.settings;
    var raw = R.computeRecord(r, s).rawHours;
    var st = totals.bySemester[r.semester];
    if (r.type === 'labor' && !s.laborCountsInReport) return 0;
    if (st && st.doubledApplied && r.type === 'tour') return U.round(raw * 2, 2);
    return raw;
  }
  V.recordReportHours = recordReportHours;

  function recordTitle(r) {
    if (r.type === 'duty') {
      return U.fmtTime(r.checkIn) + ' - ' + U.fmtTime(r.checkOut) + ' 值班' + (r.isLastShift ? '（当日最后一班）' : '');
    }
    if (r.type === 'tour') return (r.unit || '参观单位') + ' · ' + r.visitors + ' 人讲解';
    return (r.activityTitle || '公益劳动') + ' · ' + U.dur(r.durationMin);
  }

  /* ==================================================================
     排名榜（两套口径）
     ================================================================== */
  /* 榜单主指标：评优口径取原始学时，学分口径取可申报学分 */
  function metricOf(row, mode) {
    if (!row) return 0;
    return mode === 'hours' ? (Number(row.semester.rawHours) || 0) : (Number(row.semester.credit) || 0);
  }
  /* 名次徽标：前三名金/银/铜，并列时额外标注 */
  function rankChip(rank, tied) {
    var cls = rank <= 3 ? ['', 'gold', 'silver', 'bronze'][rank] : '';
    return '<span class="rank-chip ' + cls + '">' + rank + '</span>'
      + (tied && tied[rank] > 1 ? '<span class="muted small" style="margin-left:4px">并列</span>' : '');
  }

  V.ranking = function (root, ctx) {
    var sem = ctx.semester, s = S.db.settings, me = ctx.user;
    var mode = ctx.query.mode || 'hours';
    var hideViolation = ctx.query.hideViolation !== '0';
    var rank = R.rankings(S.db, sem, s);
    var list = (mode === 'hours' ? rank.byHours : rank.byCredit).filter(function (r) {
      if (hideViolation && r.userId !== me.id && r.violationCount > 0) return false;
      return true;
    });
    var medal = ['', 'gold', 'silver', 'bronze'];
    var tiedRanks = {};
    list.forEach(function (r) { tiedRanks[r.__rank] = (tiedRanks[r.__rank] || 0) + 1; });
    var leaderValue = list.length ? metricOf(list[0], mode) : 0;

    var html = '<div class="notice brand"><span class="ico">📌</span><div><b>合成演示榜单说明：</b>原始学时榜'
      + '<b>仅展示原始值班与讲解学时</b>；学时翻倍部分、公益劳动学时与学分转换均不计入。'
      + '学分榜依据当前示例参数计算，仅供体验功能，不作为任何真实评优或学分认定依据。</div></div>';

    /* 前三名领奖台 */
    if (list.length) {
      html += '<div class="podium mt16">' + list.slice(0, 3).map(function (r) {
        var rk = r.__rank;
        var tone = rk <= 3 ? medal[rk] : '';
        var val = metricOf(r, mode);
        var width = leaderValue > 0 ? Math.max(6, Math.round(val / leaderValue * 100)) : 6;
        var detail = mode === 'hours'
          ? ['原始值班', U.hours(r.semester.dutyHours) + ' 学时', '原始讲解', U.hours(r.semester.tourHours) + ' 学时', '讲解分', U.hours(r.semester.points) + ' 分']
          : ['上报学时', U.hours(r.semester.reportHours) + ' 学时', '讲解分', U.hours(r.semester.points) + ' 分', '原始学时', U.hours(r.semester.rawHours) + ' 学时'];
        return '<div class="podium-card rank' + (rk <= 3 ? rk : 'x') + (tone ? ' ' + tone : '') + '">'
          + (rk === 1 ? '<div class="podium-crown">👑</div>' : '')
          + '<div class="podium-rank-tag">第 ' + rk + ' 名' + (tiedRanks[rk] > 1 ? '（并列）' : '') + '</div>'
          + '<div class="podium-medal">' + rk + '</div>'
          + '<div class="podium-name">' + esc(r.name) + (r.userId === me.id ? ' <span class="badge blue">我</span>' : '') + '</div>'
          + '<div class="podium-sub">' + esc(r.studentId || '') + (r.warned ? ' <span class="badge redsolid">违规预警</span>' : (r.violationCount ? ' <span class="badge red">违规 ' + r.violationCount + ' 次</span>' : '')) + '</div>'
          + '<div class="podium-main">' + U.hours(val) + '<small>' + (mode === 'hours' ? '原始学时' : '可申报学分') + '</small></div>'
          + '<div class="podium-metrics">'
          + '<div>' + esc(detail[0]) + '<b>' + esc(detail[1]) + '</b></div>'
          + '<div>' + esc(detail[2]) + '<b>' + esc(detail[3]) + '</b></div>'
          + '<div>' + esc(detail[4]) + '<b>' + esc(detail[5]) + '</b></div>'
          + '</div>'
          + '<div class="podium-bar"><i style="width:' + width + '%"></i></div>'
          + '<div class="podium-flag">' + (mode === 'hours' ? '🏅 评优依据' : '🎓 学分参考') + '</div>'
          + '</div>';
      }).join('') + '</div>';
    }

    html += '<div class="card mt16"><div class="card-head">'
      + '<div class="btn-group">'
      + '<a class="btn ' + (mode === 'hours' ? 'active' : '') + '" href="#/ranking?mode=hours' + (hideViolation ? '&hideViolation=1' : '&hideViolation=0') + '">🏅 原始学时排名（评优专用）</a>'
      + '<a class="btn ' + (mode === 'credit' ? 'active' : '') + '" href="#/ranking?mode=credit' + (hideViolation ? '&hideViolation=1' : '&hideViolation=0') + '">🎓 学分排名（参考用）</a>'
      + '</div><div class="spacer"></div>'
      + '<select id="semSel" style="width:auto">' + UI.options(S.db.settings.semesters.map(function (x) { return { value: x, label: U.semesterLabel(x) }; }), sem) + '</select>'
      + '<label class="switch"><input type="checkbox" id="hideV" ' + (hideViolation ? 'checked' : '') + '> 过滤违规人员</label>'
      + '<button class="btn sm" id="expRank">导出当前榜单</button>'
      + '</div><div class="card-body tight">';

    var cols = [
      { label: '名次', width: '72px', render: function (r) { return rankChip(r.__rank, tiedRanks); } },
      { label: '姓名', render: function (r) { return esc(r.name) + (r.userId === me.id ? ' <span class="badge blue">我</span>' : '') + (r.warned ? ' <span class="badge redsolid">违规预警</span>' : (r.violationCount ? ' <span class="badge red">违规 ' + r.violationCount + ' 次</span>' : '')); } }
    ];
    if (me.role !== 'guide') cols.push({ label: '学号', render: function (r) { return '<span class="mono">' + esc(r.studentId || '—') + '</span>'; } });

    if (mode === 'hours') {
      cols = cols.concat([
        { label: '原始学时', cls: 'num', render: function (r) { return '<b>' + U.hours(r.semester.rawHours) + '</b>'; } },
        { label: '原始值班', cls: 'num', render: function (r) { return U.hours(r.semester.dutyHours); } },
        { label: '原始讲解', cls: 'num', render: function (r) { return U.hours(r.semester.tourHours); } },
        { label: '讲解分', cls: 'num', render: function (r) { return U.hours(r.semester.points); } },
        { label: '（参考）上报学时', cls: 'num', render: function (r) { return '<span class="muted">' + U.hours(r.semester.reportHours) + '</span>'; } },
        { label: '（参考）可申报学分', cls: 'num', render: function (r) { return '<span class="muted">' + U.hours(r.semester.credit) + '</span>'; } }
      ]);
    } else {
      cols = cols.concat([
        { label: '可申报学分', cls: 'num', render: function (r) { return '<b>' + U.hours(r.semester.credit) + '</b>'; } },
        { label: '上报学时', cls: 'num', render: function (r) { return U.hours(r.semester.reportHours); } },
        { label: '其中翻倍', cls: 'num', render: function (r) { return '<span class="muted">' + U.hours(r.semester.doubled) + '</span>'; } },
        { label: '原始学时', cls: 'num', render: function (r) { return U.hours(r.semester.rawHours); } },
        { label: '讲解分', cls: 'num', render: function (r) { return U.hours(r.semester.points); } },
        { label: '是否满足认定条件', render: function (r) { return r.totals.meetsCreditCondition ? '<span class="badge green">满足</span>' : '<span class="badge gray">未满足</span>'; } }
      ]);
    }

    html += UI.table(cols, list, {
      rowClass: function (r) {
        var cls = [];
        if (r.__rank <= 3) cls.push('row-top' + r.__rank);
        if (r.warned) cls.push('row-warn');
        if (r.userId === me.id) cls.push('row-me');
        return cls.join(' ');
      },
      emptyText: '本学期暂无排名数据'
    });
    html += '</div></div>';

    root.innerHTML = html;
    var sel = root.querySelector('#semSel');
    if (sel) sel.onchange = function () { G.App.go('ranking', 'mode=' + mode + '&hideViolation=' + (hideViolation ? '1' : '0') + '&sem=' + sel.value); };
    var hv = root.querySelector('#hideV');
    if (hv) hv.onchange = function () { G.App.go('ranking', 'mode=' + mode + '&hideViolation=' + (hv.checked ? '1' : '0')); };
    var ex = root.querySelector('#expRank');
    if (ex) ex.onclick = function () {
      var head = ['名次', '姓名'].concat(me.role === 'guide' ? [] : ['学号'])
        .concat(mode === 'hours'
          ? ['原始学时', '原始值班学时', '原始讲解学时', '讲解分', '参考上报学时', '参考可申报学分']
          : ['可申报学分', '上报学时', '其中翻倍学时', '原始学时', '讲解分', '是否满足认定条件']);
      var body = list.map(function (r) {
        var base = [r.__rank, r.name].concat(me.role === 'guide' ? [] : [r.studentId || '']);
        return base.concat(mode === 'hours'
          ? [r.semester.rawHours, r.semester.dutyHours, r.semester.tourHours, r.semester.points, r.semester.reportHours, r.semester.credit]
          : [r.semester.credit, r.semester.reportHours, r.semester.doubled, r.semester.rawHours, r.semester.points, r.totals.meetsCreditCondition ? '满足' : '未满足']);
      });
      U.download('排名榜_' + (mode === 'hours' ? '原始学时' : '学分') + '_' + sem + '_' + U.stamp() + '.csv', U.csvBlob([head].concat(body)));
      UI.toast('榜单已导出（CSV，可用 Excel 打开）', 'ok');
    };
  };

  /* ==================================================================
     消息中心
     ================================================================== */
  V.messages = function (root, ctx) {
    var me = ctx.user;
    var list = S.messagesOf(me.id);
    var cat = ctx.query.cat || '';
    var filtered = cat ? list.filter(function (m) { return m.cat === cat; }) : list;
    var catText = { audit: '审核', material: '材料补充', training: '岗前培训', labor: '公益劳动', semester: '学期提醒', dispute: '异议处理', warn: '违规预警', rule: '制度通知', system: '系统' };

    var html = '<div class="card"><div class="card-head"><h3>消息中心</h3>'
      + '<span class="badge ' + (list.filter(function (m) { return !m.read; }).length ? 'red' : 'gray') + '">未读 ' + list.filter(function (m) { return !m.read; }).length + '</span>'
      + '<div class="spacer"></div>'
      + '<select id="catSel" style="width:auto">' + UI.options([{ value: '', label: '全部类型' }].concat(Object.keys(catText).filter(function (k) {
        return list.some(function (m) { return m.cat === k; });
      }).map(function (k) { return { value: k, label: catText[k] }; })), cat) + '</select>'
      + '<button class="btn sm" id="markAll">全部标记已读</button>'
      + '</div><div class="card-body tight" id="msgList">';
    if (!filtered.length) html += UI.empty('🔔', '暂无消息', '有审核结果、材料提醒或活动通知时会显示在这里');
    else {
      html += filtered.map(function (m) {
        return '<div class="msg-item ' + (m.read ? '' : 'unread') + '" data-msg="' + m.id + '" data-link="' + esc(m.link || '') + '">'
          + '<span class="dot ' + (m.read ? 'read' : '') + '"></span>'
          + '<div class="body"><b>' + esc(m.title) + ' <span class="badge gray">' + esc(catText[m.cat] || '通知') + '</span></b>'
          + '<p>' + esc(m.body) + '</p></div>'
          + '<div class="when">' + esc(U.fromNow(m.at)) + '</div></div>';
      }).join('');
    }
    html += '</div></div>';
    root.innerHTML = html;

    U.qsa('[data-msg]', root).forEach(function (el) {
      el.onclick = function () {
        var id = el.getAttribute('data-msg');
        var link = el.getAttribute('data-link');
        S.markRead(id, true);
        if (link) G.App.go(link.replace(/^#\//, ''));
        else G.App.refresh();
      };
    });
    var ma = root.querySelector('#markAll');
    if (ma) ma.onclick = function () { S.markAllRead(me.id); G.App.refresh(); UI.toast('已全部标记为已读', 'ok'); };
    var cs = root.querySelector('#catSel');
    if (cs) cs.onchange = function () { G.App.go('messages', cs.value ? 'cat=' + cs.value : ''); };
  };

  /* ==================================================================
     通用示例规则
     ================================================================== */
  V.rules = function (root, ctx) {
    root.innerHTML = '<div class="row mb16 no-print"><span class="muted">合成演示规则说明；全部参数均为虚构示例，可在系统设置中调整。</span>'
      + '<div class="spacer" style="flex:1"></div>'
      + '<button class="btn sm" onclick="window.print()">🖨 打印 / 导出PDF</button></div>'
      + '<div class="doc" data-img-scope>' + RULES_DOC + '</div>'
      + '<div class="doc mt16" style="background:var(--brand-soft);border-color:#efd6da">'
      + '<h2 style="border-color:var(--brand)">规则参数速查（系统当前生效值）</h2>'
      + '<table><tbody>'
      + '<tr><th style="width:45%">时间学时换算</th><td>' + S.db.settings.minutesPerHour + ' 分钟 = 1 学时</td></tr>'
      + '<tr><th>值班学时公式</th><td>基础 ' + S.db.settings.dutyBaseHours + ' 学时 + 实际值班时长 ÷ ' + S.db.settings.minutesPerHour + '</td></tr>'
      + '<tr><th>讲解任务讲解分</th><td>每次 ' + S.db.settings.tourPoint + ' 分，累计满 ' + S.db.settings.pointsThreshold + ' 分后讲解上报学时翻倍</td></tr>'
      + '<tr><th>学分换算</th><td>' + S.db.settings.hoursPerCredit + ' 学时 = 1 演示学分（合成示例）</td></tr>'
      + '<tr><th>演示学分上限</th><td>单学期 ≤ ' + S.db.settings.creditCapSemester + ' 学分；两学期累计 ≤ ' + S.db.settings.creditCapTotal + ' 学分</td></tr>'
      + '<tr><th>演示学分条件</th><td>累计示例积分 ≥ ' + S.db.settings.pointsThreshold + ' 分 且 累计值班学时 ≥ ' + S.db.settings.creditNeedDutyHours + ' 学时（全部为虚构参数）</td></tr>'
      + '<tr><th>评优统计口径</th><td>仅原始值班学时 + 原始讲解学时（翻倍部分、公益劳动、学分转换均不计入）</td></tr>'
      + '<tr><th>公益劳动人数上限</th><td>每次活动 ≤ ' + S.db.settings.laborMaxPerActivity + ' 人</td></tr>'
      + '<tr><th>违规预警阈值</th><td>累计违规 ' + S.db.settings.warningViolationCount + ' 次及以上</td></tr>'
      + '</tbody></table></div>';
  };

  /* ==================================================================
     记录详情 / 补材料 / 申诉与异议（公共交互）
     ================================================================== */
  function bindRecordLinks(root) {
    U.qsa('[data-rec]', root).forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        V.recordDetail(btn.getAttribute('data-rec'));
      };
    });
  }
  V.bindRecordLinks = bindRecordLinks;

  V.recordDetail = function (recordId) {
    var r = S.record(recordId);
    if (!r) return UI.toast('记录不存在', 'err');
    var me = S.currentUser();
    var s = S.db.settings;
    var owner = S.user(r.userId);
    var c = R.computeRecord(r, s);
    var isOwner = me.id === r.userId || me.role !== 'guide';
    var rows = [];
    rows.push(['记录编号', '<span class="mono">' + esc(r.id) + '</span>']);
    rows.push(['填报人', esc(owner ? owner.name : '—') + (me.role !== 'guide' ? '（' + esc(owner ? owner.studentId : '') + '）' : '')]);
    rows.push(['类型', esc(R.TYPE_TEXT[r.type])]);
    rows.push(['所属学期', esc(U.semesterLabel(r.semester))]);
    rows.push(['日期', esc(r.date || '')]);
    if (r.type === 'duty') {
      rows.push(['签到 / 签退', esc(U.fmtDateTime(r.checkIn)) + ' ~ ' + esc(U.fmtDateTime(r.checkOut))]);
      rows.push(['实际值班时长', U.dur(R.rawMinutes(r))]);
      rows.push(['基础学时', '<b>' + U.hours(c.baseHours) + '</b> 学时']);
      rows.push(['当日最后一班', r.isLastShift ? (r.roomCleared ? '是（已完成值班室垃圾清理确认）' : '<span style="color:var(--danger)">是（未确认垃圾清理）</span>') : '否']);
    } else if (r.type === 'tour') {
      rows.push(['讲解时间', esc(U.fmtDateTime(r.startAt))]);
      rows.push(['参观单位', esc(r.unit || '—')]);
      rows.push(['参观人数', esc(r.visitors || 0) + ' 人']);
      rows.push(['实际讲解时长', U.dur(r.durationMin)]);
      rows.push(['讲解分', '<b>' + U.hours(c.points) + '</b> 分']);
      rows.push(['访客签到记录', r.hasVisitorSign ? '<span class="badge green">已提供</span>' : '<span class="badge red">缺失</span>']);
    } else {
      rows.push(['关联活动', esc(r.activityTitle || '—')]);
      rows.push(['实际劳动时长', U.dur(r.durationMin)]);
      rows.push(['劳动确认卡办理情况', r.cardIssued ? '<span class="badge green">已办理并确认</span>' : '<span class="badge red">未办理</span>']);
    }
    rows.push(['原始学时（评优口径）', '<b>' + U.hours(c.rawHours) + '</b> 学时']);
    rows.push(['计入统计', c.countable ? '<span class="badge green">已计入</span>' : '<span class="badge gray">未计入</span> <span class="muted small">' + esc(c.excludedReason) + '</span>']);
    rows.push(['审核状态', UI.statusBadge(r)]);
    if (r.reviewedBy) rows.push(['审核人 / 时间', esc((S.user(r.reviewedBy) || {}).name || '—') + ' · ' + esc(U.fmtDateTime(r.reviewedAt))]);
    if (r.reviewNote) rows.push(['审核意见', '<span style="color:var(--danger)">' + esc(r.reviewNote) + '</span>']);
    rows.push(['填报时间', esc(U.fmtDateTime(r.createdAt))]);

    var body = '<div class="table-wrap"><table class="tbl"><tbody>'
      + rows.map(function (x) { return '<tr><td style="width:38%;color:var(--ink-2)">' + x[0] + '</td><td>' + x[1] + '</td></tr>'; }).join('')
      + '</tbody></table></div>';

    body += '<div class="section-title mt16">佐证材料 <span class="muted small" style="font-weight:400">（与记录绑定留痕，点击可放大）</span></div>';
    body += '<div data-img-scope class="thumb-strip">' + (r.photos && r.photos.length
      ? r.photos.map(function (p) {
        return '<img class="thumb" style="width:78px;height:78px" data-img="' + esc(G.Images.url(p.id)) + '" data-img-caption="' + esc(p.name || '') + '" src="' + esc(G.Images.url(p.id)) + '" alt="">';
      }).join('')
      : '<span class="muted small">无佐证材料</span>') + '</div>';
    if (!c.materials.ok && r.status !== 'rejected') {
      body += '<div class="mt12">' + UI.notice('warn', '📎', '材料不完整：' + esc(c.materials.issues.join('；')) + '<br>按通用示例规则规定，材料不全的记录<b>不予认定学时与学分</b>。') + '</div>';
    }
    if (r.violation) {
      body += '<div class="mt12">' + UI.notice('danger', '🚩', '<b>本条记录已被标记违规，学时与学分已取消，并记入个人违规台账。</b>' + esc(r.reviewNote || '')) + '</div>';
    }

    var footer = '';
    if (me.role === 'guide' && r.userId === me.id) {
      if (!c.materials.ok && r.status !== 'rejected' && !r.violation) footer += '<button class="btn primary" data-act="upload">补传材料</button>';
      if (r.status === 'rejected' || r.violation) footer += '<button class="btn danger" data-act="appeal">提交申诉</button>';
    }
    if (me.role === 'guide' && r.userId !== me.id) footer += '<button class="btn danger" data-act="object">提交异议</button>';
    if (me.role === 'admin' && r.status === 'pending') footer += '<a class="btn primary" href="#/review">前往审核中心</a>';
    footer += '<button class="btn" data-mclose type="button">关闭</button>';

    UI.modal({
      title: '记录详情', size: 'wide', body: body, footer: footer,
      onMount: function (m) {
        var up = m.querySelector('[data-act=upload]');
        if (up) up.onclick = function () { UI.closeModal(); V.uploadMaterials(r); };
        var ap = m.querySelector('[data-act=appeal]');
        if (ap) ap.onclick = function () { UI.closeModal(); V.disputeModal('appeal', r); };
        var ob = m.querySelector('[data-act=object]');
        if (ob) ob.onclick = function () { UI.closeModal(); V.disputeModal('objection', r); };
      }
    });
  };

  /* 补传材料 */
  V.uploadMaterials = function (r) {
    var s = S.db.settings;
    var need = R.PHOTO_KINDS[r.type] || [];
    var mats = R.materialsOf(r);
    var missing = need.filter(function (k) {
      var has = (r.photos || []).some(function (p) { return p.kind === k.kind; });
      return k.required && !has;
    });
    if (r.type === 'tour' && !R.materialsOf(r).ok) {
      missing = need.filter(function (k) {
        var has = (r.photos || []).some(function (p) { return p.kind === k.kind; });
        if (k.kind === 'scene') return !has && !(r.photos || []).some(function (p) { return p.kind === 'visitor'; });
        if (k.kind === 'signin') return !has;
        return false;
      });
    }
    if (!missing.length && r.type !== 'labor') return UI.toast('暂无可补传的材料项', 'warn');

    var body = '<div class="muted mb12">需补传的材料：' + esc(mats.issues.join('；') || '—') + '</div>';
    missing.forEach(function (k, i) { body += '<div class="field mb12" id="up-' + i + '"></div>'; });
    if (r.type === 'labor') {
      body += '<label class="checkline mt8"><input type="checkbox" id="cardIssued" ' + (r.cardIssued ? 'checked' : '') + '>'
        + '<span>劳动确认卡已登记（合成演示）<b class="muted small">（需管理员审核确认）</b></span></label>';
    }

    UI.modal({
      title: '补传佐证材料', body: body,
      footer: '<button class="btn" data-mclose>取消</button><button class="btn primary" id="doUp">提交补传</button>',
      onMount: function (m) {
        var fields = missing.map(function (k, i) {
          return UI.photoField(m.querySelector('#up-' + i), { kind: k.kind, label: k.label, required: true, max: 3, name: k.label });
        });
        m.querySelector('#doUp').onclick = function () {
          var add = [];
          fields.forEach(function (f) {
            f.get().forEach(function (p) { add.push({ id: p.id, kind: p.kind, name: p.name }); });
          });
          if (!add.length && !(r.type === 'labor')) return UI.toast('请至少上传一张佐证材料', 'warn');
          var patch = { photos: (r.photos || []).concat(add), resubmittedAt: U.now() };
          if (r.type === 'labor') patch.cardIssued = m.querySelector('#cardIssued').checked;
          S.updateRecord(r.id, patch);
          if (r.status === 'rejected') S.updateRecord(r.id, { status: 'pending' });
          else if (r.status !== 'pending') S.updateRecord(r.id, { status: 'pending' });
          S.notifyRole('admin', { cat: 'material', title: '讲解员补传了材料，待复核', body: (S.user(r.userId) || {}).name + ' 补传了 ' + R.TYPE_TEXT[r.type] + '（' + (r.date || '') + '）的佐证材料，请重新审核。', link: '#/review' });
          S.log('补传材料', R.TYPE_TEXT[r.type] + ' ' + (r.date || '') + '（记录 ' + r.id + '）', S.currentUser());
          UI.closeModal();
          UI.toast('材料已补传，等待管理员复核', 'ok');
          G.App.refresh();
        };
      }
    });
  };

  /* 申诉 / 异议 */
  V.disputeModal = function (kind, r) {
    var me = S.currentUser();
    var isObjection = kind === 'objection';
    UI.modal({
      title: isObjection ? '对他人记录提交异议' : '提交申诉',
      body: '<div class="notice ' + (isObjection ? 'warn' : 'info') + ' mb12"><span class="ico">' + (isObjection ? '⚖️' : '📣') + '</span><div>'
        + (isObjection
          ? '合成演示：请用虚构内容体验对示例记录的异议流程，管理员将核对演示材料。'
          : '合成演示：可对本人示例记录的审核结果提交演示申诉，由管理员重新核对。') + '</div></div>'
        + '<div class="table-wrap mb12"><table class="tbl"><tbody>'
        + '<tr><td style="width:32%;color:var(--ink-2)">记录</td><td>' + esc(R.TYPE_TEXT[r.type] + ' · ' + (r.date || '')) + '</td></tr>'
        + '<tr><td style="color:var(--ink-2)">填报人</td><td>' + esc((S.user(r.userId) || {}).name || '') + '</td></tr>'
        + '<tr><td style="color:var(--ink-2)">当前状态</td><td>' + UI.statusBadge(r) + '</td></tr>'
        + '</tbody></table></div>'
        + '<div class="field mb12"><label>理由说明<span class="req">*</span></label><textarea id="dReason" rows="4" placeholder="请具体说明时间、地点、异常情况" ></textarea></div>'
        + '<div class="field" id="dPhotos"></div>',
      footer: '<button class="btn" data-mclose>取消</button><button class="btn primary" id="doDispute">提交</button>',
      onMount: function (m) {
        var ph = UI.photoField(m.querySelector('#dPhotos'), { kind: 'proof', label: '证据材料（截图/照片）', max: 3, name: '申诉证据' });
        m.querySelector('#doDispute').onclick = function () {
          var reason = m.querySelector('#dReason').value.trim();
          if (reason.length < 5) return UI.toast('请填写不少于 5 个字的理由说明', 'warn');
          var d = S.addDispute({
            kind: kind, recordId: r.id, submitterId: me.id, reason: reason,
            photos: ph.get().map(function (p) { return { id: p.id, kind: 'proof', name: p.name }; })
          });
          S.notifyRole('admin', {
            cat: 'dispute', title: (isObjection ? '新的记录异议' : '新的学时申诉'),
            body: me.name + ' 对 ' + (S.user(r.userId) || {}).name + ' 的' + R.TYPE_TEXT[r.type] + '记录（' + (r.date || '') + '）提交了' + (isObjection ? '异议' : '申诉') + '，请核实处理。',
            link: '#/disputes'
          });
          S.addMessage(r.userId, { cat: 'dispute', title: isObjection ? '你的记录被提交异议' : '你的申诉已受理', body: reason.slice(0, 60) + '（提交人：' + me.name + '），管理员将核实处理。', link: '#/mine' });
          S.log(isObjection ? '提交记录异议' : '提交学时申诉', R.TYPE_TEXT[r.type] + ' ' + (r.date || ''), me);
          UI.closeModal();
          UI.toast('已提交，管理员将核实处理', 'ok');
          G.App.refresh();
          return d;
        };
      }
    });
  };

  G.RULES_DOC = RULES_DOC;
})(window);
