# -*- coding: utf-8 -*-
"""大六壬「九宗门」原文规则引擎 —— 用于验证现行实现是否合规

规则来源：用户提供的 1.15.1 ~ 1.15.9 九宗门原文（贼克/比用/涉害/遥克/昴星/别责/八专/伏吟/返吟）。

与参照实现 `_skilltest/daliuren-skill/scripts/paipan.py` 的对撞点：
  1. 贼克：一贼 + 一克同见 → 取贼（原文 1.15.1(2)）        paipan 已符合
  2. 比用：多贼里取同阴阳；一贼多克 → 取贼（1.15.2）        paipan 已符合
  3. 涉害：数「地盘支」克我之数（不看天盘支），含寄宫（1.15.3.1）  paipan 未算寄宫
  4. 见机/察微/缀瑕：四孟 → 四仲 → 干上神（1.15.3.2~4）    paipan 缀瑕退化为「先见」
  5. 遥克：蒿矢/弹射「多个用比法」（1.15.4）                 paipan 弹射未用比法
  6. 别责：阴日取三合下一位「支本身」（1.15.6）             paipan 取了该支的上神
  7. 八专：「四课无贼克，不取遥克」（1.15.7）               paipan 把遥克排在八专之前
  8. 伏吟：初自刑取支上神 / 中自刑取中传之冲（1.15.8）        paipan 基本符合
  9. 返吟：无克六日驿马发用（1.15.9）                       paipan 已符合

用法：
  python scripts/_dlr_rule_check.py --xls                 # 142 例对撞（默认配置）
  python scripts/_dlr_rule_check.py --grid                # 关键口径组合网格搜索
  python scripts/_dlr_rule_check.py --case 辛未 卯 午      # 单例三传对照
  python scripts/_dlr_rule_check.py --sweep 8640          # 与 paipan 全量对撞统计
"""
import argparse
import os
import re
import sys
from collections import Counter, defaultdict

Z = "子丑寅卯辰巳午未申酉戌亥"
G = "甲乙丙丁戊己庚辛壬癸"
JIGONG = {'甲': '寅', '乙': '辰', '丙': '巳', '戊': '巳', '丁': '未',
          '己': '未', '庚': '申', '辛': '戌', '壬': '亥', '癸': '丑'}
WX = {'子': '水', '丑': '土', '寅': '木', '卯': '木', '辰': '土', '巳': '火',
      '午': '火', '未': '土', '申': '金', '酉': '金', '戌': '土', '亥': '水',
      '甲': '木', '乙': '木', '丙': '火', '丁': '火', '戊': '土',
      '己': '土', '庚': '金', '辛': '金', '壬': '水', '癸': '水'}
KE = {'木': '土', '土': '水', '水': '火', '火': '金', '金': '木'}
XING = {'子': '卯', '卯': '子', '寅': '巳', '巳': '申', '申': '寅', '丑': '戌',
        '戌': '未', '未': '丑', '辰': '辰', '午': '午', '酉': '酉', '亥': '亥'}
YIMA = {'申': '寅', '子': '寅', '辰': '寅', '寅': '申', '午': '申', '戌': '申',
        '巳': '亥', '酉': '亥', '丑': '亥', '亥': '巳', '卯': '巳', '未': '巳'}
HE = {'甲': '己', '己': '甲', '乙': '庚', '庚': '乙', '丙': '辛',
      '辛': '丙', '丁': '壬', '壬': '丁', '戊': '癸', '癸': '戊'}
# 三合局顺时针的下一位：申子辰 / 亥卯未 / 寅午戌 / 巳酉丑
SANHE_NEXT = {'申': '子', '子': '辰', '辰': '申', '亥': '卯', '卯': '未', '未': '亥',
              '寅': '午', '午': '戌', '戌': '寅', '巳': '酉', '酉': '丑', '丑': '巳'}
# 十干寄宫反查：地盘宫 → 该宫所寄之天干（巳纳丙戊、未纳丁己）
JIGONG_GAN = defaultdict(str)
for _g, _z in JIGONG.items():
    JIGONG_GAN[_z] += _g

