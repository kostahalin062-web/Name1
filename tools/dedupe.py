"""Отсеивает почти одинаковые и размытые фото из raw/.

Запуск:  python -I tools/dedupe.py [папка_листов]
Пишет tools/candidates.json (оставленные фото + почему остальные выкинуты)
и, если указана папка, контактные листы sheet_XX.jpg с номерами фото для ручной разметки.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "tools" / "candidates.json"
DUP_BITS = 30      # из 256 бит; меньше — считаем дублем
BLUR_MIN = 20.0    # дисперсия лапласиана; меньше — размыто


def load_gray(p, size):
    im = ImageOps.exif_transpose(Image.open(p)).convert("L")
    return np.asarray(im.resize(size, Image.LANCZOS), dtype=np.float32)


def dhash(p):
    a = load_gray(p, (17, 16))
    return (a[:, 1:] > a[:, :-1]).flatten()


def sharpness(p):
    im = ImageOps.exif_transpose(Image.open(p)).convert("L")
    im.thumbnail((512, 512))
    a = np.asarray(im, dtype=np.float32)
    lap = a[1:-1, 1:-1] * -4 + a[:-2, 1:-1] + a[2:, 1:-1] + a[1:-1, :-2] + a[1:-1, 2:]
    return float(lap.var())


def main():
    files = sorted(RAW.glob("*.jpg"))
    info = []
    for f in files:
        info.append({"file": f.name, "hash": dhash(f), "sharp": sharpness(f)})
    # группы дублей (жадно, по порядку постов — дубли обычно рядом, но проверяем все)
    group = list(range(len(info)))
    for i in range(len(info)):
        for j in range(i):
            if group[j] == j and np.count_nonzero(info[i]["hash"] != info[j]["hash"]) < DUP_BITS:
                group[i] = j
                break
    keep, dropped = [], []
    groups = {}
    for i, g in enumerate(group):
        groups.setdefault(g, []).append(i)
    for members in groups.values():
        best = max(members, key=lambda k: info[k]["sharp"])
        for k in members:
            if k != best:
                dropped.append({"file": info[k]["file"], "why": f"дубль {info[best]['file']}"})
        if info[best]["sharp"] < BLUR_MIN:
            dropped.append({"file": info[best]["file"], "why": f"размыто ({info[best]['sharp']:.0f})"})
        else:
            keep.append(info[best]["file"])
    keep.sort()
    OUT.write_text(json.dumps({"keep": keep, "dropped": dropped}, ensure_ascii=False, indent=1), "utf-8")
    print(f"всего {len(files)}, оставлено {len(keep)}, дублей {sum('дубль' in d['why'] for d in dropped)}, "
          f"размытых {sum('размыто' in d['why'] for d in dropped)}")
    if len(sys.argv) > 1:
        sheets(keep, Path(sys.argv[1]))


def sheets(keep, out, per=35, cols=7, cell=250):
    out.mkdir(parents=True, exist_ok=True)
    try:
        font = ImageFont.truetype("arialbd.ttf", 30)
    except OSError:
        font = ImageFont.load_default()
    for s in range(0, len(keep), per):
        chunk = keep[s:s + per]
        rows = (len(chunk) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cell, rows * cell), "white")
        d = ImageDraw.Draw(sheet)
        for i, name in enumerate(chunk):
            im = ImageOps.exif_transpose(Image.open(RAW / name)).convert("RGB")
            im.thumbnail((cell - 6, cell - 6))
            x, y = (i % cols) * cell, (i // cols) * cell
            sheet.paste(im, (x + (cell - im.width) // 2, y + (cell - im.height) // 2))
            label = name[:-4].lstrip("0")
            d.rectangle([x + 3, y + 3, x + 12 + 19 * len(label), y + 38], fill="black")
            d.text((x + 7, y + 4), label, fill="yellow", font=font)
        sheet.save(out / f"sheet_{s // per + 1:02d}.jpg", quality=82)
    print(f"листов: {(len(keep) + per - 1) // per} в {out}")


if __name__ == "__main__":
    main()
