"use strict";
/* =====================================================================
   Infinite Gallery
   - Import ảnh bằng kéo-thả (file hoặc cả thư mục), chọn file/thư mục,
     dán URL, hoặc dán ảnh từ clipboard.
   - Ảnh hiển thị lớn, trải dọc; cuộn tới gần cuối tự nạp thêm.
   - Chế độ "Lặp lại": cuộn hết thì quay lại từ đầu vô hạn.
   - Ảnh import lưu bằng IndexedDB trên trình duyệt (tải lại trang
     vẫn còn). Nếu app chạy qua server.py, ảnh trong thư mục images/
     được tự nạp qua /api/images và không bị xóa bởi nút "Xóa hết".
   ===================================================================== */

const BATCH = 10;              // số ảnh nạp thêm mỗi lần tới gần cuối trang
const TRIGGER_AHEAD_PX = 1400; // còn cách đáy trang dưới mức này thì nạp thêm

const els = {
  gallery: document.getElementById("gallery"),
  emptyState: document.getElementById("emptyState"),
  sentinel: document.getElementById("sentinel"),
  endMsg: document.getElementById("endMsg"),
  stats: document.getElementById("stats"),
  topBtn: document.getElementById("topBtn"),
  dropOverlay: document.getElementById("dropOverlay"),
  fileInput: document.getElementById("fileInput"),
  folderInput: document.getElementById("folderInput"),
  urlPanel: document.getElementById("urlPanel"),
  urlText: document.getElementById("urlText"),
  urlStatus: document.getElementById("urlStatus"),
  urlHint: document.getElementById("urlHint"),
  urlAddBtn: document.getElementById("urlAddBtn"),
  repeatToggle: document.getElementById("repeatToggle"),
  sizeRange: document.getElementById("sizeRange"),
  sizeNum: document.getElementById("sizeNum"),
  autoScrollBtn: document.getElementById("autoScrollBtn"),
  speedRange: document.getElementById("speedRange"),
  speedNum: document.getElementById("speedNum"),
  speedOptions: document.getElementById("speedOptions"),
  autoDirBtn: document.getElementById("autoDirBtn"),
  modeSteady: document.getElementById("modeSteady"),
  modeBurst: document.getElementById("modeBurst"),
  modeAlign: document.getElementById("modeAlign"),
  burstOptions: document.getElementById("burstOptions"),
  burstRange: document.getElementById("burstRange"),
  burstNum: document.getElementById("burstNum"),
  restOptions: document.getElementById("restOptions"),
  restRange: document.getElementById("restRange"),
  restNum: document.getElementById("restNum"),
  hideUiBtn: document.getElementById("hideUiBtn"),
  showUiBtn: document.getElementById("showUiBtn"),
  lightbox: document.getElementById("lightbox"),
  lbImg: document.getElementById("lbImg"),
  lbCaption: document.getElementById("lbCaption"),
};

/* ------------------------- Trạng thái ------------------------- */
let serverItems = [];   // {id, kind:'url', src, name, source:'server'}
let userItems = [];     // {id, kind:'file'|'url', src, name, source:'user', blob?, url?}
let items = [];         // serverItems + userItems (thứ tự hiển thị)
let pointer = 0;        // vị trí tiếp theo trong items[] chưa render
let loops = 0;          // số vòng lặp đã đi qua (khi bật Lặp lại)
let finished = false;   // đã render tới hết và không lặp lại
let rendering = false;
let uiHidden = false;   // đang ẩn thanh công cụ (xem ảnh to hết màn hình)

const repeatOn = () => els.repeatToggle.checked;
const totalRendered = () => els.gallery.querySelectorAll("img").length;

/* ----------------- Lưu ảnh import bằng IndexedDB ----------------- */
const DB_NAME = "infinite-gallery-db";
const STORE = "images";
let dbPromise = null;

function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("không có IndexedDB"));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch(() => null); // không lưu được thì vẫn dùng bình thường (mất khi tải lại trang)
  }
  return dbPromise;
}
function dbAll() {
  return openDB().then((db) => new Promise((resolve) => {
    if (!db) return resolve([]);
    const tx = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    tx.onsuccess = () => resolve(tx.result || []);
    tx.onerror = () => resolve([]);
  }));
}
function dbPut(rec) {
  return openDB().then((db) => new Promise((resolve) => {
    if (!db) return resolve();
    const tx = db.transaction(STORE, "readwrite").objectStore(STORE).put(rec);
    tx.onsuccess = tx.onerror = () => resolve();
  }));
}
function dbClear() {
  return openDB().then((db) => new Promise((resolve) => {
    if (!db) return resolve();
    const tx = db.transaction(STORE, "readwrite").objectStore(STORE).clear();
    tx.onsuccess = tx.onerror = () => resolve();
  }));
}

function newId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
}
const naturalSort = (files) =>
  files.sort((a, b) => (a.webkitRelativePath || a.name)
    .localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true }));
const isImageFile = (f) =>
  (f.type && f.type.startsWith("image/")) ||
  /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i.test(f.name || "");
const itemKey = (it) =>
  it.kind === "file"
    ? `file|${it.name}|${it.size != null ? it.size : (it.blob ? it.blob.size : "")}`
    : `url|${it.url}`;

/* ------------------------- Nạp dữ liệu ------------------------- */
async function loadPersisted() {
  const recs = await dbAll();
  recs.sort((a, b) => (a.added || 0) - (b.added || 0));
  userItems = recs.map((r) => ({
    id: r.id, kind: r.kind, name: r.name, source: "user",
    url: r.url || null,
    size: r.blob ? r.blob.size : 0,
    src: r.kind === "file" ? URL.createObjectURL(r.blob) : r.url,
  }));
}

/* Chế độ host tĩnh (GitHub Pages, Netlify...): không có /api/images.
   Khi đó đọc images.json do build_images_json.py tạo sẵn — đường dẫn
   tương đối nên chạy được cả ở .../ten-repo/ lẫn tên miền riêng. */
let staticMode = false;

