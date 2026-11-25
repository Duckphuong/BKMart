# Chương 4. Ứng dụng BKMart

## 4.1. Mục đích và phân công

BKMart minh họa một ứng dụng thương mại điện tử dùng Oracle cho dữ liệu giao dịch và MongoDB cho
dữ liệu linh hoạt. Người mua tìm sản phẩm, xem đánh giá, thêm giỏ, đặt hàng và theo dõi đơn. Người bán
quản lý sản phẩm, xử lý đơn của shop. Quản trị viên quản lý danh mục, shop, thống kê và sao lưu.

| Thành viên/phần | Chức năng | Bằng chứng cần nộp |
| --- | --- | --- |
| TV1 | F1 sản phẩm seller; F2 danh mục/shop; màn hình storage/backup | Tên người thực hiện, ảnh và mô tả thao tác |
| TV2 | F3 tìm kiếm/lọc; F4 chi tiết/review; benchmark dùng chung | Tên người thực hiện, ảnh tìm kiếm/chi tiết/review và kết quả truy vấn |
| TV3 | F5 giỏ; F6 checkout; F7 đơn mua/xử lý đơn; Topic 03 | Tên người thực hiện, ảnh luồng hai shop, rollback, hủy đơn và tiến trình seller |
| TV4 | Phần được nhóm phân công còn lại | Bổ sung chức năng thực tế cùng ảnh và mô tả của thành viên |

Tên thành viên và xác nhận PR review chưa được cung cấp. Phần 4.6 liên kết ảnh thực tế đã thu
trong môi trường QA; không tự gán ảnh do agent chụp thành đóng góp của một thành viên cụ thể.

## 4.2. Kiến trúc

```mermaid
flowchart LR
  Browser[Trình duyệt React + Vite] -->|HTTP /api + JWT| Express[Express 5]
  Express --> Routes[Routes + Zod + Auth]
  Routes --> Controller[Controller]
  Controller --> Service[Service: nghiệp vụ + transaction]
  Service --> Repository[Repository: SQL và Mongo commands]
  Repository -->|Pool oracledb / một connection mỗi transaction| Oracle[(Oracle: users, shops, products, vouchers, orders, items, payments, checkout_requests)]
  Repository -->|MongoClient / replica set rs0| Mongo[(MongoDB: details, reviews, carts, logs)]
  Worker[Đối soát dọn giỏ] --> Oracle
  Worker --> Mongo
```

Validation được thực hiện trước service. `req.user` do JWT xác định; các ID chủ sở hữu không nhận
từ body. Repository dùng bind variables và các trường Mongo đã validate. Giao diện dùng API client
chung để gắn Bearer token và chuyển lỗi API thành thông báo.

Docker Compose khai báo Oracle Free và MongoDB replica set một node, mỗi DB có volume riêng.
Replica set một node cho phép Mongo transaction, nhưng không cung cấp dự phòng khi máy/node hỏng.

## 4.3. ERD và schema MongoDB

```mermaid
erDiagram
  USERS ||--o| SHOPS : owns
  USERS ||--o{ ORDERS : buys
  USERS ||--o{ CHECKOUT_REQUESTS : retries
  SHOPS ||--o{ PRODUCTS : sells
  SHOPS ||--o{ ORDERS : receives
  SHOPS o|--o{ VOUCHERS : scopes
  CATEGORIES o|--o{ CATEGORIES : parent
  CATEGORIES ||--o{ PRODUCTS : classifies
  VOUCHERS o|--o{ ORDERS : discounts
  ORDERS ||--|{ ORDER_ITEMS : contains
  PRODUCTS ||--o{ ORDER_ITEMS : snapshots
  ORDERS ||--|| PAYMENTS : payment
  PRODUCTS ||--o{ FLASH_SALES : offers
  FLASH_SALES o|--o{ ORDER_ITEMS : optional
  FLASH_SALES ||--o{ FLASH_SALE_PURCHASES : limits
  USERS ||--o{ FLASH_SALE_PURCHASES : participates
  ORDERS ||--o{ FLASH_SALE_PURCHASES : links
```

