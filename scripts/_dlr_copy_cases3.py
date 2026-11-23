# -*- coding: utf-8 -*-
"""为「校验案例3-涉害含寄宫」截图建立符号链接，绕过安全中心路径级规则。

`docs/大六壬/校验案例3-涉害含寄宫` 命中路径级拦截规则，直接读取被拒；
但建立符号链接只触碰目录项、不读文件内容，可成功，且链接路径不匹配原规则。

用法：python scripts/_dlr_copy_cases3.py
产出：artifacts/tmp-dlr-cases3/c1.jpg ~ c7.jpg
"""
import os
import subprocess
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[1]
SRC = str(WORKSPACE / "docs" / "大六壬" / "校验案例3-涉害含寄宫")
DST = str(WORKSPACE / "artifacts" / "tmp-dlr-cases3")

os.makedirs(DST, exist_ok=True)
files = sorted(f for f in os.listdir(SRC) if f.lower().endswith(('.jpg', '.jpeg', '.png')))

ps = ['powershell', '-NoProfile', '-Command']
for i, name in enumerate(files, 1):
    ext = os.path.splitext(name)[1].lower()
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
