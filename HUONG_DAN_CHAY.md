# Hướng dẫn chạy dự án EyeTrax (Windows)

> Chỉ hướng dẫn — bạn tự chạy từng lệnh trong **PowerShell** hoặc **Terminal** của VS Code/Cursor.

---

## Chuẩn bị trước khi bắt đầu

| Yêu cầu | Ghi chú |
|---------|---------|
| **Python 3.10 hoặc 3.11** | Khuyến nghị. Tránh **Python 3.13** (dễ lỗi khi cài `numpy<2`). |
| **Webcam** | Laptop hoặc USB camera, thường là camera `0`. |
| **Mạng (lần đầu)** | Lần chạy đầu có thể tải file model MediaPipe (~vài MB). |

**Kiểm tra Python đã cài chưa:**

```powershell
py --version
py -0p
```

Nếu thấy `3.10` hoặc `3.11` trong danh sách là ổn. Ví dụ dùng 3.11:

```powershell
py -3.11 --version
```

> Trên Windows, lệnh `python` đôi khi **không có** trong PATH — dùng `py -3.11` thay cho `python` là được.

---

## Có bắt buộc dùng venv không?

**Không bắt buộc**, nhưng **nên dùng** `venv` vì:

- Gói dự án yêu cầu `numpy<2` — tránh lẫn với project khác dùng NumPy 2.x.
- Dễ gỡ / cài lại mà không ảnh hưởng Python toàn máy.
- Đồ án / demo trên máy khác cũng làm giống một quy trình.

Phần dưới dùng **venv** (khuyến nghị). Nếu không muốn venv, bỏ Bước 2–3 và thay mọi lệnh `python` bằng `py -3.11` (xem mục cuối).

---

## Bước 1 — Mở terminal tại thư mục dự án

```powershell
cd D:\do_an\eyeTrax_final\EyeTrax
```

---

## Bước 2 — Tạo môi trường ảo (venv)

```powershell
py -3.11 -m venv .venv
```

Chờ vài giây, sẽ có thư mục `.venv` trong project.

*(Nếu chỉ có Python 3.10: đổi thành `py -3.10 -m venv .venv`.)*

---

## Bước 3 — Bật venv

**PowerShell:**

```powershell
.\.venv\Scripts\Activate.ps1
```

Nếu báo lỗi *execution policy*, chạy **một lần** (PowerShell **Run as Administrator** hoặc user hiện tại):

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

Rồi activate lại:

```powershell
.\.venv\Scripts\Activate.ps1
```

Khi thành công, đầu dòng lệnh có dạng `(.venv) PS D:\...\EyeTrax>`.

**CMD (nếu không dùng PowerShell):**

```cmd
.venv\Scripts\activate.bat
```

---

## Bước 4 — Nâng pip (tùy chọn, nên làm)

```powershell
python -m pip install --upgrade pip
```

*(Trong venv, `python` trỏ đúng Python 3.11 của `.venv`.)*

---

## Bước 5 — Cài dự án (editable)

Vẫn đứng trong thư mục `EyeTrax`, venv đang bật:

```powershell
pip install -e .
```

Chờ cài xong các gói: `opencv-python`, `mediapipe`, `numpy`, `scikit-learn`, …

**Lỗi thường gặp:**

| Triệu chứng | Cách xử lý |
|-------------|------------|
| Lỗi build NumPy / compiler | Đang dùng Python 3.13 → tạo lại venv bằng `py -3.11 -m venv .venv` |
| `pip` không nhận lệnh | Dùng `python -m pip install -e .` |

---

## Bước 6 — Kiểm tra đã cài đúng

```powershell
eyetrax-demo --help
```

Hoặc:

```powershell
pip show eyetrax
```

Thấy version (ví dụ `0.4.0`) và các lệnh `eyetrax-demo`, `eyetrax-virtualcam`, `eyetrax-build-model` là được.

---

## Bước 7 — Chạy demo chính (khuyến nghị lần đầu)