async function loadStaticManifest() {
  try {
    const res = await fetch("images.json", { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data) ? data : (data && data.images) || [];
    return list.map((d) => {
      const src = typeof d === "string" ? d : d.url;
      const name = (typeof d === "object" && d.name) || String(src).split("/").pop();
      return { id: "static:" + src, kind: "url", source: "server", src, name };
    }).filter((it) => it.src);
  } catch {
    return [];
  }
}

async function loadServerImages() {
  if (!location.protocol.startsWith("http")) return [];
  // 1) có server.py -> danh sách lấy trực tiếp từ thư mục images/
  try {
    const res = await fetch("api/images", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data.map((d) => ({
        id: "server:" + d.url, kind: "url", source: "server",
        src: d.url, name: d.name || d.url,
      }));
    }
  } catch { /* không có API -> thử manifest bên dưới */ }
  // 2) host tĩnh -> images.json
  staticMode = true;
  return loadStaticManifest();
}

/* ------------------------- Render vô hạn ------------------------- */
function rebuildAndRender() {
  items = [...serverItems, ...userItems];
  pointer = 0;
  loops = 0;
  finished = false;
  rendering = false;
  els.gallery.innerHTML = "";
  els.endMsg.hidden = true;
  els.emptyState.style.display = items.length ? "none" : "";
  renderNextBatch();
  updateStats();
  requestAnimationFrame(maybeLoadMore);
}

function renderNextBatch() {
  if (rendering || !items.length) return;
  rendering = true;
  try {
    if (pointer >= items.length) {
      if (repeatOn()) {
        pointer = 0;
        loops++;
      } else {
        finished = true;
        els.endMsg.hidden = false;
        updateStats();
        return;
      }
    }
    const frag = document.createDocumentFragment();
    const end = Math.min(pointer + BATCH, items.length);
    for (let i = pointer; i < end; i++) {
      const item = items[i];
      const figure = document.createElement("figure");
      const img = document.createElement("img");
      img.src = item.src;
      img.alt = item.name || "";
      // Tải ngay trong đợt hiện tại: chiều cao trang đúng ngay, tự cuộn mới
      // mượt và không bị kẹt khi trang còn thấp. Mỗi đợt chỉ 10 ảnh nên nhẹ.
      img.loading = "eager";
      img.decoding = "async";
      img.draggable = false;
      img.dataset.index = String(i);
      img.title = item.name || "";
      // Hotlink bị CDN chặn (hoặc lỗi mạng) -> nhờ server tải hộ 1 lần
      img.onerror = () => {
        if (img.dataset.proxied || !/^https?:/i.test(item.src)) return;
        img.dataset.proxied = "1";
        img.src = "/api/proxy?url=" + encodeURIComponent(item.src);
      };
      figure.appendChild(img);
      frag.appendChild(figure);
    }
    pointer = end;
    els.gallery.appendChild(frag);
    if (pointer >= items.length && !repeatOn()) {
      finished = true;
      els.endMsg.hidden = false;
    }
  } finally {
    rendering = false;
  }
  updateStats();
}

function maybeLoadMore() {
  if (!items.length || finished) return;
  const rect = els.sentinel.getBoundingClientRect();
  if (rect.top < window.innerHeight + TRIGGER_AHEAD_PX) {
    renderNextBatch();
    // Ảnh ngắn / màn hình cao: nối tiếp nạp nếu vẫn còn gần đáy
    requestAnimationFrame(maybeLoadMore);
  }
}

let scrollTicking = false;
window.addEventListener("scroll", () => {
  // Khi đang ẩn thanh công cụ thì không bật lại nút "Đầu trang"
  els.topBtn.hidden = uiHidden || window.scrollY < 1200;
  if (scrollTicking) return;
  scrollTicking = true;
  requestAnimationFrame(() => {
    scrollTicking = false;
    maybeLoadMore();
  });
}, { passive: true });
window.addEventListener("resize", () => {
  applyImgWidth();
  maybeLoadMore();
});

const io = new IntersectionObserver(() => maybeLoadMore(), {
  rootMargin: TRIGGER_AHEAD_PX + "px 0px",
});
io.observe(els.sentinel);

function updateStats() {
  if (!items.length) {
    els.stats.textContent = "";
    return;
  }
  const loopTxt = repeatOn() && loops > 0 ? ` • Vòng lặp #${loops + 1}` : "";
  els.stats.textContent =
    `Đang hiển thị ${totalRendered()} / ${items.length} ảnh${loopTxt}` +
    (serverItems.length ? ` • ${serverItems.length} ảnh từ thư mục images/ của server` : "");
}

/* ------------------------- Import ảnh ------------------------- */
async function addFiles(fileList) {
  const files = naturalSort([...fileList].filter(isImageFile));
  if (!files.length) return;
  const seen = new Set(userItems.map(itemKey));
  let added = 0;
  for (const file of files) {
    const key = `file|${file.name}|${file.size}`;
    if (seen.has(key)) continue;      // đã import trước đó -> bỏ qua, tránh trùng lặp
    seen.add(key);
    const rec = {
      id: newId(), kind: "file", name: file.name, blob: file,
      added: Date.now() + added,
    };
    await dbPut(rec);
    userItems.push({
      id: rec.id, kind: "file", name: file.name, source: "user",
      src: URL.createObjectURL(file),
    });
    added++;
  }
  if (!added) {
    els.stats.textContent = `Đã bỏ qua ${files.length} ảnh trùng (đã có trong gallery).`;
    return;
  }
  rebuildAndRender();
}

/* ------------------------- Import bằng URL ------------------------- */
/* Hai kiểu, tự nhận biết:
   - URL ảnh (.jpg, .png...) -> thêm thẳng.
   - Link album PixiBB     -> gọi /api/scrape để server lấy danh sách ảnh
     của TẤT CẢ các trang rồi nạp vào gallery (ảnh hiển thị trực tiếp từ CDN,
     không phải tải về máy trước).
   Nhờ vậy không cần chạy tool Python rồi import thư mục nữa. */
const IMAGE_URL_RE = /\.(jpe?g|png|gif|webp|avif|bmp|svg)(?:[?#].*)?$/i;

function setUrlStatus(msg, isError = false) {
  const el = els.urlStatus;
  if (!msg) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("error");
    return;
  }
  el.hidden = false;
  el.textContent = msg;
  el.classList.toggle("error", !!isError);
}

function setUrlBusy(busy, label = "Đang lấy…") {
  els.urlAddBtn.disabled = busy;
  els.urlAddBtn.textContent = busy ? label : "Thêm ảnh";
}

async function scrapeAlbum(url) {
  if (location.protocol === "file:" || staticMode) {
    const e = new Error(staticMode
      ? "Bản host tĩnh không có server nên không lấy được link album. "
        + "Thêm ảnh bằng nút “🖼 Chọn ảnh”, hoặc chạy server.py trên máy."
      : "Cần chạy server.py để lấy ảnh từ link album (xem README, Cách 2).");
    e.noServer = true;
    throw e;
  }
  const res = await fetch("/api/scrape?url=" + encodeURIComponent(url), { cache: "no-store" });
  const ctype = res.headers.get("content-type") || "";
  if (!ctype.includes("application/json")) {
    const e = new Error("Trang này không có server (thiếu /api/scrape). Hãy chạy server.py.");
    e.noServer = true;
    throw e;
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error((data && data.error) || "HTTP " + res.status);
  if (data.error) throw new Error(data.error);
  return data;
}

/* Bản host tĩnh: nói rõ trong ô URL là chỉ dán được URL ảnh trực tiếp */
function applyStaticModeUi() {
  if (els.urlHint) {
    els.urlHint.innerHTML = "Dán <b>URL ảnh trực tiếp</b> (mỗi dòng một cái) để thêm nhanh. "
      + "Link album PixiBB chỉ lấy được khi chạy <code>server.py</code> trên máy — "
      + "bản host tĩnh không có server nên không tự tải album được.";
  }
  const btn = document.getElementById("urlToggleBtn");
  if (btn) btn.title = "Dán URL ảnh trực tiếp";
}

/* Thêm danh sách {url, name} vào gallery, bỏ qua ảnh đã có. Trả về số đã thêm. */
async function addUrlItems(list) {
  const seen = new Set(userItems.map(itemKey));
  let added = 0;
  for (const it of list) {
    const url = it.url;
    const key = "url|" + url;
    if (!url || seen.has(key)) continue;
    seen.add(key);
    let name = it.name || "Ảnh từ URL";
    if (!it.name) {
      try {
        const base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
        if (base) name = base;
      } catch { /* giữ tên mặc định */ }
    }
    const rec = { id: newId(), kind: "url", name, url, added: Date.now() + added };
    await dbPut(rec);
    userItems.push({ id: rec.id, kind: "url", name, source: "user", url, src: url });
    added++;
  }
  return added;
}

async function importUrls(text) {
  const raw = text.split(/[\s,;]+/).map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s) || s.startsWith("data:image/"));
  if (!raw.length) {
    setUrlStatus("Chưa thấy URL nào hợp lệ trong ô trên.", true);
    return;
  }
  setUrlStatus("");   // xoá thông báo của lần trước

  const direct = [];   // URL ảnh trực tiếp
  const albums = [];   // link trang album -> cần server lấy danh sách
  for (const u of raw) {
    if (u.startsWith("data:image/") || IMAGE_URL_RE.test(u)) direct.push({ url: u });
    else albums.push(u);
  }

  let added = await addUrlItems(direct);

  for (const albumUrl of albums) {
    setUrlBusy(true, "Đang lấy album…");
    setUrlStatus("Đang lấy danh sách ảnh từ album… (album nhiều trang có thể mất vài giây)");
    const t0 = performance.now();
    try {
      const data = await scrapeAlbum(albumUrl);
      const imgs = (data.images || []).map((i) => ({ url: i.url, name: i.name }));
      if (!imgs.length) throw new Error("album không có ảnh nào");
      const n = await addUrlItems(imgs);
      added += n;
      const secs = ((performance.now() - t0) / 1000).toFixed(1).replace(".", ",");
      if (data.isImage) {
        setUrlStatus(n ? "Link này là một ảnh — đã thêm vào gallery."
          : "Ảnh này đã có trong gallery rồi.");
      } else {
        let msg = `Đã thêm ${n} ảnh từ album “${data.slug}” — `
          + `${data.pagesFetched}/${data.totalPages} trang, ${secs} giây.`;
        if (n < imgs.length) msg += ` Bỏ qua ${imgs.length - n} ảnh đã có sẵn.`;
        if (data.errors && data.errors.length) msg += ` (${data.errors.length} trang lỗi)`;
        setUrlStatus(msg);
      }
    } catch (err) {
      setUrlStatus(`Lỗi: ${err.message}`, true);
    } finally {
      setUrlBusy(false);
    }
  }

  if (added) {
    rebuildAndRender();
    els.stats.textContent = `Đã thêm ${added} ảnh từ URL.`;
    if (!albums.length) setUrlStatus(`Đã thêm ${added} ảnh từ URL.`);
  } else if (!albums.length) {
    setUrlStatus("Ảnh này đã có trong gallery rồi.");
  }
}

/* Kéo-thả cả thư mục */
async function filesFromDrop(dataTransfer) {
  const entries = [...dataTransfer.items]
    .filter((i) => i.kind === "file")
    .map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null))
    .filter(Boolean);
  if (!entries.length) return [...dataTransfer.files];
  const files = [];
  async function walk(entry) {
    if (entry.isFile) {
      await new Promise((r) => entry.file((f) => { files.push(f); r(); }, () => r()));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((r) => reader.readEntries(r, () => r([])));
        for (const e of batch) await walk(e);
      } while (batch.length);
    }
  }
  for (const e of entries) await walk(e);
  return files.length ? files : [...dataTransfer.files];
}