`ORDER_ITEMS` có khóa `(order_id, product_id)`, lưu tên/giá tại lúc mua. Các `CHECK` ràng buộc
stock không âm, quantity dương, tổng tiền khớp và trạng thái đúng tập giá trị. `PAYMENTS.order_id`
là unique. `CHECKOUT_REQUESTS` có khóa `(buyer_id, checkout_id)` và hash nội dung chống tái sử dụng
key cho yêu cầu khác; JSON snapshot và response hỗ trợ retry/đối soát sau restart.

| Collection | Ví dụ trường chính | Quan hệ và lý do |
| --- | --- | --- |
| `product_details` | `productId`, `shopId`, `description`, `attributes`, `images`, `variants`, `tags`, `updatedAt` | Unique `productId`; thuộc tính tùy ngành hàng; ID tham chiếu Oracle |
| `reviews` | `productId`, `orderId`, `userId`, `rating`, `comment`, `createdAt` | Unique `(orderId, productId)`; tách riêng do số review tăng liên tục |
| `carts` | `userId`, `items[{productId,shopId,quantity,selected,addedAt,revision}]`, `updatedAt` | Unique `userId`; items nhúng để thay đổi một giỏ bằng single-document atomic update; revision phục vụ cleanup có điều kiện |
| `activity_logs` | `userId`, `action`, `meta`, `at` | Metadata linh hoạt, nhật ký thao tác |
| `backup_logs` | `type`, `status`, `file`, `sizeBytes`, `by`, `startedAt`, `finishedAt` | Theo dõi backup chạy nền và lỗi thực tế |

```javascript
// Ví dụ cấu trúc; các số dưới đây chỉ minh họa, không phải kết quả chạy.
{
  userId: 42,
  items: [
    { productId: 101, shopId: 7, quantity: 2, selected: true,
      revision: "a23f9bf6-a0a6-4f93-bdca-f74cb76001bd", addedAt: ISODate("2026-11-13T00:00:00Z") }
  ],
  updatedAt: ISODate("2026-11-13T00:00:00Z")
}
```

Không có FK xuyên Oracle/Mongo. Service phải kiểm tra ID tham chiếu và có phương án bù trừ/đối soát
cho ghi hai DB. Giá/tồn kho checkout lấy từ Oracle; giá hiển thị trước đó không phải cam kết giữ hàng.

## 4.4. Luồng checkout và transaction

```mermaid
sequenceDiagram
  actor B as Buyer
  participant UI as React
  participant API as Orders service
  participant O as Oracle
  participant M as MongoDB
  B->>UI: Chọn món + địa chỉ + payment/voucher
  UI->>API: POST checkout (UUID requestId)
  API->>O: Bắt đầu transaction, khóa buyer, kiểm tra key/hash
  alt Key đã COMMIT, nội dung trùng
    O-->>API: Kết quả checkout đã lưu
    API->>M: Thử lại cleanup còn chờ
    API-->>UI: Trả cùng orderId
  else Yêu cầu mới
    API->>M: Đối soát pending + đọc món đang chọn
    loop Tất cả shop trên cùng connection
      API->>O: Đọc/khóa sản phẩm, tạo order/items
      API->>O: UPDATE stock WHERE stock >= quantity
      API->>O: Dùng voucher + ghi payment
    end
    alt Một bước lỗi
      API->>O: ROLLBACK tất cả shop
      API-->>UI: 409 với productId/lý do; giữ giỏ
    else Tất cả hợp lệ
      API->>O: Lưu snapshot/response checkout + COMMIT
      API->>M: Xóa món đúng revision sau COMMIT
      API->>O: Đánh dấu cleanup_done khi dọn thành công
      API-->>UI: 201 + các đơn + cartCleanupPending
    end
  end
```

Atomicity áp dụng cho mọi ghi giao dịch Oracle trong một checkout, kể cả khi có hai shop. Không
được gọi helper `query()` lấy connection khác trong transaction; dùng `exec(conn, ...)` với cùng
connection. `UPDATE stock >= quantity` và kiểm tra `rowsAffected` ngăn oversell giữa các buyer.
Voucher được kiểm tra shop, thời hạn, mức tối thiểu và số lượt ngay trong transaction.

Oracle COMMIT xong mới dọn giỏ Mongo. Nếu Mongo lỗi, các đơn vẫn hợp lệ; API ghi rõ chờ cleanup.
Worker hoặc retry cùng key thử dọn lại, dùng revision để tránh xóa thay đổi giỏ mới. Không có
distributed transaction giữa hai hệ quản trị. Độ bền của một DB không biến hai DB thành atomic.

