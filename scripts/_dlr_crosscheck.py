# -*- coding: utf-8 -*-
"""大六壬排盘全量交叉校验（双引擎独立实现对照）
引擎A: daliuren-skill / paipan.py  (Python, MIT, 古籍原盘验证过)
引擎B: liuren-ts-lib getLiuRenByYueJiang (TypeScript, Apache-2.0)

覆盖：60 日柱 × 12 占时 × 12 月将 = 8640 局（穷举整个盘面空间）
比对：天地盘12位 / 四课上神 / 四课下神 / 三传 / 三传天将 / 全盘12将 / 课体 / 旬空 / 驿马

用法: python scripts/_dlr_crosscheck.py [--limit N]
输出: _tmp_dlr/crosscheck_report.md, _tmp_dlr/crosscheck_diffs.json
"""
import argparse
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE_DIR = os.path.join(ROOT, '_skilltest', 'daliuren-skill', 'scripts')
NODE_SCRIPT = os.path.join(ROOT, 'scripts', '_dlr_crosscheck.mjs')
OUT_DIR = os.path.join(ROOT, '_tmp_dlr')

sys.path.insert(0, ENGINE_DIR)
import paipan as PA  # noqa: E402

G = '甲乙丙丁戊己庚辛壬癸'
Z = '子丑寅卯辰巳午未申酉戌亥'

JIAZI = [G[i % 10] + Z[i % 12] for i in range(60)]

JIANG_MAP = {'贵人': '贵', '螣蛇': '蛇', '腾蛇': '蛇', '蛇': '蛇', '朱雀': '朱', '六合': '合',
             '勾陈': '勾', '青龙': '龙', '天空': '空', '白虎': '虎', '太常': '常',
             '玄武': '玄', '太阴': '阴', '天后': '后'}

KETI_KW = ['重审', '元首', '知一', '比用', '涉害', '见机', '察微', '遥克', '蒿矢', '弹射',
           '昴星', '别责', '八专', '伏吟', '返吟']


def norm_keti(s):
    """归一化课体名称：先判外层盘型（伏吟/返吟），再判九宗门。
    注意 引擎A 的 method 形如 '返吟-有克:涉害(受克深)'，其中含内层名，
    必须按外层优先匹配，否则会把 返吟 误判成 涉害。"""
    s = str(s or '')
    if '伏吟' in s:
        return '伏吟'
    if '返吟' in s or '反吟' in s:
        return '返吟'
    if '别责' in s:
        return '别责'
    if '八专' in s:
        return '八专'
    if '昴星' in s:
        return '昴星'
    if '重审' in s:
        return '重审'
    if '元首' in s:
        return '元首'
    if '比用' in s or '知一' in s:
        return '知一(比用)'
    if '涉害' in s or '见机' in s or '察微' in s:
        return '涉害'
    if '遥克' in s or '蒿矢' in s or '弹射' in s:
        return '遥克'
    return s or '(空)'


def map_jiang(j):
    j = str(j or '').strip()
    if j in JIANG_MAP:
        return JIANG_MAP[j]
    return j[-1:] if j else ''


def build_cases():
    cases = []
    for day in JIAZI:
        for jiang in Z:
            for shi in Z:
                cases.append({'day': day, 'jiang': jiang, 'shi': shi})
    return cases


def run_py(cases):
    out = {}
    for c in cases:
        key = '%s|%s|%s' % (c['day'], c['jiang'], c['shi'])
        try:
            r = PA.paipan(c['day'][0], c['day'][1], c['jiang'], c['shi'])
            out[key] = {
                'top': {Z[i]: r['top'][i] for i in range(12)},
                'sikeUp': ''.join(r['k']),
                'sikeDown': ''.join([c['day'][0], r['k'][0], c['day'][1], r['k'][2]]),
                'chuan': ''.join(r['chuan']),
                'chuanJiang': ''.join(r['jiang']),
                'jiangByDi': {k: map_jiang(v) for k, v in r['jiang_map'].items()},
                'keti': norm_keti(r['method']),
                'methodRaw': r['method'],
                'kong': ''.join(r['kong']),
                'yima': r['yima'],
                'gui': r['gui'],
                'shun': r['shun'],
            }
        except Exception as e:  # noqa: BLE001
            out[key] = {'error': str(e)}
    return out


def run_ts(cases, tmp_cases, tmp_out):
    with open(tmp_cases, 'w', encoding='utf-8') as f:
        json.dump(cases, f, ensure_ascii=False)
    r = subprocess.run(['node', NODE_SCRIPT, tmp_cases, tmp_out],
                       capture_output=True, text=True, encoding='utf-8', cwd=ROOT)
    sys.stderr.write((r.stdout or '') + (r.stderr or ''))
    with open(tmp_out, encoding='utf-8') as f:
        rows = json.load(f)
    return {row['key']: row for row in rows}


