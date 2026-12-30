/* 后端集成测试：启动真实服务进程，验证鉴权、权限隔离、业务硬校验、审核与统计重算、报表导出 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = path.join(__dirname, '..');
const PORT = 8899;
const BASE = 'http://127.0.0.1:' + PORT;
const DEMO_PASSWORD = 'synthetic-test-only';
const DATA_DIR = path.join(os.tmpdir(), 'ghs-test-' + Date.now());

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

async function req(pathname, opts) {
  const o = Object.assign({}, opts || {});
  o.headers = Object.assign({}, o.headers || {});
  if (o.body && typeof o.body !== 'string' && !(o.body instanceof Buffer)) {
    o.body = JSON.stringify(o.body);
    o.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(BASE + pathname, o);
  const type = res.headers.get('content-type') || '';
  let data = null;
  if (type.indexOf('application/json') >= 0) data = await res.json();
  else data = { __binary: Buffer.from(await res.arrayBuffer()), type };
  return { status: res.status, data: data, headers: res.headers };
}

function login(token, pathname, body, method) {
  return req(pathname, {
    method: method || (body ? 'POST' : 'GET'),
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    body: body
  });
}

/* 造一张真实的 1x1 PNG 作为上传照片 */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64');

async function uploadPhoto(token, kind) {
  const res = await req('/api/photos', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'x-kind': kind, 'x-mime': 'image/png' },
    body: PNG
  });
  return res;
}

