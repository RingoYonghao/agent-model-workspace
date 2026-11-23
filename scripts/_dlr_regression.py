#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
大六壬排盘案例批量回归验证

用法:
  python _dlr_regression.py --src <案例.xlsx|案例.xls|案例.csv> [--out <报告.md>]
  python _dlr_regression.py --src <file> --dump          # 只打印结构（子表/表头/前 5 行）
  python _dlr_regression.py --golden                     # 用内置 7 例金样本自检
  python _dlr_regression.py                              # 自动探测可用案例文件

设计:
  - 每行 = 一个案例，至少需要「日柱 / 月将 / 占时」三列；
  - 其余列（三传 / 课体 / 天将 / 四课 / 旬空 / 贵人 / 天地盘）出现即比对，缺失则跳过；
  - 引擎基准 = _skilltest/daliuren-skill/scripts/paipan.py（已通过古籍原盘校验）；
  - 报告默认写到 _tmp_dlr/dlr_xls_report.md。
"""
import argparse
import csv
import glob
import os
import re
import subprocess
import sys

PY = sys.executable
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = os.path.join(ROOT, "_skilltest", "daliuren-skill", "scripts", "paipan.py")
DEFAULT_OUT = os.path.join(ROOT, "_tmp_dlr", "dlr_xls_report.md")

ZHI = "子丑寅卯辰巳午未申酉戌亥"
GAN = "甲乙丙丁戊己庚辛壬癸"
JIANG = "贵蛇朱合勾龙空虎常玄阴后"
JIANG_FULL = {
    "贵": "贵人", "蛇": "螣蛇", "朱": "朱雀", "合": "六合", "勾": "勾陈", "龙": "青龙",
    "空": "天空", "虎": "白虎", "常": "太常", "玄": "玄武", "阴": "太阴", "后": "天后",
}
FULL2SHORT = {v: k for k, v in JIANG_FULL.items()}

# 列名启发式（按顺序优先匹配，包含即命中）
COLS = {
    "day":     ["日柱", "日干支", "日课", "日辰", "干支日", "日"],
    "jiang":   ["月将", "将"],
    "shi":     ["占时", "时辰", "时支", "时"],
    "sanchuan": ["三传", "初传中传末传", "传"],
    "keti":    ["课体", "课格"],
    "tianjiang": ["天将", "十二天将"],
    "sike":    ["四课"],
    "tiandipan": ["天地盘", "天盘"],
    "xunkong": ["旬空", "空亡"],
    "guiren":  ["贵人"],
    "lq":      ["六亲"],
    "dg":      ["遁干"],
    "note":    ["备注", "说明", "出处", "案例", "来源"],
}

GOLDEN = [
    # (日柱, 月将, 占时, 三传, 课体, 天将, 备注)
    ("辛亥", "辰", "亥", "卯申丑", "重审", "后空蛇", "古籍原盘《断案疏正》"),
    ("辛未", "卯", "午", "申未未", "别责", "阴后后", "设计稿主案例"),
    ("壬申", "卯", "辰", "戌酉申", "元首", "虎常玄", "2026-10-25"),
    ("庚午", "卯", "巳", "午辰寅", "见机", "龙合蛇", "2026-10-23"),
    ("己巳", "卯", "戌", "巳戌卯", "比用", "玄朱虎", "2026-10-22"),
    ("乙丑", "辰", "申", "巳丑酉", "元首", "龙蛇玄", "2026-10-18"),
    ("戊午", "辰", "辰", "巳申寅", "伏吟", "勾虎蛇", "2026-10-11"),
]


# ---------------------------------------------------------------- 读取表格
def read_any(path):
    """返回 [(sheet_name, [[cell,...],...]), ...]"""
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xlsm", ".xltx"):
        from openpyxl import load_workbook
        wb = load_workbook(path, data_only=True, read_only=True)
        out = []
        for ws in wb.worksheets:
            rows = []
            for r in ws.iter_rows(values_only=True):
                rows.append(["" if c is None else str(c).strip() for c in r])
            out.append((ws.title, rows))
        wb.close()
        return out
    if ext == ".xls":
        import xlrd
        wb = xlrd.open_workbook(path)
        out = []
        for sh in wb.sheets():
            rows = []
            for i in range(sh.nrows):
                rows.append([str(v).strip() for v in sh.row_values(i)])
            out.append((sh.name, rows))
        return out
    if ext in (".csv", ".tsv", ".txt"):
        delim = "\t" if ext in (".tsv", ".txt") else ","
        with open(path, encoding="utf-8-sig", newline="") as f:
            rows = [[c.strip() for c in r] for r in csv.reader(f, delimiter=delim)]
        return [(os.path.basename(path), rows)]
    raise SystemExit(f"不支持的格式: {ext}")


def map_columns(header):
    idx, used = {}, set()
    norm = [re.sub(r"[\s()（）:：]", "", str(h)) for h in header]
    for key, cands in COLS.items():
        for cand in cands:
            hit = None
            for i, h in enumerate(norm):
                if i in used or not h:
                    continue
                if h == cand:
                    hit = i
                    break
            if hit is None:
                for i, h in enumerate(norm):
                    if i in used or not h:
                        continue
                    if cand in h:
                        hit = i
                        break
            if hit is not None:
                idx[key] = hit
                used.add(hit)
                break
    return idx


def find_header(rows):
    """找第一行含「日/干支」且含「月将/时」的行作为表头"""
    for i, r in enumerate(rows[:12]):
        joined = "".join(r)
        if re.search(r"日干支|日柱|日课|日辰", joined) and re.search(r"月将|占时|时辰", joined):
            return i
        if "月将" in joined and re.search(r"三传|四课|课体", joined):
            return i
    return None


# ---------------------------------------------------------------- 归一化
def clean_ganzhi(s):
    s = str(s)
    m = re.search(r"([%s])([%s])" % (GAN, ZHI), s)
    return m.group(0) if m else ""


def pick_zhi(s, n=3):
    """按出现顺序取 n 个地支（忽略干支组合里的干扰）"""
    out = []
    for ch in str(s):
        if ch in ZHI:
            if n and len(out) >= n:
                break
            out.append(ch)
    return "".join(out)


def canon_jiang(s):
    """天将序列 -> 单字规范串"""
    s = str(s)
    out = []
    for full, short in FULL2SHORT.items():
        s = s.replace(full, short)
    for ch in s:
        if ch in JIANG:
            out.append(ch)
    return "".join(out)


def norm_text(s):
    return re.sub(r"[\s()（）\[\]【】:：,，、/／|｜·。;；]", "", str(s))


def tokens(s):
    parts = re.split(r"[\s/／|｜,，、;；→>\-—_:：()（）\[\]【】]+", str(s))
    return [p for p in parts if p]


def is_gz_token(t):
    """单个干支 token（1-2 字，全部是干或支）"""
    return 1 <= len(t) <= 2 and all(c in GAN or c in ZHI for c in t)


# ---------------------------------------------------------------- 引擎
_ENGINE_CACHE = {}


def run_engine(day, jiang, shi):
    key = (day, jiang, shi)
    if key in _ENGINE_CACHE:
        return _ENGINE_CACHE[key]
    try:
        cp = subprocess.run(
            [PY, ENGINE, "--day", day, "--jiang", jiang, "--shi", shi],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60,
        )
    except Exception as e:
        res = {"error": f"引擎异常: {e}"}
        _ENGINE_CACHE[key] = res
        return res
    t = cp.stdout or ""
    if "三传" not in t:
        res = {"error": (cp.stderr or t or "引擎无输出").strip()[:200]}
        _ENGINE_CACHE[key] = res
        return res

    def g(pat, flags=0):
        m = re.search(pat, t, flags)
        return m.group(1).strip() if m else ""

    def g3(pat, flags=0):
        m = re.search(pat, t, flags)
        return "".join(x for x in m.groups() if x) if m else ""

    res = {
        "raw": t,
        "sanchuan": g3(r"三传：\s*(\S)\s*→\s*(\S)\s*→\s*(\S)"),
        "method": g(r"三传：.*?（(.+?)）"),
        "tianjiang": g3(r"天将：\s*(\S)／(\S)／(\S)"),
        "guiren": g(r"（贵(\S)临地盘(\S)，(顺|逆)布）"),
        "xunkong": g(r"旬空：\s*(\S+)").strip(),
        "sike_up": g(r"四课：上\s*(.+?)\s*｜"),
        "sike_down": g(r"四课：.*?｜\s*下\s*(.+)$", re.M),
        "tiandipan": g(r"天盘：(.+)$", re.M),
        "keti": g(r"课体：(.+)$", re.M),
    }
    _ENGINE_CACHE[key] = res
    return res


# ---------------------------------------------------------------- 比对
def compare(exp, eng):
    """exp/eng: dict；返回 [(字段, 期望, 引擎, 'PASS'/'FAIL'/'SKIP', 说明)]"""
    rows = []

    def add(field, expect, actual, ok, note=""):
        rows.append((field, expect, actual, "PASS" if ok else "FAIL", note))

    e_sc = pick_zhi(exp.get("sanchuan", ""), 3)
    if e_sc:
        a_sc = pick_zhi(eng.get("sanchuan", ""), 3)
        add("三传", e_sc, a_sc, e_sc == a_sc)

    e_keti = norm_text(exp.get("keti", ""))
    if e_keti:
        a_keti = norm_text(eng.get("keti", "")) + "|" + norm_text(eng.get("method", ""))
        # 引擎主课体在 method 里（如「别责(阳不备)」），课体行是叠加标签
        ok = e_keti in a_keti
        add("课体", e_keti, norm_text(eng.get("method", "")) or norm_text(eng.get("keti", "")), ok)

    e_tj = canon_jiang(exp.get("tianjiang", ""))
    if len(e_tj) >= 3:
        a_tj = canon_jiang(eng.get("tianjiang", ""))
        add("天将", e_tj[:3], a_tj[:3], e_tj[:3] == a_tj[:3])

    e_xk = norm_text(exp.get("xunkong", ""))
    if e_xk:
        a_xk = norm_text(eng.get("xunkong", ""))
        add("旬空", e_xk, a_xk, e_xk == a_xk)

    e_sike = [t for t in tokens(exp.get("sike", "")) if is_gz_token(t)]
    if len(e_sike) in (4, 8):
        up = pick_zhi(eng.get("sike_up", ""), 4)
        down = [clean_ganzhi(t) for t in tokens(eng.get("sike_down", "")) if clean_ganzhi(t)]
        exp_up = "".join(pick_zhi(t, 1) for t in e_sike[:4])
        ok = exp_up == up
        note = ""
        if len(e_sike) == 8:
            exp_down = "".join(clean_ganzhi(t) for t in e_sike[4:])
            ok = ok and exp_down == "".join(down[:4])
            note = f"下神 {exp_down} vs {''.join(down[:4])}"
        add("四课上神", exp_up, up, ok, note)

    e_gr = pick_zhi(exp.get("guiren", ""), 1)
    if e_gr:
        # 引擎天将行括号里已带「贵X临地盘Y」
        m = re.search(r"贵(\S)临地盘(\S)", eng.get("raw", ""))
        a_gr = m.group(1) if m else ""
        add("贵人", e_gr, a_gr, e_gr == a_gr)

    e_tdp = pick_zhi(exp.get("tiandipan", ""), 12)
    if len(e_tdp) == 12:
        a_tdp = pick_zhi(eng.get("tiandipan", ""), 12)
        add("天盘", e_tdp, a_tdp, e_tdp == a_tdp)

    if not rows:
        rows.append(("—", "无可用比对列", "", "SKIP", "该行缺三传/课体/天将等列"))
    return rows


# ---------------------------------------------------------------- 主流程
def extract_cases(sheets, dump=False):
    cases, headers = [], []
    for name, rows in sheets:
        hi = find_header(rows)
        if hi is None:
            headers.append((name, None, len(rows)))
            continue
        header = rows[hi]
        cmap = map_columns(header)
        headers.append((name, [header[i] for i in range(len(header))], len(rows) - hi - 1))
        for ri in range(hi + 1, len(rows)):
            row = rows[ri]
            if not any(str(c).strip() for c in row):
                continue

            def cell(k):
                i = cmap.get(k)
                return str(row[i]).strip() if i is not None and i < len(row) else ""

            day = clean_ganzhi(cell("day"))
            jiang = pick_zhi(cell("jiang"), 1)
            shi = pick_zhi(cell("shi"), 1)
            if not (day and jiang and shi):
                continue
            cases.append({
                "sheet": name, "row": ri + 1, "day": day, "jiang": jiang, "shi": shi,
                "sanchuan": cell("sanchuan"), "keti": cell("keti"), "tianjiang": cell("tianjiang"),
                "sike": cell("sike"), "xunkong": cell("xunkong"), "guiren": cell("guiren"),
                "tiandipan": cell("tiandipan"), "note": cell("note"),
            })
    return cases, headers


def golden_cases():
    return [{
        "sheet": "金样本", "row": i + 1, "day": d, "jiang": j, "shi": s,
        "sanchuan": sc, "keti": kt, "tianjiang": tj, "sike": "", "xunkong": "",
        "guiren": "", "tiandipan": "", "note": nt,
    } for i, (d, j, s, sc, kt, tj, nt) in enumerate(GOLDEN)]


def autodetect():
    pats = [
        os.path.join(ROOT, "_tmp_dlr", "*.xlsx"),
        os.path.join(ROOT, "_tmp_dlr", "*.xls"),
        os.path.join(ROOT, "_tmp_dlr", "*.csv"),
        os.path.join(ROOT, "docs", "daliuren_case*.xls*"),
        os.path.join(ROOT, "docs", "daliuren*case*.csv"),
        os.path.join(ROOT, "docs", "大六壬", "daliuren*.xls*"),
        os.path.join(ROOT, "docs", "大六壬", "*.xls"),
        os.path.join(ROOT, "docs", "*.xlsx"),
        os.path.join(ROOT, "docs", "*.xls"),
        os.path.join(ROOT, "docs", "大六壬", "*.xlsx"),
        os.path.join(ROOT, "docs", "大六壬", "*.csv"),
        os.path.join(ROOT, "*案例*.xlsx"),
    ]
    for p in pats:
        hits = sorted(glob.glob(p))
        if hits:
            return hits[0]
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=None)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--dump", action="store_true")
    ap.add_argument("--golden", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    if args.golden:
        cases, headers, src = golden_cases(), [("金样本", None, len(GOLDEN))], "内置金样本"
    else:
        src = args.src or autodetect()
        if not src:
            print("未找到案例文件；请把 xls 另存为 xlsx 或复制到 _tmp_dlr/ 后重试，或加 --golden 自检。")
            return 2
        if not os.path.exists(ENGINE):
            print(f"引擎不存在: {ENGINE}")
            return 2
        try:
            sheets = read_any(src)
        except PermissionError as e:
            print(f"读取被拒绝（安全策略）: {e}")
            return 3
        if args.dump:
            for name, rows in sheets:
                hi = find_header(rows)
                print(f"\n=== 子表 {name} | 行数 {len(rows)} | 表头行 {hi} ===")
                if hi is not None:
                    print("表头:", " | ".join(rows[hi]))
                    print("列映射:", map_columns(rows[hi]))
                    for r in rows[hi + 1:hi + 6]:
                        print("  ", " | ".join(r))
                else:
                    for r in rows[:6]:
                        print("  ", " | ".join(r))
            return 0
        cases, headers = extract_cases(sheets)
        if args.limit:
            cases = cases[: args.limit]

    total_pass = total_fail = 0
    field_stat = {}
    fail_rows = []
    out_lines = []
    for c in cases:
        eng = run_engine(c["day"], c["jiang"], c["shi"])
        if "error" in eng:
            fail_rows.append((c, [("引擎", "", eng["error"], "FAIL", "")]))
            total_fail += 1
            continue
        rows = compare(c, eng)
        for f, e, a, st, note in rows:
            fs = field_stat.setdefault(f, {"PASS": 0, "FAIL": 0, "SKIP": 0})
            fs[st] += 1
        if any(r[3] == "FAIL" for r in rows):
            total_fail += 1
            fail_rows.append((c, [r for r in rows if r[3] == "FAIL"]))
        else:
            total_pass += 1
        out_lines.append((c, rows))

    # ---- 控制台摘要
    print(f"数据源: {src}")
    for name, hdr, n in headers:
        print(f"  子表 {name}: {n} 行" + (f" | 表头 {hdr}" if hdr else "（未识别到表头）"))
    print(f"案例数 {len(cases)} | 通过 {total_pass} | 失败 {total_fail}")
    for f, s in field_stat.items():
        print(f"  字段 {f}: PASS {s['PASS']} / FAIL {s['FAIL']} / SKIP {s['SKIP']}")
    for c, rows in fail_rows[:20]:
        print(f"  ✗ 第{c['row']}行 {c['day']}日 {c['jiang']}将 {c['shi']}时 — " +
              "; ".join(f"{r[0]}: 期望{r[1]} 实得{r[2]}" for r in rows))

    # ---- 报告
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write("# 大六壬案例批量回归结果\n\n")
        f.write(f"- 数据源：`{src}`\n- 案例数：**{len(cases)}**｜通过 **{total_pass}**｜失败 **{total_fail}**\n")
        f.write(f"- 引擎：`{os.path.relpath(ENGINE, ROOT)}`\n\n")
        f.write("## 字段维度\n\n| 字段 | PASS | FAIL | SKIP |\n|---|---|---|---|\n")
        for k, v in field_stat.items():
            f.write(f"| {k} | {v['PASS']} | {v['FAIL']} | {v['SKIP']} |\n")
        f.write("\n## 失败明细\n\n")
        if not fail_rows:
            f.write("无。\n")
        else:
            f.write("| 行 | 日课 | 月将 | 占时 | 字段 | 期望 | 引擎 |\n|---|---|---|---|---|---|---|\n")
            for c, rows in fail_rows:
                for f_, e_, a_, st, note in rows:
                    f.write(f"| {c['row']} | {c['day']} | {c['jiang']} | {c['shi']} | {f_} | {e_} | {a_} |\n")
        f.write("\n## 全量明细\n\n| 行 | 日课 | 将 | 时 | 字段结果 |\n|---|---|---|---|---|\n")
        for c, rows in out_lines:
            brief = " ".join(f"{r[0]}{'✓' if r[3]=='PASS' else ('✗' if r[3]=='FAIL' else '·')}" for r in rows)
            f.write(f"| {c['row']} | {c['day']} | {c['jiang']} | {c['shi']} | {brief} |\n")
    print(f"\n报告已写入: {args.out}")
    return 0 if total_fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
