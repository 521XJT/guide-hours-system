/* REST 接口：全部写操作在服务端做权限校验、业务校验、统计重算与留痕 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const repo = require('./repo');
const auth = require('./auth');
const { PHOTO_DIR, DATA_DIR } = require('./db');
const ai = require('./ai');
const { uid, nowIso, readJson, readBody, sendJson, sendError, sha256, round, nz } = require('./util');
const G = require('./engine').G;

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };

function httpError(status, message) {
  return Object.assign(new Error(message), { statusCode: status });
}

/* ==================================================================
   主分发
   ================================================================== */
async function handle(req, res, ctx) {
  const db = ctx.db;
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method.toUpperCase();
  const seg = p.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString();

  if (p === '/api/health') {
    return sendJson(res, 200, { ok: true, mode: 'server', time: nowIso(), users: repo.listUsers(db).length });
  }

  /* ---------- 公开：登录页账号列表（正式部署可设 GHS_HIDE_ACCOUNTS=1 关闭） ---------- */
  if (p === '/api/accounts' && method === 'GET') {
    if (process.env.GHS_HIDE_ACCOUNTS === '1') return sendJson(res, 200, { ok: true, accounts: [] });
    return sendJson(res, 200, {
      ok: true,
      accounts: repo.listUsers(db).map(function (u) {
        return {
          id: u.id, name: u.name, role: u.role, title: u.title, studentId: u.studentId,
          trainingCompleted: u.trainingCompleted, violationCount: u.violationCount
        };
      })
    });
  }

  /* ---------- 登录 ---------- */
  if (p === '/api/login' && method === 'POST') {
    const body = await readJson(req);
    const row = body.userId
      ? repo.userRowFull(db, String(body.userId))
      : db.prepare('SELECT * FROM users WHERE student_id = ? OR name = ?').get(nz(String(body.account || '')), nz(String(body.account || '')));
    if (!row || row.status !== 'active' || !auth.verifyPassword(body.password, row.password_hash)) {
      repo.log(db, '登录失败', '账号或密码错误：' + (body.userId || body.account || ''), null, ip);
      return sendError(res, 401, '账号或密码错误');
    }
    const session = auth.createSession(db, row.id);
    repo.log(db, '登录', row.name + ' 登录系统', { id: row.id, name: row.name }, ip);
    const user = repo.getUser(db, row.id);
    return sendJson(res, 200, {
      ok: true, token: session.token, expiresAt: session.expiresAt,
      user: user, snapshot: repo.snapshot(db, user)
    }, { 'Set-Cookie': auth.cookieHeader(session.token) });
  }

  /* ---------- 以下全部需要登录 ---------- */
  const token = auth.tokenOf(req);
  const sessionRow = auth.sessionUser(db, token);
  if (!sessionRow) return sendError(res, 401, '未登录或登录已过期');
  const me = repo.getUser(db, sessionRow.id);
  const isPriv = me.role === 'admin' || me.role === 'teacher';
  const isAdmin = me.role === 'admin';
  const actor = { id: me.id, name: me.name };
  const ok = function (extra) {
    return sendJson(res, 200, Object.assign({ ok: true, snapshot: repo.snapshot(db, me) }, extra || {}));
  };
  const needAdmin = function () { if (!isAdmin) throw httpError(403, '仅管理员可执行该操作'); };
  const needPriv = function () { if (!isPriv) throw httpError(403, '无权限执行该操作'); };

  if (p === '/api/logout' && method === 'POST') {
    auth.dropSession(db, token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookieHeader() });
  }
  if (p === '/api/snapshot' && method === 'GET') return ok();

  /* ---------- 照片 ---------- */
  if (p === '/api/photos' && method === 'POST') {
    const buf = await readBody(req);
    if (!buf.length) return sendError(res, 400, '照片内容为空');
    const mime = String(req.headers['x-mime'] || 'image/jpeg');
    const kind = String(req.headers['x-kind'] || 'proof');
    const hash = sha256(buf);
    const file = hash + '.' + (EXT[mime] || 'jpg');
    fs.mkdirSync(PHOTO_DIR, { recursive: true });
    if (!fs.existsSync(path.join(PHOTO_DIR, file))) fs.writeFileSync(path.join(PHOTO_DIR, file), buf);
    const id = uid('img');
    repo.addAttachment(db, me.id, id, kind, file, mime, buf.length, hash);
    return sendJson(res, 200, { ok: true, id: id, url: '/api/photo/' + id, sha256: hash, size: buf.length });
  }

  if (seg[0] === 'photo' && method === 'GET') {
    const att = repo.attachmentById(db, seg[1]);
    if (!att) return sendError(res, 404, '照片不存在');
    if (!canSeePhoto(db, att, me)) return sendError(res, 403, '无权查看该照片');
    const file = att.file_path ? path.join(PHOTO_DIR, path.basename(att.file_path)) : '';
    if (!file || !fs.existsSync(file)) return sendError(res, 404, '照片文件已丢失');
    const data = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': att.mime || 'image/jpeg',
      'Content-Length': data.length,
      'Cache-Control': 'private, max-age=600',
      'X-Content-SHA256': att.sha256 || ''
    });
    return res.end(data);
  }

  /* ---------- 记录 ---------- */
  if (p === '/api/records' && method === 'POST') {
    const rec = (await readJson(req)).record;
    if (!rec || !rec.type) return sendError(res, 400, '缺少记录内容');
    validateCreate(db, me, rec);
    rec.id = rec.id || uid('rec');
    rec.userId = me.id;
    rec.createdAt = rec.createdAt || nowIso();
    rec.semester = rec.semester || repo.getSettings(db).currentSemester;
    repo.insertRecord(db, rec, me.id);
    afterCreate(db, me, rec);
    repo.log(db, '填报' + G.Rules.TYPE_TEXT[rec.type], describe(rec), actor, ip, { type: rec.type, id: rec.id });
    return ok({ id: rec.id });
  }

  if (seg[0] === 'records' && seg[1] === 'bulk-approve' && method === 'POST') {
    needAdmin();
    const ids = (await readJson(req)).ids || [];
    let n = 0, skipped = 0;
    ids.forEach(function (id) {
      const rec = repo.getRecord(db, id);
      if (!rec || rec.status !== 'pending' || rec.violation || !G.Rules.materialsOf(rec).ok) { skipped++; return; }
      repo.updateRecordRow(db, id, { __type: rec.type, status: 'approved', reviewedBy: me.id, reviewedAt: nowIso(), reviewNote: '批量审核通过（材料齐全）' });
      repo.addMessage(db, rec.userId, {
        cat: 'audit', title: '记录审核通过',
        body: G.Rules.TYPE_TEXT[rec.type] + '（' + (rec.date || '') + '）已通过审核并计入学时。', link: '#/mine'
      });
      n++;
    });
    repo.log(db, '批量审核通过', '通过 ' + n + ' 条，跳过 ' + skipped + ' 条', actor, ip);
    return ok({ approved: n, skipped: skipped });
  }

  if (seg[0] === 'records' && seg[1] && method === 'PATCH') {
    const rec = repo.getRecord(db, seg[1]);
    if (!rec) return sendError(res, 404, '记录不存在');
    const patch = (await readJson(req)).patch || {};
    applyRecordPatch(db, me, rec, patch, ip);
    return ok();
  }

  if (seg[0] === 'records' && seg[1] && method === 'DELETE') {
    const rec = repo.getRecord(db, seg[1]);
    if (!rec) return sendError(res, 404, '记录不存在');
    if (!isAdmin && rec.userId !== me.id) throw httpError(403, '只能删除自己的记录');
    if (!isAdmin && rec.status !== 'pending') throw httpError(403, '已审核的记录不能删除，请联系管理员');
    repo.deleteRecord(db, rec.id);
    repo.log(db, '删除记录', G.Rules.TYPE_TEXT[rec.type] + ' ' + (rec.date || ''), actor, ip, { type: rec.type, id: rec.id });
    return ok();
  }

  /* ---------- 公益劳动活动与报名 ---------- */
  if (p === '/api/activities' && method === 'POST') {
    needAdmin();
    const a = (await readJson(req)).activity || {};
    if (!a.title) return sendError(res, 400, '请填写活动名称');
    if (!a.date) return sendError(res, 400, '请选择活动日期');
    const maxCap = Number(repo.getSettings(db).laborMaxPerActivity) || 4;
    const cap = Math.min(maxCap, Math.max(1, Number(a.capacity) || maxCap));
    const id = a.id || uid('act');
    db.prepare(`INSERT INTO labor_activities (id,semester_code,title,activity_date,capacity,description,closed,created_by,created_at)
        VALUES (?,?,?,?,?,?,0,?,?)`)
      .run(nz(id), nz(a.semester || repo.getSettings(db).currentSemester), nz(a.title), nz(a.date),
        nz(cap), nz(a.desc || ''), nz(me.id), nz(nowIso()));
    repo.notifyRole(db, 'guide', { cat: 'labor', title: '公益劳动活动报名通知', body: a.title + '（' + a.date + '，限 ' + cap + ' 人）现已开放报名，请在“公益劳动”页报名。', link: '#/labor' });
    repo.log(db, '发布公益劳动活动', a.title + '（' + a.date + '，限 ' + cap + ' 人）', actor, ip);
    return ok({ id: id });
  }

  if (seg[0] === 'activities' && seg[1] && method === 'PATCH') {
    const a = db.prepare('SELECT * FROM labor_activities WHERE id = ?').get(seg[1]);
    if (!a) return sendError(res, 404, '活动不存在');
    needAdmin();
    db.prepare('UPDATE labor_activities SET closed = ? WHERE id = ?').run(nz(!!(await readJson(req)).closed), nz(a.id));
    return ok();
  }

  if (seg[0] === 'activities' && seg[1] && method === 'DELETE') {
    needAdmin();
    const a = db.prepare('SELECT * FROM labor_activities WHERE id = ?').get(seg[1]);
    if (!a) return sendError(res, 404, '活动不存在');
    db.prepare('DELETE FROM labor_signups WHERE activity_id = ?').run(nz(a.id));
    db.prepare('DELETE FROM labor_activities WHERE id = ?').run(nz(a.id));
    repo.log(db, '删除公益劳动活动', a.title, actor, ip);
    return ok();
  }

  if (seg[0] === 'activities' && seg[1] && seg[2] === 'signup' && method === 'POST') {
    const act = db.prepare('SELECT * FROM labor_activities WHERE id = ?').get(seg[1]);
    if (!act) return sendError(res, 404, '活动不存在');
    if (act.closed) return sendError(res, 400, '活动已结束');
    if (me.role !== 'guide') throw httpError(403, '仅讲解员可报名');
    if (!me.trainingCompleted) throw httpError(403, '未完成岗前培训，不能报名');
    const n = db.prepare('SELECT COUNT(*) AS n FROM labor_signups WHERE activity_id = ?').get(act.id).n;
    if (n >= act.capacity) return sendError(res, 400, '报名人数已满（上限 ' + act.capacity + ' 人）');
    try {
      db.prepare('INSERT INTO labor_signups (id,activity_id,user_id,signed_at) VALUES (?,?,?,?)')
        .run(nz(uid('sgn')), nz(act.id), nz(me.id), nz(nowIso()));
    } catch (e) {
      return sendError(res, 400, '你已报名该活动');
    }
    repo.addMessage(db, me.id, { cat: 'labor', title: '公益劳动报名成功', body: act.title + '（' + act.activity_date + '），请按时参加并在劳动结束后提交记录与照片。', link: '#/labor' });
    repo.log(db, '报名公益劳动', act.title, actor, ip);
    return ok();
  }

  if (seg[0] === 'activities' && seg[1] && seg[2] === 'signup' && method === 'DELETE') {
    db.prepare('DELETE FROM labor_signups WHERE activity_id = ? AND user_id = ?').run(nz(seg[1]), nz(me.id));
    return ok();
  }

  /* ---------- 值班排班 ---------- */
  if (p === '/api/shifts' && method === 'POST') {
    needAdmin();
    const s = (await readJson(req)).shift || {};
    if (!s.date || !s.userId) return sendError(res, 400, '请选择日期与讲解员');
    const id = s.id || uid('shf');
    db.prepare('INSERT INTO shift_schedules (id,semester_code,duty_date,start_time,end_time,user_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(nz(id), nz(s.semester || repo.getSettings(db).currentSemester), nz(s.date), nz(s.start || '09:00'),
        nz(s.end || '12:00'), nz(s.userId), nz(me.id), nz(nowIso()));
    repo.addMessage(db, s.userId, { cat: 'system', title: '新的值班安排', body: '你被安排在 ' + s.date + ' ' + (s.start || '09:00') + '-' + (s.end || '12:00') + ' 值班，请提前 10 分钟到岗并线上签到。', link: '#/duty' });
    repo.log(db, '新增值班排班', s.date + ' ' + (s.start || '') + '-' + (s.end || '') + ' · ' + ((repo.getUser(db, s.userId) || {}).name || ''), actor, ip);
    return ok({ id: id });
  }

  if (seg[0] === 'shifts' && seg[1] && seg[2] === 'notify' && method === 'POST') {
    needAdmin();
    const s = db.prepare('SELECT * FROM shift_schedules WHERE id = ?').get(seg[1]);
    if (!s) return sendError(res, 404, '排班不存在');
    repo.addMessage(db, s.user_id, { cat: 'system', title: '值班提醒', body: '请于 ' + s.duty_date + ' ' + s.start_time + '-' + s.end_time + ' 到示例记忆馆值班室值班，并线上签到。', link: '#/duty' });
    return ok();
  }

  if (seg[0] === 'shifts' && seg[1] && method === 'DELETE') {
    needAdmin();
    db.prepare('DELETE FROM shift_schedules WHERE id = ?').run(nz(seg[1]));
    return ok();
  }

  /* ---------- 异议与申诉 ---------- */
  if (p === '/api/disputes' && method === 'POST') {
    const body = await readJson(req);
    const rec = repo.getRecord(db, body.recordId);
    if (!rec) return sendError(res, 404, '记录不存在');
    if (!body.reason || String(body.reason).trim().length < 5) return sendError(res, 400, '请填写不少于 5 个字的理由说明');
    if (body.kind === 'objection' && rec.userId === me.id) return sendError(res, 400, '不能对自己的记录提交异议，如需更正请提交申诉');
    if (body.kind === 'appeal' && rec.userId !== me.id) throw httpError(403, '只能对本人记录提交申诉');
    const id = uid('dsp');
    db.prepare(`INSERT INTO disputes (id,kind,record_type,record_id,submitter_id,reason,status,created_at)
        VALUES (?,?,?,?,?,?,'open',?)`)
      .run(nz(id), nz(body.kind === 'appeal' ? 'appeal' : 'objection'), nz(rec.type), nz(rec.id),
        nz(me.id), nz(String(body.reason).trim()), nz(nowIso()));
    repo.attachPhotos(db, 'dispute', id, body.photos || [], me.id);
    repo.notifyRole(db, 'admin', {
      cat: 'dispute', title: body.kind === 'appeal' ? '新的学时申诉' : '新的记录异议',
      body: me.name + ' 对 ' + ((repo.getUser(db, rec.userId) || {}).name || '') + ' 的' + G.Rules.TYPE_TEXT[rec.type]
        + '记录（' + (rec.date || '') + '）提交了' + (body.kind === 'appeal' ? '申诉' : '异议') + '，请核实处理。',
      link: '#/disputes'
    });
    repo.addMessage(db, rec.userId, {
      cat: 'dispute', title: body.kind === 'appeal' ? '你的申诉已受理' : '你的记录被提交异议',
      body: String(body.reason).slice(0, 60) + '（提交人：' + me.name + '），管理员将核实处理。', link: '#/mine'
    });
    repo.log(db, body.kind === 'appeal' ? '提交学时申诉' : '提交记录异议',
      G.Rules.TYPE_TEXT[rec.type] + ' ' + (rec.date || ''), actor, ip, { type: rec.type, id: rec.id });
    return ok({ id: id });
  }

  if (seg[0] === 'disputes' && seg[1] && seg[2] === 'handle' && method === 'POST') {
    needAdmin();
    const d = db.prepare('SELECT * FROM disputes WHERE id = ?').get(seg[1]);
    if (!d) return sendError(res, 404, '异议不存在');
    const body = await readJson(req);
    const note = String(body.note || '').trim();
    if (note.length < 5) return sendError(res, 400, '请填写处理说明（不少于 5 个字）');
    const rec = d.record_id ? repo.getRecord(db, d.record_id) : null;
    const result = String(body.result || 'keep');
    if (result === 'violation' && !rec) return sendError(res, 400, '关联记录不存在，无法标记违规');
    if (result === 'violation' && note.length < 6) return sendError(res, 400, '请填写违规事实说明（不少于 6 个字）');
    const settings = repo.getSettings(db);

    if (rec && result === 'adjust') {
      const patch = { __type: rec.type, reviewedBy: me.id, reviewedAt: nowIso(), reviewNote: '异议处理：' + note, status: 'approved' };
      const newMin = Number(body.minutes);
      if (newMin > 0) {
        if (rec.type === 'duty') {
          patch.checkOut = new Date(new Date(rec.checkIn).getTime() + newMin * 60000).toISOString();
          const merged = Object.assign({}, rec, patch);
          patch.minutes = Math.round(G.Rules.rawMinutes(merged));
          patch.rawHours = repo.cacheHours(db, merged).rawHours;
        } else {
          patch.durationMin = newMin;
          patch.rawHours = repo.cacheHours(db, Object.assign({}, rec, patch)).rawHours;
        }
      }
      repo.updateRecordRow(db, rec.id, patch);
    }
    if (rec && result === 'violation') {
      repo.updateRecordRow(db, rec.id, {
        __type: rec.type, violation: 1, status: 'approved',
        reviewedBy: me.id, reviewedAt: nowIso(), reviewNote: note
      });
      repo.refreshViolations(db);
      const u = repo.getUser(db, rec.userId);
      repo.addMessage(db, rec.userId, {
        cat: 'warn', title: '记录被认定违规，学时学分已取消',
        body: note + '。当前累计违规 ' + u.violationCount + ' 次' + (u.warned ? '，已触发违规预警，取消本学期评优资格' : '') + '。',
        link: '#/mine'
      });
    }

    const resultText = { keep: '维持原认定，异议/申诉不成立', adjust: '已核实并调整记录后维持认定', violation: '认定违规，取消该条学时学分并记违规 1 次' }[result] || '已处理';
    db.prepare('UPDATE disputes SET status=?, result=?, result_text=?, handle_note=?, handled_by=?, handled_at=? WHERE id=?')
      .run('closed', result, resultText, note, me.id, nowIso(), d.id);
    repo.addMessage(db, d.submitter_id, { cat: 'dispute', title: '你提交的' + (d.kind === 'appeal' ? '申诉' : '异议') + '已处理', body: '处理结论：' + resultText + '。' + note, link: '#/disputes?status=closed' });
    if (rec && rec.userId !== d.submitter_id) {
      repo.addMessage(db, rec.userId, { cat: 'dispute', title: '你的一条记录被核实处理', body: '结论：' + resultText + '。' + note, link: '#/mine' });
    }
    repo.log(db, '处理' + (d.kind === 'appeal' ? '申诉' : '异议'), resultText + '：' + note, actor, ip);
    return ok();
  }

  /* ---------- 消息 ---------- */
  if (p === '/api/messages/read' && method === 'POST') {
    const id = (await readJson(req)).id;
    db.prepare('UPDATE messages SET is_read = 1 WHERE id = ? AND user_id = ?').run(nz(id), nz(me.id));
    return ok();
  }
  if (p === '/api/messages/read-all' && method === 'POST') {
    db.prepare('UPDATE messages SET is_read = 1 WHERE user_id = ?').run(nz(me.id));
    return ok();
  }

  /* ---------- 人员 ---------- */
  if (p === '/api/users' && method === 'POST') {
    needAdmin();
    const u = (await readJson(req)).user || {};
    if (!u.name || !u.studentId) return sendError(res, 400, '请填写姓名与学号');
    if (db.prepare('SELECT id FROM users WHERE student_id = ?').get(nz(u.studentId))) return sendError(res, 400, '该学号已存在');
    if (!u.password || String(u.password).length < 8) return sendError(res, 400, '请设置至少 8 位演示口令');
    const id = uid('u');
    repo.insertUser(db, {
      id: id, name: u.name, studentId: u.studentId, role: 'guide', title: '示例记忆馆讲解员（虚构）',
      passwordHash: auth.hashPassword(String(u.password)),
      trainingCompleted: !!u.trainingCompleted, trainingAt: u.trainingCompleted ? nowIso() : null,
      joinSemester: u.joinSemester || repo.getSettings(db).currentSemester, createdAt: nowIso()
    });
    repo.addMessage(db, id, {
      cat: 'training', title: u.trainingCompleted ? '欢迎加入示例记忆馆讲解员团队' : '请完成岗前培训',
      body: u.trainingCompleted ? '你的填报权限已开通，可开始提交值班与讲解任务。' : '请参加岗前培训并通过考核，由演示管理员确认后即可填报任务。',
      link: '#/dashboard'
    });
    repo.log(db, '新增讲解员', u.name + '（' + u.studentId + '）', actor, ip);
    return ok({ id: id });
  }

  if (seg[0] === 'users' && seg[1] && method === 'PATCH') {
    needAdmin();
    const u = repo.userRowFull(db, seg[1]);
    if (!u) return sendError(res, 404, '用户不存在');
    const body = await readJson(req);
    if (body.trainingCompleted !== undefined) {
      repo.setTraining(db, u.id, !!body.trainingCompleted);
      repo.addMessage(db, u.id, {
        cat: 'training', title: body.trainingCompleted ? '岗前培训已完成，填报权限已开通' : '岗前培训状态被取消',
        body: body.trainingCompleted ? '你已通过岗前培训考核，现在可以提交值班与讲解任务记录。' : '管理员取消了你的岗前培训状态，填报功能已暂停，请联系演示管理员。',
        link: '#/dashboard'
      });
      repo.log(db, body.trainingCompleted ? '确认岗前培训' : '取消岗前培训', u.name, actor, ip);
    }
    if (body.password) repo.updateUserName(db, u.id, { passwordHash: auth.hashPassword(body.password) });
    return ok();
  }

  /* ---------- 规则参数与学期 ---------- */
  if (p === '/api/settings' && method === 'PATCH') {
    needAdmin();
    const patch = (await readJson(req)).settings || {};
    const allow = ['minutesPerHour', 'dutyBaseHours', 'tourPoint', 'pointsThreshold', 'doubleScope', 'pointsScope',
      'hoursPerCredit', 'creditCapSemester', 'creditCapTotal', 'creditNeedDutyHours', 'laborCountsInReport',
      'laborMaxPerActivity', 'warningViolationCount'];
    const clean = {};
    Object.keys(patch).forEach(function (k) { if (allow.indexOf(k) >= 0) clean[k] = patch[k]; });
    repo.saveSettings(db, clean, me.id);
    repo.refreshViolations(db);
    repo.log(db, '修改规则参数', Object.keys(clean).map(function (k) { return k + '=' + clean[k]; }).join('，'), actor, ip);
    return ok();
  }

  if (p === '/api/settings/reset' && method === 'POST') {
    needAdmin();
    db.prepare('DELETE FROM rule_settings').run();
    repo.saveSettings(db, G.Rules.DEFAULT_SETTINGS, me.id);
    repo.log(db, '恢复默认规则参数', '按合成演示规则 demo-1.0 默认值重置', actor, ip);
    return ok();
  }

  if (p === '/api/semesters' && method === 'POST') {
    needAdmin();
    const code = String((await readJson(req)).code || '');
    if (!/^\d{4}-\d{4}-[12]$/.test(code)) return sendError(res, 400, '学期格式不正确，示例：2027-2028-1');
    repo.ensureSemester(db, code);
    repo.log(db, '新增学期', code, actor, ip);
    return ok();
  }

  if (seg[0] === 'semesters' && seg[1] && method === 'PATCH') {
    const body = await readJson(req);
    const code = seg[1];
    if (body.isCurrent !== undefined) {
      needAdmin();
      db.prepare('UPDATE semesters SET is_current = 0').run();
      db.prepare('UPDATE semesters SET is_current = 1 WHERE code = ?').run(nz(code));
      repo.log(db, '切换当前学期', code, actor, ip);
    }
    if (body.confirmed !== undefined) {
      needPriv();
      db.prepare('UPDATE semesters SET confirmed = ?, confirmed_by = ?, confirmed_at = ? WHERE code = ?')
        .run(nz(body.confirmed ? 1 : 0), nz(body.confirmed ? me.id : null), nz(body.confirmed ? nowIso() : null), nz(code));
      repo.notifyRole(db, 'admin', { cat: 'semester', title: '学期学分结果状态变更', body: code + ' 的学分结果' + (body.confirmed ? '已确认归档' : '已撤销确认') + '。', link: '#/reports' });
      repo.log(db, body.confirmed ? '确认学期学分结果' : '撤销学期确认', code, actor, ip);
    }
    return ok();
  }

  /* ---------- 管理工具与报表 ---------- */
  if (p === '/api/audit' && method === 'GET') {
    needPriv();
    return sendJson(res, 200, { ok: true, logs: repo.listLogs(db, Number(url.searchParams.get('limit')) || 300) });
  }
  if (p === '/api/admin/reset' && method === 'POST') {
    needAdmin();
    require('./db').reset(db);
    return ok();
  }
  if (p === '/api/admin/clear-photos' && method === 'POST') {
    needAdmin();
    try {
      fs.readdirSync(PHOTO_DIR).forEach(function (f) { fs.unlinkSync(path.join(PHOTO_DIR, f)); });
    } catch (e) { /* 目录为空 */ }
    db.prepare('DELETE FROM attachments').run();
    repo.log(db, '清空照片库', '全部佐证照片已删除', actor, ip);
    return ok();
  }
  if (p === '/api/export' && method === 'GET') {
    needPriv();
    return exportReport(db, res, url.searchParams, me);
  }

  /* ---------- AI 助手 ---------- */
  if (p === '/api/ai/status' && method === 'GET') {
    const st = ai.status(ai.loadConfig(DATA_DIR));
    st.quickQuestions = ai.QUICK_QUESTIONS[me.role] || ai.QUICK_QUESTIONS.guide;
    return sendJson(res, 200, { ok: true, ai: st });
  }

  if (p === '/api/ai/config' && method === 'POST') {
    needAdmin();
    const body = (await readJson(req)).config || {};
    const allow = ['enabled', 'provider', 'baseUrl', 'model', 'apiKey', 'temperature', 'maxTokens', 'clearKey'];
    const patch = {};
    Object.keys(body).forEach(function (k) { if (allow.indexOf(k) >= 0) patch[k] = body[k]; });
    if (patch.baseUrl) patch.baseUrl = String(patch.baseUrl).trim();
    if (patch.model) patch.model = String(patch.model).trim();
    const cfg = ai.saveConfig(DATA_DIR, patch);
    repo.log(db, '修改 AI 助手配置',
      '服务商=' + cfg.provider + '，模型=' + cfg.model + '，状态=' + (cfg.enabled ? '启用' : '停用')
      + '，密钥=' + (cfg.apiKey ? '已配置' : '未配置'), actor, ip);
    const st = ai.status(cfg);
    st.quickQuestions = ai.QUICK_QUESTIONS[me.role] || ai.QUICK_QUESTIONS.guide;
    return sendJson(res, 200, { ok: true, ai: st });
  }

  if (p === '/api/ai/test' && method === 'POST') {
    needAdmin();
    const cfg = ai.loadConfig(DATA_DIR);
    const r = await ai.testConnection(cfg);
    repo.log(db, '测试 AI 连接', (r.ok ? '成功' : '失败') + '：' + cfg.provider + ' / ' + cfg.model
      + (r.ok ? '' : '（' + r.error + '）'), actor, ip);
    return sendJson(res, 200, Object.assign({ ok: true, result: r }, { ai: ai.status(cfg) }));
  }

  if ((p === '/api/ai/chat' || p === '/api/ai/parse' || p === '/api/ai/review-hint') && method === 'POST') {
    const body = await readJson(req);
    const cfg = ai.loadConfig(DATA_DIR);

    /* 先做参数与权限校验，再限流，保证用户拿到的是准确的错误原因 */
    if (p === '/api/ai/chat') {
      const q = String(body.question || '').trim();
      if (!q) return sendError(res, 400, '请输入问题');
      if (q.length > 500) return sendError(res, 400, '问题过长，请精简到 500 字以内');
      const limited = rateLimited(me.id);
      if (limited) return sendError(res, 429, '操作太快了，请 ' + limited + ' 秒后再试');
      const r = await ai.ask(db, me, body.question, cfg);
      if (!r.ok) return sendError(res, 400, r.error);
      return sendJson(res, 200, Object.assign({ ok: true }, r, { aiReady: ai.ready(cfg) }));
    }
    if (p === '/api/ai/parse') {
      if (me.role === 'teacher') return sendError(res, 403, '指导老师无需填报');
      if (String(body.text || '').trim().length < 4) return sendError(res, 400, '请用一句话描述这次讲解');
      const limited = rateLimited(me.id);
      if (limited) return sendError(res, 429, '操作太快了，请 ' + limited + ' 秒后再试');
      const today = new Date().toISOString().slice(0, 10);
      const r = await ai.parseForm(db, me, body.text, cfg, today);
      if (!r.ok) return sendError(res, 400, r.error);
      return sendJson(res, 200, Object.assign({ ok: true }, r, { aiReady: ai.ready(cfg) }));
    }
    if (me.role !== 'admin' && me.role !== 'teacher') return sendError(res, 403, '仅管理员可查看审核提示');
    const limited = rateLimited(me.id);
    if (limited) return sendError(res, 429, '操作太快了，请 ' + limited + ' 秒后再试');
    const r = await ai.reviewHint(db, me, body.recordId, cfg);
    if (!r.ok) return sendError(res, r.error === '记录不存在' ? 404 : 403, r.error);
    return sendJson(res, 200, Object.assign({ ok: true }, r, { aiReady: ai.ready(cfg) }));
  }

  return sendError(res, 404, '接口不存在：' + method + ' ' + p);
}

