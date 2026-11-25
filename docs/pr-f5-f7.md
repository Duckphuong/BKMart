Giỏ hàng có thể thanh toán các món đã chọn từ nhiều shop; mỗi shop nhận một đơn và mọi thay đổi
đơn/items/kho/payment/voucher được commit cùng nhau trong Oracle. Khi món ở shop sau hết hàng,
toàn bộ checkout rollback và giỏ được giữ nguyên. Buyer chỉ hủy được PENDING; seller chỉ tiến
PENDING → CONFIRMED → SHIPPING → DELIVERED trên đơn thuộc shop mình.

Checkout lưu UUID/hash và kết quả trong CHECKOUT_REQUESTS để retry trả cùng đơn. Sau Oracle commit
mới dọn các revision đã mua trong Mongo; worker và lệnh đối soát phục hồi cleanup còn chờ. Bổ sung
migration không reset dữ liệu, UI checkout/đơn mua/đơn seller, Postman, Topic 03 và Chương 4.

Đã xác minh trên database kiểm thử riêng:

- Smoke đầy đủ: 53 pass, 0 fail; kiểm tra hai shop, rollback sau thay đổi shop đầu, hoàn voucher/kho,
  tranh món cuối, retry đồng thời và quyền truy cập.
- Backend: 21 test pass (15 orchestration + 6 helper Oracle); parser/preflight: 10 pass.
  Recovery trên DB thật với exception được tiêm tại cleanup: 7 pass.
- Newman: 51 HTTP request, 54 assertion, 0 fail; backup POST được skip rõ ràng do container cố định.
- Frontend production build đạt; 6 browser regression pass và 21 ảnh UI đã có manifest.
  Topic 03 chạy đủ 7 script DB và 6 nhóm benchmark × 1.000 lượt, cùng bằng chứng crash đã lưu.

Chạy `npm run db:migrate` trước khi bật API trên DB hiện có. BANK/EWALLET chưa kết nối cổng thu tiền;
phí vận chuyển demo bằng 0. Mongo/Oracle không có distributed ACID transaction; cleanup có thể
hoàn tất sau response. Xem [hướng dẫn triển khai](implementation-f5-f7.md) và
[log xác minh](verification/README.md) để kiểm tra độc lập.

Nội dung này được chuẩn bị cho PR hiện tại; chưa thay thế review của thành viên khác.
