/* 数据访问层：SQLite 行 ↔ 前端业务对象、权限过滤后的数据快照、审核与统计 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { nz, uid, nowIso, sha256, round } = require('./util');
const G = require('./engine').G;

const TYPES = { duty: 'duty_records', tour: 'tour_records', labor: 'labor_records' };

/* ==================================================================
   用户 / 学期
   ================================================================== */
function listUsers(db, opts) {
  const args = opts && opts.role ? [opts.role] : [];
  const rows = db.prepare('SELECT * FROM users' + (opts && opts.role ? ' WHERE role = ?' : '') + ' ORDER BY role, name').all(...args);
  return rows.map(userOut);
}
function getUser(db, id) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return row ? userOut(row) : null;
}
function userRowFull(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}
function userOut(r) {
  return {
    id: r.id, name: r.name, studentId: r.student_id, role: r.role, title: r.title,
    trainingCompleted: !!r.training_completed, trainingAt: r.training_at,
    joinSemester: r.join_semester, violationCount: r.violation_count,
    violationIds: [], warned: !!r.warned, status: r.status, createdAt: r.created_at
  };
}
function insertUser(db, u) {
  db.prepare(`INSERT INTO users (id,name,student_id,role,title,password_hash,training_completed,training_at,
      join_semester,violation_count,warned,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(nz(u.id), nz(u.name), nz(u.studentId || null), nz(u.role), nz(u.title || null), nz(u.passwordHash),
      nz(!!u.trainingCompleted), nz(u.trainingAt || null), nz(u.joinSemester || null),
      nz(u.violationCount || 0), nz(!!u.warned), nz(u.status || 'active'), nz(u.createdAt || nowIso()));
}
function updateUserName(db, id, patch) {
  const sets = [], vals = [];
  if (patch.name !== undefined) { sets.push('name = ?'); vals.push(patch.name); }
  if (patch.passwordHash !== undefined) { sets.push('password_hash = ?'); vals.push(patch.passwordHash); }
  if (patch.status !== undefined) { sets.push('status = ?'); vals.push(patch.status); }
  if (!sets.length) return;
  vals.push(id);
  db.prepare('UPDATE users SET ' + sets.join(', ') + ' WHERE id = ?').run(...vals.map(nz));
}
function setTraining(db, id, done) {
  db.prepare('UPDATE users SET training_completed = ?, training_at = ? WHERE id = ?')
    .run(nz(!!done), nz(done ? nowIso() : null), nz(id));
}
function refreshViolations(db) {
  const warnAt = Number(getSettings(db).warningViolationCount || 2);
  const users = db.prepare('SELECT id FROM users WHERE role = ?').all('guide');
  users.forEach(function (u) {
    const n = db.prepare(`SELECT
        (SELECT COUNT(*) FROM duty_records  WHERE user_id=? AND violation=1) +
        (SELECT COUNT(*) FROM tour_records  WHERE user_id=? AND violation=1) +
        (SELECT COUNT(*) FROM labor_records WHERE user_id=? AND violation=1) AS n`).get(u.id, u.id, u.id).n;
    db.prepare('UPDATE users SET violation_count = ?, warned = ? WHERE id = ?')
      .run(nz(n), nz(n >= warnAt), nz(u.id));
  });
}

function listSemesters(db) {
  return db.prepare('SELECT * FROM semesters ORDER BY code').all().map(function (s) {
    return {
      code: s.code, label: s.label, startDate: s.start_date, endDate: s.end_date,
      isCurrent: !!s.is_current, confirmed: !!s.confirmed, confirmedBy: s.confirmed_by, confirmedAt: s.confirmed_at
    };
  });
}
function ensureSemester(db, code) {
  if (!db.prepare('SELECT code FROM semesters WHERE code = ?').get(code)) {
    const m = /^(\d{4})-(\d{4})-([12])$/.exec(code);
    const label = m ? (m[1] + '-' + m[2] + '学年 ' + (m[3] === '1' ? '第一学期' : '第二学期')) : code;
    db.prepare('INSERT INTO semesters (code,label,is_current,confirmed) VALUES (?,?,0,0)').run(code, label);
  }
}

/* ==================================================================
   规则参数
   ================================================================== */
function getSettings(db) {
  const s = JSON.parse(JSON.stringify(G.Rules.DEFAULT_SETTINGS));
  db.prepare('SELECT key, value FROM rule_settings').all().forEach(function (r) {
    let v = r.value;
    if (v === 'true' || v === 'false') v = (v === 'true');
    else if (v !== '' && !isNaN(Number(v))) v = Number(v);
    s[r.key] = v;
  });
  s.currentSemester = (db.prepare('SELECT code FROM semesters WHERE is_current = 1').get() || {}).code || s.currentSemester;
  s.semesters = db.prepare('SELECT code FROM semesters ORDER BY code').all().map(function (r) { return r.code; });
  if (!s.semesters.length) s.semesters = [s.currentSemester];
  ['doubleScope', 'pointsScope'].forEach(function (k) {
    const row = db.prepare('SELECT value FROM rule_settings WHERE key = ?').get(k);
    if (row) s[k] = row.value;
  });
  return s;
}
function saveSettings(db, patch, actorId) {
  const stmt = db.prepare(`INSERT INTO rule_settings (key,value,label,updated_by,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`);
  Object.keys(patch || {}).forEach(function (k) {
    if (k === 'semesters' || k === 'currentSemester') return;
    const v = patch[k];
    stmt.run(nz(k), nz(String(v)), nz(k), nz(actorId || null), nz(nowIso()));
  });
}

/* ==================================================================
   记录
   ================================================================== */
function photosOf(db, ownerType, ownerId) {
  if (!ownerId) return [];
  return db.prepare('SELECT id, kind, file_path FROM attachments WHERE owner_type = ? AND owner_id = ? ORDER BY created_at')
    .all(ownerType, ownerId).map(function (a) {
      return { id: a.id, kind: a.kind, name: kindName(a.kind), url: '/api/photo/' + a.id };
    });
}
function kindName(kind) {
  return {
    scene: '讲解现场', signin: '访客签到表', visitor: '访客参观画面', duty: '值班佐证',
    register: '报名截图', proof: '申诉证据'
  }[kind] || '佐证材料';
}
function photosForMany(db, ownerType, ids) {
  const map = {};
  if (!ids || !ids.length) return map;
  const q = ids.map(function () { return '?'; }).join(',');
  db.prepare('SELECT id, owner_id, kind, file_path FROM attachments WHERE owner_type = ? AND owner_id IN (' + q + ') ORDER BY created_at')
    .all(...[ownerType].concat(ids)).forEach(function (a) {
      (map[a.owner_id] = map[a.owner_id] || []).push({ id: a.id, kind: a.kind, name: kindName(a.kind), url: '/api/photo/' + a.id });
    });
  return map;
}

function dutyOut(r, photos) {
  return {
    id: r.id, type: 'duty', userId: r.user_id, semester: r.semester_code, date: r.duty_date,
    checkIn: r.check_in_at, checkOut: r.check_out_at, minutes: r.minutes, baseHours: r.base_hours,
    rawHours: r.raw_hours, isLastShift: !!r.is_last_shift, roomCleared: r.room_cleared === null ? null : !!r.room_cleared,
    manual: !!r.is_manual, note: r.note, status: r.status, violation: !!r.violation,
    reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at, reviewNote: r.review_note,
    createdAt: r.created_at, photos: photos || []
  };
}
function tourOut(r, photos) {
  return {
    id: r.id, type: 'tour', userId: r.user_id, semester: r.semester_code, date: r.tour_date,
    startAt: r.start_at, durationMin: r.duration_min, unit: r.unit_name, visitors: r.visitor_count,
    points: r.points, rawHours: r.raw_hours, hasVisitorSign: !!r.has_visitor_sign, note: r.note,
    status: r.status, violation: !!r.violation, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at,
    reviewNote: r.review_note, createdAt: r.created_at, photos: photos || []
  };
}
function laborOut(r, photos, actTitle) {
  return {
    id: r.id, type: 'labor', userId: r.user_id, semester: r.semester_code,
    activityId: r.activity_id, activityTitle: actTitle || '', date: r.labor_date,
    durationMin: r.duration_min, hours: r.hours, cardIssued: !!r.card_issued, note: r.note,
    status: r.status, violation: !!r.violation, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at,
    reviewNote: r.review_note, createdAt: r.created_at, photos: photos || []
  };
}

function listRecords(db, filter) {
  const f = filter || {};
  const out = [];

  const duty = db.prepare('SELECT * FROM duty_records'
    + ' WHERE 1=1' + (f.userId ? ' AND user_id = ?' : '') + (f.semester ? ' AND semester_code = ?' : '')
    + ' ORDER BY created_at DESC').all(...[f.userId, f.semester].filter(Boolean));
  const dutyPhotos = photosForMany(db, 'duty', duty.map(function (r) { return r.id; }));
  duty.forEach(function (r) { out.push(dutyOut(r, dutyPhotos[r.id])); });

  const tour = db.prepare('SELECT * FROM tour_records'
    + ' WHERE 1=1' + (f.userId ? ' AND user_id = ?' : '') + (f.semester ? ' AND semester_code = ?' : '')
    + ' ORDER BY created_at DESC').all(...[f.userId, f.semester].filter(Boolean));
  const tourPhotos = photosForMany(db, 'tour', tour.map(function (r) { return r.id; }));
  tour.forEach(function (r) { out.push(tourOut(r, tourPhotos[r.id])); });

  const labor = db.prepare('SELECT l.*, a.title AS act_title FROM labor_records l LEFT JOIN labor_activities a ON a.id = l.activity_id'
    + ' WHERE 1=1' + (f.userId ? ' AND l.user_id = ?' : '') + (f.semester ? ' AND l.semester_code = ?' : '')
    + ' ORDER BY l.created_at DESC').all(...[f.userId, f.semester].filter(Boolean));
  const laborPhotos = photosForMany(db, 'labor', labor.map(function (r) { return r.id; }));
  labor.forEach(function (r) { out.push(laborOut(r, laborPhotos[r.id], r.act_title)); });

  out.sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
  return f.type ? out.filter(function (r) { return r.type === f.type; }) : out;
}

function getRecord(db, id) {
  let r = db.prepare('SELECT * FROM duty_records WHERE id = ?').get(id);
  if (r) return dutyOut(r, photosOf(db, 'duty', id));
  r = db.prepare('SELECT * FROM tour_records WHERE id = ?').get(id);
  if (r) return tourOut(r, photosOf(db, 'tour', id));
  r = db.prepare('SELECT l.*, a.title AS act_title FROM labor_records l LEFT JOIN labor_activities a ON a.id=l.activity_id WHERE l.id = ?').get(id);
  if (r) return laborOut(r, photosOf(db, 'labor', id), r.act_title);
  return null;
}

/* 依据规则引擎写入学时缓存字段（数据库里的数值与前端展示同源）
   注意：这里缓存的是「该条记录的应得学时/讲解分（潜在值）」，是否真正计入由
   status='approved' AND violation=0 且材料齐备共同决定（见 server/schema.sql）。
   统计口径仍以 js/rules.js 的引擎结果为准，缓存列只用于 SQL 排查与报表核对。 */
function cacheHours(db, rec) {
  const settings = getSettings(db);
  if (rec.type === 'duty') {
    const minutes = G.Rules.rawMinutes(rec);
    const base = Number(settings.dutyBaseHours) || 2;
    return { minutes: minutes, baseHours: base, rawHours: round(base + minutes / settings.minutesPerHour, 2), points: 0 };
  }
  const minutes = G.Rules.rawMinutes(rec);
  return {
    minutes: minutes,
    baseHours: 0,
    rawHours: round(minutes / settings.minutesPerHour, 2),
    points: rec.type === 'tour' ? (Number(settings.tourPoint) || 0.5) : 0
  };
}

function insertRecord(db, rec, actorId) {
  const c = cacheHours(db, rec);
  const base = {
    id: rec.id, userId: rec.userId, semester: rec.semester, date: rec.date,
    note: rec.note || '', status: rec.status || 'pending', violation: !!rec.violation,
    created: rec.createdAt || nowIso()
  };
  if (rec.type === 'duty') {
    db.prepare(`INSERT INTO duty_records (id,user_id,semester_code,duty_date,check_in_at,check_out_at,minutes,
        base_hours,raw_hours,is_last_shift,room_cleared,is_manual,note,status,violation,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(nz(base.id), nz(base.userId), nz(base.semester), nz(base.date), nz(rec.checkIn), nz(rec.checkOut),
        nz(c.minutes), nz(c.baseHours), nz(c.rawHours), nz(!!rec.isLastShift),
        nz(rec.roomCleared === undefined ? null : rec.roomCleared), nz(!!rec.manual),
        nz(base.note), nz(base.status), nz(base.violation), nz(base.created));
  } else if (rec.type === 'tour') {
    db.prepare(`INSERT INTO tour_records (id,user_id,semester_code,tour_date,start_at,duration_min,unit_name,
        visitor_count,points,raw_hours,has_visitor_sign,note,status,violation,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(nz(base.id), nz(base.userId), nz(base.semester), nz(base.date), nz(rec.startAt), nz(rec.durationMin),
        nz(rec.unit), nz(rec.visitors || 0), nz(c.points), nz(c.rawHours), nz(!!rec.hasVisitorSign),
        nz(base.note), nz(base.status), nz(base.violation), nz(base.created));
  } else if (rec.type === 'labor') {
    db.prepare(`INSERT INTO labor_records (id,user_id,activity_id,semester_code,labor_date,duration_min,hours,
        card_issued,note,status,violation,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(nz(base.id), nz(base.userId), nz(rec.activityId || null), nz(base.semester), nz(base.date),
        nz(rec.durationMin), nz(c.rawHours), nz(!!rec.cardIssued), nz(base.note), nz(base.status),
        nz(base.violation), nz(base.created));
  } else {
    throw Object.assign(new Error('未知记录类型：' + rec.type), { statusCode: 400 });
  }
  attachPhotos(db, rec.type, rec.id, rec.photos || [], actorId);
  return base.id;
}

function updateRecordRow(db, id, patch) {
  const table = patch.__type ? TYPES[patch.__type] : null;
  if (!table) throw Object.assign(new Error('缺少记录类型'), { statusCode: 400 });
  const col = {
    duty: {
      checkOut: 'check_out_at', minutes: 'minutes', baseHours: 'base_hours', rawHours: 'raw_hours',
      isLastShift: 'is_last_shift', roomCleared: 'room_cleared', status: 'status', violation: 'violation',
      reviewedBy: 'reviewed_by', reviewedAt: 'reviewed_at', reviewNote: 'review_note', note: 'note', manual: 'is_manual'
    },
    tour: {
      durationMin: 'duration_min', rawHours: 'raw_hours', points: 'points', hasVisitorSign: 'has_visitor_sign',
      status: 'status', violation: 'violation', reviewedBy: 'reviewed_by', reviewedAt: 'reviewed_at',
      reviewNote: 'review_note', note: 'note', unit: 'unit_name', visitors: 'visitor_count'
    },
    labor: {
      durationMin: 'duration_min', hours: 'hours', cardIssued: 'card_issued', status: 'status',
      violation: 'violation', reviewedBy: 'reviewed_by', reviewedAt: 'reviewed_at',
      reviewNote: 'review_note', note: 'note'
    }
  }[patch.__type];
  const sets = [], vals = [];
  Object.keys(patch).forEach(function (k) {
    if (k === '__type' || k === 'photos') return;
    if (!col[k]) return;
    sets.push(col[k] + ' = ?');
    vals.push(nz(patch[k]));
  });
  if (sets.length) {
    vals.push(id);
    db.prepare('UPDATE ' + table + ' SET ' + sets.join(', ') + ' WHERE id = ?').run(...vals);
  }
}

function deleteRecord(db, id) {
  ['duty_records', 'tour_records', 'labor_records'].forEach(function (t) {
    db.prepare('DELETE FROM ' + t + ' WHERE id = ?').run(id);
  });
  db.prepare('DELETE FROM attachments WHERE owner_id = ?').run(id);
}

/* ==================================================================
   佐证材料
   ================================================================== */
function addAttachment(db, userId, id, kind, filePath, mime, size, hash) {
  db.prepare(`INSERT INTO attachments (id,owner_type,owner_id,kind,file_path,mime,size_bytes,sha256,uploaded_by,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(nz(id), 'pending', '', nz(kind), nz(filePath), nz(mime), nz(size), nz(hash), nz(userId), nz(nowIso()));
}
function attachPhotos(db, ownerType, ownerId, photos, userId) {
  (photos || []).forEach(function (p) {
    if (!p || !p.id) return;
    const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(p.id);
    if (row) {
      db.prepare('UPDATE attachments SET owner_type = ?, owner_id = ?, kind = ? WHERE id = ?')
        .run(nz(ownerType), nz(ownerId), nz(p.kind || row.kind), nz(p.id));
    } else {
      // 允许客户端引用不存在的照片（避免静默丢材料），记录一条占位
      db.prepare(`INSERT INTO attachments (id,owner_type,owner_id,kind,file_path,mime,size_bytes,sha256,uploaded_by,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run(nz(p.id), nz(ownerType), nz(ownerId), nz(p.kind || 'proof'), '', 'image/jpeg', 0, '', nz(userId), nz(nowIso()));
    }
  });
}
function attachmentById(db, id) {
  return db.prepare('SELECT * FROM attachments WHERE id = ?').get(id) || null;
}

/* ==================================================================
   活动 / 报名 / 排班 / 异议 / 消息 / 台账
   ================================================================== */
function listActivities(db) {
  return db.prepare('SELECT * FROM labor_activities ORDER BY activity_date DESC').all().map(function (a) {
    return {
      id: a.id, semester: a.semester_code, title: a.title, date: a.activity_date,
      capacity: a.capacity, desc: a.description, closed: !!a.closed, createdBy: a.created_by, createdAt: a.created_at
    };
  });
}
function listSignups(db) {
  return db.prepare('SELECT * FROM labor_signups').all().map(function (s) {
    return { id: s.id, activityId: s.activity_id, userId: s.user_id, at: s.signed_at };
  });
}
function listShifts(db) {
  return db.prepare('SELECT * FROM shift_schedules ORDER BY duty_date, start_time').all().map(function (s) {
    return {
      id: s.id, semester: s.semester_code, date: s.duty_date, start: s.start_time, end: s.end_time,
      userId: s.user_id, createdBy: s.created_by, createdAt: s.created_at
    };
  });
}
function listDisputes(db) {
  const rows = db.prepare('SELECT * FROM disputes ORDER BY created_at DESC').all();
  const map = photosForMany(db, 'dispute', rows.map(function (d) { return d.id; }));
  return rows.map(function (d) {
    return {
      id: d.id, kind: d.kind, status: d.status, recordType: d.record_type, recordId: d.record_id,
      submitterId: d.submitter_id, reason: d.reason, result: d.result, resultText: d.result_text,
      handleNote: d.handle_note, handledBy: d.handled_by, handledAt: d.handled_at, at: d.created_at,
      photos: map[d.id] || []
    };
  });
}
function listMessages(db) {
  return db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 800').all().map(function (m) {
    return { id: m.id, userId: m.user_id, cat: m.category, title: m.title, body: m.body, link: m.link, read: !!m.is_read, at: m.created_at };
  });
}
function listLogs(db, limit) {
  return db.prepare('SELECT * FROM operation_logs ORDER BY created_at DESC LIMIT ?').all(limit || 300).map(function (l) {
    return { id: l.id, at: l.created_at, action: l.action, detail: l.detail, actorId: l.actor_id, actorName: l.actor_name };
  });
}
function addMessage(db, userId, msg) {
  if (!userId) return;
  db.prepare('INSERT INTO messages (id,user_id,category,title,body,link,is_read,created_at) VALUES (?,?,?,?,?,?,0,?)')
    .run(nz(uid('msg')), nz(userId), nz(msg.cat || 'system'), nz(msg.title || ''), nz(msg.body || ''),
      nz(msg.link || null), nz(nowIso()));
}
function notifyRole(db, role, msg) {
  db.prepare('SELECT id FROM users WHERE role = ? AND status = ?').all(role, 'active').forEach(function (u) {
    addMessage(db, u.id, msg);
  });
}
function log(db, action, detail, actor, ip, target) {
  db.prepare('INSERT INTO operation_logs (id,action,target_type,target_id,detail,actor_id,actor_name,ip,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(nz(uid('log')), nz(action), nz(target && target.type ? target.type : null), nz(target && target.id ? target.id : null),
      nz(detail || ''), nz(actor ? actor.id : null), nz(actor ? actor.name : '系统'), nz(ip || null), nz(nowIso()));
}

/* ==================================================================
   学期汇总统计（直接调用前端同一份规则引擎）
   ================================================================== */
function buildFull(db) {
  const settings = getSettings(db);
  const users = listUsers(db);
  return {
    version: 4,
    settings: settings,
    users: users,
    records: listRecords(db),
    activities: listActivities(db),
    signups: listSignups(db),
    shifts: listShifts(db),
    disputes: listDisputes(db),
    messages: listMessages(db),
    logs: listLogs(db),
    semesterStatus: (function () {
      const map = {};
      listSemesters(db).forEach(function (s) {
        map[s.code] = { confirmed: s.confirmed, confirmedBy: s.confirmedBy, confirmedAt: s.confirmedAt };
      });
      return map;
    })()
  };
}

function statsForAll(db, full) {
  const out = {};
  full.users.forEach(function (u) {
    out[u.id] = G.Rules.userStats(full, u.id, full.settings);
  });
  return out;
}

/* ==================================================================
   角色化快照：讲解员只能拿到自己的记录，其他人只保留公开指标
   ================================================================== */
function snapshot(db, viewer) {
  const full = buildFull(db);
  const stats = statsForAll(db, full);
  const isPrivileged = viewer.role === 'admin' || viewer.role === 'teacher';

  const users = full.users.map(function (u) {
    if (isPrivileged || u.id === viewer.id) return u;
    const pub = Object.assign({}, u);
    delete pub.studentId;          // 讲解员看不到他人在读学号
    return pub;
  });

  const records = isPrivileged ? full.records : full.records.filter(function (r) { return r.userId === viewer.id; });
  const activities = full.activities;
  const signups = isPrivileged ? full.signups : full.signups.filter(function (s) { return s.userId === viewer.id; });
  const shifts = isPrivileged ? full.shifts : full.shifts.filter(function (s) { return s.userId === viewer.id; });
  const disputes = isPrivileged ? full.disputes : full.disputes.filter(function (d) { return d.submitterId === viewer.id; });
  const messages = full.messages.filter(function (m) { return m.userId === viewer.id || m.userId === '*'; });
  const logs = isPrivileged ? full.logs : [];

  return {
    version: 4,
    serverMode: true,
    me: viewer,
    settings: full.settings,
    users: users,
    records: records,
    activities: activities,
    signups: signups,
    shifts: shifts,
    disputes: disputes,
    messages: messages,
    logs: logs,
    stats: stats,
    semesterStatus: full.semesterStatus,
    counts: {
      pendingReview: full.records.filter(function (r) { return r.status === 'pending'; }).length,
      openDisputes: full.disputes.filter(function (d) { return d.status === 'open'; }).length,
      unread: messages.filter(function (m) { return !m.read; }).length
    }
  };
}

module.exports = {
  TYPES,
  listUsers, getUser, userRowFull, insertUser, updateUserName, setTraining, refreshViolations,
  listSemesters, ensureSemester,
  getSettings, saveSettings,
  listRecords, getRecord, insertRecord, updateRecordRow, deleteRecord, cacheHours,
  photosOf, photosForMany, addAttachment, attachPhotos, attachmentById,
  listActivities, listSignups, listShifts, listDisputes, listMessages, listLogs,
  addMessage, notifyRole, log,
  buildFull, statsForAll, snapshot,
  round, sha256
};