/* AI 接口简单限流：同一用户 1.2 秒内只允许一次，保护免费额度 */
const lastAiCall = new Map();
function rateLimited(userId) {
  const now = Date.now();
  const last = lastAiCall.get(userId) || 0;
  if (now - last < 1200) return Math.ceil((1200 - (now - last)) / 1000) || 1;
  lastAiCall.set(userId, now);
  if (lastAiCall.size > 500) lastAiCall.clear();
  return 0;
}

/* ==================================================================
   权限与业务校验
   ================================================================== */
function canSeePhoto(db, att, me) {
  if (me.role === 'admin' || me.role === 'teacher') return true;
  if (att.uploaded_by === me.id) return true;
  if (att.owner_type === 'pending') return att.uploaded_by === me.id;
  if (att.owner_type === 'dispute') {
    const d = db.prepare('SELECT submitter_id FROM disputes WHERE id = ?').get(att.owner_id);
    return !!d && d.submitter_id === me.id;
  }
  const table = repo.TYPES[att.owner_type];
  if (!table) return false;
  const rec = db.prepare('SELECT user_id FROM ' + table + ' WHERE id = ?').get(att.owner_id);
  return !!rec && rec.user_id === me.id;
}

function describe(rec) {
  if (rec.type === 'duty') return (rec.date || '') + ' 值班' + (rec.manual ? '（补录）' : '');
  if (rec.type === 'tour') return (rec.unit || '') + ' · ' + (rec.durationMin || 0) + ' 分钟 · ' + (rec.visitors || 0) + ' 人';
  return (rec.activityTitle || '公益劳动') + ' · ' + (rec.durationMin || 0) + ' 分钟';
}

