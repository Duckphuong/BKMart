# F5–F7: thay đổi và cách kiểm tra

Tài liệu này là bản đối chiếu để đọc code và tự kiểm tra. Kết quả kiểm thử thực tế phải được ghi
riêng sau khi chạy; việc có test/script không đồng nghĩa test đã pass.

## Phạm vi và file

| Phần | File chính | Nội dung cần đối chiếu |
| --- | --- | --- |
| F5 | `backend/src/modules/cart/cart.{routes,controller,service,repository,schema}.js` | Một document/người; Mongo `$push`, `$pull`, `$set` với `arrayFilters`; cập nhật nguyên tử để tránh trùng món khi hai request cùng thêm; giá/tồn kho từ Oracle |
| F5 UI | `frontend/src/pages/buyer/CartPage.jsx`, `frontend/src/layouts/Header.jsx` | Nhóm shop, chọn món, chỉnh lượng, lỗi tồn kho, số món ở `.cart-count` |
| F6/F7 | `backend/src/modules/orders/` | Validation, phân quyền, checkout, voucher, đơn mua, hủy đơn và tiến trình seller |
| Đăng ký API | `backend/src/app.js` | `/api/orders`, `/api/seller/orders`, `/api/vouchers` |
| Lưu vết checkout | `database/oracle/13_checkout_requests.sql` | Key `(buyer_id, checkout_id)`, hash nội dung, snapshot giỏ, response và cờ dọn Mongo |
| UI mua hàng | `frontend/src/pages/buyer/CheckoutPage.jsx`, `OrdersPage.jsx` | Thông tin giao hàng, voucher, payment, hiển thị đơn/lỗi, chỉ hủy khi PENDING |
| UI seller | `frontend/src/pages/seller/SellerOrdersPage.jsx` | Lọc đơn của shop, chỉ cho chuyển sang trạng thái kế tiếp |
| Smoke | `backend/scripts/smoke-test.js`, `order-smoke.js` | Luồng API và đối chiếu trạng thái thật trong Oracle/Mongo |
| Topic 03 | `topics/03-transaction/`, `topics/_tools/run-topic.mjs` | Atomicity, SAVEPOINT, durability, Mongo transaction/embedding, write concern và benchmark |
| API/báo cáo | `docs/api/BKMart.postman_collection.json`, `backend/README.md`, `docs/report/ch4-application.md` | Ví dụ request, kiến trúc, truy vấn, bằng chứng cần thu |

Không reset database đang có chỉ để chạy phần mới. Migration thêm bảng riêng; schema/seed đầy đủ
là quy trình khác. Các thay đổi xóa Topic khác đã có sẵn trong working tree không thuộc F5–F7.

## Checkout đi qua hai database như thế nào

1. Client tạo UUID `requestId`, giữ nguyên nội dung và UUID đó khi retry một lần đặt hàng.
2. Backend xác thực token, validate địa chỉ/số điện thoại/payment/voucher và lấy user từ token.
3. Trong Oracle transaction, khóa buyer để tuần tự hóa checkout cùng người; kiểm tra key đã có.
   Nếu key và hash trùng thì trả kết quả đã lưu; nội dung khác với cùng key trả 409.
4. Đối soát các lần dọn giỏ trước còn chờ, đọc snapshot Mongo của các món đang chọn. Giá/shop
   phải đọc lại từ Oracle. Client không quyết định giá hay tổng tiền.
5. Nhóm món theo shop. Với tất cả shop trên **cùng một connection Oracle**, tạo đơn/items,
   giảm kho có điều kiện, tăng lượt voucher hợp lệ và tạo payment. Không COMMIT riêng từng shop.
6. Một món không đủ hàng hoặc voucher không hợp lệ làm throw lỗi; helper rollback toàn bộ
   Oracle transaction. Giỏ chưa bị xóa nên vẫn còn lựa chọn để sửa.
7. Lưu kết quả/snapshot cleanup trong `CHECKOUT_REQUESTS` rồi COMMIT Oracle.
8. Chỉ sau COMMIT mới `$pull` các dòng giỏ đúng snapshot/revision. Mongo lỗi thì trả thành công
   kèm `cartCleanupPending`; retry cùng key hoặc tiến trình đối soát sẽ dọn lại. Dòng giỏ người
   dùng đã sửa có revision khác sẽ được giữ lại.