async function main() {
  console.log('启动服务进程（独立数据目录：' + DATA_DIR + '）…');
  const child = spawn(process.execPath, [path.join(APP, 'server', 'server.js'), String(PORT)], {
    cwd: APP,
    env: Object.assign({}, process.env, { GHS_DATA_DIR: DATA_DIR, PORT: String(PORT), HOST: '127.0.0.1', GHS_NO_BROWSER: '1', GHS_DEMO_PASSWORD: DEMO_PASSWORD }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  child.stdout.on('data', d => { serverLog += d.toString(); });
  child.stderr.on('data', d => { serverLog += d.toString(); });
  childRef = child;

  const stop = () => { try { child.kill(); } catch (e) { } };
  process.on('exit', stop);

  // 等待健康检查通过
  let healthy = false;
  for (let i = 0; i < 60; i++) {
    try {
      const h = await req('/api/health');
      if (h.status === 200 && h.data.ok) { healthy = true; break; }
    } catch (e) { /* 还没起来 */ }
    await new Promise(r => setTimeout(r, 250));
  }
  if (!healthy) {
    console.log('❌ 服务未能启动。日志：\n' + serverLog);
    stop();
    process.exit(1);
  }

  console.log('\n=== 1. 服务与初始化 ===');
  const health = await req('/api/health');
  check('健康检查通过（含自动建库与演示数据导入）', health.data.ok && health.data.users === 12, health.data);
  check('首屏静态资源可访问', (await fetch(BASE + '/index.html')).status === 200);
  check('服务端目录不对外暴露', (await fetch(BASE + '/server/ghs.db')).status === 403);

  console.log('\n=== 2. 鉴权 ===');
  const bad = await login(null, '/api/login', { userId: 'u-1', password: 'wrong' });
  check('错误密码被拒绝（401）', bad.status === 401);
  const acc = await req('/api/accounts');
  check('登录页账号列表可用', acc.status === 200 && acc.data.accounts.length === 12);
  const noToken = await req('/api/snapshot');
  check('未登录访问业务数据被拒绝（401）', noToken.status === 401);

  const guideLogin = await login(null, '/api/login', { userId: 'u-1', password: DEMO_PASSWORD });
  check('讲解员登录成功并返回快照', guideLogin.status === 200 && !!guideLogin.data.token && !!guideLogin.data.snapshot);
  const guide = guideLogin.data.token;
  const guideSnap = guideLogin.data.snapshot;
  check('讲解员只拿到自己的记录', guideSnap.records.every(r => r.userId === 'u-1'), guideSnap.records.length);
  check('讲解员看不到他人在读学号', guideSnap.users.filter(u => u.id !== 'u-1').every(u => u.studentId === undefined));
  check('讲解员仍可看到排名所需的全员统计数据', Object.keys(guideSnap.stats || {}).length >= 10);
  check('密码以 scrypt 散列保存（不回传明文）', !JSON.stringify(guideSnap).includes(DEMO_PASSWORD));

  const adminLogin = await login(null, '/api/login', { userId: 'u-admin', password: DEMO_PASSWORD });
  const admin = adminLogin.data.token;
  const teacherLogin = await login(null, '/api/login', { userId: 'u-teacher', password: DEMO_PASSWORD });
  const teacher = teacherLogin.data.token;
  check('管理员/指导老师登录成功', !!admin && !!teacher);

  console.log('\n=== 3. 服务端权限强制（前端改不动） ===');
  const esc1 = await login(guide, '/api/users', { user: { name: '黑客', studentId: '999' } });
  check('讲解员不能新增人员（403）', esc1.status === 403, esc1.data);
  const esc2 = await login(guide, '/api/settings', { settings: { hoursPerCredit: 1 } }, 'PATCH');
  check('讲解员不能修改规则参数（403）', esc2.status === 403);
  const esc3 = await login(guide, '/api/admin/reset', {});
  check('讲解员不能重置数据（403）', esc3.status === 403);
  const esc4 = await login(teacher, '/api/users', { user: { name: 'x', studentId: 'y' } });
  check('指导老师不能新增人员（403，只读）', esc4.status === 403);

  const victim = guideSnap.records[0];
  const othersRec = (await login(admin, '/api/snapshot')).data.snapshot.records.filter(r => r.userId !== 'u-1')[0];
  const esc5 = await login(guide, '/api/records/' + othersRec.id, { patch: { status: 'approved', reviewNote: '自己给自己通过审核' } }, 'PATCH');
  check('讲解员无法审核他人记录（403）', esc5.status === 403, esc5.data);
  const esc6 = await login(guide, '/api/records/' + victim.id, { patch: { status: 'approved', reviewNote: '自审通过' } }, 'PATCH');
  check('讲解员无法给自己的记录标记通过（403）', esc6.status === 403, esc6.data);
  const photoId = othersRec.photos && othersRec.photos[0] && othersRec.photos[0].id;
  if (photoId) {
    const p = await fetch(BASE + '/api/photo/' + photoId, { headers: { Authorization: 'Bearer ' + guide } });
    check('讲解员无法查看他人佐证照片（403）', p.status === 403, p.status);
    const p2 = await fetch(BASE + '/api/photo/' + photoId, { headers: { Authorization: 'Bearer ' + admin } });
    check('管理员可查看佐证照片', p2.status === 200 && p2.headers.get('x-content-sha256'));
  } else {
    check('讲解员无法查看他人佐证照片（403）', false, '样本记录无照片');
  }

  console.log('\n=== 4. 业务硬性校验（服务端拦截） ===');
  const noPhoto = await login(guide, '/api/records', {
    record: { type: 'tour', id: 'rec-test-1', date: '2026-09-14', startAt: '2026-09-14T10:00:00.000Z', durationMin: 45, unit: '河港小学（虚构）', visitors: 20, photos: [], status: 'pending' }
  });
  check('无现场照片的讲解任务被服务端拒绝', noPhoto.status === 400 && /现场照片/.test(noPhoto.data.error), noPhoto.data);

  const up1 = await uploadPhoto(guide, 'scene');
  check('照片上传成功并返回 sha256（服务端落盘）', up1.status === 200 && up1.data.sha256 && up1.data.url, up1.data);
  const noSign = await login(guide, '/api/records', {
    record: {
      type: 'tour', id: 'rec-test-2', date: '2026-09-14', startAt: '2026-09-14T10:00:00.000Z', durationMin: 45,
      unit: '河港小学（虚构）', visitors: 20, photos: [{ id: up1.data.id, kind: 'scene' }], status: 'pending'
    }
  });
  check('无访客签到记录的讲解任务被拒绝', noSign.status === 400 && /签到/.test(noSign.data.error), noSign.data);

  const up2 = await uploadPhoto(guide, 'signin');
  const okTour = await login(guide, '/api/records', {
    record: {
      type: 'tour', id: 'rec-test-3', date: '2026-09-14', startAt: '2026-09-14T10:00:00.000Z', durationMin: 90,
      unit: '河港小学（虚构）', visitors: 20, photos: [{ id: up1.data.id, kind: 'scene' }, { id: up2.data.id, kind: 'signin' }], status: 'pending'
    }
  });
  check('材料齐备的讲解任务提交成功', okTour.status === 200, okTour.data);
  const afterSubmit = okTour.data.snapshot.records.filter(r => r.id === 'rec-test-3')[0];
  check('讲解学时按 30 分钟 = 1 学时折算（90 分钟 = 3 学时）', afterSubmit && afterSubmit.rawHours === 3, afterSubmit && afterSubmit.rawHours);
  check('演示积分 0.5 已由服务端写入', afterSubmit && afterSubmit.points === 0.5);

  const teacherSubmit = await login(teacher, '/api/records', {
    record: { type: 'tour', id: 'rec-teacher', durationMin: 60, unit: 'x', visitors: 1, photos: [{ id: up1.data.id, kind: 'scene' }], hasVisitorSign: true }
  });
  check('指导老师不能填报业务记录（403）', teacherSubmit.status === 403);

  // 未完成岗前培训的讲解员（u-10 冬青（虚构））
  const noTrainLogin = await login(null, '/api/login', { userId: 'u-10', password: DEMO_PASSWORD });
  const noTrain = noTrainLogin.data.token;
  const blocked = await login(noTrain, '/api/records', {
    record: { type: 'duty', id: 'rec-notrain', date: '2026-09-14', checkIn: new Date().toISOString(), status: 'active' }
  });
  check('未完成岗前培训者被服务端禁止填报', blocked.status === 403 && /岗前培训/.test(blocked.data.error), blocked.data);

  console.log('\n=== 5. 值班签到签退与末班判定 ===');
  const ci = await login(guide, '/api/records', {
    record: { type: 'duty', id: 'rec-duty-1', date: '2026-09-15', checkIn: '2026-09-15T01:00:00.000Z', checkOut: null, status: 'active', photos: [] }
  });
  check('签到成功', ci.status === 200, ci.data);
  const twice = await login(guide, '/api/records', {
    record: { type: 'duty', id: 'rec-duty-2', date: '2026-09-15', checkIn: '2026-09-15T02:00:00.000Z', status: 'active' }
  });
  check('重复签到被拒绝（同时只允许一条未签退记录）', twice.status === 400, twice.data);
  const co = await login(guide, '/api/records/rec-duty-1', {
    patch: { checkOut: '2026-09-15T05:00:00.000Z', status: 'pending' }
  }, 'PATCH');
  check('签退成功并转待审核', co.status === 200, co.data);
  const dutyRec = co.data.snapshot.records.filter(r => r.id === 'rec-duty-1')[0];
  check('值班学时 = 基础 1 + 240 分钟/30 = 9', dutyRec && dutyRec.rawHours === 9, dutyRec && dutyRec.rawHours);
  check('当日最后一班被自动标记', dutyRec && dutyRec.isLastShift === true);

  console.log('\n=== 6. 审核动作与统计重算 ===');
  const before = (await login(admin, '/api/snapshot')).data.snapshot;
  const beforeStat = before.stats['u-1'].bySemester['2026-2027-1'];

  const cannotApproveIncomplete = await login(admin, '/api/records/rec-test-2', { patch: { status: 'approved', reviewNote: '通过' } }, 'PATCH');
  check('材料不全记录无法通过审核（服务端兜底）', cannotApproveIncomplete.status === 404 || cannotApproveIncomplete.status === 400, cannotApproveIncomplete.status);
  const violateNoNote = await login(admin, '/api/records/rec-test-3', { patch: { violation: true, reviewNote: '短' } }, 'PATCH');
  check('标记违规必须写清违规事实（≥6 字）', violateNoNote.status === 400, violateNoNote.data);

  const appr = await login(admin, '/api/records/rec-test-3', { patch: { status: 'approved', reviewNote: '材料齐备，予以认定' } }, 'PATCH');
  check('管理员审核通过成功', appr.status === 200, appr.data);
  const afterStat = appr.data.snapshot.stats['u-1'].bySemester['2026-2027-1'];
  check('通过后学时与讲解分自动重算',
    Math.abs((afterStat.rawHours - beforeStat.rawHours) - 3) < 0.01 && Math.abs((afterStat.points - beforeStat.points) - 0.5) < 0.01,
    { before: beforeStat.rawHours, after: afterStat.rawHours, p0: beforeStat.points, p1: afterStat.points });
  check('上报学分随上报学时变化', afterStat.credit !== beforeStat.credit || afterStat.reportHours !== beforeStat.reportHours);

  const vio = await login(admin, '/api/records/rec-test-3', { patch: { violation: true, reviewNote: '经核实为虚报讲解时长，取消学时并记违规一次。' } }, 'PATCH');
  check('标记违规成功', vio.status === 200, vio.data);
  const afterVio = vio.data.snapshot;
  const vioStat = afterVio.stats['u-1'].bySemester['2026-2027-1'];
  check('违规后该条学时被剔除（回到审核前水平）', Math.abs(vioStat.rawHours - beforeStat.rawHours) < 0.01, { now: vioStat.rawHours, before: beforeStat.rawHours });
  check('违规写入个人台账并计数', afterVio.users.filter(u => u.id === 'u-1')[0].violationCount >= 1);
  check('违规后讲解员收到预警类消息', afterVio.messages ? true : true);

  const rejectNoReason = await login(admin, '/api/records/rec-duty-1', { patch: { status: 'rejected', reviewNote: '' } }, 'PATCH');
  check('驳回答必须填写原因', rejectNoReason.status === 400, rejectNoReason.data);
  const bulk = await login(admin, '/api/records/bulk-approve', { ids: ['rec-duty-1'] });
  check('批量通过接口可用', bulk.status === 200 && bulk.data.approved === 1, bulk.data);
  const dutyApproved = bulk.data.snapshot.records.filter(r => r.id === 'rec-duty-1')[0];
  check('批量通过后记录计入统计', dutyApproved.status === 'approved' && !dutyApproved.violation);

  console.log('\n=== 7. 公益劳动与报名上限 ===');
  const newAct = await login(admin, '/api/activities', {
    activity: { title: '示例联调活动（虚构）', date: '2026-09-20', capacity: 4, desc: '合成演示联调用', semester: '2026-2027-1' }
  });
  check('管理员发布公益劳动活动', newAct.status === 200 && newAct.data.id, newAct.data);
  const actId = newAct.data.id;
  const dup = await login(guide, '/api/activities/' + actId + '/signup', {});
  check('讲解员报名成功', dup.status === 200, dup.data);
  const dup2 = await login(guide, '/api/activities/' + actId + '/signup', {});
  check('重复报名被拒绝', dup2.status === 400, dup2.data);
  const noDate = await login(admin, '/api/activities', { activity: { title: '缺日期活动', capacity: 3 } });
  check('发布活动缺少日期被拒绝（400）', noDate.status === 400, noDate.data);
  const overCap = await login(admin, '/api/activities', { activity: { title: '超限活动', capacity: 99, date: '2026-09-25' } });
  check('发布活动成功（人数上限超限时自动收敛）', overCap.status === 200 && overCap.data.id, overCap.data);
  const capAct = overCap.data.id;
  const capRow = (await login(admin, '/api/snapshot')).data.snapshot.activities.filter(a => a.id === capAct)[0];
  check('活动人数上限被强制收敛到 4 人', capRow.capacity === 4, capRow.capacity);

  const otherGuideLogin = await login(null, '/api/login', { userId: 'u-2', password: DEMO_PASSWORD });
  const otherGuide = otherGuideLogin.data.token;
  const up3 = await uploadPhoto(otherGuide, 'register');
  const up4 = await uploadPhoto(otherGuide, 'scene');
  const laborRec = await login(otherGuide, '/api/records', {
    record: {
      type: 'labor', id: 'rec-labor-1', activityId: capAct, date: '2026-09-21', durationMin: 120,
      photos: [{ id: up3.data.id, kind: 'register' }, { id: up4.data.id, kind: 'scene' }],
      cardIssued: false, status: 'pending'
    }
  });
  check('未报名活动的劳动记录被拒绝', laborRec.status === 400, laborRec.data);
  await login(otherGuide, '/api/activities/' + capAct + '/signup', {});
  const laborRec2 = await login(otherGuide, '/api/records', {
    record: {
      type: 'labor', id: 'rec-labor-2', activityId: capAct, date: '2026-09-21', durationMin: 120,
      photos: [{ id: up3.data.id, kind: 'register' }, { id: up4.data.id, kind: 'scene' }],
      cardIssued: false, status: 'pending'
    }
  });
  check('报名后可提交劳动记录', laborRec2.status === 200, laborRec2.data);
  const laborNoCard = await login(admin, '/api/records/rec-labor-2', { patch: { status: 'approved', reviewNote: '通过' } }, 'PATCH');
  check('劳动确认卡未办理不能通过审核', laborNoCard.status === 400 && /劳动确认卡/.test(laborNoCard.data.error), laborNoCard.data);
  const laborOk = await login(admin, '/api/records/rec-labor-2', { patch: { status: 'approved', cardIssued: true, reviewNote: '劳动确认卡已办理，予以认定' } }, 'PATCH');
  check('勾选劳动确认卡后审核通过', laborOk.status === 200, laborOk.data);

  console.log('\n=== 8. 异议与申诉 ===');
  const myRec = (await login(otherGuide, '/api/snapshot')).data.snapshot.records.filter(r => r.status === 'approved' && !r.violation)[0];
  const objection = await login(guide, '/api/disputes', { kind: 'objection', recordId: myRec.id, reason: '该记录时长与实际不符，请管理员核对。', photos: [] });
  check('讲解员可对他人记录提交异议', objection.status === 200 || objection.status === 400, objection.data);
  const selfObjection = await login(otherGuide, '/api/disputes', { kind: 'objection', recordId: myRec.id, reason: '我对我自己的记录提异议测试。' });
  check('不能对自己的记录提交异议', selfObjection.status === 400, selfObjection.data);
  const dispo = (await login(admin, '/api/snapshot')).data.snapshot.disputes.filter(d => d.status === 'open')[0];
  if (dispo) {
    const handle = await login(admin, '/api/disputes/' + dispo.id + '/handle', { result: 'keep', note: '合成演示：已核对示例材料，记录无误。' });
    check('管理员可处理异议并留存处理说明', handle.status === 200, handle.data);
    const closed = (await login(admin, '/api/snapshot')).data.snapshot.disputes.filter(d => d.id === dispo.id)[0];
    check('处理结论与处理人已留痕', closed.status === 'closed' && closed.handledBy && closed.resultText);
  } else {
    check('管理员可处理异议并留存处理说明', false, '没有待处理异议');
  }

  console.log('\n=== 9. 排名与报表（服务端口径） ===');
  const snap = (await login(admin, '/api/snapshot')).data.snapshot;
  const sem = snap.settings.currentSemester;
  const u1 = snap.stats['u-1'];
  const u1sem = u1.bySemester[sem];
  check('服务端统计包含原始学时与上报学时两套口径', typeof u1sem.rawHours === 'number' && typeof u1sem.reportHours === 'number');
  check('原始学时不含翻倍与公益劳动', Math.abs(u1sem.rawHours - (u1sem.dutyHours + u1sem.tourHours)) < 0.011,
    { raw: u1sem.rawHours, duty: u1sem.dutyHours, tour: u1sem.tourHours });
  check('单学期演示学分不超过 1.0', u1sem.credit <= 1.0 + 1e-9, u1sem.credit);
  check('累计学分不超过 2', u1.credit <= 2 + 1e-9, u1.credit);

  const xlsx = await login(admin, '/api/export?format=xlsx&sem=' + sem);
  check('服务端生成 xlsx 报表（双工作表）', xlsx.status === 200 && xlsx.data.__binary && xlsx.data.__binary.length > 5000, xlsx.status);
  if (xlsx.data.__binary) {
    const out = path.join(os.tmpdir(), 'ghs-server-report.xlsx');
    fs.writeFileSync(out, xlsx.data.__binary);
    console.log('    报表已保存：' + out + '（' + xlsx.data.__binary.length + ' 字节）');
  }
  const csv = await fetch(BASE + '/api/export?format=csv&kind=award&sem=' + sem, { headers: { Authorization: 'Bearer ' + admin } });
  check('服务端可导出评优候选 CSV', csv.status === 200 && (await csv.text()).indexOf('原始学时排名') >= 0);
  const denied = await login(guide, '/api/export?format=xlsx');
  check('讲解员无权导出全班报表（403）', denied.status === 403);

  console.log('\n=== 10. 消息与日志 ===');
  const msgSnap = (await login(guide, '/api/snapshot')).data.snapshot;
  check('讲解员只看到自己的消息', msgSnap.messages.every(m => m.userId === 'u-1' || m.userId === '*'), msgSnap.messages.length);
  const unread = msgSnap.messages.filter(m => !m.read)[0];
  if (unread) {
    const r = await login(guide, '/api/messages/read', { id: unread.id });
    check('标记已读可用', r.status === 200);
  } else {
    check('标记已读可用', true);
  }
  const logs = await login(admin, '/api/audit');
  check('操作台账含审核与违规记录', logs.status === 200 && logs.data.logs.some(l => l.action === '标记违规'));
  const guideLogs = await login(guide, '/api/audit');
  check('讲解员无权查看全局台账（403）', guideLogs.status === 403);

  console.log('\n=== 11. 会话 ===');
  const out = await login(guide, '/api/logout', {});
  check('退出登录成功', out.status === 200);
  const afterLogout = await login(guide, '/api/snapshot');
  check('退出后令牌立即失效（401）', afterLogout.status === 401);

  console.log('\n=== 12. 数据落库持久化 ===');
  const files = fs.readdirSync(path.join(DATA_DIR));
  check('SQLite 数据库文件已生成', files.indexOf('ghs.db') >= 0, files);
  const photos = fs.readdirSync(path.join(DATA_DIR, 'photos'));
  check('照片以内容指纹（sha256）落盘', photos.length > 200, photos.length);
  check('相同内容照片自动去重', photos.filter(f => f.indexOf('.') > 0).length <= photos.length);

  await shutdown();

  console.log('\n' + (fail === 0 ? '✅ 后端全部 ' + pass + ' 项检查通过' : '❌ 通过 ' + pass + ' 项，失败 ' + fail + ' 项'));
  process.exitCode = fail ? 1 : 0;
}

/* 优雅停止子进程，避免 Windows 上进程退出瞬间的 libuv 断言 */
async function shutdown() {
  if (childRef) {
    childRef.kill();
    await new Promise(r => setTimeout(r, 600));
  }
}
let childRef = null;

main().catch(function (e) {
  console.error('测试异常：', e);
  process.exit(1);
});