# -*- coding: utf-8 -*-
"""大六壬 xls 案例表批量回归校验

用法:
  python scripts/_dlr_xls_verify.py                      # 全量，输出汇总 + 报告
  python scripts/_dlr_xls_verify.py --only 课例
  python scripts/_dlr_xls_verify.py --dump 2             # 打印解析后的前 N 例结构
  python scripts/_dlr_xls_verify.py --show 庚辰          # 打印指定日柱的全部差异

案例块布局（每块 9 行，r0 = 含【公历…】/「X日X将X时」的表头行）:
  r0+1  C..F  天将（北排）
  r0+2  C..F  地支（北排 4）        I..L 四课·上神之天将   N..Q 三传·初
  r0+3  B/G   天将（西/东） C,F 地支  I..L 四课·上神          N..Q 三传·中
  r0+4  B/G   天将（西/东） C,F 地支  I..L 四课·下神          N..Q 三传·末
  r0+5  C..F  地支（南排 4）        I..L 四课·下神之天将
  r0+6  C..F  天将（南排）

四课列序 I=四 J=三 K=二 L=一（右起为一课）；三传列序 N=六亲 O=遁干 P=支 Q=天将。
表内「天地盘」12 格按固定环序写 12 个支，每格旁边的将 = **该天盘支所带之将**（表里不含地盘）。
"""
import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict

import xlrd

GAN = "甲乙丙丁戊己庚辛壬癸"
ZHI = "子丑寅卯辰巳午未申酉戌亥"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "_skilltest", "daliuren-skill", "scripts"))
import paipan as P  # noqa: E402

# 六亲
LQ_MAP = {"财": "妻财", "妻财": "妻财", "兄": "兄弟", "兄弟": "兄弟",
          "父": "父母", "父母": "父母", "子": "子孙", "子孙": "子孙",
          "官": "官鬼", "鬼": "官鬼", "官鬼": "官鬼"}
# 天将缩写
J_MAP = {"贵": "贵", "贵人": "贵", "蛇": "蛇", "螣": "蛇", "腾": "蛇", "螣蛇": "蛇",
         "朱": "朱", "雀": "朱", "朱雀": "朱", "六": "合", "合": "合", "六合": "合",
         "勾": "勾", "陈": "勾", "勾陈": "勾", "龙": "龙", "青": "龙", "青龙": "龙",
         "空": "空", "天空": "空", "白": "虎", "虎": "虎", "白虎": "虎",
         "常": "常", "太常": "常", "玄": "玄", "玄武": "玄",
         "阴": "阴", "太阴": "阴", "后": "后", "天后": "后"}
J_CYCLE = "贵蛇朱合勾龙空虎常玄阴后"


def norm_lq(s):
    return LQ_MAP.get((s or "").strip(), (s or "").strip())


def norm_j(s):
    return J_MAP.get((s or "").strip(), (s or "").strip())


def cell(sheet, r, c):
    if r < 0 or c < 0 or r >= sheet.nrows or c >= sheet.ncols:
        return ""
    v = sheet.cell_value(r, c)
    if isinstance(v, float):
        return str(int(v)) if v == int(v) else str(v)
    return str(v).strip().strip("\u200c\u2002\u3000")


def parse_header(txt):
    """日柱 / 月将 / 时支，兼容「庚辰日…甲辰时」「日乙丑 时癸未」两种写法"""
    day = (re.search(r"([%s][%s])日" % (GAN, ZHI), txt)
           or re.search(r"日([%s][%s])" % (GAN, ZHI), txt))
    jiang = re.search(r"([%s])月?将" % ZHI, txt)
    shi = (re.search(r"[%s]?([%s])时" % (GAN, ZHI), txt)
           or re.search(r"时([%s][%s])" % (GAN, ZHI), txt))
    shi_zhi = ""
    if shi:
        g = shi.group(1)
        shi_zhi = g if (len(g) == 2 and g[0] in GAN) else g
        if len(shi_zhi) == 2:
            shi_zhi = shi_zhi[1]
    return (day.group(1) if day else "", jiang.group(1) if jiang else "", shi_zhi)