let dragDepth = 0;
function hideDropOverlay() {
  dragDepth = 0;
  els.dropOverlay.hidden = true;
}
window.addEventListener("dragenter", (e) => {
  if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) {
    dragDepth++;
    els.dropOverlay.hidden = false;
  }
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("dragleave", (e) => {
  // relatedTarget === null: con trỏ đã rời khỏi cửa sổ trình duyệt hẳn
  if (e.relatedTarget === null) {
    hideDropOverlay();
    return;
  }
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) els.dropOverlay.hidden = true;
});
window.addEventListener("dragend", hideDropOverlay);
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  hideDropOverlay();
  const files = await filesFromDrop(e.dataTransfer);
  if (files.length) addFiles(files);
});

/* Dán ảnh từ clipboard (ví dụ chụp màn hình / copy ảnh) */
window.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.items || [])]
    .filter((i) => i.type.startsWith("image/"))
    .map((i) => i.getAsFile())
    .filter(Boolean);
  if (files.length) addFiles(files);
});

/* ------------------------- Điều khiển ------------------------- */
els.fileInput.addEventListener("change", () => {
  if (els.fileInput.files.length) addFiles(els.fileInput.files);
  els.fileInput.value = "";
});
els.folderInput.addEventListener("change", () => {
  if (els.folderInput.files.length) addFiles(els.folderInput.files);
  els.folderInput.value = "";
});