/* 服务端硬性校验：与前端的提交前校验同一套规则（前端被绕过也拦得住） */
function validateCreate(db, me, rec) {
  if (me.role !== 'guide' && me.role !== 'admin') throw httpError(403, '当前角色不能填报记录');
  if (me.role === 'guide' && !me.trainingCompleted) throw httpError(403, '未完成岗前培训，不能填报任务');
  const settings = repo.getSettings(db);

  if (rec.type === 'duty') {
    if (!rec.checkIn) throw httpError(400, '缺少签到时间');
    if (rec.status === 'active' || !rec.checkOut) {
      const open = db.prepare("SELECT id FROM duty_records WHERE user_id = ? AND status = 'active'").get(me.id);
      if (open) throw httpError(400, '你还有一条未签退的值班记录，请先签退');
    } else {
      if (!rec.note || String(rec.note).trim().length < 5) throw httpError(400, '补录值班须填写不少于 5 个字的情况说明');
      if (!(rec.photos || []).length) throw httpError(400, '补录值班必须上传佐证照片');
    }
  } else if (rec.type === 'tour') {
    const kinds = (rec.photos || []).map(function (p) { return p.kind; });
    const hasScene = kinds.some(function (k) { return k === 'scene' || k === 'visitor'; });
    const hasSign = kinds.some(function (k) { return k === 'signin'; }) || !!rec.hasVisitorSign;
    if (!hasScene) throw httpError(400, '必须上传现场照片（特殊情况可上传访客参观画面），否则不予认定学时学分');
    if (!hasSign) throw httpError(400, '缺少访客签到记录：请上传签到表照片，或勾选申请管理员核验');
    if (!(Number(rec.durationMin) >= 10)) throw httpError(400, '实际讲解时长不足 10 分钟');
    if (!rec.unit) throw httpError(400, '请填写参观单位');
    if (!(Number(rec.visitors) > 0)) throw httpError(400, '请填写参观人数');
  } else if (rec.type === 'labor') {
    const kinds = (rec.photos || []).map(function (p) { return p.kind; });
    if (!kinds.some(function (k) { return k === 'register'; })) throw httpError(400, '请上传报名截图');
    if (!kinds.some(function (k) { return k === 'scene'; })) throw httpError(400, '请上传劳动现场照片');
    if (!(Number(rec.durationMin) >= 30)) throw httpError(400, '实际劳动时长不足 30 分钟');
    if (rec.activityId) {
      const act = db.prepare('SELECT * FROM labor_activities WHERE id = ?').get(rec.activityId);
      if (!act) throw httpError(400, '关联活动不存在');
      rec.activityTitle = act.title;
      rec.semester = act.semester_code;
      if (me.role === 'guide') {
        const signed = db.prepare('SELECT id FROM labor_signups WHERE activity_id = ? AND user_id = ?').get(act.id, me.id);
        if (!signed) throw httpError(400, '未报名该活动，不能提交劳动记录');
      }
    }
  } else {
    throw httpError(400, '未知记录类型：' + rec.type);
  }
}

