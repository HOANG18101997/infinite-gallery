# Infinite Gallery — xem ảnh lớn, lăn dài vô hạn

Trang web để **import ảnh vào và lăn dọc** xem ảnh lớn liên tục tới khi hết,
giống cảm giác lướt một album dài như PixiBB — nhưng của riêng bạn.

## Tính năng

- **Import ảnh** bằng nhiều cách:
  - Kéo & thả file **hoặc cả thư mục** vào bất cứ đâu trên trang
  - Nút **Chọn ảnh / Chọn thư mục**
  - Dán **URL ảnh** (nút 🔗 Thêm bằng URL, mỗi URL một dòng)
  - Dán **link album PixiBB** vào cùng ô đó: app tự lấy **toàn bộ ảnh của
    album (tất cả các trang)** rồi nạp thẳng vào gallery — không phải tải
    về máy rồi import lại. (Cần chạy bằng `server.py`; ảnh hiển thị trực
    tiếp từ CDN, nếu CDN chặn hotlink thì server tải hộ.)
  - Dán ảnh từ clipboard (Ctrl+V ảnh đã copy/chụp màn hình)
- **Cuộn vô hạn**: ảnh hiện lớn, trải dọc theo trang; cuộn tới gần cuối
  trang tự nạp thêm đợt tiếp theo (không phải bấm trang).
- **Tự động cuộn** ▶ với 3 kiểu:
  - **Đều** — lăn liên tục, chỉnh **tốc độ 10–800 px/s** (lưu lại cho lần sau).
  - **Nhảy** — lăn nhanh từng quãng (**Quãng** 100–2000 px, mặc định 600 px
    ≈ nửa màn hình), rồi **Nghỉ X giây** (0–10 s, mặc định 2 s) → lăn tiếp.
  - **Căn ảnh** — giống Nhảy nhưng không cần chọn quãng: mỗi bước tự trượt
    sao cho **ảnh kế tiếp nằm chính giữa khung**, nghỉ X giây rồi bước tiếp.
    Ảnh dài/ngắn khác nhau vẫn luôn căn giữa; hết ảnh thì dừng (hoặc vòng
    lại nếu bật “Lặp lại”).
  - Đổi chiều **⬇ Xuống / ⬆ Lên**; tự dừng khi hết ảnh (hoặc cuộn ngược
    lên tới đầu), tự nhường quyền khi bạn lăn chuột/bấm phím, và tự quay
    vòng nếu đang bật “Lặp lại”. Toàn bộ cài đặt được nhớ cho lần mở sau.
- **Lặp lại ♾️**: bật là cuộn hết thì tự quay lại từ đầu, lăn hoài không dừng.
- **Ẩn thanh công cụ** (nút **⛶ Ẩn** ở góc phải, hoặc phím `H`): giấu
  toàn bộ nút/thanh trượt để ảnh chiếm trọn màn hình, chỉ còn nút **☰**
  nhỏ ở góc trên phải để mở lại. Trạng thái được nhớ cho lần mở sau.
- **Tối ưu cho điện thoại**: ảnh tràn hết bề ngang, thanh công cụ thu gọn
  (mỗi nhóm nút một hàng, nhóm dài thì vuốt ngang), nút "Đầu trang" nhỏ
  và mờ bớt để không che ảnh.
- **Click ảnh** để xem lớn toàn màn hình: lăn chuột để zoom, kéo để di
  chuyển khi đã zoom, phím `←`/`→` chuyển ảnh, `Esc` đóng.
- Thanh trượt **Ảnh rộng** chỉnh bề ngang hiển thị (420–1600px),
  nút **Xáo trộn**, **Xóa hết**, nền sáng/tối, nút lên đầu trang.
- **Nhập số chính xác**: mỗi thanh trượt (Ảnh rộng, Tốc độ, Quãng, Nghỉ) có
  kèm một **ô số** — gõ thẳng con số mình muốn thay vì kéo thanh (trên điện
  thoại kéo thanh hay bị lệch). Gõ xong Enter hoặc chạm ra ngoài là áp dụng;
  số ngoài khoảng cho phép sẽ tự kẹp về giới hạn. Ô "Nghỉ" nhận cả dấu phẩy
  (`1,5` = 1,5 giây).