Đây là đối soát có lưu vết giữa hai DB; không phải distributed ACID transaction. Có cửa sổ sau
COMMIT mà đơn đã tồn tại nhưng giỏ chưa dọn. UUID ngăn retry tạo đơn trùng, bản ghi cleanup giúp
khôi phục sau khi backend restart. Khi thấy thông báo chờ dọn giỏ, kiểm tra đơn đã tạo và retry
đúng key; không tự tạo một lần đặt hàng mới cho cùng lựa chọn.

## Hủy và chuyển trạng thái

Transaction checkout được điều phối bằng Node `withTransaction`/`exec(conn, ...)`, nên không
cần procedure `sp_place_order`. File SQL mới `13_checkout_requests.sql` chỉ là migration bổ sung,
chạy riêng trước ứng dụng; không chạy DDL trong transaction đặt hàng. Mọi lời gọi repository
trong checkout, kể cả đối soát giỏ trước khi mua, dùng cùng connection để tránh cạn pool.
Các tích lũy phần trăm voucher dùng số nguyên `BigInt` trước khi chia và làm tròn xuống, tránh
sai lệch một đồng ở tổng tiền lớn; client chỉ hiển thị ước tính, server quyết định giá cuối.

Buyer chỉ xem/hủy đơn có `buyer_id` của mình. Seller chỉ sửa đơn thuộc shop do user trong token
sở hữu; backend tra owner hiện tại trong Oracle. Gửi ID shop/người khác không cấp thêm quyền.
Đơn `PENDING` bị hủy trong transaction
khóa dòng đơn, đổi `CANCELLED`, hoàn `stock`, giảm `sold_count`, hoàn `used_count` của voucher,
và cập nhật trạng thái payment. Hai lần hủy đồng thời không hoàn hai lần.

Seller chỉ đi theo chuỗi `PENDING → CONFIRMED → SHIPPING → DELIVERED`. Hủy và xác nhận cùng
lúc được tuần tự hóa bằng khóa đơn; bên chạy sau phải kiểm tra trạng thái mới. Người mua không
hủy được đơn đã xác nhận. Các trạng thái thanh toán hiện là ghi sổ nội bộ: chưa có API ngân hàng
hay ví điện tử thu/hoàn tiền thực.

## Chạy kiểm tra

Từ thư mục gốc, với Docker và dependencies đã cài:

```powershell
npm install
npm run db:up
docker compose ps
npm run db:migrate
npm run dev:backend
```

Mở terminal thứ hai:

```powershell
npm run smoke
node backend/scripts/order-smoke.js
npm run test:orders
npm run smoke:recovery
npm run topic -- 03-transaction
npm run build -w frontend
```

Nếu database mới hoàn toàn, tạo schema và seed theo README gốc trước migration. `npm run
db:schema`/`db:reset` xóa dữ liệu, không dùng cho database cần giữ. Smoke tổng kiểm tra cả các
chức năng đã có và phụ thuộc seed của nhóm. Smoke F6/F7 riêng chỉ cần schema/migration, backend
và hai DB; nó tạo user/shop/category/product/voucher riêng rồi xóa fixture trong `finally`.
Nếu tiến trình bị kill cứng, `finally` không thể chạy: tìm fixture có tên/email chứa `Order Smoke`
và hậu tố lượt chạy trong log, đối chiếu ID trước khi dọn thủ công.

| Kiểm tra trong `order-smoke.js` | Điều kiện để pass |
| --- | --- |
| Checkout 2 shop | Có đúng 2 đơn, 2 item, 2 payment; đúng tiền, tồn kho và lượt voucher; giỏ đã dọn |
| Idempotency | Cùng key/nội dung trả lại cùng ID; cùng key/nội dung khác trả 409; không đổi DB |
| Checkout hết hàng shop sau | 409 có ID món lỗi; số đơn/item/payment và kho/voucher shop trước không đổi; giỏ còn nguyên |
| Hủy PENDING | Kho và voucher trở về đúng giá trị trước checkout; hủy lặp không hoàn thêm |
| Phân quyền | Buyer khác không đọc đơn; seller khác không sửa được |
| Tiến trình seller | Không nhảy bước; chuyển lần lượt thành công; đơn CONFIRMED không hủy được |
| Tranh món cuối | Hai buyer cùng mua: đúng một thành công; kho bằng 0, chỉ một order_item |
| Cùng key đồng thời | Hai request cùng key trả cùng đơn; chỉ trừ kho một lần |
| Dọn fixture | Xóa dữ liệu của chính lượt chạy theo ID trong cả hai DB |

