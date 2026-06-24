# Icons

Thay thế `icon16.png` và `icon48.png` bằng ảnh thực tế trước khi demo.

Tạo nhanh bằng Python (chạy một lần từ thư mục này):

```python
from PIL import Image, ImageDraw

for size in (16, 48):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([2, 2, size - 2, size - 2], fill=(239, 68, 68, 230))
    img.save(f"icon{size}.png")
    print(f"icon{size}.png created")
```

Hoặc dùng bất kỳ icon 16x16 và 48x48 PNG.
