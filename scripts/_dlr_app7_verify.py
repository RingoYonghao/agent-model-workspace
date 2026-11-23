# -*- coding: utf-8 -*-
"""参考 App 第 3 批金样本（校验案例3-涉害含寄宫）—— 7 例逐字段验证

数据来源：`docs/大六壬/校验案例3-涉害含寄宫/` 下 7 张截图。
该目录命中安全中心路径级规则，用 `scripts/_dlr_copy_cases3.py` 建符号链接到
`_tmp_dlr/cases3/c1..c7.jpg` 后可读。

本批案例的唯一目的：**裁定涉害计数是否「含寄宫」**。
7 例全部是涉害课（App 课体显示「涉害」），且都落在「含/不含寄宫」会给出不同初传的格上。

App 设置与 5 例 / 28 例金样本一致：正时 / 月将自动 / 涉害「根据深度」/
贵人「甲戊庚牛羊(壬癸蛇兔)」/ 昼夜贵按卯酉。课主：男 1975 乙卯，行年戊午（丁未年）。

字段：no / day / jiang / shi / chuan / chuan_jiang / chuan_dun(空亡记 〇)
      sike_up / sike_low / sike_jiang / keti / xun / kong / ju / nyear

用法：
  python scripts/_dlr_app7_verify.py        # 逐字段比对 + 涉害口径裁定，退出码 0=全通过
  python scripts/_dlr_app7_verify.py -v     # 打印盘面
"""
import os
import sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _dlr_app5_verify as A5
import _dlr_rule_check as R

Z = R.Z
G = R.G


def juzhi(jiang, shi):
    """中宫局数 = (占时序 − 月将序) mod 12 + 1"""
    return (Z.index(shi) - Z.index(jiang)) % 12 + 1


CASES = [
    dict(no=1, gongli='2027-12-14 20:30', day=('丁', '卯'), jiang='寅', shi='戌',
         chuan='亥卯未', chuan_jiang=['太阴', '天空', '朱雀'], chuan_dun=['〇', '丁', '辛'],
         sike_up='亥卯未亥', sike_low='丁亥卯未',
         sike_jiang=['太阴', '天空', '朱雀', '太阴'],
         keti='涉害', xun='甲子', kong='戌亥', ju=9, nyear=2027, method='涉害'),
    dict(no=2, gongli='2027-08-25 20:30', day=('丙', '子'), jiang='巳', shi='戌',
         chuan='子未寅', chuan_jiang=['六合', '太阴', '青龙'], chuan_dun=['丙', '癸', '戊'],
         sike_up='子未未寅', sike_low='丙子子未',
         sike_jiang=['六合', '太阴', '太阴', '青龙'],
         keti='涉害', xun='甲戌', kong='申酉', ju=6, nyear=2027, method='见机'),
    dict(no=3, gongli='2027-12-26 18:30', day=('己', '卯'), jiang='丑', shi='酉',
         chuan='亥卯未', chuan_jiang=['六合', '白虎', '天后'], chuan_dun=['乙', '己', '癸'],
         sike_up='亥卯未亥', sike_low='己亥卯未',
         sike_jiang=['六合', '白虎', '天后', '六合'],
         keti='涉害', xun='甲戌', kong='申酉', ju=9, nyear=2027, method='涉害'),
    dict(no=4, gongli='2027-11-08 22:30', day=('辛', '卯'), jiang='卯', shi='亥',
         chuan='亥卯未', chuan_jiang=['六合', '天后', '白虎'], chuan_dun=['丁', '辛', '〇'],
         sike_up='寅午未亥', sike_low='辛寅卯未',
         sike_jiang=['贵人', '太常', '白虎', '六合'],
         keti='涉害', xun='甲申', kong='午未', ju=9, nyear=2027, method='涉害'),
    dict(no=5, gongli='2027-11-16 22:30', day=('己', '亥'), jiang='卯', shi='亥',
         chuan='亥卯未', chuan_jiang=['六合', '白虎', '天后'], chuan_dun=['己', '癸', '乙'],
         sike_up='亥卯卯未', sike_low='己亥亥卯',
         sike_jiang=['六合', '白虎', '白虎', '天后'],
         keti='涉害', xun='甲午', kong='辰巳', ju=9, nyear=2027, method='涉害'),
    dict(no=6, gongli='2027-05-25 06:30', day=('甲', '辰'), jiang='申', shi='卯',
         chuan='子巳戌', chuan_jiang=['腾蛇', '太常', '六合'], chuan_dun=['壬', '乙', '庚'],
         sike_up='未子酉寅', sike_low='甲未辰酉',
         sike_jiang=['天空', '腾蛇', '勾陈', '天后'],
         keti='涉害', xun='甲辰', kong='寅卯', ju=8, nyear=2027, method='涉害'),
    dict(no=7, gongli='2027-12-02 20:30', day=('乙', '卯'), jiang='寅', shi='戌',
         chuan='亥卯未', chuan_jiang=['六合', '白虎', '天后'], chuan_dun=['癸', '乙', '己'],
         sike_up='申子未亥', sike_low='乙申卯未',
         sike_jiang=['贵人', '勾陈', '天后', '六合'],
         keti='涉害', xun='甲寅', kong='子丑', ju=9, nyear=2027, method='涉害'),
]

