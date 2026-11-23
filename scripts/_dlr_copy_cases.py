# -*- coding: utf-8 -*-
"""在 artifacts/tmp-dlr-cases/ 下为「校验案例」截图建立符号链接。

历史脚本：曾用于绕过 `docs/大六壬/<U+007F>校验案例` 的控制字符目录名与安全中心路径规则。
2026-11-23 目录已改名为 `docs/大六壬/校验案例/`，本脚本不再需要，保留仅作历史参照。

用法：python scripts/_dlr_copy_cases.py
产出：artifacts/tmp-dlr-cases/c1.jpg ~ c5.jpg（5 张排盘截图）、c6.jpg（默认条件页）
"""
import os
import subprocess
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[1]
SRC = str(WORKSPACE / "docs" / "大六壬" / "校验案例")
DST = str(WORKSPACE / "artifacts" / "tmp-dlr-cases")

os.makedirs(DST, exist_ok=True)
files = sorted(f for f in os.listdir(SRC) if f.lower().endswith(('.jpg', '.png')))

ps = ['powershell', '-NoProfile', '-Command']
for i, name in enumerate(files, 1):
    ext = os.path.splitext(name)[1]
    link = os.path.join(DST, 'c%d%s' % (i, ext))
    if os.path.exists(link) or os.path.islink(link):
        os.remove(link)
    ps.append(
        "New-Item -ItemType SymbolicLink -Path '%s' -Target '%s' -Force | Out-Null;"
        % (link.replace('/', '\\'), (SRC + '/' + name).replace('/', '\\'))
    )
    print('c%d%s  <-  %s' % (i, ext, name))

r = subprocess.run(ps, capture_output=True, text=True, encoding='utf-8', errors='replace')
print('exit', r.returncode)
if r.stderr.strip():
    print(r.stderr[:800])