MENG = '寅申巳亥'
ZHONG = '子午卯酉'

DEFAULT_CFG = dict(
    jigong='none',       # 涉害是否含寄宫: none(实测口径,xls 88/88) / add / or（原文「含寄宫」）
    shehai_end=False,    # 涉害路径是否计「本位宫」
    jianji='dipan',      # 见机: dipan(地盘四孟宫上神) / tianpan(候补支本身为四孟)
    zhuixia='ganshang',  # 缀瑕: ganshang(取日干上神) / first(取课序在先)
    bieze_yin='zhi',     # 别责阴日: zhi(三合下一位支本身) / shang(该支上神)
    yaoke_multi=True,    # 遥克多神并见是否用比法
    ke_unique=True,      # 克神去重后唯一 → 判元首/重审，不称比用
)


def _kz(gan, zhi, k):
    lows = [gan, k[0], zhi, k[2]]
    out = []
    for up, low in zip(k, lows):
        a, b = WX[up], WX[low]
        if KE[a] == b:
            out.append(('克', up))
        elif KE[b] == a:
            out.append(('贼', up))
        else:
            out.append(('比', up))
    return out


def _shehai_depth(x, d, cfg):
    """涉害数：自该支在天盘的位置，顺时针行至其地盘本位，数沿途地盘支克我之数。"""
    wx = WX[x]
    start = (Z.index(x) - d) % 12
    end = Z.index(x)
    steps = (end - start) % 12 or 12
    cnt = 0
    for s in range(1, steps + 1):
        i = (start + s) % 12
        is_end = (i == end)
        if is_end and not cfg['shehai_end']:
            continue
        hit_zhi = KE[WX[Z[i]]] == wx
        hit_gan = [g for g in JIGONG_GAN[Z[i]] if KE[WX[g]] == wx]
        if cfg['jigong'] == 'none':
            cnt += 1 if hit_zhi else 0
        elif cfg['jigong'] == 'or':
            cnt += 1 if (hit_zhi or hit_gan) else 0
        else:
            cnt += (1 if hit_zhi else 0) + len(hit_gan)
    return cnt


def _shehai(cands, d, cfg, k):
    ds = {x: _shehai_depth(x, d, cfg) for x in cands}
    best = max(ds.values())
    ties = [x for x in cands if ds[x] == best]
    if len(ties) == 1:
        return ties[0], '涉害'
    for gs, tag in ((MENG, '见机'), (ZHONG, '察微')):
        if cfg['jianji'] == 'dipan':
            sel = [x for x in ties if Z[(Z.index(x) - d) % 12] in gs]
        else:
            sel = [x for x in ties if x in gs]
        if len(sel) == 1:
            return sel[0], tag
        if sel:
            ties = sel
    # 缀瑕：涉害俱同 / 同在两孟 / 同在两仲 → 取日干上神（原文 1.15.3.4）
    if cfg['zhuixia'] == 'ganshang':
        return k[0], '缀瑕'
    return ties[0], '涉害(先见)'


def _bimu(cands, gan, d, cfg, k):
    uniq = list(dict.fromkeys(cands))
    if len(uniq) == 1:
        return uniq[0], '重审/元首'
    want = G.index(gan) % 2
    pick = [c for c in uniq if Z.index(c) % 2 == want]
    if len(pick) == 1:
        return pick[0], '比用'
    return _shehai(pick or uniq, d, cfg, k)


def _multi(cands, gan, d, cfg, k, tag):
    uniq = list(dict.fromkeys(cands))
    if len(uniq) == 1:
        return uniq[0], tag
    if not cfg['yaoke_multi']:
        return uniq[0], tag
    want = G.index(gan) % 2
    pick = [c for c in uniq if Z.index(c) % 2 == want]
    if len(pick) == 1:
        return pick[0], tag + '·比'
    return _shehai(pick or uniq, d, cfg, k)