document.getElementById("urlToggleBtn").addEventListener("click", () => {
  els.urlPanel.hidden = !els.urlPanel.hidden;
  if (!els.urlPanel.hidden) {
    setUrlStatus("");
    els.urlText.focus();
  }
});
document.getElementById("urlCancelBtn").addEventListener("click", () => {
  els.urlPanel.hidden = true;
  setUrlStatus("");
});
document.getElementById("urlAddBtn").addEventListener("click", async () => {
  const text = els.urlText.value.trim();
  if (!text) {
    setUrlStatus("Dán link album PixiBB hoặc URL ảnh vào ô trên trước đã.", true);
    return;
  }
  els.urlText.value = "";
  await importUrls(text);
});

document.getElementById("shuffleBtn").addEventListener("click", () => {
  for (const arr of [serverItems, userItems]) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }
  rebuildAndRender();
  window.scrollTo({ top: 0 });
});

els.repeatToggle.addEventListener("change", () => {
  if (repeatOn() && finished) {
    finished = false;
    els.endMsg.hidden = true;
    maybeLoadMore();
  } else if (!repeatOn() && pointer >= items.length && items.length) {
    finished = true;
    els.endMsg.hidden = false;
  }
  updateStats();
});

document.getElementById("clearBtn").addEventListener("click", async () => {
  if (!userItems.length) return;
  if (!confirm(`Xóa ${userItems.length} ảnh đã import? Ảnh trong thư mục images/ của server không bị xóa.`)) return;
  for (const it of userItems) {
    if (it.kind === "file" && it.src.startsWith("blob:")) URL.revokeObjectURL(it.src);
  }
  userItems = [];
  await dbClear();
  rebuildAndRender();
});

/* ------------------- Thanh trượt + ô nhập số ------------------- */
/* Trên điện thoại kéo thanh trượt khó chính xác, nên mỗi thanh có kèm một ô
   nhập số. Gõ số trực tiếp (hoặc dùng ▲▼) là thanh trượt nhảy theo, và ngược
   lại kéo thanh thì ô số cập nhật. Giá trị luôn được kẹp trong [min, max]. */
function bindRange(rangeEl, numEl, { min, max, step, onValue }) {
  const decimals = step < 1 ? 1 : 0;
  const toStep = (v) => Number((Math.round(v / step) * step).toFixed(decimals));
  const clampRound = (v) => Math.min(max, Math.max(min, toStep(v)));

  function setValue(v, writeNum = true) {
    const val = clampRound(Number(v));
    rangeEl.value = String(val);
    if (writeNum) numEl.value = String(val);
    onValue(val);
  }

  rangeEl.addEventListener("input", () => setValue(rangeEl.value));

  // Đang gõ: chỉ áp dụng khi số đã nằm trong khoảng (tránh cắt ngang "15" -> "1")
  numEl.addEventListener("input", () => {
    const raw = numEl.value.trim().replace(",", ".");
    if (raw === "") return;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < min || v > max) return;
    rangeEl.value = String(v);
    onValue(v);
  });

  // Gõ xong (Enter / rời ô): kẹp lại cho đúng khoảng rồi chuẩn hoá chữ số
  numEl.addEventListener("change", () => {
    const raw = numEl.value.trim().replace(",", ".");
    const cur = Number(rangeEl.value);
    const v = raw === "" ? cur : Number(raw);
    const safe = Number.isFinite(v) ? v : (Number.isFinite(cur) ? cur : min);
    setValue(safe);
  });
  numEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); numEl.blur(); }
  });

  return { set: (v) => setValue(v) };
}

/* Bề rộng ảnh: trên điện thoại cho tràn hết bề ngang (100vw) để xem to nhất,
   trên máy tính chừa 4vw cho đẹp. */
function applyImgWidth(px) {
  const v = Number(px == null ? els.sizeRange.value : px);
  const vw = window.innerWidth <= 640 ? "100%" : "96vw";
  document.documentElement.style.setProperty("--imgw", `min(${v}px, ${vw})`);
}

const sizeCtl = bindRange(els.sizeRange, els.sizeNum, {
  min: 420, max: 1600, step: 1,
  onValue(v) {
    applyImgWidth(v);
    try { localStorage.setItem("ig-size", String(v)); } catch {}
  },
});

/* ------------------- Ẩn / hiện toàn bộ thanh công cụ ------------------- */
/* Trên điện thoại thanh công cụ chiếm gần hết màn hình, nên có nút ⛶ Ẩn
   để xem ảnh to hết; khi ẩn chỉ còn nút ☰ nhỏ ở góc trên phải. Bấm phím H
   cũng bật/tắt được. Trạng thái được nhớ cho lần mở sau.

   Quan trọng: ẩn giao diện KHÔNG được ảnh hưởng tới việc đang làm — tự cuộn
   vẫn chạy tiếp, và ảnh đang xem không bị nhảy lên/xuống. Vì thanh công cụ
   nằm trong luồng trang, ẩn nó làm nội dung dịch lên đúng chiều cao của nó,
   nên ta bù lại vị trí cuộn tương ứng rồi tính lại mốc thời gian tự cuộn. */
