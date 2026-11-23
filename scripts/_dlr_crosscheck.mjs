// 大六壬双引擎全量交叉校验 —— Node 侧（liuren-ts-lib）
// 用法: node scripts/_dlr_crosscheck.mjs <cases.json> <out.json>
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const ESM = 'F:/Workspaces/58部门ai/agent-model/_skilltest/node_modules/liuren-ts-lib/dist/esm/index.js';
const lib = await import(pathToFileURL(ESM).href);
const getLiuRenByYueJiang = lib.getLiuRenByYueJiang || lib.default.getLiuRenByYueJiang;

const PY2Z = { zi: '子', chou: '丑', yin: '寅', mao: '卯', chen: '辰', si: '巳', wu: '午', wei: '未', shen: '申', you: '酉', xu: '戌', hai: '亥' };

function mapJiang(j) {
  const t = String(j || '').trim();
  const D = { '贵人': '贵', '螣蛇': '蛇', '腾蛇': '蛇', '蛇': '蛇', '朱雀': '朱', '六合': '合', '勾陈': '勾',
    '青龙': '龙', '天空': '空', '白虎': '虎', '太常': '常', '玄武': '玄', '太阴': '阴', '天后': '后' };
  if (D[t]) return D[t];
  return t ? t[t.length - 1] : '';
}

const cases = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const out = [];
const t0 = Date.now();

for (const c of cases) {
  const key = `${c.day}|${c.jiang}|${c.shi}`;
  try {
    const r = getLiuRenByYueJiang(c.jiang, c.shi, c.day);
    if (!r || !r.tianDiPan) { out.push({ key, error: 'empty' }); continue; }
    const tianPan = {};
    for (const [p, z] of Object.entries(r.tianDiPan.diPan || {})) tianPan[z] = r.tianDiPan.tianPan[p];
    const jiangByDi = {};
    for (const [p, j] of Object.entries(r.tianDiPan.tianJiang || {})) jiangByDi[PY2Z[p]] = mapJiang(j);
    const sk = r.siKe || {};
    const pick = (k) => (Array.isArray(k) ? String(k[0] || '') : '');
    const up = [pick(sk.ke1), pick(sk.ke2), pick(sk.ke3), pick(sk.ke4)].map((s) => s.slice(0, 1));
    const down = [pick(sk.ke1), pick(sk.ke2), pick(sk.ke3), pick(sk.ke4)].map((s) => s.slice(1));
    const sc = r.sanChuan || {};
    const chuan = [sc.chuChuan, sc.zhongChuan, sc.moChuan].map((x) => (Array.isArray(x) ? String(x[0] || '') : ''));
    const chuanJiang = [sc.chuChuan, sc.zhongChuan, sc.moChuan].map((x) => (Array.isArray(x) ? mapJiang(x[1]) : ''));
    out.push({
      key,
      tianPan,
      sikeUp: up.join(''),
      sikeDown: down.join(''),
      chuan,
      chuanJiang,
      keTi: String(sc.keTi || ''),
      kong: (r.dateInfo && r.dateInfo.kong) || [],
      yima: (r.dateInfo && r.dateInfo.yima) || '',
      dingma: (r.dateInfo && r.dateInfo.dingma) || '',
      tianma: (r.dateInfo && r.dateInfo.tianma) || '',
      jiangByDi,
    });
  } catch (e) {
    out.push({ key, error: String(e && e.message || e) });
  }
}

fs.writeFileSync(process.argv[3], JSON.stringify(out), 'utf8');
const errs = out.filter((x) => x.error).length;
console.log(`TS done: ${out.length} cases, ${errs} errors, ${Date.now() - t0}ms`);
