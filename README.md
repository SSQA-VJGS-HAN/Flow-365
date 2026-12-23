# Flow 365 - Công việc phòng SSQA

Web: https://ssqa-vjgs-han.github.io/Flow-365/

| Muốn sửa | Mở file |
| --- | --- |
| Màu sắc, cỡ chữ, khoảng cách | `style.css` (màu nằm ở đầu file, mục `:root`; nền tối ở `html.dark`) |
| Chữ, nút, bố cục các tab | `index.html` |
| Cách hiển thị bảng, biểu đồ, xử lý | `app.js` |
| Dữ liệu mẫu khi chạy thử | `du-lieu-mau.js` |

Không sửa `lib/firebase.js` (thư viện, tạo từ `src/firebase-entry.js`) và `config.js` (kết nối Firebase).
Giữ nguyên các `id="..."` trong `index.html`, vì `app.js` dùng chúng.

## Chạy thử trên máy

Mở `index.html` bằng trình duyệt, hoặc dùng tiện ích Live Server của VS Code. Web chạy trên máy luôn dùng dữ liệu mẫu,
có dải vàng "CHẠY THỬ" ở trên cùng, và không đọc hay ghi dữ liệu thật của phòng.

## Đưa lên web

Trong `index.html`, tăng số phiên bản ở dòng `phien-ban` và ở mọi chỗ `?v=` (ví dụ từ 4 lên 5). Nếu quên, trình duyệt có thể ghép file mới với file cũ và web chạy sai. Sau đó commit rồi push lên nhánh `main`. Trang cập nhật sau vài phút. Không đưa dữ liệu công việc thật vào repository này, vì ai cũng xem được.
