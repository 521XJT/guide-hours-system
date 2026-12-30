/* AI 助手前端：悬浮对话面板 + 一句话填报 + 审核风险提示
   · 服务端模式：调用后端 /api/ai/*（可接入免费大模型）
   · 单机模式：用 js/ai-core.js 的离线规则问答，功能同样可用 */
(function (global) {
  'use strict';
  var G = global.GHS = global.GHS || {};
  var U = G.Util, UI = G.UI, S = G.Store;
  var esc = U.esc;

  var AI = G.AI = {
    status: null,          // 服务端返回的 AI 状态
    session: [],           // 对话历史（仅本次会话）
    busy: false,
    mounted: false,
    open: false,

    isServer: function () { return !!(G.Api && G.Api.mode === 'server'); },

    /* 是否在登录后的界面里显示助手 */
    mount: function () {
      var me = S.currentUser();
      if (!me) { AI.unmount(); return; }
      if (AI.mounted) { AI.refreshBadge(); return; }
      AI.mounted = true;

      var fab = document.createElement('div');
      fab.className = 'ai-fab';
      fab.id = 'aiFab';
      fab.innerHTML = '<span class="ai-fab-ico">🤖</span><span class="ai-fab-text">AI 助手</span><i class="ai-dot" id="aiDot"></i>';
      fab.onclick = function () { AI.toggle(); };
      document.body.appendChild(fab);

      var panel = document.createElement('div');
      panel.className = 'ai-panel';
      panel.id = 'aiPanel';
      panel.innerHTML = ''
        + '<div class="ai-head">'
        + '  <span class="ai-title">🤖 AI 助手</span>'
        + '  <span class="ai-mode" id="aiMode">检测中…</span>'
        + '  <button class="ai-x" id="aiClose" type="button">×</button>'
        + '</div>'
        + '<div class="ai-body" id="aiBody"></div>'
        + '<div class="ai-quick" id="aiQuick"></div>'
        + '<div class="ai-foot">'
        + '  <textarea id="aiInput" rows="1" placeholder="问点什么，例如：我这学期有多少学时？"></textarea>'
        + '  <button class="btn primary" id="aiSend" type="button">发送</button>'
        + '</div>';
      document.body.appendChild(panel);

      panel.querySelector('#aiClose').onclick = function () { AI.toggle(false); };
      var input = panel.querySelector('#aiInput');
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); AI.send(); }
      });
      panel.querySelector('#aiSend').onclick = function () { AI.send(); };

      AI.loadStatus().then(function () {
        AI.greet();
        AI.refreshBadge();
      });
    },

    unmount: function () {
      var fab = document.getElementById('aiFab');
      var panel = document.getElementById('aiPanel');
      if (fab) fab.remove();
      if (panel) panel.remove();
      AI.mounted = false;
      AI.open = false;
      AI.session = [];
    },

    toggle: function (open) {
      AI.open = open === undefined ? !AI.open : !!open;
      var panel = document.getElementById('aiPanel');
      var fab = document.getElementById('aiFab');
      if (panel) panel.classList.toggle('open', AI.open);
      if (fab) fab.classList.toggle('active', AI.open);
      if (AI.open) {
        var input = document.getElementById('aiInput');
        if (input) setTimeout(function () { input.focus(); }, 80);
        AI.scrollBottom();
      }
    },

    /* ---------------- 状态与外观 ---------------- */
    loadStatus: function () {
      if (!AI.isServer()) {
        var core = G.AICore;
        var q = core ? core.QUICK_QUESTIONS[(S.currentUser() || {}).role] || core.QUICK_QUESTIONS.guide : [];
        AI.status = { ready: false, enabled: false, offline: true, model: '离线规则问答', providerLabel: '内置规则（无需配置）', quickQuestions: q };
        return Promise.resolve(AI.status);
      }
      return G.Api.get('ai/status').then(function (r) {
        AI.status = (r && r.ai) || { ready: false };
        if (!AI.status.quickQuestions) {
          AI.status.quickQuestions = (G.AICore && G.AICore.QUICK_QUESTIONS ? G.AICore.QUICK_QUESTIONS[(S.currentUser() || {}).role] : null) || [];
        }
        return AI.status;
      }).catch(function () {
        AI.status = { ready: false, enabled: false, error: true, model: '离线规则问答', quickQuestions: [] };
        return AI.status;
      });
    },

    refreshBadge: function () {
      var modeEl = document.getElementById('aiMode');
      var dot = document.getElementById('aiDot');
      var st = AI.status || {};
      var text, cls;
      if (st.ready) { text = 'AI 在线 · ' + (st.model || ''); cls = 'ok'; }
      else if (st.offline) { text = '离线规则问答'; cls = 'gray'; }
      else { text = '未配置模型 · 离线回答'; cls = 'warn'; }
      if (modeEl) { modeEl.textContent = text; modeEl.className = 'ai-mode ' + cls; }
      if (dot) { dot.className = 'ai-dot ' + cls; }
      AI.quick();
    },

    quick: function () {
      var box = document.getElementById('aiQuick');
      if (!box) return;
      var list = (AI.status && AI.status.quickQuestions) || [];
      box.innerHTML = list.slice(0, 5).map(function (q) {
        return '<button class="ai-chip" type="button" data-q="' + esc(q) + '">' + esc(q) + '</button>';
      }).join('');
      U.qsa('[data-q]', box).forEach(function (b) {
        b.onclick = function () { AI.send(b.getAttribute('data-q')); };
      });
    },

    greet: function () {
      var me = S.currentUser() || {};
      var st = AI.status || {};
      var lines = ['你好，' + esc(me.name || '') + '！我是本系统的 AI 助手，可以帮你查学时学分、排名、待办与制度规则。'];
      if (st.ready) lines.push('当前模型：' + esc(st.model || '') + '（' + esc(st.providerLabel || '') + '）');
      else if (st.offline) lines.push('当前为离线规则问答（数据来自本机演示库）。启动后端并配置模型后可获得更灵活的回答。');
      else if (me.role === 'admin') lines.push('还没配置大模型，目前用内置规则回答；可在「系统设置 → AI 助手」里接入免费模型（如智谱 GLM-4-Flash）。');
      else lines.push('还没配置大模型，目前用内置规则回答，常见问题都能答。');
      AI.append('ai', lines.join('\n'), { html: true });
    },

    /* ---------------- 对话 ---------------- */
    append: function (who, text, opts) {
      var o = opts || {};
      var body = document.getElementById('aiBody');
      if (!body) return;
      var div = document.createElement('div');
      div.className = 'ai-msg ' + who;
      var inner = o.html ? text : esc(text).replace(/\n/g, '<br>');
      var tag = '';
      if (who === 'ai' && o.tag) tag = '<div class="ai-tag">' + esc(o.tag) + '</div>';
      div.innerHTML = '<div class="bubble">' + inner + '</div>' + tag;
      body.appendChild(div);
      AI.session.push({ who: who, text: text });
      AI.scrollBottom();
      return div;
    },

    scrollBottom: function () {
      var body = document.getElementById('aiBody');
      if (body) body.scrollTop = body.scrollHeight;
    },

    send: function (preset) {
      var input = document.getElementById('aiInput');
      var q = (preset !== undefined ? preset : (input ? input.value : '')).trim();
      if (!q || AI.busy) return;
      if (input) { input.value = ''; input.style.height = 'auto'; }
      AI.append('me', q);
      AI.busy = true;
      var waiting = AI.append('ai', '<span class="ai-typing">正在查询…</span>', { html: true });

      AI.ask(q).then(function (res) {
        waiting.remove();
        var tag = res.source === 'ai' ? ('由 ' + (res.model || 'AI') + ' 生成' + (res.ms ? ' · ' + res.ms + 'ms' : ''))
          : (res.degraded ? '内置规则回答（AI 暂不可用）' : '内置规则回答');
        AI.append('ai', res.answer, { tag: tag });
        if (res.degraded && res.error) console.warn('AI 降级：', res.error);
      }).catch(function (e) {
        waiting.remove();
        AI.append('ai', '查询失败：' + e.message + '\n可以稍后重试，或直接用页面功能查看。', { tag: '出错' });
      }).then(function () {
        AI.busy = false;
      });
    },

    /* 统一问答入口：服务端模式走后端（可接大模型），单机模式用离线核心 */
    ask: function (question) {
      if (AI.isServer()) {
        return G.Api.post('ai/chat', { question: question }).then(function (r) {
          return { ok: true, answer: r.answer, source: r.source, model: r.model, ms: r.ms, degraded: r.degraded, error: r.error };
        });
      }
      var me = S.currentUser();
      if (!me || !G.AICore) return Promise.reject(new Error('AI 助手不可用'));
      var ins = G.AICore.buildInsight(S.db, me);
      return Promise.resolve({ ok: true, answer: G.AICore.localAnswer(question, ins), source: 'local' });
    },

    /* 一句话填报：返回 {unit, visitors, durationMin, date, time, note} */
    parseForm: function (text) {
      if (AI.isServer()) {
        return G.Api.post('ai/parse', { text: text });
      }
      var today = U.toDateInput(new Date());
      return Promise.resolve({ ok: true, source: 'local', fields: G.AICore.localParse(text, today) });
    },

    /* 审核风险提示 */
    reviewHint: function (recordId) {
      if (AI.isServer()) return G.Api.post('ai/review-hint', { recordId: recordId });
      return Promise.resolve({ ok: true, source: 'local', risks: AI.localRisks(recordId) });
    },

    /* 单机模式下的简易风险规则（服务端模式由 server/ai.js 的 riskRules 提供，更完整） */
    localRisks: function (recordId) {
      var rec = S.record(recordId);
      if (!rec) return ['记录不存在'];
      var out = [];
      var c = G.Rules.computeRecord(rec, S.db.settings);
      if (!c.materials.ok) out.push('材料不齐：' + c.materials.issues.join('；'));
      if (rec.type === 'tour') {
        if (rec.durationMin >= 120) out.push('单次讲解 ' + rec.durationMin + ' 分钟偏长，建议核对现场照片');
        if (rec.visitors >= 150) out.push('参观人数 ' + rec.visitors + ' 人偏多，可核对是否应拆分场次');
        var same = S.records({ userId: rec.userId }).filter(function (r) {
          return r.type === 'tour' && r.date === rec.date && r.id !== rec.id;
        }).length;
        if (same >= 2) out.push('该讲解员当天已有 ' + same + ' 条讲解记录，注意是否重复填报');
      }
      if (rec.type === 'duty') {
        var mins = G.Rules.rawMinutes(rec);
        if (mins >= 300) out.push('单次值班 ' + mins + ' 分钟偏长，建议核对排班与实际在岗情况');
        if (rec.isLastShift && !rec.roomCleared) out.push('当日最后一班尚未完成演示卫生确认');
        if (rec.manual) out.push('本条为补录，须重点核实佐证照片');
      }
      if (rec.type === 'labor' && !rec.cardIssued) out.push('劳动确认卡未确认，不能通过演示审核');
      var owner = S.user(rec.userId);
      if (owner && owner.violationCount) out.push('该讲解员历史违规 ' + owner.violationCount + ' 次' + (owner.warned ? '（已预警）' : '') + '，建议从严核对');
      if (!out.length) out.push('未发现明显风险点，材料与时长均在正常范围');
      return out;
    }
  };

  /* 让 AI 助手感知登录/退出 */
  G.AI = AI;
})(window);