# -*- coding: utf-8 -*-
"""补 page.liuyao.dailyPrevDay（往回一天）。"""
import glob
import io
import os
import re

VALS = {
    "zh-CN": "前一天",
    "zh-TW": "前一天",
    "zh-yue": "前一天",
    "en": "Previous day",
}

for p in sorted(glob.glob("agent-miniapp/src/i18n/locales/*.ts")):
    lang = os.path.basename(p).replace(".ts", "")
    src = io.open(p, encoding="utf-8").read()
    if re.search(r"(?m)^\s+dailyPrevDay:", src):
        print("%-8s 已有" % lang)
        continue
    m = re.search(r"(?m)^(\s+)dailyPickHint: '[^']*',?", src)
    if not m:
        print("!! 未找到 dailyPickHint:", lang)
        continue
    val = VALS.get(lang, "Previous day")
    src = src[: m.end()] + "\n%s dailyPrevDay: '%s'," % (m.group(1), val) + src[m.end():]
    io.open(p, "w", encoding="utf-8", newline="\n").write(src)
    print("%-8s ok" % lang)
