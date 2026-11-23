# -*- coding: utf-8 -*-
"""九宗门规则 × xls 案例 覆盖度与匹配度核查

输出四张表：
  A. 三传维度匹配（xls 88 例）
  B. 课体维度匹配（xls 表内自带课体名的例）
  C. 子法覆盖矩阵：8640 局全枚举出现频次 vs xls 样本数
  D. 仅单测可验（xls 无样本）的分支清单 + 构造用例

用法: python scripts/_dlr_rule_coverage.py [--xls PATH]
"""
import argparse
import re
import sys
from collections import Counter, defaultdict

sys.path.insert(0, __file__.rsplit("\\", 1)[0] if "\\" in __file__ else ".")
import _dlr_rule_check as R

G, Z = R.G, R.Z

# 表内课体写法 → 引擎子法前缀（同义归并）
LABEL_ALIAS = {
    "虎射": "虎视", "冬蛇掩目": "冬蛇", "知一": "比用",
    "返吟法": "返吟", "伏吟法": "伏吟", "别责法": "别责", "八专法": "八专",
    "昴星法": "昴星", "遥克法": "遥克", "涉害法": "涉害",
}
SECTS = ["伏吟", "返吟", "重审", "元首", "知一", "比用", "涉害", "见机", "察微", "缀瑕",
         "八专", "别责", "遥克", "昴星", "虎视", "冬蛇"]


def sect_of(method):
    """取 method 的宗门归类（去掉子法细目）"""
    head = re.split(r"[·:（(]", method)[0]
    return LABEL_ALIAS.get(head, head)


def app_cases():
    """参考 App 金样本（5 校准 + 28 补充 + 7 涉害寄宫裁定），返回 [(day,jiang,shi,chuan)]。"""
    import _dlr_app5_verify as A5
    import _dlr_app28_verify as A28
    import _dlr_app7_verify as A7
    out = []
    for mod in (A5, A28, A7):
        for c in mod.CASES:
            out.append((c['day'][0] + c['day'][1], c['jiang'], c['shi'], c['chuan']))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--xls", default=r"F:\temp\dlr.xls")
    args = ap.parse_args()

    cases = R.load_cases(args.xls)

    # ---------- 参考 App 金样本 ----------
    acases = app_cases()
    app_hit = Counter()
    app_ok = 0
    for day, jj, ss, ch in acases:
        r = R.paipan(day[0], day[1], jj, ss)
        if "".join(r["chuan"]) == ch:
            app_ok += 1
            app_hit[r["method"]] += 1
        else:
            print("!! App 样本不一致：%s日 %s将%s时 App=%s 引擎=%s (%s)"
                  % (day, jj, ss, ch, "".join(r["chuan"]), r["method"]))

    # ---------- 全量 8640 局：各子法出现频次 ----------
    freq = Counter()
    sample = defaultdict(list)
    for n in range(60):
        day = G[n % 10] + Z[n % 12]
        for jj in Z:
            for ss in Z:
                r = R.paipan(day[0], day[1], jj, ss)
                freq[r["method"]] += 1
                if len(sample[r["method"]]) < 2:
                    sample[r["method"]].append((day, jj, ss, "".join(r["chuan"])))

    # ---------- xls：三传 + 课体 ----------
    san_ok = san_tot = 0
    ke_ok = ke_tot = 0
    ke_bad = []
    branch_hit = Counter()
    for c in cases:
        r = R.paipan(c["gan"], c["ri_zhi"], c["jiang"], c["shi"])
        san = "".join(t["zhi"] for t in c["san"])
        has_san = len(san) == 3 and all(x in Z for x in san)
        if has_san:
            san_tot += 1
            if san == "".join(r["chuan"]):
                san_ok += 1
                branch_hit[r["method"]] += 1

        lab = c.get("label", "")
        hit_kw = [w for w in SECTS if w in lab] + \
                 [k for k in LABEL_ALIAS if k in lab and k not in SECTS]
        if hit_kw:
            ke_tot += 1
            mine = sect_of(r["method"])
            tbl = set()
            for w in hit_kw:
                tbl.add(LABEL_ALIAS.get(w, w))
            # 昴星法 表内不区分阴阳 → 归并
            if "昴星" in tbl:
                tbl |= {"虎视", "冬蛇"}
            if "涉害" in tbl:
                tbl |= {"见机", "察微", "缀瑕"}
            if mine in tbl or any(t in mine for t in tbl):
                ke_ok += 1
            else:
                ke_bad.append((c["day"], c["jiang"], c["shi"], lab.strip(), r["method"]))

    print("=" * 74)
    print("A. 三传维度（xls 有填三传的案例）")
    print("=" * 74)
    print("一致 %d / %d = %.2f%%" % (san_ok, san_tot, san_ok * 100.0 / max(san_tot, 1)))

    print()
    print("=" * 74)
    print("B. 课体维度（xls 表内自带课体名的案例）")
    print("=" * 74)
    print("一致 %d / %d = %.2f%%" % (ke_ok, ke_tot, ke_ok * 100.0 / max(ke_tot, 1)))
    for b in ke_bad:
        print("  × %s日 %s将%s时 表=%s 引擎=%s" % b)

    print()
    print("=" * 74)
    print("A2. 参考 App 金样本（40 例：5 校准 + 28 补充 + 7 涉害寄宫裁定）")
    print("=" * 74)
    print("三传一致 %d / %d = %.2f%%" % (app_ok, len(acases), app_ok * 100.0 / max(len(acases), 1)))

    print()
    print("=" * 74)
    print("C. 子法覆盖矩阵（8640 局全枚举 vs xls / 参考 App 样本）")
    print("=" * 74)
    print("%-22s %8s %8s %8s %s" % ("子法", "8640局", "xls", "App", "状态"))
    print("-" * 74)
    all_branches = sorted(freq)
    gap = []
    gap_app = []
    for m in all_branches:
        n_xls = branch_hit.get(m, 0)
        n_app = app_hit.get(m, 0)
        if n_xls + n_app == 0:
            gap.append(m)
            gap_app.append(m)
            status = "★ 无任何真实样本"
        elif n_xls == 0:
            gap.append(m)
            status = "★ 仅 App 样本"
        elif n_xls < 3 and n_app == 0:
            status = "样本偏少"
        else:
            status = "OK"
        print("%-22s %8d %8s %8s %s" % (m, freq[m], n_xls or "-", n_app or "-", status))
    print("-" * 74)
    print("8640 局分支总数 %d：xls 覆盖 %d，App 补充后覆盖 %d，仍缺 %d：%s"
          % (len(all_branches), len(all_branches) - len(gap),
             len(all_branches) - len(gap_app), len(gap_app), gap_app))

    print()
    print("=" * 74)
    print("D. xls 无样本分支的构造用例（8640 局内取首例）")
    print("=" * 74)
    for m in gap:
        for day, jj, ss, ch in sample[m]:
            r = R.paipan(day[0], day[1], jj, ss)
            print("%-20s %s日 %s将%s时 → 三传 %s | 四课上神 %s | d=%d"
                  % (m, day, jj, ss, ch, r["k"], r["d"]))
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
