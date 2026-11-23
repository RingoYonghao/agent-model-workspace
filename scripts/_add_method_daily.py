# -*- coding: utf-8 -*-
"""补 page.liuyao.methodDaily（每日一卦的起卦方式名）。"""
import glob
import io
import os
import re

VALS = {
    "zh-CN": "每日一卦",
    "zh-TW": "每日一卦",
    "zh-yue": "每日一卦",
    "en": "Daily hexagram",
}

for p in sorted(glob.glob("agent-miniapp/src/i18n/locales/*.ts")):
    lang = os.path.basename(p).replace(".ts", "")
    src = io.open(p, encoding="utf-8").read()
    if re.search(r"(?m)^\s+methodDaily:", src):
        print("%-8s 已有" % lang)
        continue
    m = re.search(r"(?m)^(\s+)methodNumber: '[^']*',", src)
    if not m:
        print("!! 未找到 methodNumber:", lang)
        continue
    val = VALS.get(lang, "Daily hexagram")
    src = src[: m.end()] + "\n%s methodDaily: '%s'," % (m.group(1), val) + src[m.end():]
    io.open(p, "w", encoding="utf-8", newline="\n").write(src)
    print("%-8s ok" % lang)
