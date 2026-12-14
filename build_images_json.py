# -*- coding: utf-8 -*-
r"""
build_images_json.py — Tạo images.json cho bản host tĩnh (GitHub Pages...).

Trên host tĩnh không có server.py nên app không tự quét được thư mục images/.
Script này quét images/ rồi ghi ra images.json (đường dẫn TƯƠNG ĐỐI) để app
đọc được ở mọi nơi: username.github.io/ten-repo/ hay tên miền riêng.

Cách dùng (Windows, trong thư mục infinite-gallery):

    # 1) Thêm ảnh mới: chép cả thư mục ảnh vào images/ (giữ tên file)
    python build_images_json.py --add ..\pixi\downloads

    # 2) Chỉ cần tạo lại danh sách (sau khi đã chép ảnh vào images/)
    python build_images_json.py

Rồi commit + push: GitHub Pages tự cập nhật sau ~1 phút.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
import urllib.parse
from pathlib import Path

# Console Windows mặc định cp1252 -> in tiếng Việt sẽ lỗi. Ép UTF-8.
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

BASE = Path(__file__).resolve().parent
IMAGES_DIR = BASE / "images"
OUT = BASE / "images.json"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".svg"}


def natural_key(path: Path) -> list:
    """Sắp xếp tự nhiên: 2.jpg đứng trước 10.jpg."""
    parts = re.split(r"(\d+)", path.relative_to(IMAGES_DIR).as_posix().lower())
    return [int(p) if p.isdigit() else p for p in parts]


def copy_images(src: Path) -> int:
    """Chép ảnh từ src (file hoặc thư mục) vào images/, trả về số file đã chép."""
    if not src.exists():
        print(f"  ! không thấy: {src}")
        return 0
    if src.is_file():
        files = [src] if src.suffix.lower() in IMAGE_EXTS else []
        root = src.parent
    else:
        files = [p for p in src.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS]
        root = src
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    copied = 0
    for f in files:
        dest = IMAGES_DIR / f.relative_to(root)
        if dest.exists() and dest.stat().st_size == f.stat().st_size:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, dest)
        copied += 1
    print(f"  + {src}: {len(files)} ảnh, chép mới {copied}")
    return copied


def write_manifest() -> int:
    files = sorted(
        (p for p in IMAGES_DIR.rglob("*")
         if p.is_file() and p.suffix.lower() in IMAGE_EXTS),
        key=natural_key,
    )
    items = [
        {
            "url": "images/" + "/".join(
                urllib.parse.quote(part, safe="") for part in p.relative_to(IMAGES_DIR).parts
            ),
            "name": p.name,
        }
        for p in files
    ]
    data = {
        "generated": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "count": len(items),
        "images": items,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    total_mb = sum(p.stat().st_size for p in files) / (1024 * 1024)
    print(f"  -> images.json: {len(items)} ảnh ({total_mb:.1f} MB)")
    return len(items)


def main() -> int:
    ap = argparse.ArgumentParser(
        description="Chép ảnh vào images/ và tạo images.json cho host tĩnh.")
    ap.add_argument("--add", nargs="+", metavar="PATH",
                    help="thư mục (hoặc file) ảnh cần thêm vào images/")
    ap.add_argument("--clean", action="store_true",
                    help="xoá images/ trước khi chép (cẩn thận!)")
    args = ap.parse_args()

    print(f"Thư mục làm việc: {BASE}")
    if args.clean and IMAGES_DIR.exists():
        shutil.rmtree(IMAGES_DIR)
        print("  - đã xoá images/")
    if args.add:
        print("Chép ảnh:")
        for p in args.add:
            copy_images(Path(p).expanduser().resolve())
    print("Tạo danh sách:")
    n = write_manifest()
    if not n:
        print("  ! images/ đang rỗng — thêm ảnh bằng: python build_images_json.py --add <thư mục>")
    return 0


if __name__ == "__main__":
    sys.exit(main())