function afterCreate(db, me, rec) {
  if (rec.type === 'duty' && (rec.status === 'active' || !rec.checkOut)) return;
  repo.notifyRole(db, 'admin', {
    cat: 'audit', title: '新的' + G.Rules.TYPE_TEXT[rec.type] + '记录待审核',
    body: me.name + ' 提交了 ' + describe(rec) + '，请审核。', link: '#/review'
  });
}

/* 当日最后一班演示标记逻辑 */
function recomputeLastShift(db, date) {
  const rows = db.prepare('SELECT id FROM duty_records WHERE duty_date = ? AND check_out_at IS NOT NULL ORDER BY check_out_at DESC').all(nz(date));
  if (!rows.length) return null;
  db.prepare('UPDATE duty_records SET is_last_shift = 0 WHERE duty_date = ?').run(nz(date));
  db.prepare('UPDATE duty_records SET is_last_shift = 1 WHERE id = ?').run(nz(rows[0].id));
  return rows[0].id;
}

/* 记录更新：按角色分流「审核动作」与「本人动作」 */
function applyRecordPatch(db, me, rec, patch, ip) {
  const isPriv = me.role === 'admin' || me.role === 'teacher';
  const isOwner = rec.userId === me.id;
  const actor = { id: me.id, name: me.name };
  const settings = repo.getSettings(db);

  /* --- 管理员审核动作（服务端强制，前端无法伪造） --- */
  if (patch.status === 'approved' || patch.status === 'rejected' || patch.violation) {
    if (me.role !== 'admin') throw httpError(403, '仅管理员可审核记录');
    if (patch.violation) {
      const note = String(patch.reviewNote || '').trim();
      if (note.length < 6) throw httpError(400, '标记违规须填写不少于 6 个字的违规事实说明');
      repo.updateRecordRow(db, rec.id, { __type: rec.type, status: 'approved', violation: 1, reviewNote: note, reviewedBy: me.id, reviewedAt: nowIso() });
      repo.refreshViolations(db);
      const u = repo.getUser(db, rec.userId);
      repo.addMessage(db, rec.userId, {
        cat: 'warn', title: '记录被标记违规，学时学分已取消',
        body: note + '。当前累计违规 ' + u.violationCount + ' 次' + (u.warned ? '，已触发违规预警，取消本学期评优资格' : '') + '。如有异议可提交申诉。',
        link: '#/mine'
      });
      repo.notifyRole(db, 'admin', { cat: 'warn', title: '违规台账更新', body: u.name + ' 新增 1 条违规记录，累计 ' + u.violationCount + ' 次。', link: '#/members' });
      repo.log(db, '标记违规', G.Rules.TYPE_TEXT[rec.type] + ' ' + (rec.date || '') + '（' + u.name + '）：' + note, actor, ip, { type: rec.type, id: rec.id });
      return;
    }
    if (patch.status === 'approved') {
      const merged = Object.assign({}, rec, patch);
      if (rec.type === 'labor' && !merged.cardIssued) throw httpError(400, '劳动确认卡未办理，不能通过审核');
      const mats = G.Rules.materialsOf(merged);
      if (!mats.ok) throw httpError(400, '材料不齐备，不能通过审核：' + mats.issues.join('；'));
    }
    if (patch.status === 'rejected' && String(patch.reviewNote || '').trim().length < 4) {
      throw httpError(400, '请填写驳回原因（不少于 4 个字）');
    }
    repo.updateRecordRow(db, rec.id, {
      __type: rec.type, status: patch.status, reviewNote: patch.reviewNote,
      reviewedBy: me.id, reviewedAt: nowIso(), cardIssued: patch.cardIssued
    });
    repo.addMessage(db, rec.userId, {
      cat: 'audit',
      title: patch.status === 'approved' ? '记录审核通过' : '记录被驳回',
      body: patch.status === 'approved'
        ? G.Rules.TYPE_TEXT[rec.type] + '（' + (rec.date || '') + '）已通过审核并计入学时。'
        : G.Rules.TYPE_TEXT[rec.type] + '（' + (rec.date || '') + '）被驳回：' + patch.reviewNote + '。如有异议可提交申诉。',
      link: '#/mine'
    });
    repo.log(db, patch.status === 'approved' ? '审核通过记录' : '驳回记录',
      G.Rules.TYPE_TEXT[rec.type] + ' ' + (rec.date || '') + '（' + ((repo.getUser(db, rec.userId) || {}).name || '') + '）',
      actor, ip, { type: rec.type, id: rec.id });
    return;
  }

  /* --- 本人动作：签退 / 确认清理 / 补传材料 --- */
  if (!isPriv && !isOwner) throw httpError(403, '只能修改本人的记录');
  if (me.role === 'guide' && !me.trainingCompleted) throw httpError(403, '未完成岗前培训，不能填报');

  const own = { __type: rec.type };
  if (patch.roomCleared !== undefined) own.roomCleared = patch.roomCleared;
  if (patch.cardIssued !== undefined) own.cardIssued = patch.cardIssued;
  if (patch.note !== undefined) own.note = patch.note;

  if (patch.checkOut) {
    if (rec.type !== 'duty') throw httpError(400, '该记录不支持签退');
    own.checkOut = patch.checkOut;
    own.status = 'pending';
    const c = repo.cacheHours(db, Object.assign({}, rec, own));
    own.minutes = c.minutes;
    own.baseHours = c.baseHours;
    own.rawHours = c.rawHours;
  }
  if (patch.status === 'pending' && !patch.checkOut) own.status = 'pending';

  repo.updateRecordRow(db, rec.id, own);
  if (patch.photos && patch.photos.length) repo.attachPhotos(db, rec.type, rec.id, patch.photos, me.id);

  if (patch.checkOut) {
    const lastId = recomputeLastShift(db, rec.date);
    const updated = repo.getRecord(db, rec.id);
    if (lastId === rec.id) {
      repo.addMessage(db, me.id, { cat: 'system', title: '请确认值班室垃圾清理', body: '你是 ' + rec.date + ' 当日最后一班，请完成值班室卫生与垃圾清理后在值班页确认。', link: '#/duty' });
    }
    repo.notifyRole(db, 'admin', {
      cat: 'audit', title: '新的值班记录待审核',
      body: me.name + ' 提交了 ' + rec.date + ' 的值班记录（' + G.Util.dur(G.Rules.rawMinutes(updated)) + '），请审核。', link: '#/review'
    });
    repo.log(db, '值班签退', rec.date + ' 实际时长 ' + G.Util.dur(G.Rules.rawMinutes(updated)), actor, ip, { type: rec.type, id: rec.id });
  } else if (patch.photos && patch.photos.length) {
    repo.notifyRole(db, 'admin', { cat: 'material', title: '讲解员补传了材料，待复核', body: me.name + ' 补传了 ' + G.Rules.TYPE_TEXT[rec.type] + '（' + (rec.date || '') + '）的佐证材料，请重新审核。', link: '#/review' });
    repo.log(db, '补传材料', G.Rules.TYPE_TEXT[rec.type] + ' ' + (rec.date || ''), actor, ip, { type: rec.type, id: rec.id });
  } else if (patch.roomCleared) {
    repo.log(db, '确认值班室垃圾清理', '记录 ' + rec.id, actor, ip, { type: rec.type, id: rec.id });
  }
}

