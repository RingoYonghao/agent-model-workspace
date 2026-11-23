// 把「日柱 + 月将 + 占时」换算成 2026 冬 ~ 2027 春 可输入的公历时间
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { Solar } = require('F:/Workspaces/58部门ai/agent-model/agent-miniapp/node_modules/lunar-typescript');

const JQ2JIANG = {
  雨水: '亥', 春分: '戌', 谷雨: '酉', 小满: '申', 夏至: '未', 大暑: '午',
  处暑: '巳', 秋分: '辰', 霜降: '卯', 小雪: '寅', 冬至: '丑', 大寒: '子',
};
const CLOCK = {
  子: '00:30', 丑: '02:30', 寅: '04:30', 卯: '06:30', 辰: '08:30', 巳: '10:30',
  午: '12:30', 未: '14:30', 申: '16:30', 酉: '18:30', 戌: '20:30', 亥: '22:30',
};

// 待验证清单（日柱,月将,占时,分支,三传）
const CASES = [
  ['癸酉', '子', '子', '伏吟·不虞', '丑戌未'],
  ['癸亥', '亥', '亥', '伏吟·不虞', '丑戌未'],
  ['乙丑', '亥', '亥', '伏吟·不虞·杜传（xls 已有，可复核）', '辰丑戌'],
  ['壬申', '子', '子', '伏吟·自任·杜传', '亥申寅'],
  ['壬午', '丑', '丑', '伏吟·自任·杜传', '亥午子'],
  ['丁卯', '子', '子', '伏吟·自信', '卯子午'],
  ['辛未', '寅', '寅', '伏吟·自信', '未丑戌'],
  ['丁亥', '子', '子', '伏吟·自信·杜传', '亥未丑'],
  ['己酉', '卯', '卯', '伏吟·自信·杜传', '酉未丑'],
  ['辛未', '子', '午', '返吟·无亲（驿马发用）', '巳丑辰'],
  ['丁丑', '丑', '未', '返吟·无亲（驿马发用）', '亥未丑'],
  ['己丑', '寅', '申', '返吟·无亲（驿马发用）', '亥未丑'],
  ['癸未', '子', '午', '返吟·有克·元首', '未丑未'],
  ['癸丑', '丑', '未', '返吟·有克·元首', '未丑未'],
  ['丙寅', '子', '午', '返吟·有克·比用', '寅申寅'],
  ['乙亥', '寅', '申', '返吟·有克·比用', '巳亥巳'],
  ['丙子', '卯', '酉', '返吟·有克·比用', '午子午'],
  ['甲子', '子', '午', '返吟·有克·涉害', '寅申寅'],
  ['戊辰', '丑', '未', '返吟·有克·涉害', '亥巳亥'],
  ['丙子', '子', '辰', '遥克·弹射·比', '申辰子'],
  ['壬子', '寅', '亥', '遥克·弹射·比', '午酉子'],
  ['癸未', '丑', '寅', '遥克·弹射·比', '巳辰卯'],
  ['己未', '子', '戌', '八专·独足格', '酉酉酉'],
];

// 扫 2023-01-01 ~ 2027-12-31，逐日维护当月将（月将段约 30 天，日柱周期 60 天，5 年必可达）
const map = new Map(); // `${日柱}|${将}` -> [日期...]
let cur = null;
const start = Solar.fromYmd(2023, 1, 1);
for (let i = 0; i < 1826; i++) {
  const s = Solar.fromYmd(start.getYear(), start.getMonth(), start.getDay()).next(i);
  const l = s.getLunar();
  const jq = l.getJieQi();
  if (jq && JQ2JIANG[jq]) cur = JQ2JIANG[jq];
  if (!cur) continue;
  const gz = l.getDayInGanZhi();
  const key = `${gz}|${cur}`;
  if (!map.has(key)) map.set(key, []);
  map.get(key).push({
    text: `${s.getYear()}-${String(s.getMonth()).padStart(2, '0')}-${String(s.getDay()).padStart(2, '0')}`,
    ymd: s.getYear() * 10000 + s.getMonth() * 100 + s.getDay(),
  });
}
// 每个组合按时间排序，优先取 2026-10-25 之后的（近期好验证），没有则取最近的一个
const TODAY = 20261025;
for (const [k, arr] of map) {
  arr.sort((a, b) => a.ymd - b.ymd);
  const future = arr.filter((x) => x.ymd >= TODAY);
  map.set(k, future.length ? future : [arr[arr.length - 1]]);
}

console.log('日柱  将  时   本次起课时间           分支');
console.log('-'.repeat(84));
let miss = 0;
for (const [gz, jj, ss, name, chuan] of CASES) {
  const arr = map.get(`${gz}|${jj}`) || [];
  if (!arr.length) { console.log(`✗ ${gz} ${jj}将 ${ss}时  ${name}  —— 2023~2027 无此组合`); miss++; continue; }
  const d = arr[0];
  const alt = arr[1] ? '  备选:' + arr[1].text : '';
  console.log(`${gz}  ${jj}将 ${ss}时  ${d.text} ${CLOCK[ss]}      ${name}  [${chuan}]${alt}`);
}
console.log('-'.repeat(84));
console.log(`共 ${CASES.length} 例，不可达 ${miss} 例`);