def parse_sheet(sheet):
    cases = []
    for r in range(sheet.nrows):
        head = cell(sheet, r, 1)
        if not head:
            continue
        day, jiang, shi = parse_header(head)
        if not (day and jiang and shi and jiang in ZHI and shi in ZHI):
            continue
        ring = []
        for c in range(2, 6):
            ring.append((cell(sheet, r + 2, c), cell(sheet, r + 1, c)))
        ring.append((cell(sheet, r + 3, 2), cell(sheet, r + 3, 1)))
        ring.append((cell(sheet, r + 4, 2), cell(sheet, r + 4, 1)))
        ring.append((cell(sheet, r + 3, 5), cell(sheet, r + 3, 6)))
        ring.append((cell(sheet, r + 4, 5), cell(sheet, r + 4, 6)))
        for c in range(2, 6):
            ring.append((cell(sheet, r + 5, c), cell(sheet, r + 6, c)))
        grid = {z: norm_j(j) for z, j in ring if z in ZHI}

        sike = []
        for c in (11, 10, 9, 8):
            sike.append({"pos": 12 - c,
                         "j_shang": norm_j(cell(sheet, r + 2, c)),
                         "shang": cell(sheet, r + 3, c),
                         "xia": cell(sheet, r + 4, c),
                         "j_xia": norm_j(cell(sheet, r + 5, c))})
        san = []
        for i, rr in enumerate((r + 2, r + 3, r + 4)):
            san.append({"no": ["初", "中", "末"][i],
                        "lq": norm_lq(cell(sheet, rr, 13)),
                        "dun": cell(sheet, rr, 14),
                        "zhi": cell(sheet, rr, 15),
                        "jiang": norm_j(cell(sheet, rr, 16))})
        cases.append({"sheet": sheet.name, "row": r + 1, "label": cell(sheet, r, 0),
                      "header": head, "day": day, "gan": day[0], "ri_zhi": day[1],
                      "jiang": jiang, "shi": shi,
                      "grid": grid, "sike": sike, "san": san})
    return cases


def has_sike(c):
    return any(s["shang"] or s["xia"] for s in c["sike"])


def has_san(c):
    return any(t["zhi"] for t in c["san"])


def self_consistent(c):
    """表自身是否自洽（四课链 / 日干支 / 将=grid[支]）"""
    bad = []
    if not has_sike(c):
        return bad
    s = c["sike"]
    if s[0]["xia"] != c["gan"]:
        bad.append("课1下神≠日干(%s)" % c["gan"])
    if s[2]["xia"] != c["ri_zhi"]:
        bad.append("课3下神≠日支(%s)" % c["ri_zhi"])
    if s[1]["xia"] != s[0]["shang"]:
        bad.append("课2下神≠课1上神")
    if s[3]["xia"] != s[2]["shang"]:
        bad.append("课4下神≠课3上神")
    if any(s[i]["shang"] not in ZHI for i in range(4)):
        bad.append("四课上神含非法值")
    # 表内将一致性：四课将 应 = grid[上神]
    for i in range(4):
        z, j = s[i]["shang"], s[i]["j_shang"]
        if z in ZHI and j and c["grid"].get(z) and c["grid"][z] != j:
            bad.append("四课将与盘不一致")
            break
    for t in c["san"]:
        if t["zhi"] in ZHI and t["jiang"] and c["grid"].get(t["zhi"]) and \
                c["grid"][t["zhi"]] != t["jiang"]:
            bad.append("三传将与盘不一致")
            break
    return bad


TYPO = {("戊", "戌"), ("戌", "戊"), ("己", "巳"), ("巳", "己"),
        ("乙", "已"), ("已", "乙"), ("亥", "㐪")}


