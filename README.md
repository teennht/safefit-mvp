# SafeFit

SafeFit là tiện ích Chrome giúp so sánh số đo cá nhân với bảng size trên cửa hàng thời trang mẫu. Dữ liệu hồ sơ được lưu cục bộ trong trình duyệt.

## Chạy cửa hàng mẫu

Mở PowerShell tại thư mục dự án và chạy:

```powershell
cd demo-store
python -m http.server 8000
```

Mở `http://localhost:8000` trên Chrome.

## Cài tiện ích

1. Mở `chrome://extensions` và bật **Chế độ dành cho nhà phát triển**.
2. Chọn **Tải tiện ích đã giải nén** và trỏ đến thư mục `extension`.
3. Mở cửa hàng mẫu, chọn biểu tượng SafeFit trên thanh công cụ để nhập số đo.
4. Tải lại trang cửa hàng để xem gợi ý size.