```powershell
eyetrax-demo --calibration 9p --filter none --camera 0
```

**Diễn biến khi chạy:**

1. **Lần đầu:** có thể tải `face_landmarker.task` vào `C:\Users\<TênBạn>\.cache\eyetrax\mediapipe\` — cần internet.
2. **Calibration:** cửa sổ hiện các điểm — **nhìn từng điểm** theo hướng dẫn (9 điểm).
3. Sau khi train xong → màn hình demo, **con trỏ gaze** theo mắt bạn.
4. Thoát: nhấn phím thoát theo cửa sổ OpenCV (thường **`q`** hoặc **`Esc`** — xem trong lúc chạy).

**Gợi ý khi calibrate:**

- Ngồi tư thế bình thường như lúc dùng sau này.
- Đủ sáng, mặt nằm trong khung webcam.
- Không đeo kính râm che mắt nếu tránh được.

---

## Các lệnh chạy khác

### Demo + làm mượt (Kalman)

```powershell
eyetrax-demo --filter kalman --calibration 9p
```

### Calibration nhanh (5 điểm)

```powershell
eyetrax-demo --calibration 5p --camera 0
```

### Dùng model đã lưu (bỏ qua calibration)

Sau khi đã train và lưu file `.pkl`:

```powershell
eyetrax-demo --model-file D:\duong\dan\gaze_model.pkl
```

### Lưu model bằng calibration thích ứng

```powershell
eyetrax-build-model --outfile gaze_model.pkl --camera 0
```

### Virtual webcam (OBS) — cần driver virtual cam

```powershell
eyetrax-virtualcam --calibration 9p --filter none
```

*(Trên Windows có thể cần cài OBS Virtual Camera hoặc tương đương; nếu lỗi driver thì chỉ cần `eyetrax-demo` cho bảo vệ.)*

### Webcam không phải camera 0

```powershell
eyetrax-demo --camera 1
```

---

## Mỗi lần mở máy chạy lại

Không cần `pip install` lại nếu đã cài xong — chỉ:

```powershell
cd D:\do_an\eyeTrax_final\EyeTrax
.\.venv\Scripts\Activate.ps1
eyetrax-demo --calibration 9p
```

---

## Chạy **không** dùng venv (không khuyến nghị)

```powershell
cd D:\do_an\eyeTrax_final\EyeTrax
py -3.11 -m pip install -e .
py -3.11 -m pip show eyetrax
```

Chạy demo (gọi qua module nếu lệnh `eyetrax-demo` chưa vào PATH):

```powershell
py -3.11 -m pip install -e .
# Sau khi cài, thử:
eyetrax-demo --help
```

---

## Xử lý sự cố nhanh

| Vấn đề | Thử |
|--------|-----|
| Không thấy mặt / không calibrate | Đổi `--camera 0` → `1`; chỉnh ánh sáng; nhìn thẳng webcam |
| `eyetrax-demo` không được nhận lệnh | Venv chưa activate; hoặc `pip install -e .` lại trong venv |
| Lỗi tải model MediaPipe | Kiểm tra mạng; hoặc tải tay `face_landmarker.task` và set biến môi trường `EYETRAX_FACE_LANDMARKER_MODEL` |
| NumPy / TensorFlow / mediapipe | Trong venv: `pip install "numpy<2"` rồi `pip install -e .` lại |
| Python 3.13 lỗi cài đặt | Xóa `.venv`, tạo lại: `py -3.11 -m venv .venv` |

---

## Tóm tắt 7 bước

1. `cd` vào thư mục `EyeTrax`
2. `py -3.11 -m venv .venv`
3. `.\.venv\Scripts\Activate.ps1`
4. `python -m pip install --upgrade pip` *(tùy chọn)*
5. `pip install -e .`
6. `eyetrax-demo --help`
7. `eyetrax-demo --calibration 9p --camera 0`

---

*Xem thêm mô tả dự án: [TONG_QUAN_DU_AN.md](./TONG_QUAN_DU_AN.md)*
