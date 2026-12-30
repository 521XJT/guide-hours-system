/* 数据库初始化：建表 + 首次运行导入合成演示数据（虚构人员与记录，不提交运行数据） */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const repo = require('./repo');
const auth = require('./auth');
const { nowIso, sha256, uid } = require('./util');
const G = require('./engine').G;

const DATA_DIR = process.env.GHS_DATA_DIR ? path.resolve(process.env.GHS_DATA_DIR) : path.join(__dirname, 'data');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const DB_FILE = path.join(DATA_DIR, 'ghs.db');
let generatedDemoPassword = null;

/* 合成演示口令：优先环境变量；未设置时仅在首次初始化随机生成一次并打印到控制台。 */
function resolveDemoPassword() {
  if (process.env.GHS_DEMO_PASSWORD) return String(process.env.GHS_DEMO_PASSWORD);
  if (!generatedDemoPassword) generatedDemoPassword = crypto.randomBytes(12).toString('base64url');
  return generatedDemoPassword;
}

function open() {
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) {
    seed(db);
  }
  return db;
}

/* ---------------- 首次运行：导入演示数据 ---------------- */
function seed(db) {
  const demo = G.Seed.build();                 // 与前端同一套演示数据生成逻辑
  const queue = demo.seedPhotoQueue || [];
  const stmt = db.prepare(`INSERT INTO attachments
      (id,owner_type,owner_id,kind,file_path,mime,size_bytes,sha256,uploaded_by,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`);

  // 1) 先把演示照片写成真实文件（SVG 占位图），并登记为待绑定材料
  queue.forEach(function (item) {
    let bytes;
    try {
      const dataUrl = G.Seed.SVG(item);
      bytes = Buffer.from(decodeURIComponent(dataUrl.split(',')[1]), 'utf8');
    } catch (e) {
      bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', 'utf8');
    }
    const file = item.id + '.svg';
    fs.writeFileSync(path.join(PHOTO_DIR, file), bytes);
    stmt.run(item.id, 'pending', '', String(item.kind || 'proof'), file, 'image/svg+xml',
      bytes.length, sha256(bytes), 'seed', nowIso());
  });

  // 2) 学期
  demo.settings.semesters.forEach(function (code) {
    repo.ensureSemester(db, code);
  });
  db.prepare('UPDATE semesters SET is_current = 0').run();
  db.prepare('UPDATE semesters SET is_current = 1 WHERE code = ?').run(demo.settings.currentSemester);
  Object.keys(demo.semesterStatus || {}).forEach(function (code) {
    const st = demo.semesterStatus[code];
    if (st && st.confirmed) {
      db.prepare('UPDATE semesters SET confirmed = 1, confirmed_by = ?, confirmed_at = ? WHERE code = ?')
        .run(st.confirmedBy || null, st.confirmedAt || null, code);
    }
  });

  // 3) 用户（合成演示口令，服务端 scrypt 散列保存；不保存明文）
  const demoPwd = resolveDemoPassword();
  const pwd = auth.hashPassword(demoPwd);
  if (!process.env.GHS_DEMO_PASSWORD && !seed.announced) {
    seed.announced = true;
    console.log('[合成演示] 首次初始化口令（仅本次打印）：' + demoPwd + '  —— 可用环境变量 GHS_DEMO_PASSWORD 自定义');
  }
  demo.users.forEach(function (u) {
    repo.insertUser(db, {
      id: u.id, name: u.name, studentId: u.studentId, role: u.role, title: u.title,
      passwordHash: pwd, trainingCompleted: u.trainingCompleted, trainingAt: u.trainingAt,
      joinSemester: u.joinSemester, violationCount: u.violationCount, warned: u.warned,
      createdAt: demo.createdAt || nowIso()
    });
  });

  // 4) 公益劳动活动与报名
  (demo.activities || []).forEach(function (a) {
    db.prepare(`INSERT INTO labor_activities (id,semester_code,title,activity_date,capacity,description,closed,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(a.id, a.semester, a.title, a.date, a.capacity, a.desc || '', a.closed ? 1 : 0,
        a.createdBy || 'u-admin', a.createdAt || nowIso());
  });
  (demo.signups || []).forEach(function (s) {
    db.prepare('INSERT OR IGNORE INTO labor_signups (id,activity_id,user_id,signed_at) VALUES (?,?,?,?)')
      .run(s.id || uid('sgn'), s.activityId, s.userId, s.at || nowIso());
  });

  // 5) 三类业务记录（照片自动绑定到记录）
  (demo.records || []).forEach(function (r) {
    repo.insertRecord(db, r, r.userId);
  });

  // 6) 排班、异议、消息、台账、规则参数
  (demo.shifts || []).forEach(function (s) {
    db.prepare('INSERT INTO shift_schedules (id,semester_code,duty_date,start_time,end_time,user_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(s.id, s.semester, s.date, s.start, s.end, s.userId, s.createdBy || 'u-admin', s.createdAt || nowIso());
  });
  (demo.disputes || []).forEach(function (d) {
    db.prepare(`INSERT INTO disputes (id,kind,record_type,record_id,submitter_id,reason,status,result,result_text,handle_note,handled_by,handled_at,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(d.id, d.kind, inferRecordType(demo, d.recordId), d.recordId, d.submitterId, d.reason,
        d.status, d.result || null, d.resultText || null, d.handleNote || null, d.handledBy || null,
        d.handledAt || null, d.at || nowIso());
    repo.attachPhotos(db, 'dispute', d.id, d.photos || [], d.submitterId);
  });
  (demo.messages || []).forEach(function (m) {
    db.prepare('INSERT INTO messages (id,user_id,category,title,body,link,is_read,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(m.id, m.userId, m.cat, m.title, m.body, m.link || null, m.read ? 1 : 0, m.at || nowIso());
  });
  (demo.logs || []).forEach(function (l) {
    db.prepare('INSERT INTO operation_logs (id,action,target_type,target_id,detail,actor_id,actor_name,ip,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(l.id, l.action, null, null, l.detail, l.actorId || null, l.actorName || null, 'seed', l.at || nowIso());
  });
  repo.saveSettings(db, demo.settings, 'system');
  repo.refreshViolations(db);
  repo.log(db, '系统初始化', '导入合成演示数据：10 名虚构讲解员、2 个学期的示例业务记录（' + (demo.records || []).length + ' 条）', null, 'seed');
}

function inferRecordType(demo, recordId) {
  const r = (demo.records || []).filter(function (x) { return x.id === recordId; })[0];
  return r ? r.type : null;
}

/* 重置为演示数据（仅管理员） */
function reset(db) {
  ['attachments', 'duty_records', 'tour_records', 'labor_records', 'labor_signups', 'labor_activities',
    'shift_schedules', 'disputes', 'messages', 'operation_logs', 'sessions', 'users', 'semesters', 'rule_settings']
    .forEach(function (t) { db.prepare('DELETE FROM ' + t).run(); });
  try {
    fs.readdirSync(PHOTO_DIR).forEach(function (f) { fs.unlinkSync(path.join(PHOTO_DIR, f)); });
  } catch (e) { /* 目录可能为空 */ }
  seed(db);
}

module.exports = { open, reset, DATA_DIR, PHOTO_DIR, DB_FILE };