Hủy đơn PENDING khóa dòng đơn, đổi trạng thái, hoàn kho/voucher và ghi payment trong một transaction.
Seller chỉ chuyển trạng thái kế tiếp. Khóa dòng cùng điều kiện trạng thái ngăn hủy/xác nhận đồng thời
thực hiện cả hai nhánh. BANK/EWALLET hiện chưa tích hợp thanh toán bên ngoài; số liệu payment là
ghi nhận nội bộ. Phí vận chuyển demo bằng 0.

SAVEPOINT của Topic 03 minh họa quy tắc *voucher tùy chọn bị lỗi thì đặt đơn không giảm giá*.
API ứng dụng chọn quy tắc khác: voucher người dùng yêu cầu mà không hợp lệ sẽ trả lỗi để người dùng
quyết định bỏ/chọn lại mã. Không âm thầm đổi tổng thanh toán trong ứng dụng.

## 4.5. Truy vấn tiêu biểu

Đối chiếu ký hiệu trong bảng phân công của nhóm:

| Loại | Phần đã triển khai | Ví dụ |
| --- | --- | --- |
| a · Insert | F5, F6 | `$push` dòng giỏ; `INSERT orders/order_items/payments` |
| b · Delete | F5 | `$pull` phần tử giỏ, giữ document của người dùng |
| c · Update | F5, F6, F7 | `$set`/`arrayFilters`; trừ và hoàn kho; đổi trạng thái đơn |
| e · Điều kiện kết hợp | F7 | Phạm vi buyer/shop + status + khoảng ngày + phân trang |
| f · Join | F7 | Orders nối shops/users/payments/vouchers; items nối products |

```sql
-- Checkout: trừ kho có điều kiện, thực thi trên connection transaction.
UPDATE products
SET stock = stock - :quantity, sold_count = sold_count + :quantity
WHERE product_id = :productId AND stock >= :quantity AND status = 'ACTIVE';
-- rowsAffected = 0 -> ném lỗi nêu món thiếu hàng -> ROLLBACK.

-- Tổng hợp đơn theo shop/trạng thái (minh họa query c/e/f).
SELECT s.shop_id, s.name, o.status,
       COUNT(*) AS order_count, SUM(o.total) AS total_value
FROM orders o JOIN shops s ON s.shop_id = o.shop_id
WHERE o.created_at >= TO_TIMESTAMP(:fromDate, 'YYYY-MM-DD')
  AND o.created_at < TO_TIMESTAMP(:toDate, 'YYYY-MM-DD') + INTERVAL '1' DAY
GROUP BY s.shop_id, s.name, o.status
HAVING COUNT(*) >= :minOrders
ORDER BY total_value DESC;

-- Đơn và món của buyer: snapshot tên/giá bảo toàn lịch sử.
SELECT o.order_id, o.status, s.name AS shop_name,
       i.product_id, i.product_name, i.quantity, i.unit_price, o.total
FROM orders o
JOIN shops s ON s.shop_id = o.shop_id
JOIN order_items i ON i.order_id = o.order_id
WHERE o.buyer_id = :buyerId
ORDER BY o.created_at DESC, o.order_id DESC, i.product_id;
```

```javascript
// F5: một document giỏ/người, không tạo dòng trùng khi đồng thời thêm cùng productId.
db.carts.updateOne(
  { userId, "items.productId": { $ne: item.productId } },
  { $push: { items: item }, $set: { updatedAt: new Date() } }
);
db.carts.updateOne(
  { userId, "items.productId": productId },
  { $set: { "items.$[item].quantity": quantity,
            "items.$[item].selected": selected,
            "items.$[item].revision": newRevision,
            updatedAt: new Date() } },
  { arrayFilters: [{ "item.productId": productId }] }
);
db.carts.updateOne(
  { userId },
  { $pull: { items: { productId } }, $set: { updatedAt: new Date() } }
);
// Lệnh cleanup sau checkout bổ sung revision của snapshot vào điều kiện $pull.

// F4: thống kê phân bố sao từ collection review.
db.reviews.aggregate([
  { $match: { productId } },
  { $group: { _id: "$rating", count: { $sum: 1 } } },
  { $sort: { _id: 1 } }
]);
```

