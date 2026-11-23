# -*- coding: utf-8 -*-
"""导出大六壬算法文档用的逐步中间量（四课/克贼/涉害深度/三传）。

仅用于生成 `docs/大六壬算法逻辑.md` 的示例段落，不参与生产逻辑。

用法：
  python scripts/_dlr_doc_examples.py            # 跑文档选定的示例集
  python scripts/_dlr_doc_examples.py 丙子 巳 戌  # 单例展开
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _dlr_rule_check as R
import _dlr_app5_verify as A5

Z, G = R.Z, R.G


def dump(gan, zhi, jiang, shi, cfg=None):
    r = R.paipan(gan, zhi, jiang, shi, cfg)
    d = r['d']
    k = r['k']
    print('=' * 72)
    print('%s日  %s将  %s时   →  d = (%d - %d) mod 12 = %d%s' % (
        gan + zhi, jiang, shi, Z.index(jiang), Z.index(shi), d,
        '  【伏吟】' if d == 0 else ('  【返吟】' if d == 6 else '')))
    pan = {g: Z[(Z.index(g) + d) % 12] for g in Z}
    print('天地盘：' + '  '.join('%s:%s' % (g, pan[g]) for g in '子丑寅卯辰巳午未申酉戌亥'))
    lows = [gan, k[0], zhi, k[2]]
    print('四课：')
    for i in range(4):
        t, u = r['kz'][i]
        print('    %d课  下=%-2s 上=%-2s  %s' % (i + 1, lows[i], k[i], t))
    zei = [u for t, u in r['kz'] if t == '贼']
    ke = [u for t, u in r['kz'] if t == '克']
    print('贼(下贼上)=%s   克(上克下)=%s' % (zei or '无', ke or '无'))
    cands = list(dict.fromkeys(zei or ke))
    if cands:
        print('涉害深度（若需比用/涉害）：')
        for x in cands:
            dep = R._shehai_depth(x, d, R.DEFAULT_CFG if cfg is None else dict(R.DEFAULT_CFG, **cfg))
            lin = Z[(Z.index(x) - d) % 12]
            print('    候补 %s：所临地盘宫=%s，路径 %s→%s，克我数=%d' % (
                x, lin, lin, x, dep))
    print('三传：%s → %s → %s    课体：%s' % (r['chuan'][0], r['chuan'][1], r['chuan'][2], r['method']))
    full = A5.paipan_full(gan, zhi, jiang, shi, '乙卯', 2026)
    print('天将：' + '  '.join('%s:%s' % (g, full['jiang'][pan[g]]) for g in '子丑寅卯辰巳午未申酉戌亥'))
    print('旬：%s  空亡=%s  贵人=%s(%s)  局数=%d' % (
        full['xun'], ''.join(full['kong']), full['gui'],
        '昼贵' if A5.is_day(shi) else '夜贵',
        (Z.index(shi) - Z.index(jiang)) % 12 + 1))
    print('遁干：' + '  '.join('%s%s' % (x, '〇' if x in full['kong'] else full['dun'][x]) for x in r['chuan']))
    return r


EXAMPLES = [
    ('乙', '丑', '亥', '子'),   # 1 贼克·重审
    ('丙', '子', '巳', '戌'),   # 2 涉害·见机（S2 判别样本）
    ('辛', '未', '卯', '午'),   # 3 别责·柔日（App 定标 亥未未）
    ('庚', '申', '申', '申'),   # 4 伏吟·自任
    ('己', '未', '戌', '子'),   # 5 八专
    ('庚', '寅', '申', '申'),   # 6 返吟·有克（App 例5 申寅巳）
    ('癸', '亥', '亥', '亥'),   # 7 伏吟·不虞（癸日有贼克）
]


def main():
    if len(sys.argv) == 4:
        day, jiang, shi = sys.argv[1:]
        dump(day[0], day[1], jiang, shi)
        return 0
    for args in EXAMPLES:
        dump(*args)
    return 0


if __name__ == '__main__':
    sys.exit(main())