- Ảnh import được **lưu ngay trong trình duyệt** (IndexedDB): tải lại
  trang vẫn còn, không phải import lại. Lưu ý dung lượng trình duyệt
  có giới hạn — hợp với thư viện cá nhân vừa và nhỏ.
- **Chống import trùng**: thả lại cùng một folder (cùng tên + dung lượng)
  sẽ được bỏ qua, không bị nhân đôi ảnh.

## Điều khiển tự động cuộn

| Nút / phím | Tác dụng |
|---|---|
| **▶ Tự cuộn** / **⏸ Dừng** | Bật/tắt tự lăn |
| **Đều** / **Nhảy** / **Căn ảnh** | Kiểu cuộn: liên tục, từng quãng rồi nghỉ, hoặc nhảy và căn giữa từng ảnh |
| Thanh **Tốc độ** | 10–800 px/giây (lưu lại cho lần mở sau) |
| **Quãng** (chế độ Nhảy) | Số px mỗi lần lăn nhanh: 100–2000 px |
| **Nghỉ** (Nhảy / Căn ảnh) | Thời gian dừng giữa các bước: 0–10 giây |
| Ô số cạnh mỗi thanh trượt | Gõ số chính xác (vd: tốc độ `137`, nghỉ `1,5`) — thay cho việc kéo thanh |
| **⬇ Xuống** / **⬆ Lên** | Đổi chiều lăn, đổi giữa chừng vẫn đúng tốc độ |
| **⛶ Ẩn** hoặc phím `H` | Ẩn/hiện toàn bộ thanh công cụ (xem ảnh to hết màn hình) |
| Lăn chuột / kéo cảm ứng / phím mũi tên, PageUp/Down, Space | Tự tạm dừng để bạn tự điều khiển |

Ví dụ chế độ **Nhảy**: Quãng 600 px + Nghỉ 2 s với tốc độ 600 px/s
→ cứ mỗi 3 giây trang nhảy một đoạn 600 px (1 giây lăn + 2 giây đứng yên).

Ghi chú kỹ thuật: tốc độ được tính theo thời gian thực (`vị trí = gốc +
tốc độ × thời gian`) nên đúng px/giây kể cả khi máy yếu hay trình duyệt
giới hạn frame; có thêm timer dự phòng khi cửa sổ bị che khuất. Khi tự
cuộn, trang tắt `scroll-behavior: smooth` và `overflow-anchor` để không
bị giật/nhảy vị trí do ảnh phía trên đang tải.

## Cách chạy / host

### Cách 1 — Mở trực tiếp (đơn giản nhất)

Mở file `index.html` bằng Chrome/Edge, kéo-thả ảnh vào là xem.
Không cần server, không gửi ảnh đi đâu cả.

### Cách 2 — Chạy bằng máy chủ kèm sẵn (khuyên dùng)

```bat
cd infinite-gallery
python server.py
```

Mở http://127.0.0.1:8321 — bỏ ảnh vào thư mục `images/` (kể cả thư mục con)
là trang tự nạp, không cần import. Muốn xem từ điện thoại cùng Wi-Fi:

```bat
python server.py --host 0.0.0.0 --port 8321
```

rồi mở `http://<IP-máy-tính>:8321` trên điện thoại (chỉ trong mạng nội bộ nhà bạn).
Cách nhanh nhất trên Windows: double-click **`run_server_lan.bat`** — file này
tự xin quyền quản trị, mở firewall cho cổng 8321 rồi chạy server; cửa sổ
server in sẵn địa chỉ IP để bạn gõ vào điện thoại.

### Cách 3 — Host tĩnh miễn phí bằng GitHub Pages (dùng trên điện thoại)

Bản host tĩnh **không có `server.py`**, nên chỉ mất 3 thứ: dán link album
PixiBB, tự quét thư mục `images/`, và proxy ảnh. Bù lại, ảnh trong `images/`
được liệt kê sẵn bằng file `images.json` nên **máy nào mở cũng thấy đủ ảnh**,
không cần bật máy tính.

**Chuẩn bị ảnh** (làm 1 lần, hoặc mỗi khi thêm album):

```bat
cd infinite-gallery
python build_images_json.py --add ..\pixi\downloads
```