def compare_case(c):
    r = P.paipan(c["gan"], c["ri_zhi"], c["jiang"], c["shi"])
    res = {"key": "%s %s将 %s时" % (c["day"], c["jiang"], c["shi"]),
           "sheet": c["sheet"], "row": c["row"], "label": c["label"],
           "method": r["method"], "dims": [], "diff": [], "typo": [], "skip": []}

    def add(dim, xls, eng, group=None):
        ok = (str(xls) == str(eng))
        res["dims"].append((group or re.sub(r"\d$", "", dim), ok, xls, eng))
        if not ok:
            if (str(xls), str(eng)) in TYPO:
                res["typo"].append((dim, str(xls), str(eng)))
            else:
                res["diff"].append((dim, str(xls), str(eng)))

    if has_sike(c):
        for i, s in enumerate(c["sike"]):
            if s["shang"]:
                add("四课上神", s["shang"], r["k"][i])
        add("四课下神1", c["sike"][0]["xia"], c["gan"])
        add("四课下神3", c["sike"][2]["xia"], c["ri_zhi"])
    else:
        res["skip"].append("四课为空")

    if has_san(c):
        got = "".join(t["zhi"] for t in c["san"])
        if len(got) == 3:
            add("三传", got, "".join(r["chuan"]))
        for i, t in enumerate(c["san"]):
            if not t["zhi"] or t["zhi"] not in ZHI:
                continue
            if t["jiang"]:
                add("传将", t["jiang"], r["jiang"][i])
            if t["lq"]:
                add("传六亲", t["lq"], r["lq"][i])
            xls_dun = "" if t["dun"] in ("○", "O", "0") else t["dun"]
            add("传遁干", xls_dun, r["dun"][i] or "")
    else:
        res["skip"].append("三传为空")

    d = r["d"]
    jm = r["jiang_map"]
    hit = tot = 0
    for x, j in c["grid"].items():
        tot += 1
        if jm.get(ZHI[(ZHI.index(x) - d) % 12], "") == j:
            hit += 1
    res["grid_hit"] = (hit, tot)
    res["raw"] = r
    res["ok_all"] = (not res["diff"]) and hit == tot
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=r"F:\temp\dlr.xls")
    ap.add_argument("--only", default="")
    ap.add_argument("--dump", type=int, default=0)
    ap.add_argument("--show", default="")
    ap.add_argument("--out", default=os.path.join(ROOT, "_tmp_dlr", "dlr_xls_report.md"))
    args = ap.parse_args()

    wb = xlrd.open_workbook(args.src)
    cases = []
    for sh in wb.sheets():
        if args.only and sh.name != args.only:
            continue
        cs = parse_sheet(sh)
        print("[%s] %d 行 → 解析到 %d 例" % (sh.name, sh.nrows, len(cs)))
        cases += cs
    if not cases:
        print("未解析到案例")
        return 1

    if args.dump:
        print(json.dumps(cases[:args.dump], ensure_ascii=False, indent=1)[:4000])
        return 0

    inc = [(c, self_consistent(c)) for c in cases]
    bad_cases = [(c, b) for c, b in inc if b]
    good = [c for c, b in inc if not b]
    print("\n表内自洽 %d / %d（%.1f%%）" % (len(good), len(cases), len(good) * 100.0 / len(cases)))
    cnt = Counter()
    for c, b in bad_cases:
        for x in b:
            cnt[re.sub(r"\(.*\)", "", x)] += 1
    for k, v in cnt.most_common():
        print("   不自洽：%-22s %d" % (k, v))

    results = [compare_case(c) for c in cases]
    if args.show:
        for r in results:
            if args.show in r["key"]:
                print("\n-- %s [%s r%d] 表标课体=%s 引擎=%s" %
                      (r["key"], r["sheet"], r["row"], r["label"], r["method"]))
                for dim, ok, xls, eng in r["dims"]:
                    print("   %-10s 表=%-6s 引擎=%-6s %s" % (dim, xls, eng, "OK" if ok else "✗"))
                print("   全盘十二将 %d/%d" % r["grid_hit"])

    n = len(results)
    group = defaultdict(lambda: [0, 0])
    for r in results:
        for dim, ok, _, _ in r["dims"]:
            g = re.sub(r"\d$", "", dim)
            group[g][0] += ok
            group[g][1] += 1
    gh = sum(r["grid_hit"][0] for r in results)
    gt = sum(r["grid_hit"][1] for r in results)
    group["全盘十二将(按宫)"][0] = gh
    group["全盘十二将(按宫)"][1] = gt

    print("\n=== 维度一致率（%d 例）===" % n)
    print("%-16s %6s %6s %8s" % ("维度", "一致", "总数", "一致率"))
    for g in sorted(group, key=lambda k: -group[k][1]):
        ok, tot = group[g]
        print("%-16s %6d %6d %7.2f%%" % (g, ok, tot, ok * 100.0 / tot))

    full = sum(1 for r in results if r["ok_all"])
    print("\n全字段一致: %d/%d = %.2f%%" % (full, n, full * 100.0 / n))
    typo = Counter()
    for r in results:
        for dim, a, b in r["typo"]:
            typo["%s→%s" % (a, b)] += 1
    if typo:
        print("疑似源表笔误（形近字，不计入不一致）: %d 处  %s"
              % (sum(typo.values()), dict(typo)))
    sk = Counter()
    for r in results:
        for s in r["skip"]:
            sk[s] += 1
    if sk:
        print("跳过（源表未填）: %s" % dict(sk))

    cat = defaultdict(list)
    for r in results:
        for dim, xls, eng in r["diff"]:
            cat[re.sub(r"\d$", "", dim)].append((r["key"], xls, eng, r["method"], r["sheet"], r["row"]))
    print("\n=== 差异明细（前 3 条/类）===")
    for g, items in sorted(cat.items(), key=lambda kv: -len(kv[1])):
        print("\n-- %s 共 %d 处" % (g, len(items)))
        for it in items[:3]:
            print("   %-16s 表=%-6s 引擎=%-6s [%s] %s r%d" % it)

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write("# 大六壬 xls 案例批量回归\n\n")
        f.write("源文件：`%s`；可解析案例 **%d** 例；表内自洽 **%d** 例\n\n" % (args.src, n, len(good)))
        f.write("| 维度 | 一致 | 总数 | 一致率 |\n|---|---:|---:|---:|\n")
        for g in sorted(group, key=lambda k: -group[k][1]):
            ok, tot = group[g]
            f.write("| %s | %d | %d | %.2f%% |\n" % (g, ok, tot, ok * 100.0 / tot))
        f.write("\n全字段一致 %d/%d = %.2f%%\n" % (full, n, full * 100.0 / n))
        f.write("\n## 差异明细\n")
        for g, items in sorted(cat.items(), key=lambda kv: -len(kv[1])):
            f.write("\n### %s（%d 处）\n\n| 案例 | 表 | 引擎 | 引擎课体 | 位置 |\n|---|---|---|---|---|\n" % (g, len(items)))
            for it in items[:80]:
                f.write("| %s | %s | %s | %s | %s r%d |\n" % (it[0], it[1], it[2], it[3], it[4], it[5]))
    print("\n报告已写入 %s" % args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
