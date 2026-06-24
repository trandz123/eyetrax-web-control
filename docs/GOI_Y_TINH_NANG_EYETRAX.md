# Gợi ý tính năng EyeTrax — Góc nhìn người dùng

> Tài liệu gợi ý mở rộng tính năng cho EyeTrax v0.4.0.  
> Phân loại **Basic** (cần hàng ngày) và **PRO** (nâng cao, badge trong popup).  
> Ngày tạo: 16/06/2026

---

## 1. Tính năng hiện có (baseline)

Trước khi bổ sung, cần nắm những gì dự án **đã có** để tránh trùng lặp.

| Nhóm | Đã triển khai |
|------|----------------|
| **Gaze cơ bản** | Hiệu chuẩn (9p/5p/dense/lissajous), lưu profile `.pkl`, con trỏ ánh nhìn, làm mượt Kalman+EMA |
| **Tương tác** | Blink-click, dwell-click, scroll mép trên/dưới + nháy mắt, điều hướng trang PRO (mép trái/phải) |
| **An toàn / UX** | Auto-pause khi rời mặt, âm thanh xác nhận, highlight phần tử tương tác |
| **Tùy chỉnh** | Chế độ click (blink / dwell / both), dwell time, độ mượt con trỏ, tốc độ scroll, vùng scroll, màu/kích thước chấm |

**Luồng chính:** Webcam → Python service → WebSocket → Chrome Extension overlay → click/scroll trên DOM.

---

## 2. Ba nỗi đau lớn nhất của người dùng thực tế

Khi dùng EyeTrax **hàng ngày** (không chỉ demo 5 phút), người dùng thường gặp:

1. **Click nhầm** — nháy mắt tự nhiên khi đọc → kích hoạt link/nút không mong muốn.
2. **Không gõ được chữ** — click được nhưng không search, không điền form, không chat.
3. **Gaze lệch dần** — đổi tư thế / ngồi lệch → điểm nhìn sai mà không biết khi nào cần hiệu chuẩn lại.

Ba tính năng giải quyết trực tiếp: **xác nhận click 2 bước**, **bàn phím gaze cơ bản**, **hiệu chuẩn nhanh + cảnh báo drift**.

---

## 3. Tính năng BASIC — cần hàng ngày

### 3.1. Chống click nhầm (Confirm click / Dead zone)

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Nháy mắt khi đọc → click nhầm link, mất trang. |
| **Giải pháp** | Chế độ **xác nhận 2 bước**: nháy lần 1 = chọn (highlight đậm), nháy lần 2 trong 1–2 giây = click thật. Hoặc vùng cấm click quanh mép scroll/nav. |
| **Ưu tiên** | ⭐⭐⭐⭐⭐ |
| **Phạm vi code** | Chủ yếu `chrome-extension/content/gaze_overlay.js` + toggle popup |

---

### 3.2. Cuộn liên tục khi nhìn mép (không cần nháy mắt)

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Nháy mắt để scroll từng đoạn ngắn — mỏi, chậm khi đọc bài dài. |
| **Giải pháp** | Nhìn **giữ** mép trên/dưới > ~0.5s → cuộn liên tục; rời mắt → dừng. Giữ nháy mắt cho cuộn từng bước. |
| **Ưu tiên** | ⭐⭐⭐⭐⭐ |
| **Phạm vi code** | Extension (`gaze_overlay.js`, settings popup) |

---

### 3.3. Kính lúp theo ánh nhìn (Gaze magnifier)

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Chấm gaze nhỏ, chữ web nhỏ → khó biết đang nhìn đúng chỗ. |
| **Giải pháp** | Vòng tròn phóng to 2–3× quanh điểm gaze (có thể tắt). |
| **Ưu tiên** | ⭐⭐⭐⭐ |
| **Phạm vi code** | Extension (overlay CSS + canvas hoặc DOM clone) |

---

### 3.4. Cảnh báo lệch hiệu chuẩn (Recalibration hint)

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Ngồi lệch / đổi tư thế → gaze lệch, không biết khi nào calibrate lại. |
| **Giải pháp** | Cảnh báo khi MAE tăng hoặc detect mặt không ổn định. Nút **“Hiệu chuẩn nhanh 3 điểm”** (trái – giữa – phải) thay vì full 9 điểm. |
| **Ưu tiên** | ⭐⭐⭐⭐ |
| **Phạm vi code** | Backend onboarding (`onboarding.py`) + popup; có sẵn method `5p` |

---

