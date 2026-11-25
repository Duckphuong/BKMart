# Kiểm tra lỗi retry và vòng đời checkout

Đây là kiểm tra **có chèn lỗi mạng/phản hồi có kiểm soát**, tách riêng khỏi [21 ảnh giao diện chạy transaction thật](report/screenshots/README.md). Kết quả ngày **13/11/2026 20:27, Asia/Ho_Chi_Minh**: [6 kiểm tra đều pass](browser-retry-regression-results.json).

Các sửa nhỏ được kiểm tra:

- Nút `Thử lại` của `ErrorBox` có `type="button"`. Trước đó nút nằm trong form checkout của phần voucher, nên browser có thể submit mua hàng khi người dùng chỉ định tải lại voucher.
- Checkout giữ requestId/body sau 401/403 để người dùng đăng nhập lại và kiểm tra yêu cầu ban đầu.
- Khi rời trang trước lúc POST trả về, callback vẫn xử lý dữ liệu recovery đã lưu nhưng không cập nhật UI hoặc điều hướng từ component đã unmount.
- Việc xóa recovery data đối chiếu requestId của phản hồi hoàn tất với requestId đang được lưu. Phản hồi cũ không thể xóa yêu cầu mới hơn dưới cùng khóa của người dùng.
- Giỏ hàng dùng một cờ chung khóa thao tác khi đang tải lại hoặc ghi thay đổi; handler cũng kiểm tra cờ. Việc này chặn người dùng PATCH khi GET refresh trước đó chưa hoàn tất và có thể ghi đè state mới. Phần này được kiểm tra bằng đọc luồng mã và build.

Script [browser-retry-regression.mjs](browser-retry-regression.mjs) dùng app/auth/cart/voucher API thật trên môi trường QA riêng. Các request checkout **luôn bị intercept trước network**, có thêm guard độc lập ở HTTP bridge; không tạo đơn hàng thật trong kiểm tra này.

| Kịch bản có kiểm soát | Kết quả |
| --- | --- |
| Form nhận hàng hợp lệ; GET voucher trả 503, bấm Thử lại, GET thực tế trả 200 | **0 POST checkout được phát sinh** |
| POST checkout được intercept và trả 401 | App đăng xuất; sessionStorage vẫn giữ nguyên body và requestId |
| Đăng nhập lại và bấm Kiểm tra yêu cầu đặt hàng | Body/key gửi lại giống hệt ban đầu; phản hồi 503 có kiểm soát vẫn giữ recovery data |
| Giữ POST đang chờ, về Giỏ hàng, sau đó trả 201 giả lập có ghi nhãn rõ trong script | Recovery data của yêu cầu hoàn tất được xóa, browser vẫn ở `/cart` |
| Sau khi rời trang, chèn recovery data của một yêu cầu mới rồi mới cho POST cũ trả 201 giả lập | Body/requestId mới vẫn được giữ nguyên; phản hồi của component cũ không xóa chúng |
| Đối chiếu số đơn thật trước/sau và cleanup | Số đơn buyer vẫn **2**; checkout POST được forward = **0**; dòng giỏ QA được xóa |

Lượt chạy có 4 POST checkout được intercept: 401, 503 và hai phản hồi 201 giả lập. Không dùng những phản hồi này để chứng minh transaction Oracle/Mongo; bằng chứng transaction nằm trong smoke, các thí nghiệm Topic 03 và ảnh chạy thật. Một lượt thử trước đó bị gián đoạn bởi backend QA đang được restart; lượt cuối chạy lại sau khi backend sẵn sàng và đã dọn dòng giỏ trong `finally`.

Chạy bằng cấu hình công cụ TEMP trong [browser-qa.md](browser-qa.md), khi backend QA `4001` và Vite `5174` đã sẵn sàng:

```powershell
$env:PLAYWRIGHT_CORE_PATH = Join-Path $env:TEMP 'bkmart-browser-qa/node_modules/playwright-core/index.mjs'
node docs/browser-retry-regression.mjs
```

Script dùng buyer/product ID đã ghi trong manifest chụp ảnh. Nó thêm một dòng giỏ mới cho sản phẩm fixture thứ hai rồi xóa trong `finally`; nếu dòng đó đã tồn tại, script dừng để giữ nguyên dữ liệu có trước. Token và mật khẩu không được ghi vào kết quả. Sau kiểm tra, browser/context và Vite thuộc lượt QA đã được dừng. [Frontend production build pass](browser-retry-build.txt) (92 modules), `git diff --check` sạch.
