# SSQA-Track - Công việc phòng SSQA

Web: https://ssqa-vjgs-han.github.io/SSQA-Track/

| Muốn sửa | Mở file |
| --- | --- |
| Màu sắc, cỡ chữ, khoảng cách | `style.css` (màu nằm ở đầu file, mục `:root`; nền tối ở `html.dark`) |
| Chữ, nút, bố cục các tab | `index.html` |
| Cách hiển thị bảng, biểu đồ, xử lý | `app.js` |
| Dữ liệu mẫu khi chạy thử | `du-lieu-mau.js` |

Không sửa `lib/firebase.js` (thư viện, tạo từ `src/firebase-entry.js`) và `config.js` (kết nối Firebase).
Giữ nguyên các `id="..."` trong `index.html`, vì `app.js` dùng chúng.

## Chạy thử trên máy

Mở `index.html` bằng trình duyệt, hoặc dùng tiện ích Live Server của VS Code. Web chạy trên máy luôn có dải vàng
"CHẠY THỬ" ở trên cùng, và không đọc hay ghi dữ liệu thật của phòng. Ban đầu web dùng dữ liệu mẫu.

Muốn thử với bản sao dữ liệu thật:

1. Trên web của phòng, vào tab **Dữ liệu**, bấm **Tải bản sao lưu JSON**.
2. Trên bản chạy thử, bấm **Nạp bản sao dữ liệu thật** ở dải vàng rồi chọn file vừa tải.

Bản sao chỉ nằm trong trình duyệt đang dùng và không tự cập nhật. Muốn số liệu mới thì làm lại hai bước trên.
Không để file sao lưu trong thư mục này. File `.json` và `.csv` ở đây đã được git bỏ qua để tránh đưa nhầm lên mạng.

## Đưa lên web

Trong `index.html`, tăng số phiên bản ở dòng `phien-ban` và ở mọi chỗ `?v=` (ví dụ từ 7 lên 8), rồi thêm phiên bản đó vào đầu mục "Lịch sử cập nhật phiên bản" trong cùng file. Nếu quên, trình duyệt có thể ghép file mới với file cũ và web chạy sai. Sau đó commit rồi push lên nhánh `main`. Trang cập nhật sau vài phút. Không đưa dữ liệu công việc thật vào repository này, vì ai cũng xem được.