def cmp_case(a, b):
    """返回差异列表 [(维度, A值, B值)]"""
    diffs = []
    if 'error' in a or b.get('error'):
        return [('引擎异常', a.get('error', ''), b.get('error', ''))]

    ta, tb = a['top'], b.get('tianPan') or {}
    bad = [k for k in Z if ta.get(k) != tb.get(k)]
    if bad:
        diffs.append(('天地盘', ''.join(ta[k] for k in Z), ''.join(tb.get(k, '?') for k in Z)))

    if a['sikeUp'] != b.get('sikeUp'):
        diffs.append(('四课上神', a['sikeUp'], b.get('sikeUp')))
    if a['sikeDown'] != b.get('sikeDown'):
        diffs.append(('四课下神', a['sikeDown'], b.get('sikeDown')))
    if a['chuan'] != ''.join(b.get('chuan') or []):
        diffs.append(('三传', a['chuan'], ''.join(b.get('chuan') or [])))
    if a['chuanJiang'] != ''.join(b.get('chuanJiang') or []):
        diffs.append(('三传天将', a['chuanJiang'], ''.join(b.get('chuanJiang') or [])))
    if a['keti'] != norm_keti(b.get('keTi')):
        diffs.append(('课体', a['keti'], norm_keti(b.get('keTi')) + '/' + str(b.get('keTi'))))
    if a['kong'] != ''.join(b.get('kong') or []):
        diffs.append(('旬空', a['kong'], ''.join(b.get('kong') or [])))
    if a['yima'] != (b.get('yima') or ''):
        diffs.append(('驿马', a['yima'], b.get('yima')))

    jb = b.get('jiangByDi') or {}
    badj = [k for k in Z if a['jiangByDi'].get(k) != jb.get(k)]
    if badj:
        diffs.append(('全盘天将', ''.join(a['jiangByDi'].get(k, '?') for k in Z),
                      ''.join(jb.get(k, '?') for k in Z)))
    return diffs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--limit', type=int, default=0, help='只跑前 N 局（0=全量 8640）')
    args = ap.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    cases = build_cases()
    if args.limit:
        cases = cases[:args.limit]
    print('用例总数: %d' % len(cases))

    print('>>> 引擎A (daliuren-skill / Python) 计算中 ...')
    A = run_py(cases)
    print('>>> 引擎B (liuren-ts-lib / TS) 计算中 ...')
    B = run_ts(cases,
               os.path.join(OUT_DIR, '_cc_cases.json'),
               os.path.join(OUT_DIR, '_cc_ts.json'))

    dims = ['天地盘', '四课上神', '四课下神', '三传', '三传天将', '全盘天将', '课体', '旬空', '驿马', '引擎异常']
    stat = {d: 0 for d in dims}
    allbad = {d: [] for d in dims}
    clean = 0
    details = []

    for c in cases:
        key = '%s|%s|%s' % (c['day'], c['jiang'], c['shi'])
        ds = cmp_case(A.get(key, {}), B.get(key, {}))
        if not ds:
            clean += 1
            continue
        hit = set()
        for dim, va, vb in ds:
            stat[dim] = stat.get(dim, 0) + 1
            hit.add(dim)
            if len(allbad.setdefault(dim, [])) < 400:
                allbad[dim].append({'key': key, 'A': va, 'B': vb})
        details.append({'key': key, 'dims': sorted(hit), 'diff': [[d, a, b] for d, a, b in ds]})

    total = len(cases)
    with open(os.path.join(OUT_DIR, 'crosscheck_diffs.json'), 'w', encoding='utf-8') as f:
        json.dump({'total': total, 'clean': clean, 'stat': stat,
                   'samples': {k: v[:60] for k, v in allbad.items()},
                   'details': details[:3000]}, f, ensure_ascii=False, indent=1)

    # ---- 报告 ----
    L = []
    L.append('# 大六壬排盘引擎 全量交叉校验报告\n')
    L.append('> 两套**完全独立实现**在大六壬盘面空间上逐字段对照，不依赖任何单一实现的自证。\n')
    L.append('- 引擎A：`daliuren-skill/paipan.py`（Python，MIT，已用《断案疏正》古籍原盘验证）')
    L.append('- 引擎B：`liuren-ts-lib` v3.1.0 `getLiuRenByYueJiang`（TypeScript，Apache-2.0，LookFate）')
    L.append('- 用例空间：60 日柱 × 12 月将 × 12 占时 = **%d 局**（穷举）' % total)
    L.append('- 比对字段：天地盘 12 位、四课上神、四课下神、三传、三传天将、全盘 12 天将、课体、旬空、驿马\n')
    L.append('## 1. 总体一致率\n')
    L.append('| 指标 | 数值 |')
    L.append('|---|---|')
    L.append('| 用例总数 | %d |' % total)
    L.append('| **九维全一致** | **%d（%.2f%%）** |' % (clean, clean * 100.0 / total))
    L.append('| 存在差异 | %d（%.2f%%） |' % (total - clean, (total - clean) * 100.0 / total))
    L.append('')
    L.append('## 2. 各维度一致率\n')
    L.append('| 维度 | 不一致局数 | 一致率 | 判定 |')
    L.append('|---|---|---|---|')
    for d in dims:
        n = stat.get(d, 0)
        rate = (total - n) * 100.0 / total
        verdict = '✅ 完全一致' if n == 0 else ('⚠️ 口径分歧' if rate > 97 else '❌ 需修正')
        L.append('| %s | %d | %.2f%% | %s |' % (d, n, rate, verdict))
    L.append('')

    # 分歧归类
    L.append('## 3. 差异归类与归因\n')
    for d in dims:
        n = stat.get(d, 0)
        if not n:
            continue
        samples = allbad.get(d, [])[:8]
        L.append('### %s　不一致 %d 局（%.2f%%）\n' % (d, n, n * 100.0 / total))
        L.append('| 局 | 引擎A | 引擎B |')
        L.append('|---|---|---|')
        for s in samples:
            L.append('| %s | %s | %s |' % (s['key'], s['A'], s['B']))
        L.append('')

    with open(os.path.join(OUT_DIR, 'crosscheck_report.md'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(L))

    print('\n===== 汇总 =====')
    print('总局数 %d，九维全一致 %d (%.2f%%)' % (total, clean, clean * 100.0 / total))
    for d in dims:
        print('  %-8s 不一致 %5d  (一致率 %.2f%%)' % (d, stat.get(d, 0), (total - stat.get(d, 0)) * 100.0 / total))
    print('报告: _tmp_dlr/crosscheck_report.md')


if __name__ == '__main__':
    main()