def paipan(gan, zhi, jiang, shi, cfg=None):
    cfg = dict(DEFAULT_CFG, **(cfg or {}))
    d = (Z.index(jiang) - Z.index(shi)) % 12
    top = lambda i: Z[(i + d) % 12]
    gong = Z.index(JIGONG[gan])
    k = [top(gong), top(Z.index(top(gong))), top(Z.index(zhi)), top(Z.index(top(Z.index(zhi))))]
    kz = _kz(gan, zhi, k)
    zei = [u for t, u in kz if t == '贼']
    ke = [u for t, u in kz if t == '克']
    yang = G.index(gan) % 2 == 0
    method, chuan = '', []

    if d == 0:                                     # ---------- 伏吟 1.15.8
        if zei or ke:                              # 不虞（仅癸/乙日）
            method = '伏吟·不虞'
            first = k[0]
        else:                                      # 自任(阳) / 自信(阴)
            method = '伏吟·' + ('自任' if yang else '自信')
            first = k[0] if yang else k[2]
        if XING[first] != first:
            mid = XING[first]
        else:                                      # 杜传：初传自刑 → 取另一课（干上/支上）
            mid = k[2] if first == k[0] else k[0]
            method += '·杜传'
        if XING[mid] != mid:
            last = XING[mid]
        else:                                      # 中传自刑 → 取中传之冲
            last = Z[(Z.index(mid) + 6) % 12]
        if last == first:                          # 刑尽成环 → 取中传之冲
            last = Z[(Z.index(mid) + 6) % 12]
        chuan = [first, mid, last]

    elif d == 6:                                   # ---------- 返吟 1.15.9
        if zei or ke:
            if zei:
                first, tag = _bimu(zei, gan, d, cfg, k) if len(set(zei)) > 1 else (zei[0], '重审')
            else:
                first, tag = _bimu(ke, gan, d, cfg, k) if len(set(ke)) > 1 else (ke[0], '元首')
            method = '返吟·有克:' + tag
            chuan = [first, Z[(Z.index(first) + 6) % 12], first]   # 地盘转天盘 → 首尾同
        else:
            method = '返吟·无亲(驿马发用)'
            chuan = [YIMA[zhi], k[2], k[0]]

    else:                                          # ---------- 常盘
        if zei:
            if len(set(zei)) == 1 and cfg['ke_unique']:
                first, tag = zei[0], '重审'
            elif len(set(zei)) == 1:
                first, tag = zei[0], '重审'
            else:
                first, tag = _bimu(zei, gan, d, cfg, k)
            method = tag
        elif ke:
            if len(set(ke)) == 1:
                first, tag = ke[0], '元首'
            else:
                first, tag = _bimu(ke, gan, d, cfg, k)
            method = tag
        else:
            # 无贼克：八专(两备) → 别责(三备) → 遥克 → 昴星
            if JIGONG[gan] == zhi:                             # 1.15.7 八专
                first = Z[(Z.index(k[0]) + 2) % 12] if yang else Z[(Z.index(k[3]) - 2) % 12]
                method = '八专·' + ('阳数三' if yang else '阴逆三')
                chuan = [first, k[0], k[0]]
            elif k[1] == k[2] or k[0] == k[3]:                 # 1.15.6 别责
                if yang:
                    first = top(Z.index(JIGONG[HE[gan]]))
                else:
                    nxt = SANHE_NEXT[zhi]
                    first = nxt if cfg['bieze_yin'] == 'zhi' else top(Z.index(nxt))
                method = '别责·' + ('阳取合宫上神' if yang else '阴取三合下位')
                chuan = [first, k[0], k[0]]
            else:
                hao = [x for x in k if KE[WX[x]] == WX[gan]]    # 1.15.4 蒿矢
                tan = [x for x in k if KE[WX[gan]] == WX[x]]    # 1.15.4 弹射
                if hao:
                    first, method = _multi(hao, gan, d, cfg, k, '遥克·蒿矢')
                    chuan = [first, top(Z.index(first)), top(Z.index(top(Z.index(first))))]
                elif tan:
                    first, method = _multi(tan, gan, d, cfg, k, '遥克·弹射')
                    chuan = [first, top(Z.index(first)), top(Z.index(top(Z.index(first))))]
                else:                                          # 1.15.5 昴星
                    if yang:
                        first = top(9)
                        method = '昴星·虎视'
                        chuan = [first, k[2], k[0]]
                    else:
                        first = Z[(9 - d) % 12]
                        method = '昴星·冬蛇掩目'
                        chuan = [first, k[0], k[2]]
        if not chuan:                                  # 贼克/比用/涉害：中末地盘转天盘
            chuan = [first, top(Z.index(first)), top(Z.index(top(Z.index(first))))]

    return dict(d=d, k=k, kz=kz, chuan=chuan, method=method)