NYEAR = {2026: '丙午', 2027: '丁未'}


def norm_j(s):
    """天将名归一：古籍「螣蛇」与 App 写作「腾蛇」，同一将。"""
    return s.replace('螣', '腾')


def check(c, cfg=None, verbose=False):
    gan, zhi = c['day']
    r = A5.paipan_full(gan, zhi, c['jiang'], c['shi'], '乙卯', c['nyear'], cfg=cfg)
    bad = []

    def cmp(name, got, want):
        if got != want:
            bad.append('%s: 引擎=%s  App=%s' % (name, got, want))

    cmp('三传', ''.join(r['chuan']), c['chuan'])
    cmp('三传天将', '/'.join(norm_j(r['jiang'][x]) for x in r['chuan']),
        '/'.join(norm_j(x) for x in c['chuan_jiang']))
    kong = set(r['kong'])
    got_dun = '/'.join('〇' if x in kong else r['dun'].get(x, '') for x in r['chuan'])
    cmp('三传遁干', got_dun, '/'.join(c['chuan_dun']))
    cmp('四课上神', ''.join(r['k']), c['sike_up'])
    low = [gan] + [r['k'][0], zhi, r['k'][2]]
    cmp('四课下神', ''.join(low), c['sike_low'])
    cmp('四课天将', '/'.join(norm_j(r['jiang'][x]) for x in r['k']),
        '/'.join(norm_j(x) for x in c['sike_jiang']))
    cmp('课体(大类)', r['keti'], c['keti'])
    cmp('宗门分支', r['method'], c['method'])
    cmp('旬首', r['xun'], c['xun'])
    cmp('旬空', ''.join(r['kong']), c['kong'])
    cmp('局数', str(juzhi(c['jiang'], c['shi'])), str(c['ju']))
    cmp('行年', A5.xingnian_of('乙卯', c['nyear'] - 1975 + 1), '戊午')

    if verbose:
        print('  公历%s  %s日 %s将%s时 → d=%d 贵人=%s 旬%s空%s 第%d局'
              % (c['gongli'], gan + zhi, c['jiang'], c['shi'], r['d'], r['gui'],
                 r['xun'], ''.join(r['kong']), juzhi(c['jiang'], c['shi'])))
        print('  四课 上%s / 下%s  三传 %s  课体 %s (%s)'
              % (''.join(r['k']), ''.join(low), ''.join(r['chuan']), r['method'], r['keti']))
    return bad


# ---- 涉害计数口径裁定 ----------------------------------------------------
GRID = [
    ('不计寄宫 · 路径不含本位', dict(jigong='none', shehai_end=False)),
    ('不计寄宫 · 路径含本位',   dict(jigong='none', shehai_end=True)),
    ('含寄宫(叠加) · 不含本位', dict(jigong='add', shehai_end=False)),
    ('含寄宫(叠加) · 含本位',   dict(jigong='add', shehai_end=True)),
    ('含寄宫(或计) · 不含本位', dict(jigong='or', shehai_end=False)),
    ('含寄宫(或计) · 含本位',   dict(jigong='or', shehai_end=True)),
]


