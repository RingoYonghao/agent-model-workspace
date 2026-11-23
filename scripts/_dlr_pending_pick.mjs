// 为 9 个零样本分支 + 独足格 自动挑选「2026-10-25 之后真实可达」的起课时间
import { readFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { Solar } = require('F:/Workspaces/58部门ai/agent-model/agent-miniapp/node_modules/lunar-typescript');

const JQ2JIANG = {
  雨水: '亥', 春分: '戌', 谷雨: '酉', 小满: '申', 夏至: '未', 大暑: '午',
  处暑: '巳', 秋分: '辰', 霜降: '卯', 小雪: '寅', 冬至: '丑', 大寒: '子',
};
const CLOCK = { 子: '00:30', 丑: '02:30', 寅: '04:30', 卯: '06:30', 辰: '08:30', 巳: '10:30',
                午: '12:30', 未: '14:30', 申: '16:30', 酉: '18:30', 戌: '20:30', 亥: '22:30' };
const TARGETS = ['伏吟·不虞', '伏吟·自任·杜传', '伏吟·自信', '伏吟·自信·杜传',
  '返吟·无亲(驿马发用)', '返吟·有克:元首', '返吟·有克:比用', '返吟·有克:涉害', '遥克·弹射·比'];

const all = JSON.parse(readFileSync('F:/Workspaces/58部门ai/agent-model/_tmp_dlr/_all8640.json', 'utf8'));

// 建立 (日柱|将) -> 最近可达日期（2023-01-01 起扫 5 年，取 2026-10-25 之后最近的一个）
// 节气日前后 2 天禁用：换将边界上不同 App 判定可能不一致，验证需避开
const TODAY = 20261025;
const start = Solar.fromYmd(2023, 1, 1);
const ymdOf = (s) => s.getYear() * 10000 + s.getMonth() * 100 + s.getDay();

// 第一趟：只把「中气日」前后 1 天登记为禁用（换将只由中气触发，节气日不换将）
const banned = new Set();
for (let i = 0; i < 1826; i++) {
  const s = Solar.fromYmd(start.getYear(), start.getMonth(), start.getDay()).next(i);
  const jq = s.getLunar().getJieQi();
  if (!jq || !JQ2JIANG[jq]) continue;
  for (let k = -1; k <= 1; k++) banned.add(ymdOf(s.next(k)));
}

// 第二趟：建 (日柱|将) -> 日期
const dateMap = new Map();
let cur = null;
for (let i = 0; i < 1826; i++) {
  const s = Solar.fromYmd(start.getYear(), start.getMonth(), start.getDay()).next(i);
  const l = s.getLunar();
  const jq = l.getJieQi();
  if (jq && JQ2JIANG[jq]) cur = JQ2JIANG[jq];
  if (!cur) continue;
  const ymd = ymdOf(s);
  if (banned.has(ymd)) continue;
  const key = `${l.getDayInGanZhi()}|${cur}`;
  if (!dateMap.has(key)) dateMap.set(key, []);
  dateMap.get(key).push({ ymd, text: `${s.getYear()}-${String(s.getMonth()).padStart(2, '0')}-${String(s.getDay()).padStart(2, '0')}` });
}
const nearest = (gz, jj, futureOnly = true) => {
  const arr = (dateMap.get(`${gz}|${jj}`) || []).sort((a, b) => a.ymd - b.ymd);
  const fut = arr.find((x) => x.ymd >= TODAY);
  if (fut || futureOnly) return fut || null;
  // 无未来日期时取离今天最近的一个（校准例允许用过去的日期）
  return arr.length ? arr.slice().sort((a, b) => Math.abs(a.ymd - TODAY) - Math.abs(b.ymd - TODAY))[0] : null;
};

const byMethod = new Map();
for (const r of all) {
  if (!byMethod.has(r.method)) byMethod.set(r.method, []);
  byMethod.get(r.method).push(r);
}

const PER = 3;
const out = [];
for (const m of TARGETS) {
  // 先按日柱分组，再在组内找可达的（不同月将优先）
  const groups = new Map();
  for (const r of byMethod.get(m) || []) {
    if (!groups.has(r.day)) groups.set(r.day, []);
    groups.get(r.day).push(r);
  }
  const picked = [];
  const usedDays = new Set();
  const usedJj = new Set();
  // 第一轮：日柱、月将都未用过
  for (const [day, list] of groups) {
    if (picked.length >= PER) break;
    if (usedDays.has(day)) continue;
    const hit = list.find((r) => !usedJj.has(r.jiang) && nearest(day, r.jiang));
    if (hit) { picked.push({ ...hit, date: nearest(day, hit.jiang) }); usedDays.add(day); usedJj.add(hit.jiang); }
  }
  // 第二轮：放宽月将限制
  for (const [day, list] of groups) {
    if (picked.length >= PER) break;
    if (usedDays.has(day)) continue;
    const hit = list.find((r) => nearest(day, r.jiang));
    if (hit) { picked.push({ ...hit, date: nearest(day, hit.jiang) }); usedDays.add(day); }
  }
  out.push([m, picked]);
}

// 独足格
const dzu = all.filter((r) => r.method.startsWith('八专') && r.chuan[0] === r.chuan[1] && r.chuan[1] === r.chuan[2]);
const dzuPick = dzu.filter((r) => nearest(r.day, r.jiang)).slice(0, 2).map((r) => ({ ...r, date: nearest(r.day, r.jiang) }));
out.push(['八专·独足格', dzuPick]);

// 口径校准例（xls 已验证、引擎 100% 命中，用于先确认 App 口径一致）
const CALIB = [
  ['乙丑', '亥', '子', '校准·重审', '子亥戌'],
  ['乙丑', '亥', '亥', '校准·伏吟不虞·杜传', '辰丑戌'],
  ['辛卯', '戌', '申', '校准·遥克·蒿矢', '巳未酉'],
  ['己未', '戌', '子', '校准·八专·阴逆三', '丑巳巳'],
  ['庚寅', '申', '申', '校准·伏吟·自任', '申寅巳'],
];
console.log('\n=== 第 0 步：口径校准例（App 须与此一致）===');
for (const [gz, jj, ss, name, chuan] of CALIB) {
  const d = nearest(gz, jj, false);
  const r = all.find((x) => x.day === gz && x.jiang === jj && x.shi === ss);
  console.log(`${gz}日 ${jj}将 ${ss}时   ${d ? d.text + ' ' + CLOCK[ss] : '（该将段无此日柱，用自定义起课）'}   三传 ${r ? r.chuan : '?'}   校验 ${r && r.chuan === chuan ? 'OK' : 'MISMATCH'}   ${name}`);
}

for (const [m, list] of out) {
  console.log(`\n【${m}】 共 ${(byMethod.get(m) || dzu).length} 局`);
  if (!list.length) { console.log('  ✗ 无可达组合'); continue; }
  for (const r of list) {
    console.log(`  ${r.day}日  ${r.jiang}将 ${r.shi}时   →  ${r.date.text} ${CLOCK[r.shi]}   三传 ${r.chuan}   四课上神 ${r.k}${r.d === 0 || r.d === 6 ? '  d=' + r.d : ''}`);
  }
}
