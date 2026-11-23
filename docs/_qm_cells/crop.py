from PIL import Image
import os
from pathlib import Path

DOCS = Path(__file__).resolve().parents[1]
base = str(DOCS / "奇门案例")
out = str(DOCS / "_qm_cells")

for tag, fname in [("wu", "微信图片_20261024203440_68_1.jpg"), ("xu", "微信图片_20261024203334_64_1.jpg")]:
    im = Image.open(os.path.join(base, fname))
    print(tag, im.size)
    W, H = im.size
    p = im.crop((0, int(H*0.16), W, int(H*0.70)))
    pw, ph = p.size
    p.save(os.path.join(out, f"{tag}_plate.png"))
    for r in range(3):
        for c in range(3):
            cell = p.crop((int(pw*c/3), int(ph*r/3), int(pw*(c+1)/3), int(ph*(r+1)/3)))
            cell = cell.resize((cell.width*2, cell.height*2), Image.LANCZOS)
            cell.save(os.path.join(out, f"{tag}_r{r}c{c}.png"))
print("done")
