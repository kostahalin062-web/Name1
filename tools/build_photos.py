"""Собирает img/ и photos.json по разметке tools/labels.txt.

Запуск:  python -I tools/build_photos.py
Каждое фото сжимается до 640 px по большей стороне (JPEG, качество 80)
и сохраняется как img/kit_<настроение>_<номер>.jpg. img/ пересобирается целиком.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
RAW, IMG = ROOT / "raw", ROOT / "img"
MAX_SIDE, QUALITY = 640, 80


def read_labels():
    moods, seen = {}, {}
    for line in (ROOT / "tools" / "labels.txt").read_text("utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        mood, ids = line.split(":", 1)
        mood = mood.strip()
        for pid in map(int, ids.split()):
            if pid in seen:
                sys.exit(f"фото {pid} размечено дважды: {seen[pid]} и {mood}")
            seen[pid] = mood
            moods.setdefault(mood, []).append(pid)
    return moods


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    moods = read_labels()
    IMG.mkdir(exist_ok=True)
    for old in IMG.glob("kit_*.jpg"):
        old.unlink()
    photos, sources, total = {}, {}, 0
    for mood, ids in moods.items():
        photos[mood] = []
        for n, pid in enumerate(ids, 1):
            src = RAW / f"{pid:05d}.jpg"
            if not src.exists():
                sys.exit(f"нет файла {src}")
            im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
            im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
            name = f"kit_{mood}_{n}.jpg"
            im.save(IMG / name, "JPEG", quality=QUALITY, optimize=True, progressive=True)
            photos[mood].append(name)
            sources[name] = pid
            total += 1
    (ROOT / "photos.json").write_text(json.dumps(photos, ensure_ascii=False, indent=1), "utf-8")
    # запасной вариант для открытия index.html прямо с диска (там fetch запрещён)
    (ROOT / "photos.js").write_text(
        "// создано tools/build_photos.py — копия photos.json для открытия с диска\nwindow.PHOTOS="
        + json.dumps(photos, ensure_ascii=False) + ";\n", "utf-8")
    (ROOT / "tools" / "photo_sources.json").write_text(json.dumps(sources, indent=1), "utf-8")
    size = sum(f.stat().st_size for f in IMG.glob("*.jpg")) / 1e6
    print(f"фото: {total}, настроений: {len(photos)}, размер img/: {size:.1f} МБ")
    for mood, files in photos.items():
        print(f"  {mood}: {len(files)}")


if __name__ == "__main__":
    main()
