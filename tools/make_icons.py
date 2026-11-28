"""Иконки Android-приложения из фото кота (raw/00021.jpg — морда с голубыми глазами).

Запуск:  python -I tools/make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"
SRC = ROOT / "raw" / "00021.jpg"
CROP = (0, 200, 531, 731)  # квадрат вокруг глаз и носа


def rounded(im, radius_frac):
    s = im.size[0]
    mask = Image.new("L", (s * 4, s * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s * 4 - 1, s * 4 - 1], radius=int(s * 4 * radius_frac), fill=255)
    out = im.convert("RGBA")
    out.putalpha(mask.resize((s, s), Image.LANCZOS))
    return out


def main():
    face = ImageOps.exif_transpose(Image.open(SRC)).convert("RGB").crop(CROP)
    for name, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
        d = RES / f"mipmap-{name}"
        d.mkdir(parents=True, exist_ok=True)
        f = face.resize((px, px), Image.LANCZOS)
        rounded(f, 0.22).save(d / "ic_launcher.png")
        rounded(f, 0.5).save(d / "ic_launcher_round.png")
    # адаптивная иконка: слой 108dp, видна середина ~72dp — фото чуть больше видимой части
    d = RES / "drawable-nodpi"
    d.mkdir(parents=True, exist_ok=True)
    fg = Image.new("RGBA", (432, 432), (0, 0, 0, 0))
    fg.paste(face.resize((330, 330), Image.LANCZOS), (51, 51))
    fg.save(d / "ic_launcher_fg.png")
    print("иконки готовы")


if __name__ == "__main__":
    main()
