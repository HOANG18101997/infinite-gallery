#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
server.py — Máy chủ nhỏ (chỉ dùng thư viện chuẩn) cho Infinite Gallery.

Chạy:
    python server.py                 -> mở http://127.0.0.1:8321
    python server.py --port 8080 --host 0.0.0.0

- Phục vụ giao diện tĩnh (index.html, style.css, app.js).
- GET /api/images: liệt kê toàn bộ ảnh trong thư mục images/ (kể cả thư mục con),
  trang web sẽ tự nạp các ảnh đó.
- Bỏ ảnh vào images/ là trang tự có ảnh, không cần import lại mỗi lần.
- Ảnh import bằng kéo-thả trên trang được lưu bằng IndexedDB của trình duyệt,
  không gửi lên server này.
"""

import argparse
import ipaddress
import json
import shutil
import socket
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pixi_parse

BASE = Path(__file__).resolve().parent
IMAGES_DIR = BASE / "images"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".svg"}

# Giả lập trình duyệt khi server đi lấy ảnh/HTML hộ trang web
UPSTREAM_UA = pixi_parse.USER_AGENT


def public_url_ok(url: str) -> bool:
    """Chỉ cho phép http/https ra Internet, chặn địa chỉ nội bộ (SSRF)."""
    try:
        p = urllib.parse.urlparse(url)
    except ValueError:
        return False
    if p.scheme not in ("http", "https") or not p.hostname:
        return False
    host = p.hostname.lower()
    if host in ("localhost", "localhost.localdomain") or host.endswith(".local"):
        return False
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return True          # tên miền -> để DNS tự phân giải
    return not (ip.is_private or ip.is_loopback or ip.is_link_local
                or ip.is_reserved or ip.is_multicast)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE), **kwargs)

    # ---------- tiện ích ----------
    def end_headers(self):
        # Trang tĩnh: luôn hỏi lại server để bản mới (app.js/style.css) được
        # nhận ngay, tránh Chrome dùng bản cũ trong cache sau khi cập nhật.
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, obj, status: int = 200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _first_param(self, params: dict, key: str) -> str:
        vals = params.get(key) or []
        return vals[0].strip() if vals else ""

    # ---------- định tuyến ----------
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        if parsed.path == "/api/images":
            return self._api_images()
        if parsed.path == "/api/scrape":
            return self._api_scrape(params)
        if parsed.path == "/api/proxy":
            return self._api_proxy(params)
        return super().do_GET()

    # ---------- danh sách ảnh trong images/ ----------
    def _api_images(self):
        files = sorted(
            (p for p in IMAGES_DIR.rglob("*")
             if p.is_file() and p.suffix.lower() in IMAGE_EXTS),
            key=lambda p: p.relative_to(IMAGES_DIR).as_posix().lower(),
        )
        data = [
            {
                "url": "/images/" + "/".join(
                    urllib.parse.quote(part)
                    for part in p.relative_to(IMAGES_DIR).parts
                ),
                "name": p.name,
            }
            for p in files
        ]
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # ---------- lấy danh sách ảnh của một album PixiBB ----------
    def _api_scrape(self, params):
        url = self._first_param(params, "url")
        if not url:
            return self._json({"error": "Thiếu tham số url"}, 400)
        if not public_url_ok(url):
            return self._json({"error": "URL không hợp lệ hoặc bị chặn"}, 400)
        try:
            data = pixi_parse.scrape_album(url)
        except ValueError as exc:
            return self._json({"error": str(exc)}, 400)
        except urllib.error.HTTPError as exc:
            return self._json(
                {"error": f"Trang trả về lỗi {exc.code} — album có thể đã bị xoá"}, 502)
        except (urllib.error.URLError, OSError) as exc:
            return self._json({"error": f"Không tải được trang: {exc}"}, 502)
        if not data["images"]:
            return self._json(
                {"error": "Không tìm thấy ảnh nào trong link này "
                          "(trang lạ cấu trúc, hoặc không phải album PixiBB)",
                 **data}, 200)
        return self._json(data)

    # ---------- tải hộ ảnh (dự phòng khi CDN chặn hotlink) ----------
    def _api_proxy(self, params):
        url = self._first_param(params, "url")
        if not url or not public_url_ok(url):
            return self._json({"error": "URL không hợp lệ hoặc bị chặn"}, 400)
        origin = "{0.scheme}://{0.netloc}".format(urllib.parse.urlparse(url))
        req = urllib.request.Request(url, headers={
            "User-Agent": UPSTREAM_UA,
            "Referer": origin + "/",
            "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
        })
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                ctype = resp.headers.get("Content-Type", "application/octet-stream")
                if not ctype.startswith("image/"):
                    return self._json({"error": "Server kia không trả về ảnh"}, 502)
                length = resp.headers.get("Content-Length")
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                if length:
                    self.send_header("Content-Length", length)
                # Ảnh trong album thường cố định -> cho trình duyệt nhớ 1 ngày
                self.send_header("Cache-Control", "public, max-age=86400")
                self.end_headers()
                try:
                    shutil.copyfileobj(resp, self.wfile, length=64 * 1024)
                except OSError:
                    pass   # client huỷ kết nối giữa chừng: bỏ qua
                return None
        except (urllib.error.URLError, OSError) as exc:
            return self._json({"error": f"Không tải được ảnh: {exc}"}, 502)


def lan_addresses() -> list[str]:
    """Các IPv4 nội bộ của máy này (dùng để mở từ điện thoại cùng Wi-Fi)."""
    ips: list[str] = []
    try:
        host = socket.gethostname()
        for info in socket.getaddrinfo(host, None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith(("127.", "169.254.")) and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    if not ips:
        # Cách dự phòng: mở socket UDP ra ngoài để biết IP đang dùng
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            ips.append(s.getsockname()[0])
            s.close()
        except OSError:
            pass
    return ips


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Server Infinite Gallery")
    parser.add_argument("--port", type=int, default=8321)
    parser.add_argument("--host", default="127.0.0.1",
                        help="127.0.0.1 = chỉ máy này; 0.0.0.0 = cho máy khác trong mạng nội bộ xem")
    args = parser.parse_args()

    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Infinite Gallery (máy này): http://127.0.0.1:{args.port}")
    if args.host in ("0.0.0.0", ""):
        ips = lan_addresses()
        if ips:
            print("\nMở từ điện thoại / máy khác CÙNG mạng Wi-Fi:")
            for ip in ips:
                print(f"   http://{ip}:{args.port}")
        else:
            print("\nKhông tìm thấy IP LAN — kiểm tra kết nối Wi-Fi.")
        print("(Nếu điện thoại không vào được: cho phép Python qua Windows Firewall "
              "hoặc chạy run_server_lan.bat bằng Quyền quản trị.)")
    print(f"\nẢnh tự nạp nằm trong: {IMAGES_DIR}")
    print("Nhấn Ctrl+C để dừng.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã dừng.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
