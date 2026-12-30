/* 管理端视图：审核中心、异议与申诉、人员与违规台账、数据总览、排班活动、报表导出、系统设置 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util, UI = G.UI, R = G.Rules, S = G.Store;
  var esc = U.esc;
  var V = G.Views = G.Views || {};

  function recTitle(r) {
    if (r.type === 'duty') return U.fmtTime(r.checkIn) + ' - ' + U.fmtTime(r.checkOut || '') + ' 值班';
    if (r.type === 'tour') return (r.unit || '—') + ' · ' + (r.visitors || 0) + ' 人';
    return (r.activityTitle || '公益劳动') + ' · ' + U.dur(r.durationMin);
  }

  /* ==================================================================
     审核中心
     ================================================================== */
  V.review = function (root, ctx) {
    var s = S.db.settings;
    var tab = ctx.query.tab || 'pending';
    var sem = ctx.query.sem || '';
    var type = ctx.query.type || '';
    var all = S.db.records.slice();
    if (sem) all = all.filter(function (r) { return r.semester === sem; });
    if (type) all = all.filter(function (r) { return r.type === type; });

    var tabs = [
      { k: 'pending', label: '待审核', icon: '🧾' },
      { k: 'issue', label: '材料不全', icon: '📎' },
      { k: 'approved', label: '已通过', icon: '✅' },
      { k: 'rejected', label: '已驳回', icon: '⛔' },
      { k: 'violation', label: '违规记录', icon: '🚩' }
    ];
    var counts = {
      pending: all.filter(function (r) { return r.status === 'pending'; }).length,
      issue: all.filter(function (r) { return !R.computeRecord(r, s).materials.ok && r.status !== 'rejected'; }).length,
      approved: all.filter(function (r) { return r.status === 'approved' && !r.violation; }).length,
      rejected: all.filter(function (r) { return r.status === 'rejected'; }).length,
      violation: all.filter(function (r) { return r.violation; }).length
    };

    var list = all.filter(function (r) {
      if (tab === 'pending') return r.status === 'pending';
      if (tab === 'issue') return !R.computeRecord(r, s).materials.ok && r.status !== 'rejected';
      if (tab === 'approved') return r.status === 'approved' && !r.violation;
      if (tab === 'rejected') return r.status === 'rejected';
      if (tab === 'violation') return r.violation;
      return true;
    }).sort(function (a, b) {
      var pa = a.status === 'pending' ? 0 : 1, pb = b.status === 'pending' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    var bulkable = list.filter(function (r) {
      return r.status === 'pending' && !r.violation && R.computeRecord(r, s).materials.ok;
    });

    var html = '<div class="row mb12">'
      + '<div class="btn-group">' + tabs.map(function (t) {
        var q = 'tab=' + t.k + (sem ? '&sem=' + sem : '') + (type ? '&type=' + type : '');
        return '<a class="btn ' + (tab === t.k ? 'active' : '') + '" href="#/review?' + q + '">' + t.icon + ' ' + t.label
          + ' <span class="badge ' + (t.k === 'pending' && counts.pending ? 'amber' : (t.k === 'violation' && counts.violation ? 'red' : 'gray')) + '" style="margin-left:4px">' + counts[t.k] + '</span></a>';
      }).join('') + '</div>'
      + '<div class="spacer" style="flex:1"></div>'
      + '<select id="fType" style="width:auto">' + UI.options([
        { value: '', label: '全部类型' }, { value: 'duty', label: '值班' },
        { value: 'tour', label: '讲解任务' }, { value: 'labor', label: '公益劳动' }
      ], type) + '</select>'
      + '<select id="fSem" style="width:auto">' + UI.options([{ value: '', label: '全部学期' }].concat(S.db.settings.semesters.map(function (x) { return { value: x, label: U.semesterLabel(x) }; })), sem) + '</select>'
      + (bulkable.length ? '<button class="btn ok" id="bulkOk">✅ 批量通过材料齐全的 ' + bulkable.length + ' 条</button>' : '')
      + '</div>';

    if (tab === 'pending') {
      html += '<div class="notice brand mb12"><span class="ico">📋</span><div>审核要点：① 现场照片与访客签到记录是否齐备（缺一不予认定）；'
        + '② 实际时长与佐证是否吻合；③ 公益劳动的劳动确认卡是否已办理；④ 值班末班是否完成垃圾清理确认。'
        + '标记违规将<b>自动取消该条学时学分、更新排名并通知本人</b>。</div></div>';
    }

    html += '<div class="card"><div class="card-body tight">'
      + UI.table([
        { label: '学期', render: function (r) { return '<span class="muted small">' + esc(U.semesterShort(r.semester)) + '</span>'; } },
        { label: '填报人', render: function (r) { var u = S.user(r.userId) || {}; return '<b>' + esc(u.name || '—') + '</b><div class="muted small mono">' + esc(u.studentId || '') + '</div>' + (u.warned ? '<span class="badge redsolid">违规预警</span>' : ''); } },
        { label: '类型', render: function (r) { return esc(R.TYPE_TEXT[r.type]) + (r.manual ? ' <span class="badge gray">补录</span>' : ''); } },
        { label: '日期', render: function (r) { return esc(r.date || ''); } },
        { label: '内容', render: function (r) { return esc(recTitle(r)); } },
        { label: '时长', cls: 'num', render: function (r) { return U.dur(R.rawMinutes(r)); } },
        { label: '原始学时', cls: 'num', render: function (r) { return U.hours(R.computeRecord(r, s).rawHours); } },
        { label: '材料', render: function (r) {
          var c = R.computeRecord(r, s);
          return UI.thumbs(r.photos, { max: 3 }) + (c.materials.ok ? '' : '<div class="badge amber mt8">缺材料</div>');
        } },
        { label: '状态', render: function (r) { return UI.statusBadge(r); } },
        { label: '操作', render: function (r) {
          return '<button class="btn sm ' + (r.status === 'pending' ? 'primary' : '') + '" data-review="' + r.id + '">' + (r.status === 'pending' ? '审核' : '查看/复核') + '</button>';
        } }
      ], list, {
        emptyIcon: '✅', emptyText: '当前分类下没有记录',
        rowClass: function (r) { return r.violation ? 'row-violation' : (r.status === 'pending' && !R.computeRecord(r, s).materials.ok ? 'row-warn' : ''); }
      })
      + '</div></div>';

    root.innerHTML = html;
    U.qsa('[data-review]', root).forEach(function (b) {
      b.onclick = function () { reviewModal(b.getAttribute('data-review')); };
    });
    var ft = root.querySelector('#fType');
    if (ft) ft.onchange = function () { nav(tab, sem, ft.value); };
    var fs = root.querySelector('#fSem');
    if (fs) fs.onchange = function () { nav(tab, fs.value, type); };
    var bk = root.querySelector('#bulkOk');
    if (bk) bk.onclick = function () {
      UI.confirm({
        title: '批量通过审核',
        body: '将对 ' + bulkable.length + ' 条<b>材料齐全且待审核</b>的记录执行“通过”，计入学时学分并更新排名。是否继续？',
        okText: '确认通过'
      }).then(function (ok) {
        if (!ok) return;
        bulkable.forEach(function (r) {
          S.updateRecord(r.id, {
            status: 'approved', reviewedBy: S.session, reviewedAt: U.now(),
            reviewNote: '批量审核通过（材料齐全）'
          });
          S.addMessage(r.userId, {
            cat: 'audit', title: '记录审核通过', body: R.TYPE_TEXT[r.type] + '（' + (r.date || '') + '）已通过审核并计入学时。', link: '#/mine'
          });
        });
        S.log('批量审核通过', '共 ' + bulkable.length + ' 条记录', S.currentUser());
        UI.toast('已通过 ' + bulkable.length + ' 条记录', 'ok');
        G.App.refresh();
      });
    };
    function nav(t, sm, ty) {
      var q = 'tab=' + t + (sm ? '&sem=' + sm : '') + (ty ? '&type=' + ty : '');
      G.App.go('review', q);
    }
  };

  /* 审核弹窗 */
  function reviewModal(recordId) {
    var r = S.record(recordId);
    if (!r) return;
    var s = S.db.settings;
    var owner = S.user(r.userId) || {};
    var c = R.computeRecord(r, s);
    var sem = S.db.settings.semesters;
    var totals = R.userStats(S.db, r.userId, s);
    var st = totals.bySemester[r.semester] || {};

    var body = '<div class="grid c2">'
      + '<div><div class="section-title">填报内容</div><div class="table-wrap"><table class="tbl"><tbody>'
      + row('填报人', esc(owner.name || '') + '（' + esc(owner.studentId || '') + '）')
      + row('类型', esc(R.TYPE_TEXT[r.type]) + (r.manual ? ' <span class="badge gray">补录</span>' : ''))
      + row('所属学期', esc(U.semesterLabel(r.semester)))
      + row('日期', esc(r.date || ''))
      + (r.type === 'duty'
        ? row('签到 / 签退', esc(U.fmtTime(r.checkIn)) + ' ~ ' + esc(U.fmtTime(r.checkOut || ''))) + row('实际时长', U.dur(R.rawMinutes(r))) +
        row('基础学时', U.hours(c.baseHours) + ' 学时') +
        row('末班清理确认', r.isLastShift ? (r.roomCleared ? '<span class="badge green">已确认</span>' : '<span class="badge amber">未确认</span>') : '否')
        : r.type === 'tour'
          ? row('讲解时间', esc(U.fmtDateTime(r.startAt))) + row('参观单位', esc(r.unit || '')) +
          row('参观人数', esc(r.visitors) + ' 人') + row('实际讲解时长', U.dur(r.durationMin)) +
          row('访客签到记录', r.hasVisitorSign ? '<span class="badge green">已确认</span>' : '<span class="badge red">缺失</span>')
          : row('活动', esc(r.activityTitle || '')) + row('实际劳动时长', U.dur(r.durationMin)) +
          row('劳动确认卡', r.cardIssued ? '<span class="badge green">已办理</span>' : '<span class="badge red">未办理</span>'))
      + (r.note ? row('填报说明', esc(r.note)) : '')
      + row('提交时间', esc(U.fmtDateTime(r.createdAt)))
      + '</tbody></table></div></div>'
      + '<div><div class="section-title">系统判定</div><div class="table-wrap"><table class="tbl"><tbody>'
      + row('原始学时（评优口径）', '<b>' + U.hours(c.rawHours) + '</b> 学时')
      + (r.type === 'tour' ? row('讲解分', U.hours(c.points) + ' 分') : '')
      + row('预计上报学时', U.hours(reportHoursOf(r, totals)) + ' 学时')
      + row('材料校验', c.materials.ok ? '<span class="badge green">齐备</span>' : '<span class="badge red">不齐备</span>')
      + row('是否计入统计', c.countable ? '<span class="badge green">已计入</span>' : '<span class="badge gray">未计入</span>')
      + row('本人累计讲解分', U.hours(totals.points) + ' 分')
      + row('本人累计值班学时', U.hours(totals.dutyHours) + ' 学时')
      + row('本学期上报学分', U.hours(st.credit || 0) + ' 学分')
      + (owner.warned ? row('违规预警', '<span class="badge redsolid">已触发（累计 ' + owner.violationCount + ' 次）</span>') : '')
      + '</tbody></table></div>'
      + (c.materials.ok ? '' : '<div class="mt12">' + UI.notice('warn', '📎', '材料不齐备：' + esc(c.materials.issues.join('；')) + '<br>按通用示例规则规定，该记录<b>不予认定学时学分</b>，可提醒填报人补传。') + '</div>')
      + '</div></div>'
      + '<div class="section-title mt16">佐证材料（点击放大核对）</div>'
      + '<div data-img-scope class="thumb-strip">' + (r.photos && r.photos.length
        ? r.photos.map(function (p) {
          return '<img class="thumb" style="width:96px;height:96px" data-img="' + esc(G.Images.url(p.id)) + '" data-img-caption="' + esc(p.name || '') + '" src="' + esc(G.Images.url(p.id)) + '" alt="">';
        }).join('')
        : '<span class="muted small">无佐证材料</span>') + '</div>'
      + '<div class="section-title mt16">AI 审核提示</div>'
      + '<div id="aiHintBox">'
      + '<button class="btn sm" id="aiHintBtn" type="button">🤖 获取风险提示与审核建议</button>'
      + '<span class="muted small" style="margin-left:8px">系统先按规则做风险体检，再交给 AI 给出结论</span>'
      + '</div>'
      + '<div class="field mt16"><label>审核意见 / 违规说明</label><textarea id="rvNote" rows="2" placeholder="通过时可留空；驳回或标记违规时请填写具体原因（将通知本人）">' + esc(r.reviewNote || '') + '</textarea></div>'
      + (r.type === 'labor' ? '<label class="checkline mt8"><input type="checkbox" id="rvCard" ' + (r.cardIssued ? 'checked' : '') + '><span>劳动确认卡已登记（合成演示；审核通过的必要条件）</span></label>' : '');

    var footer = '';
    if (r.status === 'pending') {
      footer += '<button class="btn" id="rvReject">⛔ 驳回</button>'
        + '<button class="btn danger" id="rvViolation">🚩 标记违规并取消学时</button>'
        + '<button class="btn primary" id="rvOk">✅ 通过并计入学时</button>';
    } else if (!r.violation) {
      footer += '<button class="btn danger" id="rvViolation">🚩 标记违规并取消学时（撤销原认定）</button>'
        + '<button class="btn" id="rvReopen">↩ 退回重审</button>';
    }
    footer += '<button class="btn" data-mclose>关闭</button>';

    UI.modal({
      title: '审核记录 · ' + R.TYPE_TEXT[r.type], size: 'wide', body: body, footer: footer,
      onMount: function (m) {
        var noteEl = m.querySelector('#rvNote');
        var cardEl = m.querySelector('#rvCard');
        var aiBtn = m.querySelector('#aiHintBtn');
        if (aiBtn) aiBtn.onclick = function () {
          var box = m.querySelector('#aiHintBox');
          aiBtn.disabled = true;
          box.innerHTML = '<span class="muted small">正在分析该记录…</span>';
          G.AI.reviewHint(r.id).then(function (res) {
            var risks = (res.risks || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
            box.innerHTML = '<div class="notice ' + ((res.risks || []).length > 1 ? 'warn' : 'info') + '">'
              + '<span class="ico">🤖</span><div>'
              + (res.advice ? '<b>' + esc(res.advice).replace(/\n/g, '<br>') + '</b><div class="mt8"></div>' : '')
              + '<b>规则风险体检：</b><ul style="margin:6px 0 0 18px;padding:0">' + risks + '</ul>'
              + '<div class="muted small mt8">' + (res.source === 'ai' ? 'AI 建议：' + esc(res.model || '') : '内置规则提示（未配置模型）')
              + (res.degraded ? ' · AI 暂不可用，已降级' : '') + '</div>'
              + '</div></div>';
          }).catch(function (e) {
            box.innerHTML = '<span class="muted small">获取失败：' + esc(e.message) + '</span>';
          }).then(function () {
            aiBtn.disabled = false;
          });
        };
        function finish(msg) {
          UI.closeModal();
          UI.toast(msg, 'ok');
          G.App.refresh();
        }
        var okBtn = m.querySelector('#rvOk');
        if (okBtn) okBtn.onclick = function () {
          if (!c.materials.ok) return UI.toast('材料不齐备，不能通过审核。请先提醒填报人补传材料。', 'err');
          var patch = { status: 'approved', reviewedBy: S.session, reviewedAt: U.now(), reviewNote: noteEl.value.trim() || '材料齐备，予以认定' };
          if (cardEl) patch.cardIssued = cardEl.checked;
          if (r.type === 'labor' && cardEl && !cardEl.checked) return UI.toast('劳动确认卡未办理，不能通过审核', 'err');
          S.updateRecord(r.id, patch);
          S.addMessage(r.userId, {
            cat: 'audit', title: '记录审核通过',
            body: R.TYPE_TEXT[r.type] + '（' + (r.date || '') + '）已通过示例审核，计入 ' + U.hours(c.rawHours) + ' 原始学时' + (r.type === 'tour' ? '与 ' + S.db.settings.tourPoint + ' 示例积分' : '') + '（合成演示）。',
            link: '#/mine'
          });
          S.log('审核通过记录', R.TYPE_TEXT[r.type] + ' ' + (r.date || '') + '（' + (owner.name || '') + '）', S.currentUser());
          finish('已通过，学时学分已更新');
        };
        var rj = m.querySelector('#rvReject');
        if (rj) rj.onclick = function () {
          var note = noteEl.value.trim();
          if (note.length < 4) return UI.toast('请填写驳回原因（不少于 4 个字）', 'warn');
          S.updateRecord(r.id, { status: 'rejected', reviewedBy: S.session, reviewedAt: U.now(), reviewNote: note });
          S.addMessage(r.userId, { cat: 'audit', title: '记录被驳回', body: R.TYPE_TEXT[r.type] + '（' + (r.date || '') + '）被驳回：' + note + '。如有异议可提交申诉。', link: '#/mine' });
          S.log('驳回记录', R.TYPE_TEXT[r.type] + ' ' + (r.date || '') + '：' + note, S.currentUser());
          finish('已驳回并通知本人');
        };
        var v = m.querySelector('#rvViolation');
        if (v) v.onclick = function () {
          var note = noteEl.value.trim();
          if (note.length < 6) return UI.toast('请填写违规事实说明（不少于 6 个字），该说明将记入违规台账', 'warn');
          S.updateRecord(r.id, { status: 'approved', violation: true, reviewedBy: S.session, reviewedAt: U.now(), reviewNote: note });
          S.recountViolations();
          var u = S.user(r.userId);
          S.addMessage(r.userId, {
            cat: 'warn', title: '记录被标记违规，学时学分已取消',
            body: note + '。当前累计违规 ' + u.violationCount + ' 次' + (u.warned ? '，已触发违规预警，取消本学期评优资格' : '') + '。如有异议可提交申诉。',
            link: '#/mine'
          });
          S.notifyRole('admin', { cat: 'warn', title: '违规台账更新', body: (owner.name || '') + ' 新增 1 条违规记录，累计 ' + u.violationCount + ' 次。', link: '#/members' });
          S.log('标记违规', R.TYPE_TEXT[r.type] + ' ' + (r.date || '') + '（' + (owner.name || '') + '）：' + note, S.currentUser());
          finish('已标记违规，学时学分已取消并更新排名');
        };
        var ro = m.querySelector('#rvReopen');
        if (ro) ro.onclick = function () {
          S.updateRecord(r.id, { status: 'pending', reviewNote: noteEl.value.trim() });
          S.log('退回重审', R.TYPE_TEXT[r.type] + ' ' + (r.date || ''), S.currentUser());
          finish('已退回待审核');
        };
      }
    });
  }

  function reportHoursOf(r, totals) {
    var s = S.db.settings;
    var st = totals.bySemester[r.semester];
    var raw = R.computeRecord(r, s).rawHours;
    if (r.type === 'tour' && st && st.doubledApplied) return U.round(raw * 2, 2);
    if (r.type === 'labor' && !s.laborCountsInReport) return 0;
    return raw;
  }

  function row(k, v) {
    return '<tr><td style="width:42%;color:var(--ink-2)">' + k + '</td><td>' + v + '</td></tr>';
  }

  /* ==================================================================
     异议与申诉处理
     ================================================================== */
  V.disputes = function (root, ctx) {
    var me = ctx.user;
    var isAdmin = me.role === 'admin';
    var status = ctx.query.status || 'open';
    var list = (S.db.disputes || []).slice();
    if (!isAdmin) list = list.filter(function (d) { return d.submitterId === me.id; });
    if (status !== 'all') list = list.filter(function (d) { return d.status === status; });
    list.sort(function (a, b) { return new Date(b.at) - new Date(a.at); });

    var openCount = (S.db.disputes || []).filter(function (d) { return d.status === 'open'; }).length;
    var html = '<div class="row mb12"><div class="btn-group">'
      + '<a class="btn ' + (status === 'open' ? 'active' : '') + '" href="#/disputes?status=open">待处理' + (openCount ? ' <span class="badge amber">' + openCount + '</span>' : '') + '</a>'
      + '<a class="btn ' + (status === 'closed' ? 'active' : '') + '" href="#/disputes?status=closed">已处理</a>'
      + '<a class="btn ' + (status === 'all' ? 'active' : '') + '" href="#/disputes?status=all">全部</a>'
      + '</div><div class="spacer" style="flex:1"></div>'
      + '<span class="muted small">合成演示：体验讲解员之间的异议、申诉与管理员核对流程</span></div>';

    html += '<div class="card"><div class="card-body tight">'
      + UI.table([
        { label: '类型', render: function (d) { return d.kind === 'objection' ? '<span class="badge amber">记录异议</span>' : '<span class="badge blue">学时申诉</span>'; } },
        { label: '提交人', render: function (d) { var u = S.user(d.submitterId) || {}; return esc(u.name || '—'); } },
        { label: '涉及记录', render: function (d) {
          var r = S.record(d.recordId);
          if (!r) return '<span class="muted">记录已删除</span>';
          var owner = S.user(r.userId) || {};
          return esc(owner.name || '') + ' · ' + esc(R.TYPE_TEXT[r.type]) + ' · ' + esc(r.date || '');
        } },
        { label: '理由', render: function (d) { return '<div style="max-width:340px">' + esc(d.reason) + '</div>'; } },
        { label: '证据', render: function (d) { return d.photos && d.photos.length ? UI.thumbs(d.photos, { max: 3 }) : '<span class="muted small">无</span>'; } },
        { label: '提交时间', render: function (d) { return '<span class="muted small">' + esc(U.fmtDateTime(d.at)) + '</span>'; } },
        { label: '状态', render: function (d) {
          return d.status === 'open' ? '<span class="badge amber">待处理</span>'
            : '<span class="badge green">已处理</span><div class="muted small">' + esc(d.resultText || '') + '</div>';
        } },
        { label: '操作', render: function (d) {
          return '<button class="btn sm ' + (d.status === 'open' && isAdmin ? 'primary' : '') + '" data-dispute="' + d.id + '">'
            + (d.status === 'open' && isAdmin ? '处理' : '详情') + '</button>';
        } }
      ], list, { emptyIcon: '⚖️', emptyText: status === 'open' ? '没有待处理的异议或申诉' : '暂无记录' })
      + '</div></div>';

    root.innerHTML = html;
    U.qsa('[data-dispute]', root).forEach(function (b) {
      b.onclick = function () { disputeDetail(b.getAttribute('data-dispute')); };
    });
  };

  function disputeDetail(id) {
    var d = (S.db.disputes || []).filter(function (x) { return x.id === id; })[0];
    if (!d) return;
    var me = S.currentUser();
    var isAdmin = me.role === 'admin';
    var r = S.record(d.recordId);
    var submitter = S.user(d.submitterId) || {};
    var owner = r ? (S.user(r.userId) || {}) : {};
    var s = S.db.settings;

    var body = '<div class="table-wrap"><table class="tbl"><tbody>'
      + row('类型', d.kind === 'objection' ? '对其他讲解员记录的异议' : '本人学时申诉')
      + row('提交人', esc(submitter.name || '') + (submitter.id !== (r || {}).userId ? '（与记录填报人非同一人）' : ''))
      + row('涉及记录', r ? (esc(owner.name || '') + ' · ' + esc(R.TYPE_TEXT[r.type]) + ' · ' + esc(r.date || '') + ' · ' + esc(recTitle(r))) : '记录已删除')
      + row('提交时间', esc(U.fmtDateTime(d.at)))
      + row('理由说明', '<div style="white-space:pre-wrap">' + esc(d.reason) + '</div>')
      + row('证据材料', d.photos && d.photos.length
        ? '<div data-img-scope class="thumb-strip">' + d.photos.map(function (p) {
          return '<img class="thumb" style="width:84px;height:84px" data-img="' + esc(G.Images.url(p.id)) + '" data-img-caption="' + esc(p.name || '') + '" src="' + esc(G.Images.url(p.id)) + '" alt="">';
        }).join('') + '</div>'
        : '<span class="muted">无</span>')
      + '</tbody></table></div>';

    if (r) {
      var c = R.computeRecord(r, s);
      body += '<div class="section-title mt16">被质疑记录详情</div>'
        + '<div class="table-wrap"><table class="tbl"><tbody>'
        + row('当前状态', UI.statusBadge(r))
        + row('实际时长', U.dur(R.rawMinutes(r)))
        + row('原始学时', U.hours(c.rawHours) + ' 学时')
        + row('审核意见', esc(r.reviewNote || '—'))
        + row('记录佐证', r.photos && r.photos.length ? UI.thumbs(r.photos, { max: 4 }) : '<span class="muted">无</span>')
        + '</tbody></table></div>'
        + '<div data-img-scope class="thumb-strip mt8">' + (r.photos || []).map(function (p) {
          return '<img class="thumb" style="width:84px;height:84px" data-img="' + esc(G.Images.url(p.id)) + '" data-img-caption="' + esc(p.name || '') + '" src="' + esc(G.Images.url(p.id)) + '" alt="">';
        }).join('') + '</div>';
    }

    if (d.status === 'closed') {
      body += '<div class="mt16">' + UI.notice('ok', '✅', '处理结果：' + esc(d.resultText || '') + '<br>处理人：' + esc((S.user(d.handledBy) || {}).name || '') + '，处理时间：' + esc(U.fmtDateTime(d.handledAt)) + '<br>处理说明：' + esc(d.handleNote || '—')) + '</div>';
    } else if (isAdmin) {
      body += '<div class="section-title mt16">处理结论</div>'
        + '<div class="field mb12"><label>演示处理说明<span class="req">*</span></label><textarea id="dpcNote" rows="3" placeholder="合成演示：写明核对示例材料的方式与演示结论"></textarea></div>'
        + '<div class="field"><label>如需调整实际时长，可在此填写（分钟，留空则不调整）</label><input type="number" id="dpcMin" min="0" step="15" placeholder="' + (r ? R.rawMinutes(r) : '') + '"></div>';
    }

    var footer = '';
    if (d.status === 'open' && isAdmin) {
      footer += '<button class="btn" id="dpKeep">维持原记录</button>'
        + '<button class="btn primary" id="dpAdjust">调整并维持认定</button>'
        + '<button class="btn danger" id="dpViolation">认定违规并取消学时</button>';
    }
    footer += '<button class="btn" data-mclose>关闭</button>';

    UI.modal({
      title: '异议/申诉处理', size: 'wide', body: body, footer: footer,
      onMount: function (m) {
        function closeAll(st, text, note, patchRecord) {
          /* 统一交给数据层处理：单机模式本地落库，服务端模式调接口（含违规重算与双向通知） */
          S.handleDispute(d.id, {
            result: st, note: note,
            minutes: m.querySelector('#dpcMin') ? Number(m.querySelector('#dpcMin').value) : 0
          });
          UI.closeModal();
          UI.toast('处理完成', 'ok');
          G.App.refresh();
        }
        var keep = m.querySelector('#dpKeep');
        if (keep) keep.onclick = function () {
          var note = m.querySelector('#dpcNote').value.trim();
          if (note.length < 5) return UI.toast('请填写处理说明（不少于 5 个字）', 'warn');
          closeAll('keep', '维持原认定，异议/申诉不成立', note);
        };
        var adj = m.querySelector('#dpAdjust');
        if (adj) adj.onclick = function () {
          var note = m.querySelector('#dpcNote').value.trim();
          var newMin = Number(m.querySelector('#dpcMin').value);
          if (note.length < 5) return UI.toast('请填写处理说明（不少于 5 个字）', 'warn');
          closeAll('adjust', '已核实并调整记录后维持认定' + (newMin > 0 ? '（实际时长调整为 ' + U.dur(newMin) + '）' : ''), note);
        };
        var vio = m.querySelector('#dpViolation');
        if (vio) vio.onclick = function () {
          var note = m.querySelector('#dpcNote').value.trim();
          if (note.length < 6) return UI.toast('请填写违规事实说明（不少于 6 个字）', 'warn');
          if (!r) {
            closeAll('violation', '记录已删除，无法标记违规', note);
            return;
          }
          closeAll('violation', '认定违规，取消该条学时学分并记违规 1 次', note);
        };
      }
    });
  }

  /* ==================================================================
     人员与违规台账
     ================================================================== */
  V.members = function (root, ctx) {
    var s = S.db.settings;
    var sem = ctx.semester;
    var kw = ctx.query.kw || '';
    var onlyWarn = ctx.query.warn === '1';
    var rows = R.buildRows(S.db, sem, s);
    if (kw) rows = rows.filter(function (r) { return r.name.indexOf(kw) >= 0 || String(r.studentId).indexOf(kw) >= 0; });
    if (onlyWarn) rows = rows.filter(function (r) { return r.violationCount > 0; });
    rows.sort(function (a, b) { return b.violationCount - a.violationCount || (a.name < b.name ? -1 : 1); });

    var html = '<div class="row mb12">'
      + '<input type="text" id="kw" placeholder="搜索姓名 / 学号" value="' + esc(kw) + '" style="width:220px">'
      + '<label class="switch"><input type="checkbox" id="onlyWarn" ' + (onlyWarn ? 'checked' : '') + '> 仅看有违规记录人员</label>'
      + '<div class="spacer" style="flex:1"></div>'
      + '<button class="btn" id="addGuide">＋ 新增讲解员</button>'
      + '<button class="btn" id="expMembers">导出人员台账</button>'
      + '</div>';

    var warnedCount = rows.filter(function (r) { return r.warned; }).length;
    if (warnedCount) {
      html += UI.notice('danger', '🚩', '<b>违规预警人员 ' + warnedCount + ' 人：' + esc(rows.filter(function (r) { return r.warned; }).map(function (r) { return r.name; }).join('、'))
      + '</b>。这是完全虚构的演示预警，达到示例阈值仅影响演示榜单过滤，不对应任何真实评价。') + '<div class="mt16"></div>';
    }

    html += '<div class="card"><div class="card-body tight">'
      + UI.table([
        { label: '姓名', render: function (r) { return '<b>' + esc(r.name) + '</b>' + (r.warned ? ' <span class="badge redsolid">预警</span>' : '') + '<div class="muted small mono">' + esc(r.studentId || '—') + '</div>'; } },
        { label: '岗前培训', render: function (r) {
          return r.trainingCompleted ? '<span class="badge green">已完成</span>' : '<span class="badge red">未完成</span>';
        } },
        { label: '在岗学期', render: function (r) { return '<span class="muted small">' + esc(U.semesterShort(r.user.joinSemester || '')) + ' 起</span>'; } },
        { label: '本学期原始学时', cls: 'num', render: function (r) { return '<b>' + U.hours(r.semester.rawHours) + '</b>'; } },
        { label: '本学期上报学时', cls: 'num', render: function (r) { return U.hours(r.semester.reportHours); } },
        { label: '累计讲解分', cls: 'num', render: function (r) { return U.hours(r.totals.points); } },
        { label: '累计值班学时', cls: 'num', render: function (r) { return U.hours(r.totals.dutyHours); } },
        { label: '累计可申报学分', cls: 'num', render: function (r) { return U.hours(r.totals.credit); } },
        { label: '违规次数', cls: 'num', render: function (r) {
          return r.violationCount ? '<span class="badge red">' + r.violationCount + ' 次</span>' : '<span class="muted">0</span>';
        } },
        { label: '操作', render: function (r) {
          return '<button class="btn sm ghost" data-member="' + r.userId + '">档案</button>'
            + '<button class="btn sm ghost" data-training="' + r.userId + '">' + (r.trainingCompleted ? '取消培训' : '确认培训') + '</button>';
        } }
      ], rows, { emptyIcon: '👥', emptyText: '没有符合条件的人员' })
      + '</div></div>';

    root.innerHTML = html;
    var kwEl = root.querySelector('#kw');
    kwEl.oninput = U.debounce(function () {
      G.App.focusAfterRender = '#kw';
      G.App.go('members', 'kw=' + encodeURIComponent(kwEl.value.trim()) + (onlyWarn ? '&warn=1' : ''));
    }, 400);
    root.querySelector('#onlyWarn').onchange = function () {
      G.App.go('members', 'kw=' + encodeURIComponent(kw) + (this.checked ? '&warn=1' : ''));
    };
    U.qsa('[data-member]', root).forEach(function (b) {
      b.onclick = function () { memberDetail(b.getAttribute('data-member')); };
    });
    U.qsa('[data-training]', root).forEach(function (b) {
      b.onclick = function () {
        var u = S.user(b.getAttribute('data-training'));
        var next = !u.trainingCompleted;
        UI.confirm({
          title: next ? '确认完成岗前培训' : '取消岗前培训状态',
          body: next
            ? '<b>' + esc(u.name) + '</b> 确认已完成岗前培训（校史知识、讲解礼仪、展厅设备、应急处置）并通过考核？确认后该讲解员即可提交值班与讲解任务。'
            : '取消后 <b>' + esc(u.name) + '</b> 将无法提交值班与讲解任务，是否继续？',
          okText: '确认'
        }).then(function (ok) {
          if (!ok) return;
          S.setTraining(u.id, next);
          UI.toast('已更新培训状态', 'ok');
          G.App.refresh();
        });
      };
    });
    root.querySelector('#addGuide').onclick = addGuideModal;
    root.querySelector('#expMembers').onclick = function () {
      var head = ['姓名', '学号', '岗前培训', '在岗起始学期', '本学期原始学时', '本学期上报学时', '累计讲解分', '累计值班学时', '累计可申报学分', '违规次数', '是否预警', '是否满足2学分条件'];
      var body = rows.map(function (r) {
        return [r.name, r.studentId || '', r.trainingCompleted ? '已完成' : '未完成', r.user.joinSemester || '',
          r.semester.rawHours, r.semester.reportHours, r.totals.points, r.totals.dutyHours, r.totals.credit,
          r.violationCount, r.warned ? '是' : '否', r.totals.meetsCreditCondition ? '是' : '否'];
      });
      U.download('讲解员人员台账_' + U.stamp() + '.csv', U.csvBlob([head].concat(body)));
      UI.toast('人员台账已导出', 'ok');
    };
  };

  function addGuideModal() {
    var s = S.db.settings;
    UI.modal({
      title: '新增讲解员（入职登记）',
      body: '<div class="grid c2">'
        + '<div class="field"><label>姓名<span class="req">*</span></label><input type="text" id="gName"></div>'
        + '<div class="field"><label>学号<span class="req">*</span></label><input type="text" id="gSid"></div>'
        + '</div>'
        + '<div class="grid c2 mt12">'
        + '<div class="field"><label>在岗起始学期</label><select id="gSem">' + UI.options(S.db.settings.semesters.map(function (x) { return { value: x, label: U.semesterLabel(x) }; }), s.currentSemester) + '</select></div>'
        + '<div class="field"><label>初始演示口令<span class="req">*</span></label><input type="text" id="gPwd" placeholder="至少 8 位，请勿使用真实密码"></div>'
        + '</div>'
        + '<div class="mt12">' + UI.notice('info', 'ℹ️', '合成演示：新账号默认“未完成示例培训”，由管理员确认后体验填报；不代表真实培训要求。') + '</div>'
        + '<label class="checkline mt12"><input type="checkbox" id="gTrained"><span>该讲解员已完成岗前培训考核，直接开通报填权限</span></label>',
      footer: '<button class="btn" data-mclose>取消</button><button class="btn primary" id="doGuide">添加</button>',
      onMount: function (m) {
        m.querySelector('#doGuide').onclick = function () {
          var name = m.querySelector('#gName').value.trim();
          var sid = m.querySelector('#gSid').value.trim();
          if (!name || !sid) return UI.toast('请填写姓名与学号', 'warn');
          if (S.users('guide').some(function (u) { return u.studentId === sid; })) return UI.toast('该学号已存在', 'warn');
          var pwd = m.querySelector('#gPwd').value.trim();
          if (pwd.length < 8) return UI.toast('请设置至少 8 位演示口令', 'warn');
          var u = {
            id: U.uid('u'), name: name, studentId: sid, role: 'guide', title: '示例记忆馆讲解员（虚构）',
            password: pwd,
            trainingCompleted: m.querySelector('#gTrained').checked,
            trainingAt: m.querySelector('#gTrained').checked ? U.now() : null,
            joinSemester: m.querySelector('#gSem').value,
            violationCount: 0, violationIds: [], warned: false
          };
          S.addUser(u);
          UI.closeModal();
          UI.toast('已添加讲解员', 'ok');
          G.App.refresh();
        };
      }
    });
  }

  function memberDetail(userId) {
    var u = S.user(userId);
    if (!u) return;
    var s = S.db.settings;
    var totals = R.userStats(S.db, u.id, s);
    var recs = S.records({ userId: u.id }).sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    var violations = recs.filter(function (r) { return r.violation; });

    var body = '<div class="grid c2"><div>'
      + '<div class="section-title">基本信息</div><div class="table-wrap"><table class="tbl"><tbody>'
      + row('姓名 / 学号', esc(u.name) + '（' + esc(u.studentId || '—') + '）')
      + row('角色', esc(UI.roleText(u.role)))
      + row('在岗起始学期', esc(U.semesterLabel(u.joinSemester || '')))
      + row('岗前培训', u.trainingCompleted ? '<span class="badge green">已完成</span>' : '<span class="badge red">未完成</span>')
      + row('累计违规', violations.length ? '<span class="badge red">' + violations.length + ' 次</span>' + (u.warned ? ' <span class="badge redsolid">已触发预警</span>' : '') : '0 次')
      + '</tbody></table></div></div><div>'
      + '<div class="section-title">累计学时学分</div><div class="table-wrap"><table class="tbl"><tbody>'
      + row('累计原始学时', '<b>' + U.hours(totals.rawHours) + '</b> 学时（评优口径）')
      + row('累计上报学时', U.hours(totals.reportHours) + ' 学时')
      + row('累计讲解分', U.hours(totals.points) + ' 分')
      + row('累计值班学时', U.hours(totals.dutyHours) + ' 学时')
      + row('其中翻倍学时', U.hours(totals.doubled) + ' 学时')
      + row('累计可申报学分', U.hours(totals.credit) + ' 学分')
      + row('2 学分认定条件', totals.meetsCreditCondition ? '<span class="badge green">已满足</span>' : '<span class="badge gray">未满足</span>')
      + '</tbody></table></div></div></div>';

    body += '<div class="section-title mt16">各学期明细</div><div class="table-wrap"><table class="tbl">'
      + '<thead><tr><th>学期</th><th class="num">值班学时</th><th class="num">讲解学时</th><th class="num">公益劳动</th><th class="num">讲解分</th><th class="num">原始学时</th><th class="num">翻倍</th><th class="num">上报学时</th><th class="num">可申报学分</th></tr></thead><tbody>'
      + S.db.settings.semesters.map(function (sem) {
        var st = totals.bySemester[sem] || {};
        return '<tr><td>' + esc(U.semesterLabel(sem)) + '</td><td class="num">' + U.hours(st.dutyHours || 0) + '</td>'
          + '<td class="num">' + U.hours(st.tourHours || 0) + '</td><td class="num">' + U.hours(st.laborHours || 0) + '</td>'
          + '<td class="num">' + U.hours(st.points || 0) + '</td><td class="num"><b>' + U.hours(st.rawHours || 0) + '</b></td>'
          + '<td class="num">' + U.hours(st.doubled || 0) + '</td><td class="num">' + U.hours(st.reportHours || 0) + '</td>'
          + '<td class="num">' + U.hours(st.credit || 0) + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    if (violations.length) {
      body += '<div class="section-title mt16">违规台账</div><div class="table-wrap"><table class="tbl">'
        + '<thead><tr><th>日期</th><th>类型</th><th>违规事实</th><th>认定人 / 时间</th></tr></thead><tbody>'
        + violations.map(function (r) {
          return '<tr><td>' + esc(r.date || '') + '</td><td>' + esc(R.TYPE_TEXT[r.type]) + '</td>'
            + '<td>' + esc(r.reviewNote || '') + '</td>'
            + '<td class="muted small">' + esc((S.user(r.reviewedBy) || {}).name || '') + ' · ' + esc(U.fmtDateTime(r.reviewedAt)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    body += '<div class="section-title mt16">全部记录（' + recs.length + ' 条）</div>'
      + '<div class="table-wrap" style="max-height:320px;overflow:auto"><table class="tbl">'
      + '<thead><tr><th>学期</th><th>类型</th><th>日期</th><th>内容</th><th class="num">原始学时</th><th>状态</th></tr></thead><tbody>'
      + recs.map(function (r) {
        return '<tr class="' + (r.violation ? 'row-violation' : '') + '"><td class="muted small">' + esc(U.semesterShort(r.semester)) + '</td>'
          + '<td>' + esc(R.TYPE_TEXT[r.type]) + '</td><td>' + esc(r.date || '') + '</td><td>' + esc(recTitle(r)) + '</td>'
          + '<td class="num">' + U.hours(R.computeRecord(r, s).rawHours) + '</td><td>' + UI.statusBadge(r) + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    UI.modal({
      title: '讲解员档案 · ' + u.name, size: 'wide', body: body,
      footer: '<button class="btn" data-mclose>关闭</button>'
    });
  }

  /* ==================================================================
     数据总览（全局数据）
     ================================================================== */
  V.overview = function (root, ctx) {
    var s = S.db.settings;
    var sem = ctx.semester;
    var tab = ctx.query.tab || 'all';
    var kw = ctx.query.kw || '';
    var sortKey = ctx.query.sort || 'rawHours';
    var rows = R.rankings(S.db, sem, s).rows;
    if (kw) rows = rows.filter(function (r) { return r.name.indexOf(kw) >= 0 || String(r.studentId).indexOf(kw) >= 0; });
    if (tab === 'credit') rows = rows.filter(function (r) { return r.totals.meetsCreditCondition; });
    if (tab === 'award') rows = rows.filter(function (r) { return !r.warned && r.violationCount === 0; });
    if (tab === 'violation') rows = rows.filter(function (r) { return r.violationCount > 0; });
    rows.sort(function (a, b) {
      if (sortKey === 'name') return a.name < b.name ? -1 : 1;
      if (sortKey === 'credit') return b.totals.credit - a.totals.credit;
      if (sortKey === 'points') return b.totals.points - a.totals.points;
      if (sortKey === 'duty') return b.semester.dutyHours - a.semester.dutyHours;
      return b.semester.rawHours - a.semester.rawHours;
    });

    var html = '<div class="row mb12"><div class="btn-group">'
      + [['all', '全部讲解员'], ['credit', '满足 2 学分条件'], ['award', '评优候选（已过滤违规）'], ['violation', '有违规记录']].map(function (t) {
        return '<a class="btn ' + (tab === t[0] ? 'active' : '') + '" href="#/overview?tab=' + t[0] + '&sem=' + sem + '">' + t[1] + '</a>';
      }).join('') + '</div>'
      + '<div class="spacer" style="flex:1"></div>'
      + '<input type="text" id="ovKw" placeholder="搜索姓名 / 学号" value="' + esc(kw) + '" style="width:200px">'
      + '<select id="ovSort" style="width:auto">' + UI.options([
        { value: 'rawHours', label: '按原始学时排序' },
        { value: 'duty', label: '按值班学时排序' },
        { value: 'points', label: '按讲解分排序' },
        { value: 'credit', label: '按累计学分排序' },
        { value: 'name', label: '按姓名排序' }
      ], sortKey) + '</select>'
      + '<select id="ovSem" style="width:auto">' + UI.options(S.db.settings.semesters.map(function (x) { return { value: x, label: U.semesterLabel(x) }; }), sem) + '</select>'
      + '<button class="btn sm" id="ovExport">导出当前列表</button>'
      + '</div>';

    var sum = function (fn) { return U.sum(rows, fn); };
    html += '<div class="grid c5 mb16">'
      + UI.stat({ label: '人数', value: rows.length, unit: '人', icon: '👥' })
      + UI.stat({ label: '原始学时合计（评优）', value: U.hours(sum(function (r) { return r.semester.rawHours; })), unit: '学时', icon: '🏅', tone: 'info' })
      + UI.stat({ label: '上报学时合计（学分）', value: U.hours(sum(function (r) { return r.semester.reportHours; })), unit: '学时', icon: '📤' })
      + UI.stat({ label: '可申报学分合计', value: U.hours(sum(function (r) { return r.semester.credit; })), unit: '学分', icon: '🎓', tone: 'ok' })
      + UI.stat({ label: '公益劳动学时合计', value: U.hours(sum(function (r) { return r.semester.laborHours; })), unit: '学时', icon: '🧹' })
      + '</div>';

    html += '<div class="card"><div class="card-body tight">'
      + UI.table([
        { label: '姓名', render: function (r) { return '<b>' + esc(r.name) + '</b>' + (r.warned ? ' <span class="badge redsolid">预警</span>' : '') + '<div class="muted small mono">' + esc(r.studentId || '') + '</div>'; } },
        { label: '值班学时', cls: 'num', render: function (r) { return U.hours(r.semester.dutyHours); } },
        { label: '讲解学时', cls: 'num', render: function (r) { return U.hours(r.semester.tourHours); } },
        { label: '原始学时', cls: 'num', render: function (r) { return '<b>' + U.hours(r.semester.rawHours) + '</b>'; } },
        { label: '讲解分', cls: 'num', render: function (r) { return U.hours(r.semester.points); } },
        { label: '公益劳动学时', cls: 'num', render: function (r) { return U.hours(r.semester.laborHours); } },
        { label: '翻倍学时', cls: 'num', render: function (r) { return '<span class="muted">' + U.hours(r.semester.doubled) + '</span>'; } },
        { label: '上报学时', cls: 'num', render: function (r) { return U.hours(r.semester.reportHours); } },
        { label: '可申报学分', cls: 'num', render: function (r) { return '<b>' + U.hours(r.semester.credit) + '</b>'; } },
        { label: '认定条件', render: function (r) {
          return r.totals.meetsCreditCondition ? '<span class="badge green">满足</span>' : '<span class="badge gray">未满足</span>';
        } },
        { label: '违规', cls: 'num', render: function (r) { return r.violationCount ? '<span class="badge red">' + r.violationCount + ' 次</span>' : '<span class="muted">0</span>'; } },
        { label: '操作', render: function (r) { return '<button class="btn sm ghost" data-member="' + r.userId + '">档案</button>'; } }
      ], rows, { emptyIcon: '📊', emptyText: '没有符合条件的人员' })
      + '</div></div>';

    root.innerHTML = html;
    U.qsa('[data-member]', root).forEach(function (b) {
      b.onclick = function () { memberDetail(b.getAttribute('data-member')); };
    });
    var k = root.querySelector('#ovKw');
    k.oninput = U.debounce(function () {
      G.App.focusAfterRender = '#ovKw';
      G.App.go('overview', 'tab=' + tab + '&sort=' + sortKey + '&kw=' + encodeURIComponent(k.value.trim()));
    }, 400);
    root.querySelector('#ovSort').onchange = function () { G.App.go('overview', 'tab=' + tab + '&sort=' + this.value + (kw ? '&kw=' + encodeURIComponent(kw) : '')); };
    root.querySelector('#ovSem').onchange = function () { G.App.setSemester(this.value); };
    root.querySelector('#ovExport').onclick = function () {
      var head = ['姓名', '学号', '学期', '值班学时', '讲解学时', '原始学时', '讲解分', '公益劳动学时', '翻倍学时', '上报学时', '可申报学分', '是否满足认定条件', '违规次数'];
      var body = rows.map(function (r) {
        return [r.name, r.studentId || '', U.semesterLabel(sem), r.semester.dutyHours, r.semester.tourHours, r.semester.rawHours,
          r.semester.points, r.semester.laborHours, r.semester.doubled, r.semester.reportHours, r.semester.credit,
          r.totals.meetsCreditCondition ? '是' : '否', r.violationCount];
      });
      U.download('数据总览_' + sem + '_' + U.stamp() + '.csv', U.csvBlob([head].concat(body)));
      UI.toast('已导出当前列表', 'ok');
    };
  };

  /* ==================================================================
     排班与活动
     ================================================================== */
  V.schedule = function (root, ctx) {
    var s = S.db.settings;
    var acts = (S.db.activities || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var shifts = (S.db.shifts || []).slice().sort(function (a, b) { return (a.date + a.start) < (b.date + b.start) ? -1 : 1; });

    var html = '<div class="grid c2">';
    html += '<div class="card"><div class="card-head"><h3>发布公益劳动活动</h3><span class="badge gray">每次最多 ' + s.laborMaxPerActivity + ' 人</span></div>'
      + '<div class="card-body">'
      + '<div class="field mb12"><label>活动名称<span class="req">*</span></label><input type="text" id="aTitle" placeholder="如：示例记忆馆展柜清洁与除尘"></div>'
      + '<div class="grid c3">'
      + '<div class="field"><label>活动日期<span class="req">*</span></label><input type="date" id="aDate" value="' + U.toDateInput(new Date()) + '"></div>'
      + '<div class="field"><label>人数上限</label><input type="number" id="aCap" min="1" max="' + s.laborMaxPerActivity + '" value="' + s.laborMaxPerActivity + '"></div>'
      + '<div class="field"><label>所属学期</label><select id="aSem">' + UI.options(S.db.settings.semesters.map(function (x) { return { value: x, label: U.semesterShort(x) }; }), s.currentSemester) + '</select></div>'
      + '</div>'
      + '<div class="field mt12"><label>活动内容说明</label><textarea id="aDesc" rows="3" placeholder="劳动内容、集合地点、注意事项"></textarea></div>'
      + '<button class="btn primary mt12" id="doAct">发布活动并通知全体讲解员</button>'
      + '</div></div>';

    html += '<div class="card"><div class="card-head"><h3>新增值班排班</h3><span class="muted">按排班自动提醒讲解员</span></div>'
      + '<div class="card-body">'
      + '<div class="grid c2">'
      + '<div class="field"><label>值班日期<span class="req">*</span></label><input type="date" id="sDate" value="' + U.toDateInput(new Date()) + '"></div>'
      + '<div class="field"><label>值班讲解员<span class="req">*</span></label><select id="sUser">' + UI.options(S.users('guide').filter(function (u) { return u.trainingCompleted; }).map(function (u) { return { value: u.id, label: u.name }; })) + '</select></div>'
      + '</div>'
      + '<div class="grid c2 mt12">'
      + '<div class="field"><label>开始时间</label><input type="time" id="sStart" value="09:00"></div>'
      + '<div class="field"><label>结束时间</label><input type="time" id="sEnd" value="12:00"></div>'
      + '</div>'
      + '<button class="btn primary mt12" id="doShift">添加排班</button>'
      + '</div></div>';
    html += '</div>';

    html += '<div class="card mt16"><div class="card-head"><h3>公益劳动活动管理</h3><div class="spacer"></div><span class="muted">共 ' + acts.length + ' 个</span></div>'
      + '<div class="card-body tight">' + UI.table([
        { label: '活动', render: function (a) { return '<b>' + esc(a.title) + '</b><div class="muted small">' + esc(a.desc || '') + '</div>'; } },
        { label: '学期', render: function (a) { return '<span class="muted small">' + esc(U.semesterShort(a.semester)) + '</span>'; } },
        { label: '日期', render: function (a) { return esc(a.date); } },
        { label: '报名名单', render: function (a) {
          var list = S.signupsOf(a.id);
          if (!list.length) return '<span class="muted">暂无报名</span>';
          return list.map(function (x) { return '<span class="tag">' + esc((S.user(x.userId) || {}).name || '') + '</span>'; }).join('')
            + '<div class="muted small">' + list.length + ' / ' + a.capacity + ' 人</div>';
        } },
        { label: '状态', render: function (a) { return a.closed ? '<span class="badge gray">已结束</span>' : '<span class="badge blue">报名中</span>'; } },
        { label: '操作', render: function (a) {
          return '<button class="btn sm" data-act-close="' + a.id + '">' + (a.closed ? '重新开放' : '结束活动') + '</button> '
            + '<button class="btn sm danger" data-act-del="' + a.id + '">删除</button>';
        } }
      ], acts) + '</div></div>';

    html += '<div class="card mt16"><div class="card-head"><h3>值班排班表</h3></div><div class="card-body tight">'
      + UI.table([
        { label: '日期', render: function (x) { return esc(x.date); } },
        { label: '时段', render: function (x) { return esc(x.start + ' - ' + x.end); } },
        { label: '值班人', render: function (x) { return '<b>' + esc((S.user(x.userId) || {}).name || '未指定') + '</b>'; } },
        { label: '操作', render: function (x) {
          return '<button class="btn sm" data-shift-notify="' + x.id + '">提醒</button> '
            + '<button class="btn sm danger" data-shift-del="' + x.id + '">删除</button>';
        } }
      ], shifts, { emptyText: '暂无排班' }) + '</div></div>';

    root.innerHTML = html;

    root.querySelector('#doAct').onclick = function () {
      var title = root.querySelector('#aTitle').value.trim();
      var date = root.querySelector('#aDate').value;
      var cap = Math.min(s.laborMaxPerActivity, Math.max(1, Number(root.querySelector('#aCap').value) || s.laborMaxPerActivity));
      var desc = root.querySelector('#aDesc').value.trim();
      if (!title) return UI.toast('请填写活动名称', 'warn');
      if (!date) return UI.toast('请选择活动日期', 'warn');
      S.addActivity({ title: title, date: date, capacity: cap, desc: desc, semester: root.querySelector('#aSem').value, closed: false, createdBy: S.session });
      S.notifyRole('guide', { cat: 'labor', title: '公益劳动活动报名通知', body: title + '（' + date + '，限 ' + cap + ' 人）现已开放报名，请在“公益劳动”页报名。', link: '#/labor' });
      S.log('发布公益劳动活动', title + '（' + date + '，限 ' + cap + ' 人）', S.currentUser());
      UI.toast('活动已发布并通知全体讲解员', 'ok');
      G.App.refresh();
    };

    root.querySelector('#doShift').onclick = function () {
      var date = root.querySelector('#sDate').value;
      var uid = root.querySelector('#sUser').value;
      var start = root.querySelector('#sStart').value;
      var end = root.querySelector('#sEnd').value;
      if (!date || !uid) return UI.toast('请选择日期与讲解员', 'warn');
      S.addShift({ semester: s.currentSemester, date: date, start: start, end: end, userId: uid, createdBy: S.session, createdAt: U.now() });
      S.addMessage(uid, { cat: 'system', title: '新的值班安排', body: '你被安排在 ' + date + ' ' + start + '-' + end + ' 值班，请提前 10 分钟到岗并线上签到。', link: '#/duty' });
      S.log('新增值班排班', date + ' ' + start + '-' + end + ' · ' + (S.user(uid) || {}).name, S.currentUser());
      UI.toast('排班已添加并通知讲解员', 'ok');
      G.App.refresh();
    };

    U.qsa('[data-act-close]', root).forEach(function (b) {
      b.onclick = function () {
        var a = S.activity(b.getAttribute('data-act-close'));
        S.updateActivity(a.id, { closed: !a.closed });
        G.App.refresh();
      };
    });
    U.qsa('[data-act-del]', root).forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-act-del');
        var a = S.activity(id);
        UI.confirm({
          title: '删除活动', danger: true,
          body: '删除“' + esc(a.title) + '”？已提交的劳动记录将保留，但不再关联该活动。',
          okText: '删除'
        }).then(function (ok) {
          if (!ok) return;
          S.removeActivity(id);
          S.log('删除公益劳动活动', a.title, S.currentUser());
          UI.toast('已删除', 'ok');
          G.App.refresh();
        });
      };
    });
    U.qsa('[data-shift-del]', root).forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-shift-del');
        S.removeShift(id);
        G.App.refresh();
      };
    });
    U.qsa('[data-shift-notify]', root).forEach(function (b) {
      b.onclick = function () {
        var sh = S.db.shifts.filter(function (x) { return x.id === b.getAttribute('data-shift-notify'); })[0];
        if (!sh || !sh.userId) return UI.toast('该排班未指定讲解员', 'warn');
        S.notifyShift(sh.id);
        UI.toast('已提醒 ' + (S.user(sh.userId) || {}).name, 'ok');
      };
    });
  };

  /* ==================================================================
     报表导出与学期确认
     ================================================================== */
  function buildReports(sem) {
    var s = S.db.settings;
    var rank = R.rankings(S.db, sem, s);
    var base = rank.byCredit.map(function (r) {
      return {
        name: r.name, studentId: r.studentId, semester: sem,
        reportHours: r.semester.reportHours,
        credit: r.semester.credit,
        points: r.totals.points,
        laborHours: r.semester.laborHours,
        dutyHours: r.totals.dutyHours,
        meets: r.totals.meetsCreditCondition,
        violation: r.violationCount || 0,
        note: r.warned ? '违规预警（累计 ' + r.violationCount + ' 次），已取消评优资格' : (r.violationCount ? '有违规记录 ' + r.violationCount + ' 次' : '')
      };
    });
    var award = rank.byHours.map(function (r) {
      return {
        rank: r.__rank, name: r.name, studentId: r.studentId, semester: sem,
        rawHours: r.semester.rawHours, dutyHours: r.semester.dutyHours, tourHours: r.semester.tourHours,
        points: r.semester.points, creditRank: r.creditRank, credit: r.semester.credit,
        violation: r.violationCount || 0,
        note: r.warned ? '违规预警，已取消评优资格' : (r.violationCount ? '有违规记录' : '')
      };
    });
    return { base: base, award: award };
  }

  V.reports = function (root, ctx) {
    var s = S.db.settings;
    var sem = ctx.semester;
    var tab = ctx.query.tab || 'base';
    var rep = buildReports(sem);
    var status = S.semesterStatus(sem);
    var me = ctx.user;

    var html = '<div class="row mb12">'
      + '<div class="btn-group">'
      + '<a class="btn ' + (tab === 'base' ? 'active' : '') + '" href="#/reports?tab=base&sem=' + sem + '">📤 课程实践学分上报报表</a>'
      + '<a class="btn ' + (tab === 'award' ? 'active' : '') + '" href="#/reports?tab=award&sem=' + sem + '">🏅 评优候选报表</a>'
      + '</div>'
      + '<div class="spacer" style="flex:1"></div>'
      + '<select id="rSem" style="width:auto">' + UI.options(S.db.settings.semesters.map(function (x) { return { value: x, label: U.semesterLabel(x) }; }), sem) + '</select>'
      + '<button class="btn primary" id="expXlsx">⬇ 导出 Excel（双工作表）</button>'
      + '<button class="btn" id="expCsv">导出 CSV</button>'
      + '<button class="btn" id="printRep">🖨 打印</button>'
      + '</div>';

    html += status.confirmed
      ? UI.notice('ok', '✅', '<b>本表已由指导老师确认。</b>确认人：' + esc((S.user(status.confirmedBy) || {}).name || '') + '，确认时间：' + esc(U.fmtDateTime(status.confirmedAt)) + '。确认后新增申诉原则上不再受理。') + '<div class="mt16"></div>'
      : UI.notice('warn', '⏳', '<b>本表尚未最终确认。</b>请管理员核对无误后，由指导老师点击“确认本学期学分结果”完成归档；确认后系统锁定该学期统计口径。') + '<div class="mt16"></div>';

    html += '<div class="grid c4 mb16">'
      + UI.stat({ label: '上报人数', value: rep.base.length, unit: '人', icon: '👥' })
      + UI.stat({ label: '上报学时合计', value: U.hours(U.sum(rep.base, function (r) { return r.reportHours; })), unit: '学时', icon: '📤', tone: 'info' })
      + UI.stat({ label: '可申报学分合计', value: U.hours(U.sum(rep.base, function (r) { return r.credit; })), unit: '学分', icon: '🎓', tone: 'ok' })
      + UI.stat({ label: '满足 2 学分条件', value: rep.base.filter(function (r) { return r.meets; }).length, unit: '人', icon: '✅' })
      + '</div>';

    if (tab === 'base') {
      html += '<div class="card"><div class="card-head"><h3>示例记忆馆讲解员课程实践学分上报报表 · ' + esc(U.semesterLabel(sem)) + '</h3></div><div class="card-body tight">'
        + UI.table([
          { label: '序号', cls: 'num', render: function (r, i) { return i + 1; } },
          { label: '姓名', render: function (r) { return '<b>' + esc(r.name) + '</b>'; } },
          { label: '学号', render: function (r) { return '<span class="mono">' + esc(r.studentId || '') + '</span>'; } },
          { label: '学期', render: function (r) { return esc(U.semesterLabel(r.semester)); } },
          { label: '上报学时', cls: 'num', render: function (r) { return '<b>' + U.hours(r.reportHours) + '</b>'; } },
          { label: '可申报学分', cls: 'num', render: function (r) { return '<b>' + U.hours(r.credit) + '</b>'; } },
          { label: '讲解分（累计）', cls: 'num', render: function (r) { return U.hours(r.points); } },
          { label: '值班学时（累计）', cls: 'num', render: function (r) { return U.hours(r.dutyHours); } },
          { label: '公益劳动学时', cls: 'num', render: function (r) { return U.hours(r.laborHours); } },
          { label: '是否满足认定条件', render: function (r) { return r.meets ? '<span class="badge green">满足</span>' : '<span class="badge gray">未满足</span>'; } },
          { label: '违规备注', render: function (r) { return r.note ? '<span style="color:var(--danger)">' + esc(r.note) + '</span>' : '<span class="muted">—</span>'; } }
        ], rep.base, { emptyText: '本学期暂无数据' }) + '</div></div>';
    } else {
      html += '<div class="notice brand mb16"><span class="ico">📌</span><div>合成演示：本名单仅用于展示原始学时排序。排名'
        + '<b>仅依据原始实际学时</b>（原始值班学时 + 原始讲解学时），学时翻倍部分、公益劳动学时与学时转换学分部分均不计入。'
        + '违规人员默认保留在名单中并标注，导出时可在“数据总览—评优候选”中过滤。</div></div>';
      html += '<div class="card"><div class="card-head"><h3>原始学时榜候选名单（合成演示） · ' + esc(U.semesterLabel(sem)) + '</h3></div><div class="card-body tight">'
        + UI.table([
          { label: '原始学时排名', render: function (r) { return '<span class="rank rank-' + Math.min(r.rank, 4) + '">' + r.rank + '</span>'; } },
          { label: '姓名', render: function (r) { return '<b>' + esc(r.name) + '</b>'; } },
          { label: '学号', render: function (r) { return '<span class="mono">' + esc(r.studentId || '') + '</span>'; } },
          { label: '原始学时', cls: 'num', render: function (r) { return '<b>' + U.hours(r.rawHours) + '</b>'; } },
          { label: '原始值班学时', cls: 'num', render: function (r) { return U.hours(r.dutyHours); } },
          { label: '原始讲解学时', cls: 'num', render: function (r) { return U.hours(r.tourHours); } },
          { label: '讲解分', cls: 'num', render: function (r) { return U.hours(r.points); } },
          { label: '学分排名（参考）', cls: 'num', render: function (r) { return '<span class="muted">' + r.creditRank + '</span>'; } },
          { label: '可申报学分（参考）', cls: 'num', render: function (r) { return '<span class="muted">' + U.hours(r.credit) + '</span>'; } },
          { label: '违规情况', render: function (r) { return r.note ? '<span class="badge redsolid">' + esc(r.note) + '</span>' : '<span class="badge green">无</span>'; } }
        ], rep.award, { emptyText: '本学期暂无数据', rowClass: function (r) { return r.violation ? 'row-violation' : ''; } }) + '</div></div>';
    }

    html += '<div class="card mt16"><div class="card-head"><h3>学期结果确认</h3></div><div class="card-body">'
      + '<div class="row"><span class="muted">' + (status.confirmed ? '本学期学分结果已确认归档。' : '管理员核对报表无误后，由指导老师确认学期学分结果。') + '</span>'
      + '<div class="spacer" style="flex:1"></div>'
      + (status.confirmed
        ? '<button class="btn" id="unconfirm">撤销确认</button>'
        : '<button class="btn primary" id="confirm">✅ 确认本学期学分结果</button>')
      + '</div></div></div>';

    root.innerHTML = html;
    root.querySelector('#rSem').onchange = function () { G.App.setSemester(this.value); };

    root.querySelector('#expXlsx').onclick = function () {
      if (G.Api.isServer()) {
        UI.toast('正在由服务端生成报表…', 'ok');
        window.location.href = G.Api.downloadUrl('export?format=xlsx&sem=' + encodeURIComponent(sem));
        return;
      }
      var baseHead = ['序号', '姓名', '学号', '学期', '上报学时', '可申报学分', '讲解分（累计）', '值班学时（累计）', '公益劳动学时', '是否满足学分认定条件', '违规备注'];
      var baseRows = [baseHead].concat(rep.base.map(function (r, i) {
        return [i + 1, r.name, r.studentId || '', U.semesterLabel(sem), r.reportHours, r.credit, r.points, r.dutyHours, r.laborHours, r.meets ? '满足' : '未满足', r.note];
      }));
      var awardHead = ['原始学时排名', '姓名', '学号', '原始学时', '原始值班学时', '原始讲解学时', '讲解分', '学分排名', '可申报学分', '违规情况'];
      var awardRows = [awardHead].concat(rep.award.map(function (r) {
        return [r.rank, r.name, r.studentId || '', r.rawHours, r.dutyHours, r.tourHours, r.points, r.creditRank, r.credit, r.note];
      }));
      try {
        var blob = G.XLSX.build([
          { name: '课程实践上报报表', rows: baseRows, widths: [6, 12, 16, 20, 12, 12, 14, 14, 14, 18, 30] },
          { name: '评优候选名单', rows: awardRows, widths: [14, 12, 16, 12, 14, 14, 10, 14, 12, 26] }
        ]);
        U.download('示例记忆馆讲解员学时学分报表_' + sem + '_' + U.stamp() + '.xlsx', blob);
        S.log('导出Excel报表', U.semesterLabel(sem) + '（双工作表）', me);
        UI.toast('Excel 报表已导出（含两个工作表）', 'ok');
      } catch (e) {
        UI.toast('Excel 导出失败，请改用 CSV 导出：' + e.message, 'err');
      }
    };

    root.querySelector('#expCsv').onclick = function () {
      if (G.Api.isServer()) {
        window.location.href = G.Api.downloadUrl('export?format=csv&kind=' + (tab === 'base' ? 'base' : 'award') + '&sem=' + encodeURIComponent(sem));
        return;
      }
      var rows = tab === 'base'
        ? [['序号', '姓名', '学号', '学期', '上报学时', '可申报学分', '讲解分（累计）', '公益劳动学时', '是否满足学分认定条件', '违规备注']]
          .concat(rep.base.map(function (r, i) { return [i + 1, r.name, r.studentId || '', U.semesterLabel(sem), r.reportHours, r.credit, r.points, r.laborHours, r.meets ? '满足' : '未满足', r.note]; }))
        : [['原始学时排名', '姓名', '学号', '原始学时', '原始值班学时', '原始讲解学时', '讲解分', '学分排名', '违规情况']]
          .concat(rep.award.map(function (r) { return [r.rank, r.name, r.studentId || '', r.rawHours, r.dutyHours, r.tourHours, r.points, r.creditRank, r.note]; }));
      U.download((tab === 'base' ? '课程实践学分上报报表_' : '评优候选名单_') + sem + '_' + U.stamp() + '.csv', U.csvBlob(rows));
      S.log('导出CSV报表', U.semesterLabel(sem) + (tab === 'base' ? ' 上报报表' : ' 评优名单'), me);
      UI.toast('CSV 已导出', 'ok');
    };

    root.querySelector('#printRep').onclick = function () { window.print(); };
    var cf = root.querySelector('#confirm');
    if (cf) cf.onclick = function () {
      UI.confirm({
        title: '确认本学期学分结果',
        body: '确认后将归档 ' + esc(U.semesterLabel(sem)) + ' 的学时学分统计结果，生成正式上报依据。是否继续？',
        okText: '确认归档'
      }).then(function (ok) {
        if (!ok) return;
        S.setSemesterStatus(sem, { confirmed: true, confirmedBy: S.session, confirmedAt: U.now() });
        S.notifyRole('admin', { cat: 'semester', title: '学期学分结果已确认', body: U.semesterLabel(sem) + ' 的学分结果已由指导老师确认归档。', link: '#/reports' });
        S.notifyRole('guide', { cat: 'semester', title: '本学期学时学分结果已确认', body: U.semesterLabel(sem) + ' 的学时学分结果已确认，可在“个人中心”查看明细，如有异议请及时联系管理员。', link: '#/mine' });
        S.log('确认学期学分结果', U.semesterLabel(sem), me);
        UI.toast('已确认并归档', 'ok');
        G.App.refresh();
      });
    };
    var uf = root.querySelector('#unconfirm');
    if (uf) uf.onclick = function () {
      S.setSemesterStatus(sem, { confirmed: false, confirmedBy: null, confirmedAt: null });
      S.log('撤销学期确认', U.semesterLabel(sem), me);
      UI.toast('已撤销确认', 'ok');
      G.App.refresh();
    };
  };

  /* ==================================================================
     系统设置
     ================================================================== */
  V.settings = function (root, ctx) {
    var s = S.db.settings;
    var html = '<div class="card mb16" id="aiCard"><div class="card-head"><h3>🤖 AI 助手</h3>'
      + '<span class="badge gray" id="aiCardBadge">检测中…</span><div class="spacer"></div>'
      + '<span class="muted small">免费模型推荐：智谱 GLM-4-Flash、阿里通义 qwen-flash、本地 Ollama</span></div>'
      + '<div class="card-body" id="aiCardBox"><div class="muted small">正在读取 AI 配置…</div></div></div>';
    html += '<div class="grid c2">';
    html += '<div class="card"><div class="card-head"><h3>合成示例规则参数</h3><span class="badge brand">demo-1.0 · 非真实制度</span></div><div class="card-body">'
      + '<div class="grid c2">'
      + numField('分钟/学时', 'f_minutesPerHour', s.minutesPerHour, '30')
      + numField('值班基础学时', 'f_dutyBaseHours', s.dutyBaseHours, '1')
      + numField('单次讲解示例积分', 'f_tourPoint', s.tourPoint, '0.5', '0.05')
      + numField('积分翻倍阈值', 'f_pointsThreshold', s.pointsThreshold, '3', '0.5')
      + numField('每学分对应学时', 'f_hoursPerCredit', s.hoursPerCredit, '20')
      + numField('单学期演示学分上限', 'f_creditCapSemester', s.creditCapSemester, '1.0', '0.5')
      + numField('两学期累计上限', 'f_creditCapTotal', s.creditCapTotal, '2', '0.5')
      + numField('演示学分条件所需值班学时', 'f_creditNeedDutyHours', s.creditNeedDutyHours, '24')
      + numField('公益劳动人数上限', 'f_laborMaxPerActivity', s.laborMaxPerActivity, '4')
      + numField('违规预警阈值（次）', 'f_warningViolationCount', s.warningViolationCount, '2')
      + '</div>'
      + '<div class="grid c2 mt12">'
      + '<div class="field"><label>讲解分翻倍范围</label><select id="f_doubleScope">'
      + UI.options([{ value: 'tour', label: '仅讲解学时翻倍（demo-1.0 默认演示口径）' }, { value: 'all', label: '值班 + 讲解学时整体翻倍' }], s.doubleScope) + '</select></div>'
      + '<div class="field"><label>翻倍判定的讲解分口径</label><select id="f_pointsScope">'
      + UI.options([{ value: 'cumulative', label: '累计讲解分（跨学期累计，推荐）' }, { value: 'semester', label: '仅当学期讲解分' }], s.pointsScope) + '</select></div>'
      + '</div>'
      + '<label class="checkline mt12"><input type="checkbox" id="f_laborCounts" ' + (s.laborCountsInReport ? 'checked' : '') + '>'
      + '<span>公益劳动学时计入<b>上报学时</b><span class="muted small" style="display:block">无论是否勾选，公益劳动学时都不计入评优原始学时排名。</span></span></label>'
      + '<div class="mt12">' + UI.notice('warn', '⚠️', '以上全部为虚构演示参数，修改会即时影响示例统计与排名，不构成任何真实制度变更。') + '</div>'
      + '<button class="btn primary mt12" id="saveRule">保存规则参数</button>'
      + '<button class="btn mt12" id="resetRule">恢复通用示例规则（合成演示）默认值</button>'
      + '</div></div>';

    html += '<div class="stack">'
      + '<div class="card"><div class="card-head"><h3>学期管理</h3></div><div class="card-body">'
      + '<div class="table-wrap"><table class="tbl"><thead><tr><th>学期</th><th>状态</th><th>结果确认</th><th>操作</th></tr></thead><tbody>'
      + S.db.settings.semesters.slice().sort(R.compareSemester).reverse().map(function (sem) {
        var st = S.semesterStatus(sem);
        var cnt = S.db.records.filter(function (r) { return r.semester === sem; }).length;
        return '<tr><td><b>' + esc(U.semesterLabel(sem)) + '</b><div class="muted small">' + cnt + ' 条记录</div></td>'
          + '<td>' + (sem === s.currentSemester ? '<span class="badge brand">当前学期</span>' : '<span class="badge gray">历史学期</span>') + '</td>'
          + '<td>' + (st.confirmed ? '<span class="badge green">已确认</span>' : '<span class="badge amber">未确认</span>') + '</td>'
          + '<td>' + (sem === s.currentSemester ? '' : '<button class="btn sm" data-setsem="' + sem + '">设为当前学期</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>'
      + '<div class="row mt12"><input type="text" id="newSem" placeholder="新学年代码，如 2027-2028-1" style="width:220px">'
      + '<button class="btn" id="addSem">添加学期</button>'
      + '<span class="muted small">格式：学年-学年-学期（1 为第一学期，2 为第二学期）</span></div>'
      + '</div></div>'

      + '<div class="card"><div class="card-head"><h3>数据管理</h3></div><div class="card-body">'
      + '<div class="row">'
      + '<button class="btn" id="backup">导出数据备份（JSON）</button>'
      + '<button class="btn" id="restore">导入数据备份</button>'
      + '<button class="btn danger" id="clearImg">清空照片库</button>'
      + '<button class="btn danger" id="resetAll">重置为演示数据</button>'
      + '</div>'
      + '<div class="mt12">' + UI.notice('info', 'ℹ️', '数据保存在本机浏览器（记录存 localStorage，照片存 IndexedDB），'
        + '可随时导出 JSON 备份。若用于正式统计，建议部署为带服务端数据库的版本。') + '</div>'
      + '<div class="muted small mt8" id="storeInfo"></div>'
      + '</div></div>'

      + '<div class="card"><div class="card-head"><h3>操作台账</h3><div class="spacer"></div><span class="muted">' + (S.db.logs || []).length + ' 条 · 自动留痕不可篡改</span></div>'
      + '<div class="card-body tight" style="max-height:420px;overflow:auto">'
      + UI.table([
        { label: '时间', render: function (l) { return '<span class="muted small">' + esc(U.fmtDateTime(l.at)) + '</span>'; } },
        { label: '操作人', render: function (l) { return esc(l.actorName); } },
        { label: '操作', render: function (l) { return '<b>' + esc(l.action) + '</b>'; } },
        { label: '说明', render: function (l) { return esc(l.detail); } }
      ], S.db.logs || [], { emptyText: '暂无操作记录' }) + '</div></div>'
      + '</div>';

    html += '</div>';
    root.innerHTML = html;

    /* AI 配置卡片：读取状态并绑定交互 */
    function paintAiCard(st) {
      var box = root.querySelector('#aiCardBox');
      var badge = root.querySelector('#aiCardBadge');
      if (!box) return;
      if (badge) {
        badge.className = 'badge ' + (st.ready ? 'green' : (st.enabled ? 'red' : 'gray'));
        badge.textContent = st.ready ? ('已启用 · ' + (st.model || '')) : (st.enabled ? '已启用但配置不完整' : '未启用');
      }
      box.innerHTML = aiCardInner(st);
      bindAiCard(root, st, paintAiCard);
    }
    if (G.AI && G.AI.status) paintAiCard(G.AI.status);
    if (G.AI && G.AI.loadStatus) G.AI.loadStatus().then(paintAiCard);
    else paintAiCard((G.AI && G.AI.status) || { quickQuestions: [] });

    G.Images.stats().then(function (st) {
      var el = root.querySelector('#storeInfo');
      if (el) el.textContent = '当前照片 ' + st.count + ' 张，占用约 ' + (st.bytes / 1024 / 1024).toFixed(2) + ' MB；业务记录 ' + S.db.records.length + ' 条。';
    });

    root.querySelector('#saveRule').onclick = function () {
      var fields = [
        ['minutesPerHour', 'f_minutesPerHour'], ['dutyBaseHours', 'f_dutyBaseHours'], ['tourPoint', 'f_tourPoint'],
        ['pointsThreshold', 'f_pointsThreshold'], ['hoursPerCredit', 'f_hoursPerCredit'],
        ['creditCapSemester', 'f_creditCapSemester'], ['creditCapTotal', 'f_creditCapTotal'],
        ['creditNeedDutyHours', 'f_creditNeedDutyHours'], ['laborMaxPerActivity', 'f_laborMaxPerActivity'],
        ['warningViolationCount', 'f_warningViolationCount']
      ];
      var patch = {};
      fields.forEach(function (f) {
        var v = Number(root.querySelector('#' + f[1]).value);
        if (!isNaN(v) && v > 0) patch[f[0]] = v;
      });
      patch.doubleScope = root.querySelector('#f_doubleScope').value;
      patch.pointsScope = root.querySelector('#f_pointsScope').value;
      patch.laborCountsInReport = root.querySelector('#f_laborCounts').checked;
      S.updateSettings(patch);
      G.App.refresh();
    };
    root.querySelector('#resetRule').onclick = function () {
      UI.confirm({ title: '恢复默认参数', body: '将合成演示参数恢复为 demo-1.0 的虚构默认值？', okText: '恢复' }).then(function (ok) {
        if (!ok) return;
        S.resetSettings();
        G.App.refresh();
      });
    };

    U.qsa('[data-setsem]', root).forEach(function (b) {
      b.onclick = function () {
        var sem = b.getAttribute('data-setsem');
        S.setSemesterStatus(sem, { isCurrent: true });
        G.App.setSemester(sem);
        UI.toast('已切换当前学期', 'ok');
      };
    });
    root.querySelector('#addSem').onclick = function () {
      var v = root.querySelector('#newSem').value.trim();
      if (!/^\d{4}-\d{4}-[12]$/.test(v)) return UI.toast('学期格式不正确，示例：2027-2028-1', 'warn');
      var res = S.addSemester(v);
      if (res && res.ok === false) return UI.toast(res.msg, 'warn');
      UI.toast('学期已添加', 'ok');
      G.App.refresh();
    };
    root.querySelector('#backup').onclick = function () {
      var data = JSON.stringify(S.db, null, 2);
      U.download('示例记忆馆讲解员系统备份_' + U.stamp() + '.json', new Blob([data], { type: 'application/json' }));
      UI.toast('备份已导出（照片库不包含在内）', 'ok');
    };
    root.querySelector('#restore').onclick = function () {
      if (G.Api.isServer()) {
        return UI.toast('服务端模式请在服务器上恢复数据库文件（server/data/ghs.db）', 'warn');
      }
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = function () {
        var f = input.files[0];
        if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          try {
            var data = JSON.parse(fr.result);
            if (!data || !data.users || !data.records) throw new Error('文件格式不正确');
            S.db = data;
            S.save();
            UI.toast('数据已恢复，正在刷新…', 'ok');
            setTimeout(function () { location.reload(); }, 700);
          } catch (e) {
            UI.toast('导入失败：' + e.message, 'err');
          }
        };
        fr.readAsText(f);
      };
      input.click();
    };
    root.querySelector('#clearImg').onclick = function () {
      UI.confirm({
        title: '清空照片库', danger: true,
        body: '将删除全部已上传的佐证照片，业务记录仍保留但无图片可查看。此操作不可恢复，是否继续？',
        okText: '确认清空'
      }).then(function (ok) {
        if (!ok) return;
        G.Images.clearAll().then(function () {
          S.log('清空照片库', '全部佐证照片已删除', S.currentUser());
          UI.toast('照片库已清空', 'ok');
          G.App.refresh();
        });
      });
    };
    root.querySelector('#resetAll').onclick = function () {
      UI.confirm({
        title: '重置为演示数据', danger: true,
        body: '将清空当前全部业务数据并重新生成演示数据（含讲解员、两个学期的记录），用于重新演示。是否继续？',
        okText: '确认重置'
      }).then(function (ok) {
        if (!ok) return;
        if (G.Api.isServer()) {
          G.Images.clearAll().then(function () { S.reset(); });
        } else {
          G.Images.clearAll().then(function () {
            S.reset();
            location.reload();
          });
        }
      });
    };
  };

  function numField(label, id, value, placeholder, step) {
    return '<div class="field"><label>' + esc(label) + '</label>'
      + '<input type="number" id="' + id + '" value="' + esc(value) + '" step="' + (step || '1') + '" placeholder="' + esc(placeholder || '') + '"></div>';
  }

  /* ==================================================================
     AI 助手配置卡片
     ================================================================== */
  function aiField(label, id, value, type, placeholder, hint) {
    return '<div class="field"><label>' + esc(label) + '</label>'
      + '<input type="' + (type || 'text') + '" id="' + id + '" value="' + esc(value || '') + '" placeholder="' + esc(placeholder || '') + '" autocomplete="off">'
      + (hint ? '<div class="hint">' + esc(hint) + '</div>' : '') + '</div>';
  }

  function aiCardInner(st) {
    if (!G.Api.isServer()) {
      return UI.notice('warn', '⚠️', 'AI 助手需要<b>服务端模式</b>：请运行 node server/server.js 并打开打印的本机 http 地址后再到这里配置模型。'
        + '<br>单机（双击 index.html）模式下，右下角 AI 助手仍可用内置规则回答学时、学分、排名等问题。');
    }
    var presets = (st && st.presets) || [];
    return '<div class="grid c2" style="gap:10px">'
      + presets.map(function (p) {
        return '<div class="ai-preset ' + (st.provider === p.key ? 'active' : '') + '" data-provider="' + p.key + '"'
          + ' data-base="' + esc(p.baseUrl || '') + '" data-model="' + esc(p.model || '') + '">'
          + '<b>' + esc(p.label) + (p.needKey ? '' : ' · 免密钥') + '</b><span>' + esc(p.hint) + '</span></div>';
      }).join('')
      + '</div>'
      + '<div class="grid c3 mt12">'
      + aiField('接口地址（填到 /v1 为止）', 'aiBaseUrl', st.baseUrl)
      + aiField('模型名', 'aiModel', st.model)
      + aiField('API Key', 'aiKey', '', 'password', st.hasKey ? '已配置（留空表示不修改）' : '粘贴你的 API Key',
        st.hasKey ? '为避免泄露，页面不回填已保存的密钥' : '仅保存在服务器上，不会下发到浏览器')
      + '</div>'
      + '<div class="row mt12">'
      + '<label class="switch"><input type="checkbox" id="aiEnabled" ' + (st.enabled ? 'checked' : '') + '> 启用 AI 助手</label>'
      + '<label class="switch"><input type="checkbox" id="aiClearKey"> 清除已保存的密钥</label>'
      + '<div class="spacer" style="flex:1"></div>'
      + '<button class="btn primary" id="aiSave" type="button">保存配置</button>'
      + '<button class="btn" id="aiTest" type="button">测试连接</button>'
      + '</div>'
      + '<div class="mt12">' + UI.notice('info', 'ℹ️', '推荐先用<b>智谱 GLM-4-Flash</b>（免费）或<b>阿里通义 qwen-flash</b>（有免费额度）：'
        + '到对应平台注册 → 创建 API Key → 粘贴到上面 → 测试连接 → 保存。'
        + '若希望数据完全不出本机，可安装 <b>Ollama</b> 并执行 <code>ollama pull qwen2.5:7b</code>，选择「Ollama 本地模型」即可。'
        + '<br>配置完成后，右下角会出现 AI 助手；讲解员填报讲解任务时还能用「一句话填报」。') + '</div>';
  }

  function bindAiCard(root, st, repaint) {
    var box = root.querySelector('#aiCardBox');
    if (!box) return;
    var baseEl = box.querySelector('#aiBaseUrl');
    var modelEl = box.querySelector('#aiModel');
    var keyEl = box.querySelector('#aiKey');
    var enabledEl = box.querySelector('#aiEnabled');
    var clearEl = box.querySelector('#aiClearKey');
    var provider = st.provider;

    U.qsa('.ai-preset', box).forEach(function (el) {
      el.onclick = function () {
        provider = el.getAttribute('data-provider');
        U.qsa('.ai-preset', box).forEach(function (x) { x.classList.remove('active'); });
        el.classList.add('active');
        baseEl.value = el.getAttribute('data-base') || '';
        modelEl.value = el.getAttribute('data-model') || '';
        if (keyEl) keyEl.focus();
      };
    });

    box.querySelector('#aiSave').onclick = function () {
      var cfg = {
        enabled: enabledEl.checked,
        provider: provider,
        baseUrl: baseEl.value.trim(),
        model: modelEl.value.trim(),
        apiKey: keyEl.value.trim(),
        clearKey: !!(clearEl && clearEl.checked)
      };
      G.Api.post('ai/config', { config: cfg }).then(function (r) {
        G.AI.status = r.ai;
        G.AI.refreshBadge();
        repaint(r.ai);
        UI.toast(r.ai.ready ? 'AI 助手已启用：' + r.ai.model : '已保存（当前为离线规则模式）', 'ok');
      }).catch(function (e) {
        UI.toast('保存失败：' + e.message, 'err');
      });
    };

    box.querySelector('#aiTest').onclick = function () {
      var btn = box.querySelector('#aiTest');
      btn.disabled = true;
      btn.textContent = '测试中…';
      var cfg = {
        enabled: true,
        provider: provider,
        baseUrl: baseEl.value.trim(),
        model: modelEl.value.trim(),
        apiKey: keyEl.value.trim()
      };
      G.Api.post('ai/config', { config: cfg })
        .then(function () { return G.Api.post('ai/test'); })
        .then(function (r) {
          var res = r.result || {};
          if (res.ok) UI.toast('连接正常（' + (res.ms || 0) + ' ms）：' + (res.text || ''), 'ok');
          else UI.toast('连接失败：' + (res.error || '未知错误'), 'err');
          if (r.ai) { G.AI.status = r.ai; G.AI.refreshBadge(); repaint(r.ai); }
        })
        .catch(function (e) {
          UI.toast('测试失败：' + e.message, 'err');
        })
        .then(function () {
          btn.disabled = false;
          btn.textContent = '测试连接';
        });
    };
  }
})(window);
