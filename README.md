# Tool Hỗ Trợ Đăng Bài Nhóm Facebook (Chrome Extension + Bản Dòng Lệnh)

Thư mục này có **2 phiên bản** cho bạn chọn tuỳ nhu cầu:

---

## Cách 1: Chrome Extension Side Panel (Khuyên dùng — chạy ngay trên Chrome hằng ngày)

Cài trực tiếp vào trình duyệt Chrome đang đăng nhập sẵn Facebook, không cần mở profile riêng hay chạy lệnh Node.js.

### Cài đặt nhanh (~5 giây)
1. Bấm đúp chạy **`cai_extension.bat`** (tự copy đường dẫn thư mục `chrome_extension` vào clipboard và mở `chrome://extensions`).
2. Trên trang `chrome://extensions`:
   - Bật **Chế độ dành cho nhà phát triển** (góc trên bên phải).
   - Bấm **Tải tiện ích đã giải nén** (*Load unpacked*).
   - Dán đường dẫn đã copy (`Ctrl + V`) → chọn thư mục `chrome_extension`.
3. Bấm biểu tượng mảnh ghép góc trên phải Chrome → ghim **Trợ Lý Đăng Bài Nhóm Facebook** → bấm vào icon để mở bảng **Side Panel** bên phải.

### Tính năng nổi bật của Chrome Extension
- **Giữ nguyên định dạng bài viết**: Hỗ trợ đầy đủ emoji (`🚘`, `🔥`, `📌`, `✅`, `🚗`), dấu gạch ngang (`–`), gạch đầu dòng (`- `), khoảng trống giữa các đoạn (`\n\n`) và **spintax tuỳ chọn** (`{Chào anh em|Chào cả nhà}`).
- **Kéo thả nhiều ảnh / video**: Lưu trực tiếp trong IndexedDB của Chrome — chọn 1 lần dùng cho cả danh sách nhóm và các đợt sau.
- **2 chế độ đăng linh hoạt**:
  - **Hỗ trợ (Bán tự động — Khuyên dùng)**: Tự mở từng nhóm trên **1 tab duy nhất**, chuyển tab Thảo luận (nếu là nhóm Mua bán), lướt cuộn nhẹ, điền sẵn bài + tải ảnh xong **dừng lại cho bạn kiểm tra và tự tay bấm Đăng**.
  - **Tự động chậm rãi**: Có lướt cuộn nhẹ tự nhiên trước khi đăng (5–12 giây), giãn cách ngẫu nhiên (mặc định 180–360 giây), nghỉ dài sau mỗi N bài thành công, tự dừng ngay khi gặp cảnh báo/xác minh.
- **Chống đăng trùng & Xuất báo cáo CSV**: Lưu lịch sử nhóm đã đăng và xuất file CSV mở được bằng Excel.
- **Đồng bộ từ Bot Telegram (không cần server)**:
  1. Nhắn `/newbot` cho `@BotFather` trên Telegram để tạo bot và lấy **Bot Token**.
  2. Mở tab **2. Nhóm & Cài đặt** trong Side Panel → dán **Bot Token** → bấm **Kiểm tra** → bật **Bật nhận link nhóm từ Bot Telegram**.
  3. Nhắn `/id` cho bot của bạn để lấy **Chat ID** và dán vào ô **Chat ID được phép** (chỉ nhận tin từ đúng tài khoản của bạn).
  4. Từ đó, bạn chỉ cần nhắn trực tiếp 1 hoặc nhiều link nhóm (`facebook.com/groups/...`) cho bot trên điện thoại — Extension tự lọc trùng, thêm vào danh sách và nhắn lại xác nhận. Ngoài ra hỗ trợ `/list` (xem số nhóm) và `/post <nội dung>` (cập nhật nội dung bài viết).

*(Lưu ý: Nếu bạn đã cài bản cũ trước đó, hãy vào `chrome://extensions` và bấm nút **Tải lại / Reload** trên Extension để nạp quyền đồng bộ Telegram mới.)*

---

## Cách 2: Bản dòng lệnh Node.js + Playwright (`post.txt`, `groups.txt`, `images/`)

Phù hợp nếu bạn thích quản lý bài viết và ảnh bằng thư mục file trên ổ cứng:

1. Sửa `post.txt`, dán link nhóm vào `groups.txt`, bỏ ảnh vào thư mục `images/`.
2. Chạy **`mo_chrome.bat`** để mở Chrome kèm cổng kết nối nội bộ (`127.0.0.1:9222`) và đăng nhập Facebook 1 lần.
3. Chạy **`chay_thu.bat`** để test trước (không bấm Đăng), sau đó chạy **`chay_tool.bat`** để đăng thật.

Các tuỳ chọn mở rộng:
```powershell
node src/index.js --dry-run
node src/index.js --limit 3
node src/index.js --force
node src/index.js --reset-history
node src/index.js --delay-min 180 --delay-max 360
```
