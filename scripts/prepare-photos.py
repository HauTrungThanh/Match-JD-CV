"""Regenerate checked-in responsive photos. Requires Pillow with WebP support."""
from pathlib import Path
from shutil import copyfile
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "frontend/public/images"
DESTINATION = ROOT / "frontend/src/assets/photos"
DESTINATION.mkdir(parents=True, exist_ok=True)

# Preserve the existing crops and source photos; never enlarge the originals.
for source in SOURCE.glob("home-interview*.webp"):
    copyfile(source, DESTINATION / source.name)

for name, widths in {
    "office-team": (720, 1280, 1920, 3200, 4000),
    "jobs-workplace": (960, 1920, 3200, 4000),
    "companies-team": (960, 1600, 3200),
}.items():
    with Image.open(SOURCE / f"{name}.jpg") as source:
        original = ImageOps.exif_transpose(source).convert("RGB")
        for width in widths:
            if width > original.width:
                raise ValueError(f"Refusing to enlarge {name} to {width}px")
            height = round(original.height * width / original.width)
            target = DESTINATION / f"{name}-{width}.webp"
            original.resize((width, height), Image.Resampling.LANCZOS).save(
                target, "WEBP", quality=80, method=6
            )
            print(f"{target.name}: {width}x{height}, {target.stat().st_size} bytes")
