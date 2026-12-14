# -*- coding: utf-8 -*-
"""
pixi_parse.py — Lấy danh sách ảnh của một album PixiBB (dùng cho server.py).

Phần phân tích HTML được chép từ tool `pixi/download_pixibb.py` (giữ nguyên
cách nhận diện ảnh trong `entry-content`, bỏ ảnh bìa / bài liên quan và
vùng phân trang) — chỉ khác là **không tải file**, chỉ trả về URL ảnh để
trình duyệt tự hiển thị.

Chỉ dùng thư viện chuẩn của Python.
"""

from __future__ import annotations

import re
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}
INVALID_FILENAME_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


# --------------------------------------------------------------------------- #
#  Phân tích HTML (giống pixi/download_pixibb.py)
# --------------------------------------------------------------------------- #
class AlbumParser(HTMLParser):
    """Thu thập ảnh trong .entry-content và số trang trong .page-links."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._stack: list[tuple[str, set[str]]] = []
        self.entry_images: list[str] = []
        self.block_images: list[str] = []
        self.page_numbers: set[int] = set()
        self._capture_tag: str | None = None
        self._capture_buf: list[str] = []

    def _inside(self, class_name: str) -> bool:
        return any(class_name in classes for _, classes in self._stack)

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        classes = set((attr.get("class") or "").split())

        # Ảnh trong vùng nội dung, không lấy ảnh ở phần phân trang
        if tag == "img" and self._inside("entry-content") \
                and not self._inside("page-links"):
            src = (attr.get("src") or attr.get("data-src")
                   or attr.get("data-lazy-src") or "").strip()
            if src and not src.startswith("data:"):
                self.entry_images.append(src)
                if self._inside("wp-block-image"):
                    self.block_images.append(src)

        # Số trang: <a class="post-page-numbers">2</a>
        if "post-page-numbers" in classes:
            self._capture_tag = tag
            self._capture_buf = []

        if tag not in VOID_TAGS:
            self._stack.append((tag, classes))

    def handle_endtag(self, tag):
        if self._capture_tag == tag:
            text = "".join(self._capture_buf).strip()
            if text.isdigit():
                self.page_numbers.add(int(text))
            self._capture_tag = None
            self._capture_buf = []
        for i in range(len(self._stack) - 1, -1, -1):
            if self._stack[i][0] == tag:
                del self._stack[i:]
                break

    def handle_data(self, data):
        if self._capture_tag is not None:
            self._capture_buf.append(data)

    @property
    def images(self) -> list[str]:
        chosen = self.block_images if self.block_images else self.entry_images
        seen: set[str] = set()
        result: list[str] = []
        for src in chosen:
            if src not in seen:
                seen.add(src)
                result.append(src)
        return result


# --------------------------------------------------------------------------- #
#  Tải & phân tích
# --------------------------------------------------------------------------- #
def fetch_text(url: str, timeout: int = 25) -> str:
    req = urllib.request.Request(url, headers={
        "User-Agent": USER_AGENT,
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
    return raw.decode("utf-8", errors="replace")


class NotHtmlError(Exception):
    """URL này trả về ảnh chứ không phải trang HTML (link ảnh trực tiếp)."""


def fetch_page_images(url: str) -> tuple[list[str], set[int]]:
    req = urllib.request.Request(url, headers={
        "User-Agent": USER_AGENT,
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
    })
    with urllib.request.urlopen(req, timeout=25) as resp:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        raw = resp.read()
    if ctype.startswith("image/"):
        # Người dùng dán thẳng URL ảnh (CDN không có đuôi .jpg)
        raise NotHtmlError(ctype)
    parser = AlbumParser()
    parser.feed(raw.decode("utf-8", errors="replace"))
    return parser.images, parser.page_numbers


def normalize_base_url(url: str) -> str:
    """Bỏ hậu tố /<số-trang>/ nếu người dùng dán URL của trang 2, 3..."""
    parsed = urllib.parse.urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("URL không hợp lệ")
    segments = [s for s in parsed.path.split("/") if s]
    if segments and segments[-1].isdigit():
        segments.pop()
    path = "/" + "/".join(segments) + "/" if segments else "/"
    return urllib.parse.urlunparse(
        (parsed.scheme, parsed.netloc, path, "", "", ""))


def page_url(base_url: str, page: int) -> str:
    return base_url if page == 1 else f"{base_url}{page}/"


def album_slug(base_url: str) -> str:
    segments = [s for s in urllib.parse.urlparse(base_url).path.split("/") if s]
    slug = segments[-1] if segments else "album"
    slug = INVALID_FILENAME_CHARS.sub("-", urllib.parse.unquote(slug)).strip(".- ")
    return slug or "album"


def image_name(url: str, fallback: str) -> str:
    name = Path(urllib.parse.unquote(urllib.parse.urlparse(url).path)).name
    name = INVALID_FILENAME_CHARS.sub("_", name).strip()
    return name or fallback


# --------------------------------------------------------------------------- #
#  Điểm vào cho server
# --------------------------------------------------------------------------- #
MAX_PAGES = 40      # chặn album quá dài làm treo server
PAGE_WORKERS = 6    # số trang lấy song song


def scrape_album(url: str, max_pages: int = MAX_PAGES) -> dict:
    """Trả về {album, slug, totalPages, pagesFetched, images: [{url, name}]}.

    Ném ValueError nếu URL không hợp lệ, hoặc lỗi mạng từ urllib nếu không
    tải được trang.
    """
    raw = (url or "").strip()
    base = normalize_base_url(raw)

    # Lấy đúng URL người dùng dán trước (giữ nguyên query string): nếu đó là
    # link ảnh trực tiếp thì dùng luôn, khỏi phải đoán.
    try:
        first_images, page_numbers = fetch_page_images(raw)
    except NotHtmlError:
        # Link dán vào chính là một ảnh -> trả về đúng ảnh đó
        return {
            "album": raw,
            "slug": album_slug(base),
            "totalPages": 1,
            "pagesFetched": 1,
            "isImage": True,
            "images": [{"url": raw, "name": image_name(raw, "image")}],
            "errors": [],
        }

    # Người dùng dán URL của trang 2, 3... -> lấy lại trang 1 chuẩn
    if raw.rstrip("/") != page_url(base, 1).rstrip("/"):
        first_images, page_numbers = fetch_page_images(page_url(base, 1))
    total = max(page_numbers) if page_numbers else 1
    capped = min(total, max_pages)

    pages: dict[int, list[str]] = {1: first_images}
    errors: list[str] = []

    def load(page: int) -> tuple[int, list[str] | None, str]:
        try:
            imgs, _ = fetch_page_images(page_url(base, page))
            return page, imgs, ""
        except (urllib.error.URLError, OSError, ValueError) as exc:
            return page, None, str(exc)

    if capped > 1:
        with ThreadPoolExecutor(max_workers=PAGE_WORKERS) as pool:
            for page, imgs, err in pool.map(load, range(2, capped + 1)):
                if imgs is None:
                    errors.append(f"trang {page}: {err}")
                else:
                    pages[page] = imgs

    images: list[dict] = []
    seen: set[str] = set()
    for page in sorted(pages):
        for src in pages[page]:
            abs_url = urllib.parse.urljoin(page_url(base, page), src)
            if abs_url in seen:
                continue
            seen.add(abs_url)
            images.append({
                "url": abs_url,
                "name": image_name(abs_url, f"image-{len(images) + 1:03d}"),
                "page": page,
            })

    return {
        "album": base,
        "slug": album_slug(base),
        "totalPages": total,
        "pagesFetched": len(pages),
        "images": images,
        "errors": errors,
    }
