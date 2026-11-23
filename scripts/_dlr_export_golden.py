# -*- coding: utf-8 -*-
"""导出金样本 → JSON fixture（供 TS 引擎回归测试使用）

产物：
  scripts/fixtures/dlr_golden_cases.json  参考 App 40 例（5 校准 + 28 补充 + 7 涉害判别）
  scripts/fixtures/dlr_xls_cases.json     xls 142 例（有填三传者）

为什么要导出而不是在 mjs 里手抄：金样本是**唯一裁决基准**，任何手抄都会引入抄错风险；
本脚本直接 import 三个验证脚本的 CASES 常量，保证 fixture 与 Python 侧永远同源。

用法：
  python scripts/_dlr_export_golden.py
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import _dlr_app5_verify as A5
import _dlr_app28_verify as A28
import _dlr_app7_verify as A7
import _dlr_rule_check as R
import _dlr_xls_verify as X
import xlrd

MINIAPP_SCRIPTS = os.path.normpath(
    os.path.join(HERE, '..', '..', 'agent-miniapp', 'scripts')
)
OUT_DIR = os.path.join(MINIAPP_SCRIPTS, 'fixtures')

# 统一字段（缺失的留 None，由 TS 侧按需比对）
FIELDS = ('no', 'day', 'jiang', 'shi', 'chuan', 'chuan_jiang', 'chuan_dun',
          'sike_up', 'sike_low', 'sike_jiang', 'keti', 'xun', 'kong', 'ju',
          'gongli', 'year', 'nyear', 'benming', 'xingnian', 'branch', 'method')


def norm_case(c, source):
    out = {'source': source}
    for f in FIELDS:
        v = c.get(f)
        if isinstance(v, tuple):
            v = list(v)
        out[f] = v
    # 天将名归一：古籍「螣蛇」= App「腾蛇」，比较前统一
    if out['chuan_jiang']:
        out['chuan_jiang'] = [j.replace('螣', '腾') for j in out['chuan_jiang']]
    if out['sike_jiang']:
        out['sike_jiang'] = [j.replace('螣', '腾') for j in out['sike_jiang']]
    return out


def golden():
    cases = []
    for c in A5.CASES:
        cases.append(norm_case(c, 'app5'))
    for c in A28.CASES:
        cases.append(norm_case(c, 'app28'))
    for c in A7.CASES:
        cases.append(norm_case(c, 'app7'))
    return cases


def xls_cases(src):
    wb = xlrd.open_workbook(src)
    raw = []
    for sh in wb.sheets():
        raw += X.parse_sheet(sh)
    out = []
    for c in raw:
        san = ''.join(t['zhi'] for t in c['san'])
        if len(san) != 3 or any(x not in R.Z for x in san):
            continue
        out.append({
            'day': c['day'],
            'gan': c['gan'],
            'zhi': c['ri_zhi'],
            'jiang': c['jiang'],
            'shi': c['shi'],
            'chuan': san,
        })
    return out


def sweep8640():
    """8640 局全量快照（日柱 × 月将 × 占时）。

    这是 TS 引擎与 Python 参考实现之间**最强的一致性证据**：
    逐局比对三传、四课上神与宗门细分，任何一处口径漂移都会立刻暴露。
    """
    out = []
    for n in range(60):
        day = R.G[n % 10] + R.Z[n % 12]
        for jiang in R.Z:
            for shi in R.Z:
                r = R.paipan(day[0], day[1], jiang, shi)
                out.append({
                    'day': day,
                    'jiang': jiang,
                    'shi': shi,
                    'd': r['d'],
                    'k': ''.join(r['k']),
                    'chuan': ''.join(r['chuan']),
                    'method': r['method'],
                })
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    g = golden()
    gp = os.path.join(OUT_DIR, 'dlr_golden_cases.json')
    with open(gp, 'w', encoding='utf-8') as f:
        json.dump(g, f, ensure_ascii=False, indent=1)
    print('金样本 %d 例 → %s' % (len(g), gp))

    src = r'F:\temp\dlr.xls'
    if os.path.exists(src):
        x = xls_cases(src)
        xp = os.path.join(OUT_DIR, 'dlr_xls_cases.json')
        with open(xp, 'w', encoding='utf-8') as f:
            json.dump(x, f, ensure_ascii=False, indent=1)
        print('xls 三传 %d 例 → %s' % (len(x), xp))
    else:
        print('跳过 xls：找不到 %s' % src)

    s = sweep8640()
    sp = os.path.join(OUT_DIR, 'dlr_sweep8640.json')
    with open(sp, 'w', encoding='utf-8') as f:
        json.dump(s, f, ensure_ascii=False, separators=(',', ':'))
    print('8640 局快照 → %s' % sp)
    return 0


if __name__ == '__main__':
    sys.exit(main())