### 3.5. Bàn phím gaze cơ bản

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Click được nhưng không gõ — Google, form, chat gần như không dùng được. |
| **Giải pháp** | Bàn phím ảo nổi; bước 1 chỉ cần **Enter, Backspace, Space, mũi tên** + vài phím hay dùng. |
| **Ưu tiên** | ⭐⭐⭐⭐⭐ (nếu mục tiêu accessibility thực sự) |
| **Phạm vi code** | Extension (overlay keyboard + `document.execCommand` / `InputEvent`) |

---

### 3.6. Right-click / Long dwell menu

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Nhiều trang cần chuột phải (tab mới, copy link…). |
| **Giải pháp** | Nhìn giữ > 2s = context menu; hoặc nháy mắt 2 lần nhanh = right-click. |
| **Ưu tiên** | ⭐⭐⭐⭐ |
| **Phạm vi code** | Extension |

---

### 3.7. Chế độ “Nút to hơn” (Accessibility hit area)

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Nút/link nhỏ, sát nhau → khó click bằng gaze. |
| **Giải pháp** | Padding ảo quanh vùng hit-test; highlight rõ phần tử sẽ kích hoạt. |
| **Ưu tiên** | ⭐⭐⭐⭐ |
| **Phạm vi code** | Extension (`findInteractive`, CSS highlight) |

---

### 3.8. Tạm dừng nhanh bằng cử chỉ

| Mục | Chi tiết |
|-----|----------|
| **Vấn đề** | Auto-pause khi rời mặt chưa đủ — cần pause ngay (nói chuyện, rời ghế). |
| **Giải pháp** | Nhắm cả 2 mắt > 2s = pause; hoặc phím tắt extension + banner “ĐANG TẠM DỪNG” lớn. |
| **Ưu tiên** | ⭐⭐⭐ |
| **Phạm vi code** | Extension (+ có thể tín hiệu blink từ backend) |

---

## 4. Tính năng PRO — nâng cao

Các tính năng phù hợp badge **PRO** trong popup (tương tự **Điều hướng trang** đã có).

### 4.1. Chuyển tab bằng mắt

- Mép trên + nháy trái/phải = tab trước/sau; hoặc thanh tab ảo ở cạnh màn hình.
- **Lý do PRO:** Mapping vùng phức tạp, dễ xung đột scroll.
- **Code:** Extension + `chrome.tabs` API (service worker).

---

### 4.2. Double blink = hành động đặc biệt

- 2 nháy nhanh = Enter / Submit; 2 nháy chậm = đóng tab (cấu hình được).
- **Lý do PRO:** Cần phân biệt blink vs chớp tự nhiên; tận dụng EAR trong `GazeEstimator`.
- **Code:** Python `extract_features` + extension.

---

### 4.3. Nháy mắt một bên (Wink trái / phải)

- Nháy trái = click; nháy phải = scroll — giảm xung đột click/scroll.
- **Lý do PRO:** Cần EAR riêng từng mắt.
- **Code:** `src/eyetrax/gaze.py` + extension.

---

### 4.4. Heatmap / Ghi session ánh nhìn

- Ghi tọa độ gaze theo thời gian → heatmap trang; export CSV/PNG.
- **Lý do PRO:** Hướng nghiên cứu HCI, demo luận văn.
- **Code:** Extension buffer + trang export hoặc API service.

---

### 4.5. Điều khiển media bằng mắt

- Góc màn hình + blink = play/pause YouTube; giữ mép = tua.
- **Lý do PRO:** Rule theo site/media element.
- **Code:** Extension content script.

---

### 4.6. Smart scroll (đọc tự động)

- Nhìn dòng cuối viewport → tự cuộn 1 đoạn (kiểu đọc sách).
- **Lý do PRO:** Heuristic đọc, dễ conflict scroll thường.
- **Code:** Extension.

---

### 4.7. Multi-profile theo tư thế / màn hình

- Profile “bàn làm việc”, “giường”, “màn ngoài” — chuyển nhanh trong popup.
- **Lý do PRO:** Mỗi setup cần model `.pkl` riêng (infrastructure đã có).
- **Code:** Popup + `models/` + service profile API.

---

### 4.8. Nhắc nghỉ mắt (20-20-20)

- Sau 20 phút tracking → nhắc nhìn xa 20 giây; tự pause khi nghỉ.
- **Lý do PRO:** Wellness + accessibility; dễ demo bảo vệ.
- **Code:** Extension timer + popup notification.

---

### 4.9. Virtual cursor + Drag & drop

