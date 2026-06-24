# Luồng Start Tracking (EyeTrax v0.4)

## Tổng quan

```text
Start Tracking
  → (1) Kiểm tra webcam
  → (2) Nhận diện mặt + hướng dẫn ngồi đúng
  → (3) Hiệu chuẩn 9 điểm        [lần đầu]
  → (4) Test độ chính xác (MAE)   [lần đầu, ngưỡng 120px]
  → (5) Bắt đầu dùng (stream gaze + extension)
```

**Lần sau** (đã có `models/<profile>.pkl`): bỏ bước 3–4, chỉ webcam + tư thế → **Bắt đầu dùng**.

---

## Chạy nhanh

### Terminal

```powershell
cd D:\do_an\eyeTrax_final\EyeTrax
.\scripts\start_tracking.ps1
```

Giữ terminal mở. Service lắng nghe `http://127.0.0.1:8765`.

### Chrome

1. `chrome://extensions` → Reload EyeTrax v0.4
2. Mở popup → **Bắt đầu theo dõi**
3. **Lần đầu:** bấm **Lần đầu: chạy tất cả bước** (hoặc từng nút **Chạy**)
4. **Bắt đầu dùng (stream gaze)** → mở **Demo** hoặc trang web

### Lần sau (đã calibrate)

```powershell
.\scripts\run_service_daily.ps1
```

Hoặc `eyetrax-service --profile main --auto-track` (bỏ wizard, stream ngay).

---

## API (popup gọi)

| Bước | POST |
|------|------|
| Bắt đầu phiên | `/tracking/start` |
| Webcam | `/tracking/step/camera` |
| Tư thế | `/tracking/step/posture` |
| Calibrate 9p | `/tracking/step/calibrate` |
| Test accuracy | `/tracking/step/accuracy` |
| Stream gaze | `/tracking/finish` |

`GET /health` trả thêm `phase`, `setup`, `ready_for_tracking`.

---

## Ghi chú demo

- Cửa sổ **EyeTrax Setup** fullscreen khi posture / accuracy / calibrate (OpenCV).
- Posture: nhìn vào oval giữa màn hình, đợi vòng xanh đầy (~2s).
- Accuracy: 5 điểm ngẫu nhiên, MAE trung bình ≤ 120px = đạt.
- ESC hủy bước OpenCV.