Các đoạn trên là truy vấn đại diện để giải thích; câu lệnh ứng dụng đầy đủ nằm ở repository tương ứng.
Bind variable và ID từ token phải được giữ khi sử dụng lại.

## 4.6. Bằng chứng chức năng và ảnh

Đã chụp 21 ảnh ngày 13/11/2026 bằng Chrome, trên database QA riêng, dùng dữ liệu demo. Manifest
[screenshots/README.md](screenshots/README.md) ghi vai trò, thao tác, kích thước, ID sản phẩm/đơn
và giới hạn của từng ảnh; [qa-results.json](screenshots/qa-results.json) giữ kết quả kiểm tra.

| Chức năng | Bằng chứng đã chụp | Nội dung |
| --- | --- | --- |
| Trang chủ/danh mục | [01-home.png](screenshots/01-home.png) | Danh mục và sản phẩm từ DB |
| Tài khoản | [17-account.png](screenshots/17-account.png) | Tài khoản QA đã đăng nhập |
| Seller sản phẩm | [12 danh sách](screenshots/12-seller-products.png), [13 form](screenshots/13-seller-product-form.png) | Core Oracle và thuộc tính Mongo; mở form không lưu thay đổi |
| Admin danh mục/shop | [14 danh mục](screenshots/14-admin-categories.png), [15 shop](screenshots/15-admin-shops.png) | Xem cây danh mục, shop và thống kê; không khóa shop trong lượt chụp |
| Tìm kiếm/lọc | [02-search.png](screenshots/02-search.png) | Lọc còn hàng, giá tăng dần |
| Chi tiết và review | [03-product-details.png](screenshots/03-product-details.png) | Chi tiết và form review sau đơn DELIVERED; không gửi review trong lượt chụp |
| Giỏ hai shop | [04-cart-two-shops.png](screenshots/04-cart-two-shops.png) | Hai nhóm shop, ba đơn vị hàng, badge 3 |
| Checkout | [05-checkout-two-shops.png](screenshots/05-checkout-two-shops.png) | Thông tin nhận hàng, voucher từng shop, COD |
| Hết hàng rollback | [20-checkout-stock-error.png](screenshots/20-checkout-stock-error.png) | 409 đúng món; buyer có 0 đơn, kho shop đầu giữ nguyên |
| Đơn mua | [06 hai đơn](screenshots/06-buyer-orders-success.png), [07 chi tiết](screenshots/07-order-detail.png) | Hai ID đơn sau một checkout và snapshot giá |
| Seller xử lý đơn | [10 PENDING](screenshots/10-seller-orders-pending.png), [11 DELIVERED](screenshots/11-seller-orders-delivered.png) | Chỉ đơn đúng shop; chuyển từng bước và COD PAID |
| Hủy đơn | [08 xác nhận](screenshots/08-cancel-confirmation.png), [09 đã hủy](screenshots/09-buyer-orders-cancelled.png) | Đơn shop 2 hủy và hoàn tồn về 5; shop 1 tiếp tục xử lý |
| Storage | [16-admin-storage.png](screenshots/16-admin-storage.png) | Thống kê và lịch sử backup; không chạy backup/restore |
| Mobile | [18 giỏ](screenshots/18-mobile-cart.png), [19 checkout](screenshots/19-mobile-checkout.png) | 390px, kiểm tra không tràn ngang |
| Topic transaction | [21 log viewer](screenshots/21-topic03-atomicity.png) | HTML hiển thị nguyên văn log thực tế; được ghi rõ không phải ảnh terminal |

![Giỏ hai shop](screenshots/04-cart-two-shops.png)

![Checkout hai shop](screenshots/05-checkout-two-shops.png)

![Đơn seller đã giao](screenshots/11-seller-orders-delivered.png)

Ảnh F5–F7 dùng browser HTTP trực tiếp. Một số ảnh admin chuyển tiếp nguyên response qua Node vì
Chrome trên máy QA chặn loopback không ổn định; không dùng dữ liệu API giả. Ảnh 16 che dòng lệnh
mẫu chứa mật khẩu demo. Các trang còn là placeholder của TV4 và tên đóng góp từng thành viên cần
được nhóm bổ sung riêng; ảnh thống kê không chứng minh tác vụ backup đã chạy thành công.

