"""Скачивает все фото из открытого Telegram-канала в папку raw/.

Запуск:  python -I tools/fetch_photos.py [канал] [папка]
По умолчанию: kit7073 -> raw/ рядом с папкой tools.
Уже скачанные файлы пропускаются, так что скрипт можно перезапускать.
"""
import re
import sys
import time
import urllib.request
from pathlib import Path

CHANNEL = sys.argv[1] if len(sys.argv) > 1 else "kit7073"
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "raw"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}

# тег фото: <a class="tgme_widget_message_photo_wrap ..." href=".../<id>" style="...url('...jpg')">
# порядок атрибутов бывает разный (в альбомах и у одиночных фото), поэтому берём тег целиком
TAG_RE = re.compile(r"<a[^>]*tgme_widget_message_photo_wrap[^>]*>")
SRC_RE = re.compile(r"background-image:url\('([^']+)'\)")
ID_RE = re.compile(r'href="https://t\.me/' + re.escape(CHANNEL) + r'/(\d+)')


def find_photos(html):
    out = []
    for tag in TAG_RE.findall(html):
        src, pid = SRC_RE.search(tag), ID_RE.search(tag)
        if src and pid:
            out.append((src.group(1), pid.group(1)))
    return out
POST_RE = re.compile(r'data-post="' + re.escape(CHANNEL) + r'/(\d+)"')


def get(url, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return r.read()
        except Exception as e:  # сеть/лимит — подождать и повторить
            print(f"  ошибка {e}, повтор через {3 * (i + 1)} с")
            time.sleep(3 * (i + 1))
    raise RuntimeError(f"не удалось скачать {url}")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    OUT.mkdir(parents=True, exist_ok=True)
    before = None
    seen_pages = set()
    total_new = total = 0
    failed = []
    while True:
        url = f"https://t.me/s/{CHANNEL}" + (f"?before={before}" if before else "")
        html = get(url).decode("utf-8", "replace")
        posts = [int(p) for p in POST_RE.findall(html)]
        if not posts or min(posts) in seen_pages:
            break
        seen_pages.add(min(posts))
        photos = find_photos(html)
        print(f"страница до {before or 'конца'}: постов {len(posts)}, фото {len(photos)}")
        for src, pid in photos:
            total += 1
            f = OUT / f"{int(pid):05d}.jpg"
            if f.exists() and f.stat().st_size > 0:
                continue
            try:
                f.write_bytes(get(src))
            except RuntimeError:
                failed.append(pid)
                print(f"  пропускаю фото из поста {pid}")
                continue
            total_new += 1
            time.sleep(0.3)
        before = min(posts)
        if before <= 1:
            break
        time.sleep(1.5)
    print(f"готово: фото в канале {total}, скачано новых {total_new}, папка {OUT}")
    if failed:
        print(f"не скачались (посты): {', '.join(failed)} — перезапусти скрипт позже")


if __name__ == "__main__":
    main()
