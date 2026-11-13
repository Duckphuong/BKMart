# Rà soát code smell F5–F7 và Topic 03

Ngày kiểm tra: 13/11/2026, giờ Việt Nam. Phạm vi là phần triển khai trong phiên này và các helper
chung mà nó sử dụng. Đây là review kỹ thuật của agent, không phải human review trên PR.

Hai tài liệu người dùng gửi được dùng để đối chiếu phân công: `Phân công BTL BKMart.html` và
`viec-tung-thanh-vien.html` trong thư mục Downloads. Các chỉ dẫn trong tài liệu là ngữ cảnh tham
chiếu; yêu cầu trực tiếp của người dùng quyết định phạm vi thực hiện. Việc của TV3 vẫn là F5/F6/F7,
Topic 03, tài liệu API và Chương 4. Không tự merge PR hoặc nhận thay phần của thành viên khác.

## Phát hiện và bản sửa

| Mức | Phát hiện cụ thể | Cách sửa và chỗ đối chiếu |
| --- | --- | --- |
| P1 | Nút retry voucher nằm trong checkout form, thiếu `type`, nên click có thể submit đơn ngoài ý muốn | `frontend/src/components/States.jsx`: retry dùng `type="button"`; browser regression chủ động gây voucher 503 và chặn mọi checkout POST trước network để kiểm tra số POST bằng 0 |
| P2 | Response GET giỏ cũ có thể ghi đè PATCH mới nếu tiếp tục chỉnh trong lúc reload sau DELETE | `CartPage.jsx`: cờ chung `loading || busy` chặn control và handler thay đổi/checkout đến khi reload hoàn tất |
| P2 | Retry sau lỗi mạng rồi gặp 401/403 làm mất UUID/body đã lưu | `CheckoutPage.jsx`: giữ nguyên attempt khi lỗi xác thực, cho phép đăng nhập lại rồi kiểm tra cùng yêu cầu |
| P2 | Checkout chậm hoàn tất sau khi rời trang vẫn redirect/toast ngoài ngữ cảnh | `CheckoutPage.jsx`: kiểm tra component/session hiện tại trước cập nhật UI; kết quả thành công vẫn dọn key đã gửi trong storage |
| P2 | Response cũ sau unmount có thể xóa key của một lần checkout mới | Xóa attempt theo requestId của lần vừa hoàn tất, không xóa vô điều kiện key đang được dùng; có regression giữ key mới |
| P2 | Giỏ đủ lớn làm JSON bind chuỗi của `JSON_TABLE` vượt giới hạn, hydration lỗi `ORA-01460` | `cart.repository.js`: bind danh sách ID bằng CLOB; đã đối chiếu bằng truy vấn 12.000 ID thật |
| P2 | Rollback hoặc release lỗi có thể che lỗi hết hàng gốc; release lỗi sau COMMIT biến thành thông báo checkout thất bại | `db/oracle.js`: giữ lỗi nghiệp vụ/commit gốc, log lỗi phụ; kết quả đã COMMIT vẫn được trả. Sáu test riêng kiểm tra helper thật với driver giả |
| P2 | Mongo socket/queue không có giới hạn có thể giữ khóa buyer và connection Oracle quá lâu | `config/env.js`, `db/mongo.js`, `cart-cleanup.repository.js`: timeout theo từng giai đoạn; cleanup có `maxTimeMS`/write-concern timeout. Có cấu hình mẫu trong `.env.example` |
| P2 | Launcher topic cũ nhận `--check` nhưng bỏ qua cờ và chạy script thật | `topics/_tools/topic-options.mjs`: từ chối cờ không được hỗ trợ trước khi chạy script; Topic 03 mới hỗ trợ `--check` |
| P2 | `--runs=0`/quá lớn bị phát hiện sau setup, đã thay đổi fixture dù đối số sai | Cùng preflight validator: kiểm tra tất cả đối số trước I/O/DB; kiểm thử bảo toàn file kết quả cũ khi CLI bị từ chối |
| P2 | `--check` import module Mongo có thể chạy top-level code; đóng Oracle lỗi làm bỏ qua đóng Mongo | Compile JS bằng `vm.Script` mà không thực thi; đóng cả hai DB bằng `allSettled`, giữ lỗi chính và ghi nhận lỗi cleanup |
| Bảo trì | Service chứa câu lệnh Mongo và biểu thức `$pull`; migration/topic lặp parser SQL; topic thay đổi cấu hình driver toàn cục | Tách `cart-cleanup.repository.js`; dùng chung pure parser `database/sql-script.mjs`; đặt Oracle `outFormat` theo từng truy vấn |
| Kiểm thử | Smoke cũ cố định seller có đúng 40 sản phẩm, nên thất bại khi có thêm sản phẩm QA hợp lệ | Giữ fixture ảnh; đối chiếu summary/pagination với `COUNT(*)` Oracle độc lập thay vì sửa dữ liệu để chiều theo test |

