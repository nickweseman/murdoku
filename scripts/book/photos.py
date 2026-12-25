"""python scripts/book/photos.py : makes the pictures the other scripts read, for photos that have none.

Needs Pillow and pillow-heif. From test-pages/book-photos/IMG_8110.HEIC (or .jpg, .png) it makes
pages/8110.jpg (2400 pixels) and small/8110.jpg (1500 pixels) in test-pages/book. It prints the new ones.
Only files named IMG_… are photos of a book. Screenshots of online puzzles in the same folder have their own scripts.
"""
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "test-pages"


def name_of(photo: Path) -> str:
    return re.sub(r"^IMG_", "", photo.stem)


def convert(photo: Path) -> str:
    from PIL import Image, ImageOps
    import pillow_heif

    pillow_heif.register_heif_opener()
    image = ImageOps.exif_transpose(Image.open(photo)).convert("RGB")
    for folder, size, quality in (("pages", 2400, 85), ("small", 1500, 88)):
        copy = image.copy()
        copy.thumbnail((size, size), Image.LANCZOS)
        copy.save(ROOT / "book" / folder / f"{name_of(photo)}.jpg", quality=quality)
    return name_of(photo)


if __name__ == "__main__":
    for folder in ("pages", "small", "data", "out"):
        (ROOT / "book" / folder).mkdir(parents=True, exist_ok=True)
    (ROOT / "book-photos").mkdir(exist_ok=True)
    kinds = {".heic", ".jpg", ".jpeg", ".png"}
    files = [p for p in (ROOT / "book-photos").iterdir() if p.suffix.lower() in kinds]
    photos = sorted(p for p in files if p.name.startswith("IMG_"))
    new = [p for p in photos if not (ROOT / "book" / "small" / f"{name_of(p)}.jpg").exists()]
    with ProcessPoolExecutor(4) as pool:
        for name in pool.map(convert, new):
            print(name)
    waiting = [name_of(p) for p in photos if not (ROOT / "book" / "data" / f"{name_of(p)}.json").exists()]
    print(f"{len(photos)} photos, {len(new)} new pictures. Without a data file: {' '.join(waiting) or 'none'}")
    if len(files) > len(photos):
        print(f"Skipped {len(files) - len(photos)} pictures not named IMG_*")
