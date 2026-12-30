/* AI 助手模块（服务端）
   · 支持任意 OpenAI 兼容接口：智谱 GLM / 阿里通义千问 / 硅基流动 / DeepSeek / Ollama 本地模型
   · 未配置模型时自动降级为「离线规则问答」，功能开箱可用
   · 只把「当前登录者有权看到的数据」放进提示词；API Key 仅存服务端，绝不回传前端
   · 数据洞察 / 上下文 / 离线问答 / 一句话解析 复用 js/ai-core.js（与前端同一份） */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const repo = require('./repo');
const G = require('./engine').G;
const CORE = G.AICore;

/* ==================================================================
   模型服务商预设（全部走 OpenAI 兼容的 /chat/completions）
   ================================================================== */
const PRESETS = {
  zhipu: {
    label: '智谱 GLM-4-Flash（免费）',
    hint: '免费额度大、响应快；到智谱开放平台注册后创建 API Key 即可',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    needKey: true
  },
  dashscope: {
    label: '阿里云百炼 · 通义千问（有免费额度）',
    hint: 'qwen-flash 等轻量模型免费额度充足，适合本系统问答',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-flash',
    needKey: true
  },
  siliconflow: {
    label: '硅基流动 SiliconFlow（含免费模型）',
    hint: '注册即送额度，可选用 Qwen 系列小模型',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    needKey: true
  },
  ollama: {
    label: 'Ollama 本地模型（完全免费、离线可用）',
    hint: '安装 Ollama 后执行 ollama pull qwen2.5:7b；无需 API Key，数据不出本机',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    needKey: false
  },
  deepseek: {
    label: 'DeepSeek（价格低、效果好）',
    hint: '需充值；接口与 OpenAI 兼容',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    needKey: true
  },
  custom: {
    label: '自定义（任意 OpenAI 兼容接口）',
    hint: '填写到 /v1 为止的接口地址、模型名与 API Key；本地 Ollama 可填 http://localhost:11434/v1',
    baseUrl: '',
    model: '',
    needKey: false
  }
};

const DEFAULTS = {
  enabled: false,
  provider: 'zhipu',
  baseUrl: '',
  model: '',
  apiKey: '',
  temperature: 0.3,
  maxTokens: 800,
  timeoutMs: 25000
};

function configPath(dataDir) { return path.join(dataDir, 'ai-config.json'); }

/* 配置来源：ai-config.json → 环境变量（便于用系统变量注入密钥，不落盘） */
function loadConfig(dataDir) {
  let cfg = Object.assign({}, DEFAULTS);
  try {
    cfg = Object.assign(cfg, JSON.parse(fs.readFileSync(configPath(dataDir), 'utf8')));
  } catch (e) { /* 首次运行没有配置文件 */ }

  const env = process.env;
  if (env.GHS_AI_API_KEY) cfg.apiKey = env.GHS_AI_API_KEY;
  if (env.GHS_AI_BASE_URL) cfg.baseUrl = env.GHS_AI_BASE_URL;
  if (env.GHS_AI_MODEL) cfg.model = env.GHS_AI_MODEL;
  if (env.GHS_AI_PROVIDER) cfg.provider = env.GHS_AI_PROVIDER;
  if (env.GHS_AI_ENABLED === '1') cfg.enabled = true;
  if (env.GHS_AI_DISABLED === '1') cfg.enabled = false;
  /* 常见密钥环境变量自动识别，省去手工配置 */
  if (!cfg.apiKey) {
    if (env.DASHSCOPE_API_KEY) { cfg.apiKey = env.DASHSCOPE_API_KEY; if (!cfg.baseUrl) cfg.provider = 'dashscope'; }
    else if (env.ZHIPU_API_KEY) { cfg.apiKey = env.ZHIPU_API_KEY; if (!cfg.baseUrl) cfg.provider = 'zhipu'; }
    else if (env.DEEPSEEK_API_KEY) { cfg.apiKey = env.DEEPSEEK_API_KEY; if (!cfg.baseUrl) cfg.provider = 'deepseek'; }
    else if (env.SILICONFLOW_API_KEY) { cfg.apiKey = env.SILICONFLOW_API_KEY; if (!cfg.baseUrl) cfg.provider = 'siliconflow'; }
    if (cfg.apiKey && env.GHS_AI_DISABLED !== '1') cfg.enabled = true;
  }

  const preset = PRESETS[cfg.provider] || PRESETS.custom;
  if (!cfg.baseUrl) cfg.baseUrl = preset.baseUrl;
  if (!cfg.model) cfg.model = preset.model;
  cfg.baseUrl = String(cfg.baseUrl || '').replace(/\/+$/, '');
  return cfg;
}