/* ==================================================================
   报表导出：服务端直接生成 xlsx / csv（与前端导出共用同一份 XLSX 与规则引擎）
   ================================================================== */
async function exportReport(db, res, params, me) {
  const full = repo.buildFull(db);
  const settings = full.settings;
  const sem = params.get('sem') || settings.currentSemester;
  const kind = params.get('kind') === 'award' ? 'award' : 'base';
  const format = params.get('format') === 'csv' ? 'csv' : 'xlsx';
  const rank = G.Rules.rankings(full, sem, settings);
  const stats = {};
  full.users.forEach(function (u) { stats[u.id] = G.Rules.userStats(full, u.id, settings); });

  const baseRows = [['序号', '姓名', '学号', '学期', '上报学时', '可申报学分', '讲解分（累计）', '值班学时（累计）', '公益劳动学时', '是否满足学分认定条件', '违规备注']];
  rank.byCredit.forEach(function (r, i) {
    const t = stats[r.userId];
    baseRows.push([i + 1, r.name, r.studentId || '', G.Util.semesterLabel(sem), r.semester.reportHours, r.semester.credit,
      t.points, t.dutyHours, r.semester.laborHours, t.meetsCreditCondition ? '满足' : '未满足',
      r.warned ? '违规预警（累计 ' + r.violationCount + ' 次），已取消评优资格' : (r.violationCount ? '有违规记录 ' + r.violationCount + ' 次' : '')]);
  });
  const awardRows = [['原始学时排名', '姓名', '学号', '原始学时', '原始值班学时', '原始讲解学时', '讲解分', '学分排名', '可申报学分', '违规情况']];
  rank.byHours.forEach(function (r) {
    awardRows.push([r.__rank, r.name, r.studentId || '', r.semester.rawHours, r.semester.dutyHours, r.semester.tourHours,
      r.semester.points, r.creditRank, r.semester.credit, r.warned ? '违规预警，已取消评优资格' : (r.violationCount ? '有违规记录' : '')]);
  });

  repo.log(db, '导出报表', G.Util.semesterLabel(sem) + (kind === 'base' ? ' 上报报表' : ' 评优名单') + '（' + format + '）', me, '');

  if (format === 'csv') {
    const rows = kind === 'base' ? baseRows : awardRows;
    const csv = rows.map(function (r) { return r.map(G.Util.csvCell).join(','); }).join('\r\n');
    const buf = Buffer.from('\ufeff' + csv, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="' + encodeURIComponent((kind === 'base' ? '课程实践学分上报报表_' : '评优候选名单_') + sem + '.csv') + '"',
      'Content-Length': buf.length
    });
    return res.end(buf);
  }

  const blob = G.XLSX.build([
    { name: '课程实践上报报表', rows: baseRows, widths: [6, 12, 16, 20, 12, 12, 14, 14, 14, 18, 30] },
    { name: '评优候选名单', rows: awardRows, widths: [14, 12, 16, 12, 14, 14, 10, 14, 12, 26] }
  ]);
  const buf = Buffer.from(await blob.arrayBuffer());
  res.writeHead(200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': 'attachment; filename="' + encodeURIComponent('示例记忆馆讲解员学时学分报表_' + sem + '.xlsx') + '"',
    'Content-Length': buf.length
  });
  return res.end(buf);
}

module.exports = { handle };