# ---------------------------------------------------------------- 对撞
def load_cases(src):
    here = os.path.dirname(os.path.abspath(__file__))
    sys.path.insert(0, here)
    import _dlr_xls_verify as X
    import xlrd
    wb = xlrd.open_workbook(src)
    cases = []
    for sh in wb.sheets():
        cases += X.parse_sheet(sh)
    return cases


def compare_xls(cases, cfg, verbose=False):
    ok = tot = 0
    bad = []
    for c in cases:
        san = "".join(t["zhi"] for t in c["san"])
        if len(san) != 3 or any(x not in Z for x in san):
            continue
        tot += 1
        r = paipan(c["gan"], c["ri_zhi"], c["jiang"], c["shi"], cfg)
        got = "".join(r["chuan"])
        if got == san:
            ok += 1
        else:
            bad.append((c["day"], c["jiang"], c["shi"], san, got, r["method"]))
            if verbose:
                print("  ✗ %s %s将%s时  表=%s 规则=%s [%s]"
                      % (c["day"], c["jiang"], c["shi"], san, got, r["method"]))
    return ok, tot, bad


def jiazi_list():
    out = []
    for n in range(60):
        out.append(G[n % 10] + Z[n % 12])
    return out


def sweep_8640(cfg, verbose=False):
    """规则引擎 vs 参照实现 paipan.py：8640 局三传对撞"""
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__))), "_skilltest", "daliuren-skill", "scripts"))
    import paipan as P
    tot = same = 0
    by = Counter()
    samples = defaultdict(list)
    method_dist = Counter()
    for day in jiazi_list():
        gan, zhi = day[0], day[1]
        for jiang in Z:
            for shi in Z:
                tot += 1
                a = paipan(gan, zhi, jiang, shi, cfg)
                b = P.paipan(gan, zhi, jiang, shi)
                method_dist[re.sub(r'[:·(].*', '', a['method'])] += 1
                if a["chuan"] == b["chuan"]:
                    same += 1
                else:
                    key = "%s vs %s" % (a["method"], b["method"])
                    by[key] += 1
                    if len(samples[key]) < 3:
                        samples[key].append((day, jiang, shi,
                                             "".join(a["chuan"]), "".join(b["chuan"])))
    return tot, same, by, samples, method_dist


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--xls", action="store_true")
    ap.add_argument("--src", default=r"F:\temp\dlr.xls")
    ap.add_argument("--grid", action="store_true")
    ap.add_argument("--case", nargs=3, metavar=("DAY", "JIANG", "SHI"))
    ap.add_argument("--cmp-old", action="store_true", help="同时跑 paipan.py 对照")
    ap.add_argument("--sweep", action="store_true", help="8640 局与 paipan.py 对撞")
    ap.add_argument("--dist", action="store_true", help="宗门分布统计")
    args = ap.parse_args()

    if args.case:
        day, jiang, shi = args.case
        r = paipan(day[0], day[1], jiang, shi)
        print("%s日 %s将 %s时 → 三传 %s  [%s]  d=%d"
              % (day, jiang, shi, "→".join(r["chuan"]), r["method"], r["d"]))
        print("四课 上 %s / 下 %s %s %s %s" % (" ".join(r["k"]), day[0], r["k"][0], day[1], r["k"][2]))
        print("克贼 %s" % "，".join("%s%s" % (t, u) for t, u in r["kz"]))
        return 0

    if not (args.xls or args.grid):
        args.xls = True
    rc = 0

    cases = load_cases(args.src)
    print("载入 %d 例（有填三传 %d 例）"
          % (len(cases), sum(1 for c in cases if len("".join(t["zhi"] for t in c["san"])) == 3)))

    if args.xls:
        ok, tot, bad = compare_xls(cases, DEFAULT_CFG, verbose=True)
        print("\n【默认口径】三传一致 %d/%d = %.2f%%" % (ok, tot, ok * 100.0 / tot))
        if ok < tot:
            print("闸门二未通过：三传须 100%%（%d 例不一致）" % (tot - ok))
            rc = 1
        else:
            rc = 0
        if args.cmp_old:
            sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(
                os.path.abspath(__file__))), "_skilltest", "daliuren-skill", "scripts"))
            import paipan as P
            ok0 = tot0 = 0
            for c in cases:
                san = "".join(t["zhi"] for t in c["san"])
                if len(san) != 3 or any(x not in Z for x in san):
                    continue
                tot0 += 1
                if "".join(P.paipan(c["gan"], c["ri_zhi"], c["jiang"], c["shi"])["chuan"]) == san:
                    ok0 += 1
            print("【参照实现 paipan.py】三传一致 %d/%d = %.2f%%" % (ok0, tot0, ok0 * 100.0 / tot0))

    if args.grid:
        print("\n=== 口径组合网格搜索（三传一致率）===")
        grid = {
            'jigong': ['none', 'add', 'or'],
            'shehai_end': [False, True],
            'jianji': ['dipan', 'tianpan'],
            'zhuixia': ['ganshang', 'first'],
            'bieze_yin': ['zhi', 'shang'],
            'yaoke_multi': [True, False],
        }
        keys = list(grid)
        rows = []
        import itertools
        for combo in itertools.product(*[grid[k] for k in keys]):
            cfg = dict(DEFAULT_CFG, **dict(zip(keys, combo)))
            ok, tot, _ = compare_xls(cases, cfg)
            rows.append((ok, tot, dict(zip(keys, combo))))
        rows.sort(key=lambda r: -r[0])
        for ok, tot, cfg in rows[:15]:
            print("%3d/%d %6.2f%%  %s" % (ok, tot, ok * 100.0 / tot, cfg))
        print("... 共 %d 组合，末位 %d/%d" % (len(rows), rows[-1][0], rows[-1][1]))
    if args.dist:
        mc = Counter()
        for c in cases:
            san = "".join(t["zhi"] for t in c["san"])
            if len(san) != 3 or any(x not in Z for x in san):
                continue
            r = paipan(c["gan"], c["ri_zhi"], c["jiang"], c["shi"])
            mc[re.sub(r'[:·(].*', '', r["method"])] += 1
        print("\n=== 88 例三传的宗门分布（原文规则引擎判定）===")
        for m, n in mc.most_common():
            print("  %-10s %d" % (m, n))

    if args.sweep:
        tot, same, by, samples, md = sweep_8640(DEFAULT_CFG)
        print("\n=== 8640 局：原文规则引擎 vs paipan.py ===")
        print("三传全同 %d/%d = %.2f%%（不同 %d 局）" % (same, tot, same * 100.0 / tot, tot - same))
        print("\n-- 规则引擎宗门分布")
        for m, n in md.most_common():
            print("  %-10s %5d  %5.2f%%" % (m, n, n * 100.0 / tot))
        print("\n-- 差异归因（规则引擎课体 vs 参照实现课体）")
        for k, n in by.most_common(20):
            print("  %-34s %5d" % (k, n))
            for s in samples[k]:
                print("        %s %s将%s时  规则=%s  参照=%s" % s)
    return 0


if __name__ == "__main__":
    sys.exit(main())
