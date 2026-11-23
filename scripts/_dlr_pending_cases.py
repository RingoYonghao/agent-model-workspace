# -*- coding: utf-8 -*-
"""导出 8640 局（60 日柱 × 12 月将 × 12 占时）供选例/统计使用

输出 `_tmp_dlr/_all8640.json`，供 `scripts/_dlr_pending_pick.mjs` 挑选「真实历法可达」的
待验证案例时间点（node 侧用 lunar-typescript 算日柱与中气）。

用法: python scripts/_dlr_pending_cases.py
"""
import json
import os
import sys

sys.path.insert(0, __file__.rsplit("\\", 1)[0] if "\\" in __file__ else ".")
import _dlr_rule_check as R

G, Z = R.G, R.Z


def main():
    out = []
    for n in range(60):
        day = G[n % 10] + Z[n % 12]
        for jj in Z:
            for ss in Z:
                r = R.paipan(day[0], day[1], jj, ss)
                out.append({"day": day, "jiang": jj, "shi": ss, "method": r["method"],
                            "chuan": "".join(r["chuan"]), "k": "".join(r["k"]), "d": r["d"]})
    os.makedirs("_tmp_dlr", exist_ok=True)
    path = "_tmp_dlr/_all8640.json"
    with open(path, "w", encoding="utf8") as f:
        json.dump(out, f, ensure_ascii=False)
    print("导出 %d 局 → %s" % (len(out), path))
    print("下一步: node scripts/_dlr_pending_pick.mjs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