Lệnh này chép ảnh vào `images/` và tạo `images.json` (đường dẫn tương đối,
chạy được cả ở `username.github.io/ten-repo/`).

**Đưa lên GitHub** (chỉ lần đầu):

```bat
git init
git add .
git commit -m "Infinite Gallery"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/<tên-repo>.git
git push -u origin main
```

Trên GitHub: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
Khoảng 1 phút sau mở `https://<tên-bạn>.github.io/<tên-repo>/`.

Lần sau thêm album chỉ cần:

```bat
python build_images_json.py --add <thư-mục-ảnh-mới>
git add . && git commit -m "them album" && git push
```

**Cài lên điện thoại (PWA):** mở link bằng Chrome (Android) hoặc Safari (iOS)
→ menu → **Thêm vào màn hình chính**. App chạy toàn màn hình như ứng dụng
riêng, có icon, không thanh địa chỉ. Có service worker nên mở lại được cả khi
mất mạng (bản đã lưu).

> Lưu ý: repo free trên GitHub phải **public**, nghĩa là ai biết link đều xem
> được ảnh. Đừng đưa ảnh riêng tư lên đây. Tổng dung lượng nên dưới 1 GB
> (Pages giới hạn 1 GB site, 100 GB băng thông/tháng; 343 ảnh ≈ 44 MB là thoải mái).

## Xem album PixiBB — hai cách

**Không cần tải về (nhanh nhất, cần `server.py`):** bấm **🔗 Thêm bằng URL**,
dán link album PixiBB, bấm **Thêm ảnh**. App gọi `/api/scrape` để server đọc
các trang của album, gom hết URL ảnh rồi nạp vào gallery. Ảnh hiển thị trực
tiếp từ CDN (trình duyệt không tải file về ổ đĩa). Album 58 ảnh / 6 trang
mất khoảng 0,5–3 giây. Bấm lại lần nữa sẽ báo "Bỏ qua N ảnh đã có sẵn".

**Tải về rồi import:** chạy `python download_pixibb.py <url>` (thư mục
`pixi/`), rồi kéo thả nguyên thư mục `downloads\<album>` vào trang — tool
sắp xếp theo số trong tên file nên thứ tự ảnh đúng như trong album.

> Trên **host tĩnh** (Cách 3) không có server: nút **🔗 Thêm bằng URL** chỉ
> thêm được URL ảnh trực tiếp; link album báo lỗi và hướng dẫn dùng nút
> **🖼 Chọn ảnh** hoặc `server.py`. Muốn album nằm sẵn trên trang thì tải về
> bằng tool `pixi/` rồi chép vào `images/` bằng `build_images_json.py`.

## API của server (nếu bạn muốn tự gọi)

| Đường dẫn | Việc |
|---|---|
| `GET /api/images` | Danh sách ảnh trong `images/` (dạng JSON) |
| `GET /api/scrape?url=<link-album>` | Danh sách ảnh của album PixiBB — `{album, totalPages, images:[{url,name}]}` |
| `GET /api/proxy?url=<url-ảnh>` | Tải hộ một ảnh (dùng khi CDN chặn hotlink) |

Cả hai endpoint chỉ cho phép `http/https` ra Internet và **chặn địa chỉ nội
bộ** (localhost, 192.168.x.x…) để tránh bị lợi dụng đọc file trong máy.

## Cấu trúc file

| File | Vai trò |
|---|---|
| `index.html` | Giao diện |
| `style.css` | Trình bày ảnh lớn dọc trang, lightbox |
| `app.js` | Import ảnh, cuộn vô hạn, lưu IndexedDB, lightbox |
| `server.py` | Máy chủ nhỏ kèm sẵn (tùy chọn), tự nạp ảnh từ `images/` |
| `pixi_parse.py` | Lấy danh sách ảnh của một album PixiBB (chép từ tool `pixi/`) |
| `build_images_json.py` | Chép ảnh vào `images/` và tạo `images.json` cho host tĩnh |
| `manifest.webmanifest`, `sw.js`, `icon-*.png` | PWA: cài vào màn hình chính, icon, cache mở offline |
| `images/` | Ảnh mẫu + nơi bỏ ảnh cho chế độ server / host tĩnh |