## 4.7. Kiểm thử và đánh giá

`npm run smoke` giữ kiểm tra các module sẵn có và gọi thêm `backend/scripts/order-smoke.js`.
Phần mới dùng fixture riêng, đối chiếu các bảng sau success/failure/cancel, thử phân quyền, tranh
món cuối và retry cùng key. Kết quả mong đợi:

| Kịch bản | Kết quả mong đợi |
| --- | --- |
| 2 shop, tồn kho đủ | 2 đơn; đủ items/payment; trừ đúng kho và lượt voucher |
| Món shop sau hết hàng | 409 rõ món; không có đơn/item/payment rác; shop trước không mất kho/voucher |
| Hủy PENDING hai lần | Hoàn đúng một lần; trạng thái CANCELLED |
| Seller nhảy bước hoặc seller khác sửa đơn | Bị từ chối; DB không đổi |
| Hai buyer tranh món cuối | Một success, một conflict; kho 0, một item được bán |
| Hai request cùng UUID | Cùng ID đơn; không trừ kho lần hai |
| Mongo lỗi sau Oracle COMMIT | Đơn tồn tại; cleanup được lưu để thử lại; không báo như checkout đã rollback |

Dòng Mongo lỗi sau COMMIT cần thí nghiệm có kiểm soát/kiểm tra recovery riêng; không mặc định coi
đã pass chỉ từ smoke case thành công. Kết quả Topic 03 và benchmark 1.000 lần xem
`topics/03-transaction/README.md` cùng thư mục `results/`; chỉ trích số liệu đã chạy thật.
Collection Postman định nghĩa 52 request với token/ID tự lưu, bao phủ 38 endpoint đã đăng ký.
Mặc định backup POST được skip vì module backup dùng tên container cố định và có thể nhắm tới DB
khác với môi trường test. Chỉ bật `runBackup=true` sau khi xác nhận đúng container muốn sao lưu.

Kết quả thực tế ngày **13/11/2026**, trên hai container kiểm tra biệt lập:

| Hạng mục | Kết quả | Bằng chứng |
| --- | --- | --- |
| Smoke tổng | **53 passed, 0 failed**, gồm 12 kiểm tra fixture/F6/F7 | [`smoke-f5f7.txt`](../verification/smoke-f5f7.txt) |
| Newman / Postman | **51 request HTTP, 54 assertions, 0 failed**; backup POST skip có log | [`newman-f5f7.txt`](../verification/newman-f5f7.txt) |
| Backend và parser tests | 21 + 10 pass | [`verification/README.md`](../verification/README.md) liên kết các test tương ứng |
| Recovery sau COMMIT | 7 pass trên DB thật, exception cleanup được tiêm | [`recovery-after-review.txt`](../verification/recovery-after-review.txt) |
| Browser | 12 kiểm tra UI và 6 kiểm tra retry có kiểm soát | [Ảnh thật](screenshots/README.md), [retry regression](../browser-retry-regression.md) |
| Frontend | Build production pass | `npm run build -w frontend`, chạy trong phiên triển khai |
| Topic 03 | 7 script Oracle/Mongo pass; 6 nhóm benchmark × 1.000 lượt | [`run-status.json`](../../topics/03-transaction/results/run-status.json), [`README Topic 03`](../../topics/03-transaction/README.md) |

Số avg/p95 của lần đo cuối và điều kiện đo nằm trong README Topic 03 cùng CSV/JSON. Đây là mô
hình DML thu gọn trên một máy, không phải latency của endpoint checkout đầy đủ. Các log crash đã
được lưu riêng trước khi chạy lại fixture, để không dùng marker mới chứng minh lần crash cũ.

Chi tiết môi trường, kết quả và giới hạn ở [`verification/README.md`](../verification/README.md).
Ảnh TV3 và các chức năng đang hoạt động đã được liên kết ở trên. Tiêu chí nghiệm thu cuối còn PR có người review. PR hiện có
[#3](https://github.com/Duckphuong/BKMart/pull/3) chưa chứa các thay đổi working tree lần này;
chưa có human review được xác nhận cho phần triển khai mới. Không tự coi bản thảo hoặc review
nội bộ của agent là human review PR.
