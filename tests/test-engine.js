/* 合成演示规则与数据冒烟测试（node tests/test-engine.js） */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const os = require('os');
const JS_DIR = path.join(__dirname, '..', 'js');
const sandbox = { console, TextEncoder, Blob, setTimeout, clearTimeout, URL };
sandbox.window = sandbox;
vm.createContext(sandbox);
['util.js', 'xlsx.js', 'rules.js', 'seed.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(JS_DIR, f), 'utf8'), sandbox, { filename: f });
});
const G = sandbox.GHS;
const db = G.Seed.build();
const s = db.settings;
let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('  ✔ ' + name);
  else { failures++; console.log('  ✘ ' + name + (extra ? '  → ' + extra : '')); }
}
const PAST = '2025-2026-2', NOW = '2026-2027-1';
const rows = G.Rules.rankings(db, NOW, s);
const xiaozhou = rows.rows.find(r => r.name === '小舟（虚构）');
const ache = rows.rows.find(r => r.name === '阿澈（虚构）');
const nanxing = rows.rows.find(r => r.name === '南星（虚构）');
const qiushi = rows.rows.find(r => r.name === '秋实（虚构）');
const dongqing = rows.rows.find(r => r.name === '冬青（虚构）');
const zhouPast = xiaozhou.totals.bySemester[PAST];

console.log('\n=== 合成数据与初始参数 ===');
check('默认规则版本为合成演示 demo-1.0 且参数为虚构示例', s.ruleVersion === 'demo-1.0' && s.minutesPerHour === 30 && s.tourPoint === 0.5 && s.pointsThreshold === 3 && s.hoursPerCredit === 20 && s.creditCapSemester === 1 && s.creditNeedDutyHours === 24 && s.laborMaxPerActivity === 4);
check('10名讲解员与管理员/指导老师均为标明虚构的合成账号', db.users.length === 12 && db.users.every(u => u.name.indexOf('（虚构）') >= 0));
check('学号为明显演示编号 DEMO-*', db.users.filter(u => u.studentId).every(u => /^DEMO-/.test(u.studentId)));
check('参观单位全部为虚构', db.records.filter(r => r.type === 'tour').every(r => r.unit.indexOf('（虚构）') >= 0));
check('活动均标明合成演示且人数上限为4', db.activities.length === 5 && db.activities.every(a => a.title.indexOf('合成演示') >= 0 && a.capacity === 4));
check('照片均为本地生成SVG占位且带合成标识', db.seedPhotoQueue.length === 299 && db.seedPhotoQueue.every(x => decodeURIComponent(G.Seed.SVG(x).split(',')[1]).indexOf('合成演示占位图') >= 0));
check('消息与异议文本均含合成/虚构标识', db.messages.every(m => /合成|虚构|示例/.test(m.title + m.body)) && db.disputes.every(d => /合成演示/.test(d.reason)));

console.log('\n=== 规则口径 ===');
const duty120 = G.Rules.computeRecord({ type: 'duty', status: 'approved', checkIn: '2026-09-01T09:00:00', checkOut: '2026-09-01T11:00:00' }, s);
check('30分钟=1学时；120分钟值班=基础1+4=5学时', duty120.rawHours === 5, duty120.rawHours);
check('值班基础1学时：30分钟值班=1+1=2学时', G.Rules.computeRecord({ type: 'duty', status: 'approved', checkIn: '2026-09-01T09:00:00', checkOut: '2026-09-01T09:30:00' }, s).rawHours === 2);
const tourOk = G.Rules.computeRecord({ type: 'tour', status: 'approved', durationMin: 90, hasVisitorSign: true, photos: [{ kind: 'scene' }] }, s);
check('讲解90分钟=3学时，每次通过审核+0.5示例积分', tourOk.rawHours === 3 && tourOk.points === 0.5, JSON.stringify(tourOk));
check('无现场图不计学时积分', G.Rules.computeRecord({ type: 'tour', status: 'approved', durationMin: 60, photos: [] }, s).countable === false);
check('有现场图但无访客签到材料不计', G.Rules.computeRecord({ type: 'tour', status: 'approved', durationMin: 60, photos: [{ kind: 'scene' }] }, s).countable === false);
check('劳动确认卡未确认时材料不全', G.Rules.materialsOf({ type: 'labor', cardIssued: false, photos: [{ kind: 'register' }, { kind: 'scene' }] }).issues.join('').indexOf('劳动确认卡') >= 0);
check('小舟示例积分累计≥3且值班学时≥24 → 满足演示学分条件', xiaozhou.totals.meetsCreditCondition === true && xiaozhou.totals.meetsPoints && xiaozhou.totals.meetsDutyHours);
check('小舟上学期讲解上报学时翻倍', zhouPast.doubledApplied === true && zhouPast.doubled > 0);
check('原始学时不含翻倍与公益劳动：原始=上报-翻倍-公益劳动', Math.abs(zhouPast.rawHours - (zhouPast.reportHours - zhouPast.doubled - zhouPast.laborHours)) < 0.02);
check('单学期演示学分封顶 1.0', zhouPast.credit <= 1.0 + 1e-9 && xiaozhou.totals.creditBeforeCap >= xiaozhou.totals.credit);
check('两学期累计学分封顶 2.0', xiaozhou.totals.credit <= 2 + 1e-9);
check('未达标者不满足演示学分条件', rows.rows.filter(r => !r.totals.meetsCreditCondition).length > 0);
check('违规记录不计入学时：阿澈有2次示例违规并触发预警', ache.violationCount === 2 && ache.warned === true && ache.totals.rejectedRawHours > 0);
check('缺访客签到示意被识别为材料不全（南星）', nanxing.totals.materialsIssues.length > 0);
check('劳动确认卡未确认被识别为材料不全（秋实）', qiushi.totals.materialsIssues.some(x => x.issues.join('').indexOf('劳动确认卡') >= 0));
check('未完成演示培训的冬青无任何学时', dongqing.semester.rawHours === 0);
check('并列名次处理正确（1,1,3 式）', (function () { const test = [{ v: 5 }, { v: 3 }, { v: 5 }]; const r = G.Util.rankBy(test, x => x.v); return r[0].__rank === 1 && r[1].__rank === 1 && r[2].__rank === 3; })());
check('学期隔离：本学期原始学时等于本学期分项统计', rows.rows.every(r => Math.abs(r.semester.rawHours - r.totals.bySemester[NOW].rawHours) < 1e-9));
check('规则仅作为合成演示：所有公示榜单姓名标明虚构', rows.byHours.every(r => r.name.indexOf('（虚构）') >= 0));

const blob = G.XLSX.build([{ name: '合成演示报表', rows: [['姓名', '学时'], ['小舟（虚构）', 41]] }]);
blob.arrayBuffer().then(function (buf) {
  const outPath = path.join(os.tmpdir(), 'ghs-synthetic-report-test.xlsx');
  fs.writeFileSync(outPath, Buffer.from(buf));
  const bytes = new Uint8Array(buf);
  check('Excel 导出可生成 ZIP 工作簿', bytes.length > 1000 && bytes[0] === 0x50 && bytes[1] === 0x4b);
  console.log('\n' + (failures ? '❌ 失败 ' + failures + ' 项' : '✅ 全部合成规则与数据校验通过'));
  process.exit(failures ? 1 : 0);
});