function flowHeight(el) {
  if (!el) return 0;
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.position === "fixed") return 0;
  const r = el.getBoundingClientRect();
  return r.height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
}

function setUiHidden(hide, save = true) {
  hide = !!hide;
  const y = window.scrollY;
  // Chiều cao sẽ mất đi (khi ẩn) hoặc sẽ được thêm vào (khi hiện)
  const flow = () =>
    flowHeight(document.getElementById("toolbar")) +
    flowHeight(document.getElementById("stats")) +
    flowHeight(document.getElementById("urlPanel"));

  const before = hide ? flow() : 0;

  uiHidden = hide;
  document.body.classList.toggle("ui-hidden", hide);
  els.showUiBtn.hidden = !hide;
  if (hide) els.topBtn.hidden = true;
  else if (window.scrollY >= 1200) els.topBtn.hidden = false;

  // Bù vị trí để ảnh đang xem đứng yên tại chỗ
  let target = y;
  if (hide && before > 0) target = Math.max(0, y - before);
  else if (!hide) target = y + flow();
  if (target !== y) {
    window.scrollTo({ top: target, behavior: "instant" });
    if (autoScroll.playing) autoScrollRebase(window.scrollY, performance.now());
  }

  if (save) {
    try { localStorage.setItem("ig-ui-hidden", hide ? "1" : "0"); } catch {}
  }
}
els.hideUiBtn.addEventListener("click", () => setUiHidden(true));
els.showUiBtn.addEventListener("click", () => setUiHidden(false));
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  if (e.key !== "h" && e.key !== "H") return;
  setUiHidden(!uiHidden);
  e.preventDefault();
});

document.getElementById("themeBtn").addEventListener("click", (e) => {
  const light = document.body.classList.toggle("light");
  e.currentTarget.textContent = light ? "🌙" : "☀️";
  try { localStorage.setItem("ig-theme", light ? "light" : "dark"); } catch {}
});

els.topBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

/* ------------------------- Tự động cuộn ------------------------- */
/* Hai chế độ, ba kiểu:
   - "Đều"     : lăn liên tục với tốc độ px/giây đã chọn.
   - "Nhảy"    : lăn nhanh một quãng (mặc định 600px) rồi NGHỈ X giây, lặp lại.
   - "Căn ảnh" : mỗi lần nhảy đưa ảnh KẾ TIẾP vào chính giữa khung, nghỉ X
                 giây rồi nhảy tiếp — không cần đoán quãng, ảnh luôn ở giữa.
   Vị trí luôn tính theo thời gian thực nên tốc độ đúng kể cả khi trình
   duyệt giới hạn frame; tới đáy thì dừng (hoặc quay đầu nếu bật Lặp lại). */
const autoScroll = {
  playing: false,
  mode: "steady",     // "steady" | "burst" | "align"
  speed: 90,          // px/giây (tốc độ lăn, ở chế độ Nhảy là tốc độ trong quãng)
  direction: 1,       // 1 = xuống, -1 = lên
  burstDistance: 600, // px mỗi quãng (chế độ Nhảy)
  restMs: 2000,       // thời gian nghỉ giữa 2 quãng (Nhảy / Căn ảnh)
  phase: "move",      // "move" | "rest"
  restUntil: 0,
  raf: 0,
  timer: 0,
  basePos: 0,         // vị trí gốc (dạng số thực)
  baseTs: 0,          // thời điểm gốc (ms)
  alignFrom: 0,       // chế độ Căn ảnh: đang trượt từ đâu...
  alignTo: 0,         // ...tới đâu (tâm ảnh kế tiếp)
  alignStart: 0,      // lúc bắt đầu trượt
  alignDur: 0,        // thời gian trượt (ms)
};