function saveConfig(dataDir, patch) {
  const cur = loadConfig(dataDir);
  const next = Object.assign({}, cur, patch || {});
  if (patch && patch.provider && patch.provider !== cur.provider) {
    const preset = PRESETS[patch.provider] || PRESETS.custom;
    next.baseUrl = patch.baseUrl || preset.baseUrl;
    next.model = patch.model || preset.model;
  }
  next.baseUrl = String(next.baseUrl || '').replace(/\/+$/, '');
  /* 密钥留空表示“不修改”（前端不回填密钥，避免误清空）；clearKey 才真正清除 */
  if (patch && patch.apiKey === '') next.apiKey = cur.apiKey;
  if (patch && patch.clearKey) next.apiKey = '';
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(configPath(dataDir), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function ready(cfg) {
  return !!(cfg && cfg.enabled && cfg.baseUrl && cfg.model
    && (cfg.apiKey || /localhost|127\.0\.0\.1/.test(cfg.baseUrl)));
}

/* 返回给前端的状态：永远不包含 apiKey 本体 */
function status(cfg) {
  const preset = PRESETS[cfg.provider] || PRESETS.custom;
  return {
    enabled: !!cfg.enabled,
    ready: ready(cfg),
    provider: cfg.provider,
    providerLabel: preset.label,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasKey: !!cfg.apiKey,
    temperature: cfg.temperature,
    maxTokens: cfg.maxTokens,
    presets: Object.keys(PRESETS).map(function (k) {
      return {
        key: k, label: PRESETS[k].label, hint: PRESETS[k].hint,
        baseUrl: PRESETS[k].baseUrl, model: PRESETS[k].model, needKey: PRESETS[k].needKey
      };
    }),
    fallback: '未配置模型时使用内置离线规则问答，可回答学时 / 学分 / 排名 / 待办等常见问题'
  };
}

/* ==================================================================
   调用模型（含超时与错误翻译）
   ================================================================== */
async function chat(cfg, messages, opts) {
  const o = opts || {};
  if (!ready(cfg)) return { ok: false, error: 'AI 未配置', code: 'NOT_CONFIGURED' };
  const url = cfg.baseUrl + '/chat/completions';
  const ctl = new AbortController();
  const timer = setTimeout(function () { ctl.abort(); }, cfg.timeoutMs || 25000);
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' },
        cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}),
      body: JSON.stringify({
        model: cfg.model,
        messages: messages,
        temperature: o.temperature === undefined ? cfg.temperature : o.temperature,
        max_tokens: o.maxTokens || cfg.maxTokens,
        stream: false
      }),
      signal: ctl.signal
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text.slice(0, 300);
      try {
        const j = JSON.parse(text);
        msg = (j.error && (j.error.message || j.error.code)) || j.message || msg;
      } catch (e) { }
      const hint = res.status === 401 ? 'API Key 无效或已过期'
        : res.status === 402 ? '账户额度不足'
          : res.status === 404 ? '接口地址或模型名不正确'
            : res.status === 429 ? '请求过于频繁，请稍后再试'
              : '模型服务返回错误';
      return { ok: false, error: hint + '：' + msg, code: 'HTTP_' + res.status, ms: Date.now() - started };
    }
    let data = null;
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: '模型返回内容无法解析', code: 'BAD_JSON' }; }
    const choice = (data.choices && data.choices[0]) || {};
    const content = (choice.message && (choice.message.content || choice.message.reasoning_content)) || '';
    if (!content) return { ok: false, error: '模型没有返回内容', code: 'EMPTY' };
    return { ok: true, text: String(content).trim(), ms: Date.now() - started, model: cfg.model, usage: data.usage || null };
  } catch (e) {
    const msg = (e && e.name === 'AbortError') ? '模型响应超时'
      : (/fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|aborted/.test(String(e && e.message))
        ? '无法连接到模型服务（本地模型请确认已启动；云服务请检查网络与接口地址）'
        : String((e && e.message) || e));
    return { ok: false, error: msg, code: 'NETWORK', ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

async function testConnection(cfg) {
  const r = await chat(cfg, [
    { role: 'system', content: '你是连通性测试助手，只回复四个字：连接正常' },
    { role: 'user', content: '测试' }
  ], { maxTokens: 32, temperature: 0 });
  return r.ok
    ? { ok: true, text: r.text.slice(0, 60), ms: r.ms, model: cfg.model }
    : { ok: false, error: r.error, code: r.code };
}

/* ==================================================================
   提示词
   ================================================================== */
function systemPrompt(ins) {
  return [
    '你是「示例记忆馆讲解员学时学分统计系统（合成演示）」的内置助手，服务对象是示例记忆馆讲解员、演示管理员与指导老师。',
    '要求：',
    '1) 只能依据下面【系统数据】回答，不得编造数字；数据中没有的信息就回答“系统里没有这项数据”。',
    '2) 用简体中文回答，直接给结论，必要时分点，最多 8 行，不要重复问题。',
    '3) 提到学时时必须区分“原始学时（评优口径）”与“上报学时（学分口径）”。',
    '4) 不要输出他人学号等隐私信息（提问人是管理员时可用学号定位人员，但不要罗列全班学号）。',
    '5) 制度类问题以给出的规则为准；不确定时建议用户查看“通用示例规则”页面。',
    '6) 可以顺带给出下一步操作建议（例如：去“我的记录”补传材料）。',
    '',
    '【系统数据】',
    CORE.contextText(ins)
  ].join('\n');
}

/* ==================================================================
   能力一：自然语言问答
   ================================================================== */
async function ask(db, viewer, question, cfg) {
  const ins = CORE.buildInsight(repo.buildFull(db), viewer);
  const q = String(question || '').trim();
  if (!q) return { ok: false, error: '请输入问题' };
  if (q.length > 500) return { ok: false, error: '问题过长，请精简到 500 字以内' };

  if (ready(cfg)) {
    const r = await chat(cfg, [
      { role: 'system', content: systemPrompt(ins) },
      { role: 'user', content: q }
    ], { maxTokens: Math.max(cfg.maxTokens, 600) });
    if (r.ok) return { ok: true, source: 'ai', answer: r.text, model: cfg.model, ms: r.ms };
    /* 模型不可用时自动降级，保证用户仍拿到答案 */
    return {
      ok: true, source: 'local', degraded: true, error: r.error,
      answer: CORE.localAnswer(q, ins) + '\n\n（提示：AI 模型暂时不可用：' + r.error + '，以上为系统内置规则回答）'
    };
  }
  return { ok: true, source: 'local', answer: CORE.localAnswer(q, ins) };
}

/* ==================================================================
   能力二：一句话填报（解析成表单字段）
   ================================================================== */
function extractJson(text) {
  const m = /\{[\s\S]*\}/.exec(String(text || ''));
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch (e) { return null; }
}

async function parseForm(db, viewer, text, cfg, today) {
  const t = String(text || '').trim();
  if (t.length < 4) {
    return { ok: false, error: '请用一句话描述这次讲解，例如：今天上午十点给河港小学（虚构） 15 人讲了 50 分钟' };
  }
  const fallback = CORE.localParse(t, today);

  if (ready(cfg)) {
    const prompt = [
      '把下面这句话解析成「讲解任务」表单字段，只输出 JSON，不要任何解释。',
      '字段：unit（参观单位，字符串）、visitors（参观人数，整数）、durationMin（实际讲解时长，分钟，整数）、',
      'date（日期 YYYY-MM-DD）、time（讲解开始时间 HH:MM，24 小时制）、note（备注，字符串）。',
      '无法确定的字段填 null。今天是 ' + today + '，“昨天”是 ' + CORE.shiftDate(today, -1) + '，“前天”是 ' + CORE.shiftDate(today, -2) + '。',
      '句子：' + t
    ].join('\n');
    const r = await chat(cfg, [
      { role: 'system', content: '你是表单解析器，只输出合法 JSON。' },
      { role: 'user', content: prompt }
    ], { maxTokens: 300, temperature: 0 });
    if (r.ok) {
      const json = extractJson(r.text);
      if (json) {
        return {
          ok: true, source: 'ai', model: cfg.model,
          fields: {
            unit: json.unit || fallback.unit,
            visitors: json.visitors || fallback.visitors,
            durationMin: json.durationMin || fallback.durationMin,
            date: json.date || fallback.date,
            time: json.time || fallback.time,
            note: json.note || fallback.note
          }
        };
      }
      return { ok: true, source: 'local', degraded: true, error: 'AI 返回内容不是有效 JSON', fields: fallback };
    }
    return { ok: true, source: 'local', degraded: true, error: r.error, fields: fallback };
  }
  return { ok: true, source: 'local', fields: fallback };
}

/* ==================================================================
   能力三：审核风险提示（确定性规则 + 模型综合判断）
   ================================================================== */
function riskRules(db, rec) {
  const out = [];
  const settings = repo.getSettings(db);
  const c = G.Rules.computeRecord(rec, settings);
  if (!c.materials.ok) out.push('材料不齐：' + c.materials.issues.join('；'));

  if (rec.type === 'tour') {
    if (rec.durationMin >= 120) out.push('单次讲解 ' + rec.durationMin + ' 分钟偏长，建议核对现场照片与时间');
    if (rec.durationMin <= 15) out.push('讲解时长仅 ' + rec.durationMin + ' 分钟，注意是否达到可认定标准');
    if (rec.visitors >= 150) out.push('参观人数 ' + rec.visitors + ' 人偏多，可核对是否应拆分场次');
    if (!(rec.photos || []).some(function (p) { return p.kind === 'signin'; }) && rec.hasVisitorSign) {
      out.push('未上传签到表照片，仅勾选“管理员核验”，需人工确认访客签到记录');
    }
    const sameDay = db.prepare('SELECT COUNT(*) n FROM tour_records WHERE user_id = ? AND tour_date = ? AND id <> ?')
      .get(rec.userId, rec.date, rec.id).n;
    if (sameDay >= 3) out.push('该讲解员当天已有 ' + sameDay + ' 条讲解记录，注意是否重复填报');
    const sameUnit = db.prepare('SELECT COUNT(*) n FROM tour_records WHERE user_id = ? AND unit_name = ? AND tour_date = ? AND id <> ?')
      .get(rec.userId, rec.unit, rec.date, rec.id).n;
    if (sameUnit >= 1) out.push('同一天同一参观单位存在多条记录，请核对是否应合并');
  }
  if (rec.type === 'duty') {
    const mins = G.Rules.rawMinutes(rec);
    if (mins >= 300) out.push('单次值班 ' + mins + ' 分钟偏长，建议核对排班与实际在岗情况');
    if (mins <= 30) out.push('值班时长仅 ' + mins + ' 分钟，注意是否满足实际值班要求');
    if (rec.isLastShift && !rec.roomCleared) out.push('当日最后一班尚未完成演示卫生确认');
    if (rec.manual) out.push('本条为补录，须重点核实佐证照片与实际情况');
  }
  if (rec.type === 'labor') {
    if (!rec.cardIssued) out.push('劳动确认卡未确认，不能通过演示审核');
    if (rec.durationMin >= 240) out.push('劳动时长 ' + rec.durationMin + ' 分钟偏长，建议核对现场照片');
  }
  const u = db.prepare('SELECT violation_count, warned FROM users WHERE id = ?').get(rec.userId);
  if (u && u.violation_count) out.push('该讲解员历史违规 ' + u.violation_count + ' 次' + (u.warned ? '（已预警）' : '') + '，建议从严核对');
  if (!out.length) out.push('未发现明显风险点，材料与时长均在正常范围');
  return out;
}

async function reviewHint(db, viewer, recordId, cfg) {
  if (viewer.role !== 'admin' && viewer.role !== 'teacher') return { ok: false, error: '仅管理员可查看审核提示' };
  const rec = repo.getRecord(db, recordId);
  if (!rec) return { ok: false, error: '记录不存在' };
  const risks = riskRules(db, rec);
  const owner = repo.getUser(db, rec.userId) || {};
  const settings = repo.getSettings(db);
  const totals = G.Rules.userStats(repo.buildFull(db), rec.userId, settings);

  const detail = [
    '记录类型：' + G.Rules.TYPE_TEXT[rec.type],
    '填报人：' + owner.name + '（历史违规 ' + (owner.violationCount || 0) + ' 次）',
    '日期：' + rec.date,
    rec.type === 'duty'
      ? '签到签退：' + G.Util.fmtTime(rec.checkIn) + ' ~ ' + G.Util.fmtTime(rec.checkOut) + '，实际 ' + G.Util.dur(G.Rules.rawMinutes(rec))
      : rec.type === 'tour'
        ? '参观单位：' + rec.unit + '，' + rec.visitors + ' 人，讲解 ' + rec.durationMin + ' 分钟'
        : '公益劳动：' + (rec.activityTitle || '') + '，' + rec.durationMin + ' 分钟，劳动确认卡' + (rec.cardIssued ? '已办理' : '未办理'),
    '佐证材料：' + ((rec.photos || []).map(function (p) { return p.name; }).join('、') || '无'),
    '该讲解员累计讲解分 ' + totals.points + '，累计值班学时 ' + totals.dutyHours,
    '规则提示：' + risks.join('；')
  ].join('\n');

  if (!ready(cfg)) return { ok: true, source: 'local', risks: risks };

  const r = await chat(cfg, [
    { role: 'system', content: '你是虚构合成演示的学时审核助手。依据给出的示例记录与规则提示，用简体中文给出演示建议：先一句话结论（可计入 / 需补材料 / 建议驳回 / 建议标记示例违规），再列 2-3 条核查要点。不超过 6 行，不要编造信息，且必须声明内容为虚构演示。' },
    { role: 'user', content: detail }
  ], { maxTokens: 320, temperature: 0.2 });
  if (!r.ok) return { ok: true, source: 'local', degraded: true, error: r.error, risks: risks };
  return { ok: true, source: 'ai', model: cfg.model, advice: r.text, risks: risks };
}

module.exports = {
  PRESETS,
  DEFAULTS,
  loadConfig,
  saveConfig,
  status,
  ready,
  chat,
  testConnection,
  ask,
  parseForm,
  reviewHint,
  riskRules,
  /* 与前端共享的纯逻辑（转发自 js/ai-core.js） */
  buildInsight: CORE.buildInsight,
  contextText: CORE.contextText,
  localAnswer: CORE.localAnswer,
  localParse: CORE.localParse,
  QUICK_QUESTIONS: CORE.QUICK_QUESTIONS
};