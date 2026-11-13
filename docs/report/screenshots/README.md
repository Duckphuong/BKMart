# Ảnh chạy thực tế BKMart

Ảnh chụp bằng Chrome headless 157.0.8103.78, giao diện 1440×1000 và mobile 390×844, ngày **13/11/2026 khoảng 20:01–20:08, Asia/Ho_Chi_Minh**. Toàn bộ dữ liệu ứng dụng đến từ Oracle/MongoDB thật của môi trường QA riêng. Không dùng API giả hoặc dữ liệu dựng cho ảnh.

- Frontend: `http://localhost:5174`; backend: `http://localhost:4001/api`.
- Oracle: container `bkmart-verify-oracle`, host port `1522`, service `FREEPDB1`.
- MongoDB: container `bkmart-verify-mongo`, host port `27018`, database `bkmart_verify_f5f7`.
- [qa-results.json](qa-results.json) ghi các kiểm tra, ID fixture và kết quả cuối cùng: `status: passed`, `browserErrors: []`.
- Ảnh F5–F7 dùng HTTP trực tiếp trong browser. Lượt chụp admin cuối dùng Playwright route chuyển tiếp HTTP qua Node tới đúng Vite/API vì Chrome trên máy QA đôi lúc báo `ERR_NETWORK_ACCESS_DENIED`. Nội dung phản hồi được chuyển nguyên trạng; không thay dữ liệu hoặc tắt bảo mật trình duyệt.
- Một số ảnh sản phẩm từ URL ngoài không tải được khi chụp; khung, tên, giá, tồn kho và thao tác ứng dụng vẫn là giao diện thật.
- Ảnh `16` đã che dòng lệnh mẫu có mật khẩu demo. Không thực hiện backup, restore hoặc thay đổi cấu hình admin.

| Ảnh | Nội dung và cách kiểm tra |
| --- | --- |
| [01-home.png](01-home.png) | Trang chủ hiển thị danh mục/sản phẩm thật. |
| [02-search.png](02-search.png) | F3: lọc còn hàng, sắp xếp giá tăng dần. |
| [03-product-details.png](03-product-details.png) | F4/F7: chi tiết sản phẩm và form đánh giá sau khi đơn được giao. Không gửi đánh giá. |
| [04-cart-two-shops.png](04-cart-two-shops.png) | F5: hai shop, hai sản phẩm, ba đơn vị; badge giỏ hàng bằng 3. |
| [05-checkout-two-shops.png](05-checkout-two-shops.png) | F6: địa chỉ nhận, voucher từng shop, COD, tổng dự kiến 820.000đ, hai đơn. |
| [06-buyer-orders-success.png](06-buyer-orders-success.png) | F6/F7: hai đơn PENDING sau checkout thành công; API giỏ hàng xác nhận còn 0 món. |
| [07-order-detail.png](07-order-detail.png) | F7: chi tiết đơn, snapshot giá và thông tin thanh toán/nhận hàng. |
| [08-cancel-confirmation.png](08-cancel-confirmation.png) | F7: hộp xác nhận hủy đơn PENDING. |
| [09-buyer-orders-cancelled.png](09-buyer-orders-cancelled.png) | F7: shop thứ hai CANCELLED, shop thứ nhất vẫn được xử lý độc lập. |
| [10-seller-orders-pending.png](10-seller-orders-pending.png) | F7 seller: đơn mới xuất hiện đúng shop và có nút xác nhận. |
| [11-seller-orders-delivered.png](11-seller-orders-delivered.png) | F7 seller: sau CONFIRMED → SHIPPING → DELIVERED, COD chuyển PAID. |
| [12-seller-products.png](12-seller-products.png) | F1: danh sách sản phẩm, tồn kho, trạng thái. |
| [13-seller-product-form.png](13-seller-product-form.png) | F1: form sửa sản phẩm và thuộc tính MongoDB; không lưu thay đổi. |
| [14-admin-categories.png](14-admin-categories.png) | F2 admin: cây danh mục, chỉ xem. |
| [15-admin-shops.png](15-admin-shops.png) | F2 admin: danh sách shop và thống kê, không khóa shop. |
| [16-admin-storage.png](16-admin-storage.png) | Admin: dung lượng thật, lịch sử backup, form Flashback Query; không chạy backup/restore. |
| [17-account.png](17-account.png) | F0: tài khoản QA đã đăng nhập; không có token hoặc mật khẩu. |
| [18-mobile-cart.png](18-mobile-cart.png) | F5 tại 390px, kiểm tra không tràn ngang. |
| [19-mobile-checkout.png](19-mobile-checkout.png) | F6 tại 390px, kiểm tra không tràn ngang. |
| [20-checkout-stock-error.png](20-checkout-stock-error.png) | F6: đổi tồn kho shop thứ hai về 0 sau khi mở checkout; UI báo 409. API xác nhận 0 đơn của buyer và kho shop đầu giữ nguyên 5. |
| [21-topic03-atomicity.png](21-topic03-atomicity.png) | Trình xem HTML từ hai file log transaction đã chạy thật, ghi rõ đây không phải ảnh terminal. [Mã HTML chứa nguyên văn log](21-topic03-atomicity.html). |

Fixture được giữ trong database QA để đối chiếu ảnh, không nằm trong database làm việc chính:

| Đối tượng | ID / kết quả cuối |
| --- | --- |
| Buyer QA | `572` |
| Sản phẩm shop 1 | `2017`: ban đầu 5, mua 2, còn **3**, sold_count = **2** |
| Sản phẩm shop 2 | `2018`: ban đầu 5, mua 1 rồi hủy, còn **5**, sold_count = **0** |
| Checkout | `f8c5088f-2af7-49ae-aabc-b3a9cb99d01f` |
| Đơn shop 1 | `5023`: **DELIVERED**, payment **PAID** |
| Đơn shop 2 | `5024`: **CANCELLED**, payment **FAILED** |

Lượt chụp dùng cùng một fixture qua các phiên browser tiếp tục sau khi sửa bộ kiểm tra chờ render và chuẩn hóa `shop.id` của API sản phẩm. Các lỗi đó thuộc script QA; các bước checkout/hủy/giao không bị thực hiện lặp. Xem [hướng dẫn chạy lại](../../browser-qa.md).