function autoScrollMax() {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

/* Tính vị trí theo thời gian thực: pos = base + speed × thời_gian.
   Nhờ vậy tốc độ đúng px/giây kể cả khi trình duyệt giới hạn số frame
   (tab nền, máy yếu) — không bị chậm hơn tốc độ đã chọn. */
function autoScrollRebase(pos, ts) {
  autoScroll.basePos = pos;
  autoScroll.baseTs = ts;
}

/* Bắt đầu một quãng lăn mới (chế độ Nhảy) */
function autoScrollStartBurst(ts) {
  autoScroll.phase = "move";
  autoScroll.restUntil = 0;
  autoScrollRebase(window.scrollY, ts);
}

/* ------------------- Chế độ "Căn ảnh" ------------------- */
/* Mỗi lần nhảy đưa ảnh KẾ TIẾP (theo hướng đang lăn) vào chính giữa khung,
   nghỉ X giây rồi nhảy tiếp. Không cần chỉnh quãng: quãng tự bằng khoảng
   cách tới tâm ảnh kế tiếp, nên ảnh nào cũng nằm giữa màn hình. */
function alignCenterY(fig) {
  const r = fig.getBoundingClientRect();
  return r.top + window.scrollY + r.height / 2;
}

/* Trả về số px cần cuộn, "end" nếu đã hết ảnh, null nếu ảnh kế chưa hiện. */
function alignNextTarget() {
  const figs = els.gallery.querySelectorAll("figure");
  if (!figs.length) return null;
  const vh = window.innerHeight;
  const center = window.scrollY + vh / 2;
  const dir = autoScroll.direction;
  let y = null;
  if (dir > 0) {
    for (const f of figs) {
      const c = alignCenterY(f);
      if (c > center + 2) { y = c; break; }
    }
  } else {
    for (let i = figs.length - 1; i >= 0; i--) {
      const c = alignCenterY(figs[i]);
      if (c < center - 2) { y = c; break; }
    }
  }

  const toTarget = (centerY) => Math.max(
    0, Math.min(autoScrollMax(), centerY - vh / 2));

  const wrapTarget = () => {
    const f = dir > 0 ? figs[0] : figs[figs.length - 1];
    return toTarget(alignCenterY(f));
  };

  if (y == null) {
    if (pointer < items.length) return null;   // còn ảnh chưa hiện ra: chờ nạp thêm
    if (!repeatOn()) return "end";             // hết ảnh thì dừng
    // Bật Lặp lại: vòng về ảnh đầu (khi đi xuống) / ảnh cuối (khi đi lên)
    const t = wrapTarget();
    return Math.abs(t - window.scrollY) < 2 ? "end" : t;
  }

  const target = toTarget(y);
  // Ảnh kế tiếp đã ở giữa nhưng không cuộn thêm được (chạm đáy/đỉnh trang)
  // -> coi như hết lượt. Nếu còn Lặp lại thì vòng về đầu.
  if (Math.abs(target - window.scrollY) < 2) {
    if (pointer < items.length) return null;
    if (!repeatOn()) return "end";
    const t = wrapTarget();
    return Math.abs(t - window.scrollY) < 2 ? "end" : t;
  }
  return target;
}

function alignStartMove(ts, target) {
  autoScroll.alignFrom = window.scrollY;
  autoScroll.alignTo = target;
  autoScroll.alignStart = ts;
  const dist = Math.abs(target - autoScroll.alignFrom);
  if (dist > window.innerHeight * 3) {
    // Vòng lại đầu/cuối danh sách: nhảy thẳng, không trượt qua cả trang
    window.scrollTo({ top: target, behavior: "instant" });
    autoScroll.alignFrom = target;
    autoScroll.alignDur = 1;
  } else {
    // Quãng càng xa trượt càng lâu, nhưng luôn gọn trong 0,26–0,9 giây
    autoScroll.alignDur = Math.min(900, Math.max(260, 220 + dist * 0.22));
  }
  autoScroll.phase = "move";
}

function alignTick(ts) {
  if (autoScroll.phase === "rest") {
    if (ts < autoScroll.restUntil) return;
    const t = alignNextTarget();
    if (t === "end") { setAutoScroll(false); return; }
    if (t == null) {
      autoScroll.restUntil = ts + 400;
      if (!autoScroll.stuckSince) autoScroll.stuckSince = ts;
      else if (ts - autoScroll.stuckSince > 6000) setAutoScroll(false);
      return;
    }
    alignStartMove(ts, t);
  }

  // Chưa có đích (vừa bật / vừa đổi chế độ) -> tính đích ngay
  if (!autoScroll.alignDur) {
    const t = alignNextTarget();
    if (t === "end") { setAutoScroll(false); return; }
    if (t == null) { autoScroll.phase = "rest"; autoScroll.restUntil = ts + 400; return; }
    alignStartMove(ts, t);
  }

  const p = (ts - autoScroll.alignStart) / autoScroll.alignDur;
  if (p >= 1) {
    window.scrollTo({ top: autoScroll.alignTo, behavior: "instant" });
    autoScroll.alignDur = 0;
    autoScroll.phase = "rest";
    autoScroll.restUntil = ts + autoScroll.restMs;
    autoScroll.stuckSince = 0;
    return;
  }
  // Trượt chậm hai đầu, nhanh ở giữa để mắt theo kịp
  const q = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  window.scrollTo({
    top: autoScroll.alignFrom + (autoScroll.alignTo - autoScroll.alignFrom) * q,
    behavior: "instant",
  });
}

/* Một bước tính vị trí, gọi từ rAF (mượt) hoặc timer (dự phòng khi
   cửa sổ bị che khuất làm rAF tạm dừng). Idempotent vì suy ra từ thời gian. */
function autoScrollTick(ts) {
  if (!autoScroll.playing) return;
  if (!autoScroll.baseTs) autoScrollRebase(window.scrollY, ts);

  const max = autoScrollMax();
  if (max <= 0) {
    // Trang chưa đủ cao để cuộn (ảnh đang tải): chờ đợt ảnh kế tiếp
    autoScrollRebase(0, ts);
    return;
  }

  if (autoScroll.mode === "align") {
    alignTick(ts);
    maybeLoadMore();
    return;
  }

  const burst = autoScroll.mode === "burst";

  // Đang nghỉ giữa 2 quãng
  if (burst && autoScroll.phase === "rest") {
    if (ts < autoScroll.restUntil) return;
    autoScrollStartBurst(ts);
  }

  const elapsed = (ts - autoScroll.baseTs) / 1000;
  const traveled = autoScroll.speed * elapsed;                       // đã đi được (px)
  const step = burst ? Math.min(traveled, autoScroll.burstDistance) : traveled;
  let pos = autoScroll.basePos + step * autoScroll.direction;

  if (pos >= max) {
    if (repeatOn() && items.length) {
      // Quay lại đầu rồi tiếp tục
      window.scrollTo({ top: 0, behavior: "instant" });
      autoScrollRebase(0, ts);
      autoScrollStartBurst(ts);
      maybeLoadMore();
      return;
    }
    if (!finished) {
      // Chạm đáy nhưng vẫn còn ảnh chưa hiện: giữ ở đáy, nạp thêm, chờ trang dài ra
      window.scrollTo({ top: max, behavior: "instant" });
      autoScrollRebase(max, ts);
      maybeLoadMore();
      if (!autoScroll.stuckSince) autoScroll.stuckSince = ts;
      else if (ts - autoScroll.stuckSince > 5000) setAutoScroll(false); // kẹt quá lâu thì thôi
      return;
    }
    window.scrollTo({ top: max, behavior: "instant" });
    setAutoScroll(false);          // hết ảnh thì dừng
    return;
  }

  if (pos <= 0) {
    window.scrollTo({ top: 0, behavior: "instant" });
    if (autoScroll.direction < 0) {
      setAutoScroll(false);        // cuộn ngược lên tới đầu thì dừng
      return;
    }
    autoScrollRebase(0, ts);
    autoScroll.stuckSince = 0;
    pos = 0;
  } else {
    window.scrollTo({ top: pos, behavior: "instant" });
    autoScroll.stuckSince = 0;
  }

  // Đi hết quãng -> nghỉ X giây rồi lăn tiếp
  if (burst && traveled >= autoScroll.burstDistance) {
    autoScrollRebase(pos, ts);
    autoScroll.phase = "rest";
    autoScroll.restUntil = ts + autoScroll.restMs;
  }

  maybeLoadMore();                   // tự nạp thêm ảnh khi cuộn tới gần cuối
}

function autoScrollFrame(ts) {
  if (!autoScroll.playing) return;
  autoScrollTick(ts);
  if (autoScroll.playing) autoScroll.raf = requestAnimationFrame(autoScrollFrame);
}

function setAutoScroll(on) {
  autoScroll.playing = on;
  els.autoScrollBtn.classList.toggle("playing", on);
  els.autoScrollBtn.textContent = on ? "⏸ Dừng" : "▶ Tự cuộn";
  document.body.classList.toggle("auto-scrolling", on);
  cancelAnimationFrame(autoScroll.raf);
  clearInterval(autoScroll.timer);
  if (on) {
    autoScrollRebase(window.scrollY, performance.now());
    autoScroll.stuckSince = 0;
    autoScroll.phase = "move";
    autoScroll.restUntil = 0;
    autoScroll.alignDur = 0;   // chế độ Căn ảnh: tính lại đích từ vị trí hiện tại
    autoScroll.raf = requestAnimationFrame(autoScrollFrame);
    // Dự phòng: vẫn tiến đều khi rAF bị tạm dừng do cửa sổ bị che
    autoScroll.timer = setInterval(() => autoScrollTick(performance.now()), 250);
  }
}

els.autoScrollBtn.addEventListener("click", () => setAutoScroll(!autoScroll.playing));

const speedCtl = bindRange(els.speedRange, els.speedNum, {
  min: 10, max: 800, step: 1,
  onValue(v) {
    autoScroll.speed = v;
    if (autoScroll.playing) autoScrollRebase(window.scrollY, performance.now());
    try { localStorage.setItem("ig-speed", String(v)); } catch {}
  },
});

els.autoDirBtn.addEventListener("click", () => {
  autoScroll.direction *= -1;
  els.autoDirBtn.textContent = autoScroll.direction > 0 ? "⬇ Xuống" : "⬆ Lên";
  if (autoScroll.playing) {
    autoScroll.phase = "move";
    autoScroll.alignDur = 0;   // đổi chiều: Căn ảnh tìm lại ảnh kế theo hướng mới
    autoScrollRebase(window.scrollY, performance.now());
  }
  try { localStorage.setItem("ig-dir", String(autoScroll.direction)); } catch {}
});

/* Chọn kiểu cuộn: Đều / Nhảy / Căn ảnh */
function setScrollMode(mode) {
  if (!["steady", "burst", "align"].includes(mode)) mode = "steady";
  autoScroll.mode = mode;
  const burst = mode === "burst";
  const align = mode === "align";
  els.modeSteady.classList.toggle("active", mode === "steady");
  els.modeBurst.classList.toggle("active", burst);
  els.modeAlign.classList.toggle("active", align);
  els.modeSteady.setAttribute("aria-pressed", String(mode === "steady"));
  els.modeBurst.setAttribute("aria-pressed", String(burst));
  els.modeAlign.setAttribute("aria-pressed", String(align));
  els.burstOptions.hidden = !burst;
  els.restOptions.hidden = !(burst || align);
  els.speedOptions.hidden = align;     // căn ảnh thì không cần tốc độ/quãng
  autoScroll.alignDur = 0;
  if (autoScroll.playing) {
    autoScroll.phase = "move";
    autoScroll.restUntil = 0;
    autoScrollRebase(window.scrollY, performance.now());
  }
  try { localStorage.setItem("ig-mode", mode); } catch {}
}
els.modeSteady.addEventListener("click", () => setScrollMode("steady"));
els.modeBurst.addEventListener("click", () => setScrollMode("burst"));
els.modeAlign.addEventListener("click", () => setScrollMode("align"));

const burstCtl = bindRange(els.burstRange, els.burstNum, {
  min: 100, max: 2000, step: 1,
  onValue(v) {
    autoScroll.burstDistance = v;
    if (autoScroll.playing) {
      autoScroll.phase = "move";
      autoScrollRebase(window.scrollY, performance.now());
    }
    try { localStorage.setItem("ig-burst", String(v)); } catch {}
  },
});

const restCtl = bindRange(els.restRange, els.restNum, {
  min: 0, max: 10, step: 0.1,
  onValue(v) {
    autoScroll.restMs = v * 1000;
    try { localStorage.setItem("ig-rest", String(autoScroll.restMs)); } catch {}
  },
});

/* Người dùng tự lăn/kéo chuột hay bấm phím thì nhường quyền điều khiển lại.
   Nhưng KHÔNG tính là "tự cuộn" khi họ chạm vào chính các nút/thanh trượt:
   chạm nút ⛶ Ẩn hay ☰ phải giữ nguyên trạng thái tự cuộn đang chạy. */
const UI_HIT = "#toolbar, #showUiBtn, #hideUiBtn, #topBtn, #urlPanel, #lightbox, #dropOverlay";
function pauseAutoOnUserScroll(e) {
  if (!autoScroll.playing) return;
  const t = e && e.target;
  if (t && t.closest && t.closest(UI_HIT)) return;
  setAutoScroll(false);
}
window.addEventListener("wheel", pauseAutoOnUserScroll, { passive: true });
window.addEventListener("touchstart", pauseAutoOnUserScroll, { passive: true });
window.addEventListener("keydown", (e) => {
  if (els.lightbox.hidden &&
      ["ArrowDown", "ArrowUp", "PageDown", "PageUp", " ", "Home", "End"].includes(e.key)) {
    pauseAutoOnUserScroll();
  }
});
/* Tự dừng khi chuyển sang tab khác để không "trôi" mất vị trí */
document.addEventListener("visibilitychange", () => {
  if (document.hidden && autoScroll.playing) setAutoScroll(false);
});

/* ------------------------- Lightbox ------------------------- */
let lbIndex = 0;
let lbScale = 1, lbTx = 0, lbTy = 0;
let dragging = null;

function lbApply() {
  els.lbImg.style.transform = `translate(${lbTx}px, ${lbTy}px) scale(${lbScale})`;
  els.lbImg.classList.toggle("zoomed", lbScale > 1);
}
function lbReset() {
  lbScale = 1; lbTx = 0; lbTy = 0;
  lbApply();
}
function lbShow(index) {
  if (!items.length) return;
  lbIndex = ((index % items.length) + items.length) % items.length;
  const item = items[lbIndex];
  delete els.lbImg.dataset.proxied;
  els.lbImg.onerror = () => {
    if (els.lbImg.dataset.proxied || !/^https?:/i.test(item.src)) return;
    els.lbImg.dataset.proxied = "1";
    els.lbImg.src = "/api/proxy?url=" + encodeURIComponent(item.src);
  };
  els.lbImg.src = item.src;
  els.lbImg.alt = item.name || "";
  els.lbCaption.textContent = `${item.name || ""}   —   ${lbIndex + 1} / ${items.length}`;
  lbReset();
}
function lbOpen(index) {
  els.lightbox.hidden = false;
  document.body.style.overflow = "hidden";
  lbShow(index);
}
function lbClose() {
  els.lightbox.hidden = true;
  document.body.style.overflow = "";
  dragging = null;
}

els.gallery.addEventListener("click", (e) => {
  const img = e.target.closest("img[data-index]");
  if (img) lbOpen(parseInt(img.dataset.index, 10));
});

document.getElementById("lbClose").addEventListener("click", lbClose);
document.getElementById("lbPrev").addEventListener("click", () => lbShow(lbIndex - 1));
document.getElementById("lbNext").addEventListener("click", () => lbShow(lbIndex + 1));
document.getElementById("lbZoomIn").addEventListener("click", () => {
  lbScale = Math.min(5, lbScale * 1.3); lbApply();
});
document.getElementById("lbZoomOut").addEventListener("click", () => {
  lbScale = Math.max(1, lbScale / 1.3);
  if (lbScale === 1) { lbTx = 0; lbTy = 0; }
  lbApply();
});
document.getElementById("lbReset").addEventListener("click", lbReset);

els.lbImg.addEventListener("click", (e) => {
  if (dragging && dragging.moved) return;
  if (lbScale > 1) lbReset();
  else { lbScale = 2; lbApply(); }
});
els.lbImg.addEventListener("dblclick", () => {
  if (lbScale > 1) lbReset();
  else { lbScale = 2.5; lbApply(); }
});
els.lbImg.addEventListener("wheel", (e) => {
  e.preventDefault();
  lbScale = Math.min(5, Math.max(1, lbScale * (e.deltaY < 0 ? 1.12 : 0.89)));
  if (lbScale === 1) { lbTx = 0; lbTy = 0; }
  lbApply();
}, { passive: false });
els.lbImg.addEventListener("pointerdown", (e) => {
  if (lbScale <= 1) return;
  dragging = { x: e.clientX, y: e.clientY, tx: lbTx, ty: lbTy, moved: false };
  els.lbImg.setPointerCapture(e.pointerId);
});
els.lbImg.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
  if (Math.abs(dx) + Math.abs(dy) > 4) dragging.moved = true;
  lbTx = dragging.tx + dx;
  lbTy = dragging.ty + dy;
  lbApply();
});
els.lbImg.addEventListener("pointerup", () => {
  if (dragging) {
    const wasMoved = dragging.moved;
    dragging = null;
    // click handler chạy sau pointerup: nếu vừa kéo thì click bị bỏ qua
    setTimeout(() => { if (dragging) dragging.moved = wasMoved; }, 0);
    if (wasMoved) {
      const suppress = (ev) => { ev.stopImmediatePropagation(); ev.preventDefault(); };
      els.lbImg.addEventListener("click", suppress, { once: true, capture: true });
    }
  }
});