P1 là hành vi có thể đặt hàng ngoài ý muốn; P2 là lỗi cần sửa nhưng có điều kiện kích hoạt cụ thể.
Không đổi nghiệp vụ chỉ để giảm số dòng. Checkout vẫn điều phối toàn bộ shop trong một transaction;
buyer/seller dùng chung component danh sách vì cấu trúc hiển thị tương đồng và các quyền vẫn được
kiểm tra ở backend. Không thêm GROUP BY chỉ để làm đủ loại truy vấn: tài liệu xác định c = Update,
e = điều kiện kết hợp, f = JOIN; các query F7 hiện có đáp ứng đúng ba loại này.

## Đối chiếu yêu cầu và giới hạn

- Node service được tài liệu cho phép thay cho `sp_place_order`; migration SQL được chạy riêng,
  không đưa DDL vào transaction checkout.
- SAVEPOINT trong demo có thể bỏ voucher lỗi và giữ đơn giá gốc. API thật trả lỗi voucher để buyer
  xác nhận lại giá; hai chính sách được giải thích riêng.
- Tài liệu phân công cũ còn nhắc undo/redo, statement rollback, autonomous transaction và phép đo
  nhúng order_items. Topic 03 bổ sung giải thích và benchmark embedding riêng; phép đo này không
  được dùng để tuyên bố trừ kho ở document khác là atomic khi không có transaction.
- BANK/EWALLET là ghi sổ demo, phí vận chuyển bằng 0; chưa có cổng thu/hoàn tiền bên ngoài.
- Backup POST của module admin dùng container cố định; collection bỏ qua mặc định và ghi rõ khi
  muốn bật. Không tuyên bố đã kiểm chứng backup SUCCESS.
- Bản ghi cleanup giữ snapshot nhận hàng/giỏ để phục hồi. Nếu triển khai thật cần chính sách lưu
  giữ dữ liệu và vận hành hàng đợi phù hợp; bài tập hiện giữ chúng để đối chiếu retry.

Kết quả chạy và log cuối cùng ở [verification/README.md](verification/README.md), ảnh thật ở
[report/screenshots/README.md](report/screenshots/README.md). File
[pr-f5-f7.md](pr-f5-f7.md) chuẩn bị mô tả thay đổi để review. PR #3 hiện chưa nhận phần thay đổi mới
và chưa có human review; không đánh dấu tiêu chí này là hoàn tất.

Sau sửa: smoke 53/53, backend 21/21, parser/preflight 10/10, browser retry 6/6, recovery 7/7
và build frontend đạt. Recovery cuối dùng source read-only trong Node container và DB QA thật
để tránh lỗi TCP Windows; log lỗi môi trường vẫn được giữ riêng. Topic runner đã chạy trọn 7 script
và 6 nhóm × 1.000 lượt. Kiểm tra cuối 114 link file trong tài liệu không có đường dẫn thiếu.