- Dwell bắt đầu drag, nhìn điểm thả, blink kết thúc.
- **Lý do PRO:** Khó triển khai; ít dùng hàng ngày nhưng ấn tượng demo.
- **Code:** Extension (PointerEvent synthesis).

---

## 5. Phân loại Basic vs PRO (đề xuất UI popup)

| Basic (dễ hiểu, nên có sớm) | PRO (badge, tắt mặc định) |
|-----------------------------|---------------------------|
| Click nháy mắt / dwell | Điều hướng trang *(đã có)* |
| Scroll mép + nháy mắt | Scroll liên tục khi nhìn giữ |
| Con trỏ gaze + highlight | Chuyển tab bằng mắt |
| Auto-pause rời mặt | Double blink / wink trái–phải |
| Âm thanh xác nhận | Heatmap / ghi session |
| **Chống click nhầm (2 bước)** | Smart scroll đọc tự động |
| **Kính lúp** (tùy chọn) | Drag & drop |
| **Bàn phím cơ bản** | Bàn phím đầy đủ + gợi ý từ |

---

## 6. Roadmap triển khai đề xuất

Phù hợp đồ án: **demo mạnh + ít code nhất trước**.

```mermaid
flowchart LR
    A[Chống click nhầm] --> B[Scroll liên tục]
    B --> C[Kính lúp gaze]
    C --> D[Hiệu chuẩn nhanh]
    D --> E[Bàn phím cơ bản]
    E --> F[Double blink PRO]
```

| Phase | Tính năng | Lý do |
|-------|-----------|--------|
| **Sprint 1** | Confirm 2 blink + scroll liên tục | Cải thiện UX ngay; chủ yếu extension |
| **Sprint 2** | Kính lúp + hit area lớn hơn | Accessibility rõ trên demo |
| **Sprint 3** | Hiệu chuẩn nhanh 3–5 điểm | Tận dụng onboarding + method `5p` |
| **Sprint 4 (PRO)** | Double blink / chuyển tab | EAR + vùng mép màn hình |
| **Sprint 5 (PRO)** | Heatmap session | Điểm cộng nghiên cứu HCI |

---

## 7. Ma trận ưu tiên (Impact × Effort)

| Tính năng | Impact | Effort | Ghi chú |
|-----------|--------|--------|---------|
| Chống click nhầm | Cao | Thấp | Extension only |
| Scroll liên tục | Cao | Thấp | Extension only |
| Bàn phím cơ bản | Rất cao | Trung bình | Extension overlay |
| Hiệu chuẩn nhanh | Cao | Trung bình | Backend + popup |
| Kính lúp | Trung bình | Trung bình | Extension CSS/canvas |
| Double blink | Trung bình | Trung bình | Python + extension |
| Heatmap | Trung bình (demo/HCI) | Cao | Lưu trữ + export |
| Drag & drop | Thấp (hàng ngày) | Cao | Pointer events |

---

## 8. Kịch bản demo bảo vệ (khi đã thêm tính năng mới)

1. **Baseline (30s):** Click + scroll như hiện tại.
2. **Pain point (1 phút):** Demo click nhầm → bật confirm 2 bước → ổn định hơn.
3. **Đọc web (1 phút):** Scroll liên tục mép màn hình — không cần nháy liên tục.
4. **Accessibility (1 phút):** Bàn phím gaze — gõ search Google bằng mắt.
5. **PRO (30s):** Double blink Enter hoặc chuyển tab.
6. **Kết (30s):** Hướng mở rộng heatmap / multi-profile.

---

## 9. Liên kết mã nguồn liên quan

| File | Vai trò |
|------|---------|
| `chrome-extension/content/gaze_overlay.js` | Logic click, scroll, dwell, nav, settings |
| `chrome-extension/popup/popup.html` | UI toggle Basic / PRO |
| `chrome-extension/popup/popup.js` | `SETTINGS_DEFAULTS`, lưu `chrome.storage.sync` |
| `src/eyetrax/gaze.py` | EAR blink, extract features |
| `src/eyetrax_service/onboarding.py` | Hiệu chuẩn, kiểm tra MAE |
| `TONG_QUAN_DU_AN.md` | Tổng quan kiến trúc hiện tại |

---

## 10. Tóm tắt một dòng

EyeTrax **đủ demo click + cuộn**, nhưng để **dùng thật cả ngày** cần ưu tiên: **chống click nhầm**, **scroll đọc liên tục**, **gõ phím cơ bản**, **hiệu chuẩn nhanh khi drift** — rồi mới mở rộng lớp PRO (tab, double blink, heatmap).