Phần out-of-stock đối chiếu dữ liệu sau lỗi thực sự; không chỉ kiểm tra status HTTP. Không dùng
mock để tuyên bố transaction thật đã pass. Topic 03 còn có thí nghiệm chủ động gây lỗi giữa các
bước DML để thấy khác biệt với autocommit. Đọc README của Topic trước thí nghiệm restart/kill.

## Tự kiểm tra giao diện

1. Đăng nhập buyer, thêm sản phẩm của hai shop, mở `/cart`. Kiểm tra tên shop, số lượng, badge.
2. Bỏ chọn một món rồi chọn lại; tăng số lượng vượt tồn kho phải báo lỗi, không âm kho.
3. Nhấn mua, nhập địa chỉ, chọn payment/voucher đúng shop, đặt hàng. `/orders` phải có hai đơn.
4. Đăng nhập từng seller trong phiên riêng và mở `/seller/orders`: mỗi seller chỉ thấy đơn của mình.
5. Hủy một đơn PENDING bằng buyer; kiểm tra tồn kho và `used_count` đã hoàn. Đơn còn lại cho
   seller lần lượt xác nhận/giao hàng/hoàn tất; buyer thấy trạng thái và có thể sang trang đánh giá.
6. Làm thử lỗi hết hàng bằng sản phẩm demo riêng: cho buyer thêm hai món, seller giảm tồn kho
   một món về 0 trước checkout. Kết quả phải nêu đúng món, không tạo đơn ở shop còn lại.
7. Tắt mạng trình duyệt sau khi gửi yêu cầu để mô phỏng response thất lạc, nối lại và retry cùng
   nội dung/key; kiểm tra ID đơn không đổi. Không dùng `docker kill` lên DB chia sẻ để thử UI.

## Postman, ảnh và review

Collection định nghĩa 52 request, phủ mọi endpoint đã đăng ký và ví dụ body có biến `{{token}}`.
Chạy từ folder `00` để token/ID/UUID được lưu đúng thứ tự. Sửa biến account/password nếu seed
khác mặc định. Collection giữ dữ liệu demo làm bằng chứng, ẩn sản phẩm sau khi chạy. Mặc định
51 request được gửi, backup POST bị bỏ qua bằng `pm.execution.skipRequest()` vì `runBackup=false`.
Module admin dùng tên container backup cố định; chỉ bật biến đó khi đã xác nhận đúng container
muốn sao lưu. Smoke dùng fixture dọn tự động nên phù hợp kiểm tra lặp lại.

Đã thu [21 ảnh và manifest đối chiếu](report/screenshots/README.md), gồm desktop/mobile, lỗi tồn
kho, hai đơn, hủy đơn và xử lý seller. Thành viên vẫn cần xác nhận tên và phần đóng góp của mình.
PR phải được người khác review thực tế để đạt tiêu chí nghiệm thu đó.

## Trạng thái xác minh ngày 13/11/2026

Đã chạy smoke đầy đủ, Newman, kiểm thử backend/parser, hồi quy trình duyệt, recovery sau commit
và Topic 03 trên database riêng. Topic 03 hiện có sáu nhóm benchmark, mỗi nhóm 1.000 lượt.
Số test, kết quả, thời điểm và log chuẩn được giữ tại
[`verification/README.md`](verification/README.md) để tránh lệch giữa các bản tóm tắt.

Log, cấu hình môi trường kiểm tra và các giới hạn còn lại nằm ở
[`verification/README.md`](verification/README.md). Các lỗi tìm thấy trong lượt rà soát và bản sửa
được ghi ở [code-smell-review.md](code-smell-review.md). PR hiện có là [#3](https://github.com/Duckphuong/BKMart/pull/3);
phần triển khai lần này còn ở working tree, chưa tự commit/push. Chưa có human review cho phần
thay đổi mới; không đánh dấu tiêu chí review PR là hoàn tất.

Tài liệu kỹ thuật đối chiếu: [node-oracledb transaction management](https://node-oracledb.readthedocs.io/en/v6.4.0/user_guide/txn_management.html),
[MongoDB atomicity and transactions](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/),
[MongoDB write concern](https://www.mongodb.com/docs/manual/reference/write-concern/).