window.addEventListener("keydown", (e) => {
  if (els.lightbox.hidden) return;
  if (e.key === "Escape") lbClose();
  else if (e.key === "ArrowRight") lbShow(lbIndex + 1);
  else if (e.key === "ArrowLeft") lbShow(lbIndex - 1);
  else if (e.key === "+" || e.key === "=") { lbScale = Math.min(5, lbScale * 1.3); lbApply(); }
  else if (e.key === "-") { lbScale = Math.max(1, lbScale / 1.3); lbApply(); }
  else if (e.key === "0") lbReset();
  else return;
  e.preventDefault();
});

/* Hook chẩn đoán: gõ __ig trong DevTools để xem trạng thái tự cuộn */
window.__ig = {
  autoScroll,
  setAutoScroll,
  get repeat() { return repeatOn(); },
  get itemCount() { return items.length; },
  get rendered() { return totalRendered(); },
  get finished() { return finished; },
  maybeLoadMore,
};

/* ------------------------- Khởi động ------------------------- */
(async function init() {
  try {
    if (localStorage.getItem("ig-theme") === "light") {
      document.body.classList.add("light");
      document.getElementById("themeBtn").textContent = "🌙";
    }
    // null = chưa từng lưu -> giữ giá trị mặc định trong HTML
    const saved = (key) => {
      const raw = localStorage.getItem(key);
      if (raw === null) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    };
    const sp = saved("ig-speed");
    if (sp !== null && sp >= 10 && sp <= 800) speedCtl.set(sp);
    if (localStorage.getItem("ig-dir") === "-1") {
      autoScroll.direction = -1;
      els.autoDirBtn.textContent = "⬆ Lên";
    }
    const bd = saved("ig-burst");
    if (bd !== null && bd >= 100 && bd <= 2000) burstCtl.set(bd);
    const rm = saved("ig-rest");
    if (rm !== null && rm >= 0 && rm <= 10000) restCtl.set(rm / 1000);
    setScrollMode(localStorage.getItem("ig-mode") || "steady");
    const savedSize = saved("ig-size");
    if (savedSize !== null && savedSize >= 420 && savedSize <= 1600) sizeCtl.set(savedSize);
    applyImgWidth();
    setUiHidden(localStorage.getItem("ig-ui-hidden") === "1", false);
  } catch {}
  await loadPersisted();
  serverItems = await loadServerImages();
  if (staticMode) applyStaticModeUi();
  rebuildAndRender();
  // PWA: chỉ đăng ký khi chạy HTTPS (GitHub Pages) để "Thêm vào MH chính" chạy offline
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
