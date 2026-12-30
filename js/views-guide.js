/* 讲解员填报视图：值班登记、讲解任务、公益劳动 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util, UI = G.UI, R = G.Rules, S = G.Store;
  var esc = U.esc;
  var V = G.Views = G.Views || {};

  function guard(root, me) {
    if (!me.trainingCompleted) {
      root.innerHTML = '<div class="card"><div class="card-body">'
        + UI.notice('danger', '⛔', '<b>未完成岗前培训，系统已禁止填报值班与讲解任务。</b>'
          + '这是合成演示流程：须先完成示例岗前培训并通过演示考核，'
          + '由演示管理员在“人员与违规台账”中确认演示培训状态后，方可体验填报。')
        + '</div></div>';
      return false;
    }
    return true;
  }

  /* ==================================================================
     值班登记
     ================================================================== */
  V.duty = function (root, ctx) {
    var me = ctx.user, s = S.db.settings;
    if (!guard(root, me)) return;
    var today = U.toDateInput(new Date());
    var all = S.records({ userId: me.id, type: 'duty' }).sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    var active = all.filter(function (r) { return r.status === 'active'; })[0];
    var myShifts = (S.db.shifts || []).filter(function (x) { return x.userId === me.id && x.date >= today; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var isLast = all.filter(function (r) { return r.isLastShift && !r.roomCleared && r.status !== 'active'; });

    var html = '';

    if (active) {
      var mins = U.minutesBetween(active.checkIn, U.now());
      var base = U.num(s.dutyBaseHours, 2);
      html += '<div class="card"><div class="card-head"><h3>值班中</h3><span class="badge amber">已签到，等待签退</span></div>'
        + '<div class="card-body"><div class="grid c3">'
        + UI.stat({ label: '签到时间', value: U.fmtDateTime(active.checkIn), icon: '🕘' })
        + UI.stat({ label: '已值班时长', value: U.dur(mins), icon: '⏱', tone: 'info', foot: '示例：每 ' + s.minutesPerHour + ' 分钟记 1 学时' })
        + UI.stat({ label: '预计值班学时', value: U.hours(base + mins / s.minutesPerHour), unit: '学时', icon: '🏅', tone: 'ok', foot: '基础 ' + base + ' 学时 + 实际时长换算' })
        + '</div>'
        + '<div class="row mt16"><button class="btn primary" id="btnOut">🔚 签退并提交审核</button>'
        + '<span class="muted">签退后由管理员审核，审核通过后计入学时。</span></div></div></div>';
    } else {
      html += '<div class="card"><div class="card-head"><h3>线上签到</h3><span class="badge gray">值班学时 = 基础 ' + s.dutyBaseHours + ' 学时 + 实际值班时长换算</span></div>'
        + '<div class="card-body"><div class="grid c2">'
        + '<div>' + UI.notice('info', 'ℹ️', '到达值班室后立即签到，离岗前签退，系统自动记录时间戳。'
          + '当日最后一班值班人员负责值班室卫生与垃圾清理，签退后需完成清理确认。') + '</div>'
        + '<div class="stack">'
        + '<button class="btn primary block" id="btnIn" style="padding:14px;font-size:15px">🕘 立即签到（' + U.fmtDateTime(U.now()) + '）</button>'
        + '<button class="btn block" id="btnManual">补录历史值班记录（忘记签到/签退时使用）</button>'
        + '</div></div></div></div>';
    }

    if (isLast.length) {
      html += '<div class="mt16">' + UI.notice('warn', '🧹', '<b>你有 ' + isLast.length + ' 条“当日最后一班”记录尚未确认值班室垃圾清理。</b>'
        + '按合成演示流程，未完成演示确认时该条不计入示例学时，请体验确认操作。'
        + '<div class="mt8">' + isLast.map(function (r) {
          return '<button class="btn sm ok" data-clear="' + r.id + '">确认已完成清理（' + r.date + '）</button>';
        }).join(' ') + '</div>') + '</div>';
    }

    if (myShifts.length) {
      html += '<div class="card mt16"><div class="card-head"><h3>我的值班排班</h3><span class="muted">按排班时间到岗，系统自动提醒</span></div>'
        + '<div class="card-body tight">' + UI.table([
          { label: '日期', render: function (x) { return esc(x.date); } },
          { label: '时段', render: function (x) { return esc(x.start + ' - ' + x.end); } },
          { label: '状态', render: function (x) { return x.date === today ? '<span class="badge blue">今日值班</span>' : '<span class="badge gray">待值班</span>'; } }
        ], myShifts) + '</div></div>';
    }

    html += '<div class="card mt16"><div class="card-head"><h3>我的值班记录</h3><div class="spacer"></div>'
      + '<span class="muted">共 ' + all.length + ' 条</span></div><div class="card-body tight">'
      + UI.table([
        { label: '日期', render: function (r) { return esc(r.date) + (r.isLastShift ? ' <span class="badge brand">末班</span>' : ''); } },
        { label: '签到', render: function (r) { return esc(U.fmtTime(r.checkIn)); } },
        { label: '签退', render: function (r) { return r.checkOut ? esc(U.fmtTime(r.checkOut)) : '<span class="muted">未签退</span>'; } },
        { label: '实际时长', cls: 'num', render: function (r) { return U.dur(R.rawMinutes(r)); } },
        { label: '值班学时', cls: 'num', render: function (r) { return '<b>' + U.hours(R.computeRecord(r, s).rawHours) + '</b>'; } },
        { label: '清理确认', render: function (r) { return !r.isLastShift ? '<span class="muted">—</span>' : (r.roomCleared ? '<span class="badge green">已确认</span>' : '<span class="badge red">未确认</span>'); } },
        { label: '材料', render: function (r) { return UI.thumbs(r.photos, { max: 2 }); } },
        { label: '状态', render: function (r) { return UI.statusBadge(r) + (r.manual ? ' <span class="badge gray">补录</span>' : ''); } },
        { label: '操作', render: function (r) { return '<button class="btn sm ghost" data-rec="' + r.id + '">详情</button>'; } }
      ], all, { emptyIcon: '🕘', emptyText: '还没有值班记录', emptyDesc: '签到签退后记录会显示在这里', rowClass: function (r) { return r.violation ? 'row-violation' : ''; } })
      + '</div></div>';

    root.innerHTML = html;
    V.bindRecordLinks(root);

    var btnIn = root.querySelector('#btnIn');
    if (btnIn) btnIn.onclick = function () {
      S.addRecord({
        type: 'duty', userId: me.id, semester: s.currentSemester, date: today,
        checkIn: U.now(), checkOut: null, photos: [], status: 'active',
        note: '', violation: false
      });
      S.log('值班签到', '签到时间 ' + U.fmtDateTime(U.now()), me);
      UI.toast('签到成功，请离岗前记得签退', 'ok');
      G.App.refresh();
    };

    var btnOut = root.querySelector('#btnOut');
    if (btnOut) btnOut.onclick = function () {
      var minsNow = U.minutesBetween(active.checkIn, U.now());
      UI.confirm({
        title: '确认签退',
        body: '签退时间：' + U.fmtDateTime(U.now()) + '，实际值班时长 ' + U.dur(minsNow) +
          '，折算值班学时约 ' + U.hours(U.num(s.dutyBaseHours, 2) + minsNow / s.minutesPerHour) + ' 学时。确认提交审核？',
        okText: '确认签退'
      }).then(function (ok) {
        if (!ok) return;
        S.updateRecord(active.id, { checkOut: U.now(), status: 'pending' });
        recomputeLastShift(active.date);
        var rec = S.record(active.id);
        if (rec && rec.isLastShift) {
          S.addMessage(me.id, { cat: 'system', title: '请确认值班室垃圾清理', body: '你是 ' + rec.date + ' 当日最后一班，请完成值班室卫生与垃圾清理后在值班页确认。', link: '#/duty' });
        }
        S.notifyRole('admin', { cat: 'audit', title: '新的值班记录待审核', body: me.name + ' 提交了 ' + active.date + ' 的值班记录，请审核。', link: '#/review' });
        S.log('值班签退', active.date + ' 实际时长 ' + U.dur(U.minutesBetween(active.checkIn, rec.checkOut)), me);
        UI.toast('签退成功，记录已提交管理员审核', 'ok');
        G.App.refresh();
      });
    };

    var btnManual = root.querySelector('#btnManual');
    if (btnManual) btnManual.onclick = function () { manualDutyModal(me); };

    U.qsa('[data-clear]', root).forEach(function (b) {
      b.onclick = function () {
        S.updateRecord(b.getAttribute('data-clear'), { roomCleared: true });
        S.log('确认值班室垃圾清理', '记录 ' + b.getAttribute('data-clear'), me);
        UI.toast('已确认完成值班室垃圾清理', 'ok');
        G.App.refresh();
      };
    });
  };

  /* 当日最后一班自动判定 */
  function recomputeLastShift(date) {
    if (G.Api && G.Api.isServer()) return;      // 服务端模式下由服务端判定并随快照返回
    var list = S.db.records.filter(function (r) {
      return r.type === 'duty' && r.date === date && r.checkOut;
    });
    if (!list.length) return;
    var last = list.reduce(function (a, b) { return new Date(a.checkOut) > new Date(b.checkOut) ? a : b; });
    list.forEach(function (r) { r.isLastShift = (r.id === last.id); });
    S.save();
  }

  function manualDutyModal(me) {
    var s = S.db.settings;
    UI.modal({
      title: '补录历史值班记录',
      body: UI.notice('warn', '⚠️', '补录记录将标记为“补录”，须上传佐证照片，并由管理员重点审核；虚假补录按违规处理。')
        + '<div class="grid c2 mt12">'
        + '<div class="field"><label>值班日期<span class="req">*</span></label><input type="date" id="mDate" value="' + U.toDateInput(new Date()) + '"></div>'
        + '<div class="field"><label>实际值班时长（分钟）<span class="req">*</span></label><input type="number" id="mMin" min="30" step="15" value="120"></div>'
        + '</div>'
        + '<div class="grid c2 mt12">'
        + '<div class="field"><label>签到时间</label><input type="time" id="mIn" value="09:00"></div>'
        + '<div class="field"><label>签退时间</label><input type="time" id="mOut" value="11:00"></div>'
        + '</div>'
        + '<div class="field mt12"><label>情况说明<span class="req">*</span></label><textarea id="mNote" rows="2" placeholder="如：手机没电未能及时签退，实际在岗时间 9:00-11:00"></textarea></div>'
        + '<div class="field mt12" id="mPhotos"></div>',
      footer: '<button class="btn" data-mclose>取消</button><button class="btn primary" id="doManual">提交补录</button>',
      onMount: function (m) {
        var ph = UI.photoField(m.querySelector('#mPhotos'), { kind: 'duty', label: '值班佐证照片（值班室、签到本等）', required: true, max: 2, name: '值班佐证' });
        m.querySelector('#doManual').onclick = function () {
          var date = m.querySelector('#mDate').value;
          var mins = Number(m.querySelector('#mMin').value);
          var note = m.querySelector('#mNote').value.trim();
          if (!date) return UI.toast('请选择值班日期', 'warn');
          if (!(mins > 0)) return UI.toast('请填写实际值班时长', 'warn');
          if (note.length < 5) return UI.toast('请填写不少于 5 个字的情况说明', 'warn');
          if (!ph.get().length) return UI.toast('请上传值班佐证照片', 'warn');
          var inT = m.querySelector('#mIn').value || '09:00';
          var outT = m.querySelector('#mOut').value || '11:00';
          var rec = S.addRecord({
            type: 'duty', userId: me.id, semester: s.currentSemester, date: date,
            checkIn: new Date(date + 'T' + inT + ':00').toISOString(),
            checkOut: new Date(date + 'T' + outT + ':00').toISOString(),
            photos: ph.get().map(function (p) { return { id: p.id, kind: 'duty', name: p.name }; }),
            status: 'pending', manual: true, note: note, violation: false, isLastShift: false, roomCleared: null
          });
          recomputeLastShift(date);
          S.notifyRole('admin', { cat: 'audit', title: '补录值班记录待审核', body: me.name + ' 补录了 ' + date + ' 的值班记录（' + U.dur(mins) + '），请重点核实。', link: '#/review' });
          S.log('补录值班记录', date + ' ' + U.dur(mins) + '：' + note, me);
          UI.closeModal();
          UI.toast('补录已提交，等待管理员审核', 'ok');
          G.App.refresh();
          return rec;
        };
      }
    });
  }

  /* ==================================================================
     讲解任务登记
     ================================================================== */
  V.tour = function (root, ctx) {
    var me = ctx.user, s = S.db.settings;
    if (!guard(root, me)) return;
    var totals = R.userStats(S.db, me.id, s);
    var pointsBefore = U.round(totals.points, 2);
    var all = S.records({ userId: me.id, type: 'tour' }).sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    var st = totals.bySemester[s.currentSemester] || { tourHours: 0, doubled: 0, doubledApplied: false };

    var html = '<div class="grid c4">'
      + UI.stat({ label: '累计示例积分', value: U.hours(pointsBefore), unit: '分', icon: '🎤', tone: totals.meetsPoints ? 'ok' : '', foot: '每次讲解 +' + s.tourPoint + ' 分，满 ' + s.pointsThreshold + ' 分后讲解上报学时翻倍（合成演示）' })
      + UI.stat({ label: '本学期原始讲解学时', value: U.hours(st.tourHours || 0), unit: '学时', icon: '🏅', tone: 'info', foot: '评优口径，不含翻倍部分' })
      + UI.stat({ label: '本学期上报讲解学时', value: U.hours((st.tourHours || 0) + (st.doubled || 0)), unit: '学时', icon: '📤', foot: st.doubledApplied ? '已翻倍（含翻倍 ' + U.hours(st.tourHours || 0) + ' 学时）' : '未达 ' + s.pointsThreshold + ' 分，未翻倍' })
      + UI.stat({ label: '本学期讲解任务', value: all.filter(function (r) { return r.semester === s.currentSemester; }).length, unit: '次', icon: '👥' })
      + '</div>';

    html += '<div class="card mt16"><div class="card-head"><h3>上报讲解任务</h3>'
      + '<span class="badge amber">必须上传现场照片</span><span class="badge amber">必须有访客签到记录</span></div>'
      + '<div class="card-body"><div class="grid c2">'
      + '<div class="stack">'
      + '<div class="ai-parse-box">'
      + '<label style="font-size:12.5px;color:var(--ink-2);font-weight:500">🤖 一句话填报（AI 自动解析）</label>'
      + '<div class="row mt8" style="flex-wrap:nowrap">'
      + '<input type="text" id="tAiText" placeholder="例：今天上午十点给河港小学（虚构） 15 人讲了 50 分钟">'
      + '<button class="btn primary" id="tAiParse" type="button" style="flex:none">解析并预填</button>'
      + '</div>'
      + '<div class="muted small mt8" id="tAiTip">用一句话描述这次讲解，自动填好参观单位、人数、时长与时间，你只需核对并上传照片。</div>'
      + '</div>'
      + '<div class="grid c2">'
      + '<div class="field"><label>讲解时间<span class="req">*</span></label><input type="datetime-local" id="tTime" value="' + U.toLocalInput(new Date()) + '"></div>'
      + '<div class="field"><label>参观单位（虚构示例）<span class="req">*</span></label><input type="text" id="tUnit" list="unitList" placeholder="如：河港小学（虚构）">'
      + '<datalist id="unitList">' + G.Seed.UNITS.map(function (u) { return '<option value="' + esc(u) + '">'; }).join('') + '</datalist></div>'
      + '</div>'
      + '<div class="grid c2">'
      + '<div class="field"><label>参观人数<span class="req">*</span></label><input type="number" id="tVisitors" min="1" value="30"></div>'
      + '<div class="field"><label>实际讲解时长（分钟）<span class="req">*</span></label><input type="number" id="tMin" min="10" step="5" value="30">'
      + '<div class="hint">每 ' + s.minutesPerHour + ' 分钟 = 1 学时，超出部分按比例折算（合成演示）</div></div>'
      + '</div>'
      + '<div class="field"><label>备注说明</label><textarea id="tNote" rows="2" placeholder="如：讲解路线、特殊情况说明"></textarea></div>'
      + '<div class="notice brand" id="tCalc"></div>'
      + '</div>'
      + '<div class="stack">'
      + '<div class="field" id="tPhotoScene"></div>'
      + '<div class="field" id="tPhotoVisitor"></div>'
      + '<div class="field" id="tPhotoSignin"></div>'
      + '<label class="checkline"><input type="checkbox" id="tSignVer">'
      + '<span>合成演示：缺少访客签到示意材料时，<b>申请演示管理员核验标记</b>'
      + '<span class="muted small" style="display:block">勾选后仍需管理员核对签到记录方可认定；未上传签到表照片且未勾选，系统判定“无访客签到记录”，不予认定学时。</span></span></label>'
      + '<button class="btn primary block" id="doTour" style="padding:12px">📤 提交讲解任务</button>'
      + '</div>'
      + '</div></div></div>';

    html += '<div class="card mt16"><div class="card-head"><h3>我的讲解记录</h3><div class="spacer"></div><span class="muted">共 ' + all.length + ' 条</span></div><div class="card-body tight">'
      + UI.table([
        { label: '学期', render: function (r) { return '<span class="muted small">' + esc(U.semesterShort(r.semester)) + '</span>'; } },
        { label: '讲解时间', render: function (r) { return esc(U.fmtDate(r.startAt)); } },
        { label: '参观单位', render: function (r) { return esc(r.unit || '—'); } },
        { label: '人数', cls: 'num', render: function (r) { return esc(r.visitors); } },
        { label: '时长', cls: 'num', render: function (r) { return U.dur(r.durationMin); } },
        { label: '原始学时', cls: 'num', render: function (r) { return U.hours(R.computeRecord(r, s).rawHours); } },
        { label: '示例积分', cls: 'num', render: function (r) { return R.computeRecord(r, s).countable ? '+' + s.tourPoint : '<span class="muted">0</span>'; } },
        { label: '材料', render: function (r) { return UI.thumbs(r.photos, { max: 3 }); } },
        { label: '状态', render: function (r) { return UI.statusBadge(r) + (R.computeRecord(r, s).materials.ok ? '' : ' <span class="badge amber">缺材料</span>'); } },
        { label: '操作', render: function (r) { return '<button class="btn sm ghost" data-rec="' + r.id + '">详情</button>'; } }
      ], all, { emptyIcon: '🎤', emptyText: '还没有讲解记录', rowClass: function (r) { return r.violation ? 'row-violation' : ''; } })
      + '</div></div>';

    root.innerHTML = html;
    V.bindRecordLinks(root);

    var phScene = UI.photoField(root.querySelector('#tPhotoScene'), { kind: 'scene', label: '现场照片（讲解员与访客同框）', required: true, max: 2, name: '讲解现场', hint: '特殊情况可改传访客参观画面' });
    var phVisitor = UI.photoField(root.querySelector('#tPhotoVisitor'), { kind: 'visitor', label: '访客参观画面（特殊情况替代现场照片）', max: 2, name: '访客画面', hint: '选填' });
    var phSign = UI.photoField(root.querySelector('#tPhotoSignin'), { kind: 'signin', label: '访客签到表照片', max: 2, name: '访客签到表', hint: '或勾选下方申请管理员核验' });

    var minInput = root.querySelector('#tMin');
    function recalc() {
      var mins = Number(minInput.value) || 0;
      var raw = U.round(mins / s.minutesPerHour, 2);
      var willDoubled = (pointsBefore + Number(s.tourPoint)) >= s.pointsThreshold;
      root.querySelector('#tCalc').innerHTML = '<span class="ico">🧮</span><div>本次讲解：原始学时（演示） <b>' + U.hours(raw)
        + '</b> 学时，示例积分 <b>+' + s.tourPoint + '</b> 分，本条上报学时 <b>' + U.hours(willDoubled ? raw * 2 : raw) + '</b> 学时'
        + (willDoubled
          ? '（讲解分累计将达 ' + s.pointsThreshold + ' 分，讲解学时翻倍，翻倍部分仅用于学分申报）'
          : '（讲解分未达 ' + s.pointsThreshold + ' 分，暂不翻倍）') + '</div>';
    }
    minInput.oninput = recalc;
    recalc();

    /* 一句话填报：调用 AI（服务端模式）或内置解析（单机模式）预填表单 */
    var aiBtn = root.querySelector('#tAiParse');
    if (aiBtn) aiBtn.onclick = function () {
      var box = root.querySelector('#tAiText');
      var tip = root.querySelector('#tAiTip');
      var text = (box.value || '').trim();
      if (text.length < 4) {
        return UI.toast('请先用一句话描述这次讲解，例如：今天上午十点给河港小学（虚构） 15 人讲了 50 分钟', 'warn');
      }
      if (!G.AI) return UI.toast('AI 助手未加载', 'err');
      aiBtn.disabled = true;
      var old = aiBtn.textContent;
      aiBtn.textContent = '解析中…';
      G.AI.parseForm(text).then(function (res) {
        var f = (res && res.fields) || {};
        var filled = [];
        if (f.unit) { root.querySelector('#tUnit').value = f.unit; filled.push('单位'); }
        if (f.visitors) { root.querySelector('#tVisitors').value = f.visitors; filled.push('人数'); }
        if (f.durationMin) { minInput.value = f.durationMin; recalc(); filled.push('时长'); }
        if (f.date) {
          var timePart = (root.querySelector('#tTime').value || '').split('T')[1] || '09:00';
          root.querySelector('#tTime').value = f.date + 'T' + (f.time || timePart);
          filled.push('时间');
        } else if (f.time) {
          var datePart = (root.querySelector('#tTime').value || '').split('T')[0] || U.toDateInput(new Date());
          root.querySelector('#tTime').value = datePart + 'T' + f.time;
          filled.push('时间');
        }
        if (f.note) root.querySelector('#tNote').value = f.note;
        tip.innerHTML = filled.length
          ? '✅ 已预填：' + filled.join('、') + '（' + (res.source === 'ai' ? 'AI 解析：' + esc(res.model || '') : '内置解析') + '）'
            + '<br>请核对信息，并上传<b>现场照片</b>与<b>访客签到表照片</b>后提交。'
          : '没有识别到有效信息，请换一种说法，或直接手动填写下方表单。';
        UI.toast(filled.length ? '已自动填好，请核对后提交' : '未能识别，请手动填写', filled.length ? 'ok' : 'warn');
      }).catch(function (e) {
        tip.textContent = '解析失败：' + e.message + '，请手动填写。';
        UI.toast('解析失败：' + e.message, 'err');
      }).then(function () {
        aiBtn.disabled = false;
        aiBtn.textContent = old;
      });
    };

    root.querySelector('#doTour').onclick = function () {
      var unit = root.querySelector('#tUnit').value.trim();
      var visitors = Number(root.querySelector('#tVisitors').value);
      var mins = Number(minInput.value);
      var timeVal = root.querySelector('#tTime').value;
      var note = root.querySelector('#tNote').value.trim();
      var signVer = root.querySelector('#tSignVer').checked;
      if (!timeVal) return UI.toast('请选择讲解时间', 'warn');
      if (!unit) return UI.toast('请填写参观单位', 'warn');
      if (!(visitors > 0)) return UI.toast('请填写参观人数', 'warn');
      if (!(mins >= 10)) return UI.toast('请填写实际讲解时长（不少于 10 分钟）', 'warn');
      var photos = phScene.get().concat(phVisitor.get()).concat(phSign.get());
      if (!photos.some(function (p) { return p.kind === 'scene' || p.kind === 'visitor'; })) {
        return UI.toast('必须上传现场照片（或特殊情况下的访客参观画面），否则不予认定学时学分', 'err');
      }
      if (!photos.some(function (p) { return p.kind === 'signin'; }) && !signVer) {
        return UI.toast('缺少访客签到记录：请上传签到表照片，或勾选申请管理员核验', 'err');
      }
      var startAt = new Date(timeVal);
      var rec = S.addRecord({
        type: 'tour', userId: me.id, semester: s.currentSemester,
        date: U.toDateInput(startAt), startAt: startAt.toISOString(),
        durationMin: mins, unit: unit, visitors: visitors,
        photos: photos.map(function (p) { return { id: p.id, kind: p.kind, name: p.name }; }),
        hasVisitorSign: signVer,
        status: 'pending', note: note, violation: false
      });
      S.notifyRole('admin', { cat: 'audit', title: '新的讲解任务待审核', body: me.name + ' 上报了 ' + unit + ' 的讲解任务（' + U.dur(mins) + '，' + visitors + ' 人），请核实照片与签到记录。', link: '#/review' });
      S.log('上报讲解任务', unit + ' · ' + U.dur(mins) + ' · ' + visitors + ' 人', me);
      UI.toast('讲解任务已提交，等待管理员审核', 'ok');
      G.App.refresh();
      return rec;
    };
  };

  /* ==================================================================
     公益劳动与劳动确认卡
     ================================================================== */
  V.labor = function (root, ctx) {
    var me = ctx.user, s = S.db.settings;
    if (!guard(root, me)) return;
    var acts = (S.db.activities || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var mine = S.records({ userId: me.id, type: 'labor' }).sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    var myActIds = mine.map(function (r) { return r.activityId; });

    var html = '<div class="notice brand"><span class="ico">🧹</span><div>公益劳动由管理员发布活动，讲解员在线报名（<b>每次最多 ' + s.laborMaxPerActivity + ' 人</b>）；'
      + '劳动结束后上传<b>报名记录示意图</b>与<b>劳动现场示意图</b>，勾选劳动确认卡并由演示管理员审核通过后，方计入公益劳动示例学时。'
      + '公益劳动学时计入上报学时，<b>不参与评优原始学时排名</b>。</div></div>';

    html += '<div class="card mt16"><div class="card-head"><h3>公益劳动活动</h3></div><div class="card-body tight">'
      + UI.table([
        { label: '活动', render: function (a) { return '<b>' + esc(a.title) + '</b><div class="muted small">' + esc(a.desc || '') + '</div>'; } },
        { label: '学期', render: function (a) { return '<span class="muted small">' + esc(U.semesterShort(a.semester)) + '</span>'; } },
        { label: '时间', render: function (a) { return esc(a.date); } },
        { label: '报名情况', render: function (a) {
          var n = S.signupsOf(a.id).length;
          return '<span class="badge ' + (n >= a.capacity ? 'red' : 'gray') + '">' + n + ' / ' + a.capacity + ' 人</span>'
            + (S.mySignup(a.id, me.id) ? ' <span class="badge green">已报名</span>' : '');
        } },
        { label: '状态', render: function (a) { return a.closed ? '<span class="badge gray">已结束</span>' : '<span class="badge blue">报名中</span>'; } },
        { label: '操作', render: function (a) {
          var mineSign = S.mySignup(a.id, me.id);
          if (myActIds.indexOf(a.id) >= 0) return '<span class="badge green">已提交记录</span>';
          if (mineSign) return '<button class="btn sm primary" data-submit="' + a.id + '">提交劳动记录</button> '
            + '<button class="btn sm" data-cancel="' + a.id + '">取消报名</button>';
          var full = S.signupsOf(a.id).length >= a.capacity;
          return '<button class="btn sm primary" data-signup="' + a.id + '"' + (full || a.closed ? ' disabled' : '') + '>'
            + (full ? '已报满' : (a.closed ? '已结束' : '报名')) + '</button>';
        } }
      ], acts, { emptyText: '暂无公益劳动活动' }) + '</div></div>';

    html += '<div class="card mt16"><div class="card-head"><h3>我的公益劳动记录</h3>'
      + '<span class="badge gray">合成演示：劳动确认卡 + 管理员审核</span></div><div class="card-body tight">'
      + UI.table([
        { label: '活动', render: function (r) { return esc(r.activityTitle || '—'); } },
        { label: '日期', render: function (r) { return esc(r.date); } },
        { label: '实际时长', cls: 'num', render: function (r) { return U.dur(r.durationMin); } },
        { label: '公益劳动学时', cls: 'num', render: function (r) { return U.hours(R.computeRecord(r, s).rawHours); } },
        { label: '劳动确认卡', render: function (r) { return r.cardIssued ? '<span class="badge green">已办理</span>' : '<span class="badge red">未办理</span>'; } },
        { label: '材料', render: function (r) { return UI.thumbs(r.photos, { max: 3 }); } },
        { label: '状态', render: function (r) { return UI.statusBadge(r); } },
        { label: '操作', render: function (r) { return '<button class="btn sm ghost" data-rec="' + r.id + '">详情</button>'; } }
      ], mine, { emptyIcon: '🧹', emptyText: '还没有公益劳动记录' }) + '</div></div>';

    root.innerHTML = html;
    V.bindRecordLinks(root);

    U.qsa('[data-signup]', root).forEach(function (b) {
      b.onclick = function () {
        var res = S.addSignup(b.getAttribute('data-signup'), me.id);
        if (!res.ok) return UI.toast(res.msg, 'warn');
        var a = S.activity(b.getAttribute('data-signup'));
        S.addMessage(me.id, { cat: 'labor', title: '公益劳动报名成功', body: a.title + '（' + a.date + '），请按时参加并在劳动结束后提交记录与照片。', link: '#/labor' });
        S.log('报名公益劳动', a.title, me);
        UI.toast('报名成功', 'ok');
        G.App.refresh();
      };
    });
    U.qsa('[data-cancel]', root).forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-cancel');
        S.removeSignup(id, me.id);
        S.log('取消公益劳动报名', (S.activity(id) || {}).title || id, me);
        UI.toast('已取消报名', 'ok');
        G.App.refresh();
      };
    });
    U.qsa('[data-submit]', root).forEach(function (b) {
      b.onclick = function () { laborSubmitModal(me, S.activity(b.getAttribute('data-submit'))); };
    });
  };

  function laborSubmitModal(me, act) {
    UI.modal({
      title: '提交公益劳动记录',
      body: '<div class="notice info mb12"><span class="ico">ℹ️</span><div>活动：<b>' + esc(act.title) + '</b>（' + esc(act.date) + '）。'
        + '合成演示：请上传报名记录示意图与劳动现场示意图，并勾选劳动确认卡；经演示管理员审核后计入示例学时。</div></div>'
        + '<div class="grid c2">'
        + '<div class="field"><label>实际劳动时长（分钟）<span class="req">*</span></label><input type="number" id="lMin" min="30" step="15" value="120"><div class="hint">每 ' + S.db.settings.minutesPerHour + ' 分钟 = 1 学时（合成演示）</div></div>'
        + '<div class="field"><label>劳动日期</label><input type="date" id="lDate" value="' + esc(act.date) + '"></div>'
        + '</div>'
        + '<div class="grid c2 mt12"><div class="field" id="lReg"></div><div class="field" id="lScene"></div></div>'
        + '<label class="checkline mt12"><input type="checkbox" id="lCard"><span>劳动确认卡已登记（合成演示）'
        + '<span class="muted small" style="display:block">未办理时管理员将无法通过审核，该条工时不计入统计。</span></span></label>'
        + '<div class="field mt12"><label>备注</label><textarea id="lNote" rows="2" placeholder="如：负责区域、完成情况"></textarea></div>',
      footer: '<button class="btn" data-mclose>取消</button><button class="btn primary" id="doLabor">提交记录</button>',
      onMount: function (m) {
        var reg = UI.photoField(m.querySelector('#lReg'), { kind: 'register', label: '报名截图', required: true, max: 2, name: '报名截图' });
        var scene = UI.photoField(m.querySelector('#lScene'), { kind: 'scene', label: '劳动现场照片', required: true, max: 2, name: '劳动现场' });
        m.querySelector('#doLabor').onclick = function () {
          var mins = Number(m.querySelector('#lMin').value);
          if (!(mins >= 30)) return UI.toast('请填写实际劳动时长（不少于 30 分钟）', 'warn');
          if (!reg.get().length) return UI.toast('请上传报名截图', 'warn');
          if (!scene.get().length) return UI.toast('请上传劳动现场照片', 'warn');
          S.addRecord({
            type: 'labor', userId: me.id, semester: act.semester, activityId: act.id, activityTitle: act.title,
            date: m.querySelector('#lDate').value || act.date,
            durationMin: mins,
            photos: reg.get().concat(scene.get()).map(function (p) { return { id: p.id, kind: p.kind, name: p.name }; }),
            cardIssued: m.querySelector('#lCard').checked,
            note: m.querySelector('#lNote').value.trim(),
            status: 'pending', violation: false
          });
          S.notifyRole('admin', { cat: 'audit', title: '新的公益劳动记录待审核', body: me.name + ' 提交了“' + act.title + '”的劳动记录（' + U.dur(mins) + '），请核对材料与劳动确认卡办理情况。', link: '#/review' });
          S.log('提交公益劳动记录', act.title + ' · ' + U.dur(mins), me);
          UI.closeModal();
          UI.toast('已提交，等待管理员审核', 'ok');
          G.App.refresh();
        };
      }
    });
  }
})(window);