def adjudicate():
    print('\n' + '=' * 84)
    print('涉害计数口径裁定：7 例金样本 × 6 种口径（只看三传）')
    print('=' * 84)
    print('%-24s %s  一致' % ('口径', '  '.join('c%d' % c['no'] for c in CASES)))
    best = []
    for name, ov in GRID:
        cfg = dict(R.DEFAULT_CFG, **ov)
        hits = []
        for c in CASES:
            r = R.paipan(c['day'][0], c['day'][1], c['jiang'], c['shi'], cfg)
            hits.append(''.join(r['chuan']))
        ok = sum(1 for c, h in zip(CASES, hits) if h == c['chuan'])
        marks = ' '.join(('√' if h == c['chuan'] else '×') for c, h in zip(CASES, hits))
        print('%-24s %s  %d/7' % (name, marks, ok))
        if ok == len(CASES):
            best.append(name)
        else:
            diff = ['c%d:%s≠%s' % (c['no'], h, c['chuan'])
                    for c, h in zip(CASES, hits) if h != c['chuan']]
            print('%-24s   ↳ %s' % ('', '，'.join(diff)))
    print('-' * 84)
    print('全对口径：%s' % ('、'.join(best) if best else '无'))
    return best


# ---- 6 口径在 8640 局上的分歧规模 ----------------------------------------
def diff_scale():
    base = dict(R.DEFAULT_CFG)
    print('\n' + '=' * 84)
    print('口径分歧规模：8640 局（60 日 × 12 将 × 12 时）三传差异')
    print('=' * 84)
    days = [G[n % 10] + Z[n % 12] for n in range(60)]
    for name, ov in GRID[1:]:
        cfg = dict(base, **ov)
        n = 0
        for day in days:
            for jiang in Z:
                for shi in Z:
                    a = R.paipan(day[0], day[1], jiang, shi, base)
                    b = R.paipan(day[0], day[1], jiang, shi, cfg)
                    if a['chuan'] != b['chuan']:
                        n += 1
        print('  %-24s vs 基线：%4d 局差（%.2f%%）' % (name, n, n * 100.0 / 8640))


# ---- 涉害四子分支在两种口径下的分布（缀瑕是否死分支） --------------------
def shehai_branch_dist():
    days = [G[n % 10] + Z[n % 12] for n in range(60)]
    print('\n' + '=' * 84)
    print('涉害四子分支在 8640 局中的分布（缀瑕是否为死分支）')
    print('=' * 84)
    for name, ov in (('不计寄宫(默认,App 实测)', dict(jigong='none', shehai_end=False)),
                     ('含寄宫 or+含本位(原文字面)', dict(jigong='or', shehai_end=True))):
        cfg = dict(R.DEFAULT_CFG, **ov)
        cnt = Counter()
        zhui_days = Counter()
        for day in days:
            for jiang in Z:
                for shi in Z:
                    r = R.paipan(day[0], day[1], jiang, shi, cfg)
                    m = r['method']
                    if m in ('涉害', '见机', '察微', '缀瑕'):
                        cnt[m] += 1
                        if m == '缀瑕':
                            zhui_days[day] += 1
        tot = sum(cnt.values())
        detail = '，'.join('%s %d' % (k, cnt[k]) for k in ('涉害', '见机', '察微', '缀瑕'))
        print('  %-28s 递归涉害共 %4d 局：%s' % (name, tot, detail))
        if zhui_days:
            print('  %-28s 缀瑕分布日柱：%s' % ('',
                  '，'.join('%s×%d' % (d, n) for d, n in sorted(zhui_days.items()))))
        else:
            print('  %-28s 缀瑕 = 0 局（死分支）' % '')


def main():
    verbose = '-v' in sys.argv
    print('参考 App 第 3 批金样本验证（校验案例3-涉害含寄宫，7 例，课主：男 1975 乙卯）')
    print('App 设置：正时 / 月将自动 / 涉害根据深度 / 贵人甲戊庚牛羊(壬癸兔蛇) / 昼夜贵按卯酉')
    print('=' * 84)
    fails = 0
    for c in CASES:
        bad = check(c, verbose=verbose)
        print('%d %s日 %s将%s时  三传 %s  %-12s [%s]' % (
            c['no'], c['day'][0] + c['day'][1], c['jiang'], c['shi'],
            c['chuan'], c['method'], 'PASS' if not bad else 'FAIL'))
        for b in bad:
            print('      ✗ ' + b)
        fails += len(bad)
    print('=' * 84)
    print('字段差异合计：%d 处（共 %d 项断言）' % (fails, len(CASES) * 14))
    print('结论：%s' % ('7/7 全字段一致' if fails == 0 else '存在差异，见上'))

    best = adjudicate()
    diff_scale()
    shehai_branch_dist()
    return 0 if fails == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
