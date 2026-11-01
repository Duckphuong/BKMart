# 3.3 Quản lý giao dịch — Oracle vs MongoDB

> Người phụ trách: TV3 · Bản nháp mục 3.3 của báo cáo.
> Chạy lại phần Oracle: `npm run topic -- 03-transaction --only=oracle`.
> Kết quả được ghi vào [`results/oracle-01_checkout_atomicity.txt`](results/oracle-01_checkout_atomicity.txt).

## 1. Lý thuyết

### 1.1 Khái niệm chung

**Transaction** là một nhóm thao tác được DBMS xem như một đơn vị công việc. Một transaction đúng phải thỏa bốn thuộc tính ACID:

| Thuộc tính | Ý nghĩa trong nghiệp vụ BKMart |
|---|---|
| Atomicity | Trừ tồn kho, tạo đơn và tạo chi tiết đơn phải cùng thành công hoặc cùng bị hủy |
| Consistency | Các ràng buộc như `stock >= 0`, `quantity > 0`, khóa ngoại và tổng tiền phải luôn đúng sau `COMMIT` |
| Isolation | Hai người cùng mua sản phẩm cuối không được cùng thấy mình mua thành công |
| Durability | Sau khi API báo đặt hàng thành công, đơn đã `COMMIT` phải còn tồn tại dù tiến trình hoặc máy chủ khởi động lại |

`COMMIT` xác nhận toàn bộ thay đổi; `ROLLBACK` hủy toàn bộ thay đổi chưa commit; `SAVEPOINT` tạo mốc để có thể quay lại một phần transaction. Transaction không thay thế kiểm tra nghiệp vụ: ứng dụng vẫn phải kiểm tra trạng thái sản phẩm, shop và tồn kho.

Một điểm quan trọng là **giỏ hàng không phải là giữ hàng**. Số lượng trong giỏ chỉ phục vụ trải nghiệm người dùng; tồn kho phải được kiểm tra lại bằng câu lệnh nguyên tử tại thời điểm checkout.

### 1.2 Cơ chế trong Oracle

- Oracle bắt đầu transaction ngầm khi có câu DML đầu tiên. Mọi câu DML phải dùng cùng một connection cho đến `COMMIT` hoặc `ROLLBACK`.
- **Undo** giữ phiên bản cũ để rollback và cung cấp read consistency; **redo** ghi lại thay đổi để phục hồi sau sự cố. Vì vậy undo chủ yếu phục vụ Atomicity/Isolation, còn redo phục vụ Durability.
- Mức cô lập mặc định là `READ COMMITTED`: mỗi câu lệnh chỉ thấy dữ liệu đã commit trước khi câu lệnh bắt đầu. Oracle cũng hỗ trợ `SERIALIZABLE` và transaction chỉ đọc.
- DML khóa các dòng bị sửa cho tới khi transaction kết thúc. Tuy nhiên cách an toàn để trừ kho là gộp điều kiện và cập nhật vào **một câu lệnh**:

```sql
UPDATE products
SET stock = stock - :quantity
WHERE product_id = :product_id
  AND status = 'ACTIVE'
  AND stock >= :quantity;
```

Nếu `SQL%ROWCOUNT = 0` (backend: `rowsAffected === 0`) thì sản phẩm không còn hợp lệ hoặc không đủ kho; service ném lỗi để toàn bộ transaction rollback. Không nên `SELECT stock` rồi mới `UPDATE`, vì một transaction khác có thể mua hàng trong khoảng giữa hai câu lệnh.

Các bảng `orders`, `order_items`, `payments` và phần cốt lõi của `products` nằm trong Oracle vì cần ràng buộc quan hệ và transaction nhiều bảng. Trong backend, các lệnh này phải chạy qua `withTransaction()` và `exec(conn, ...)` trên cùng một connection.

### 1.3 Cơ chế trong MongoDB

MongoDB bảo đảm atomicity ở cấp **một document**, kể cả khi câu lệnh sửa nhiều phần tử của mảng nhúng. Thiết kế một document `carts` cho mỗi `userId` vì thế phù hợp với giỏ hàng:

- thêm món bằng `$push`;
- đổi số lượng/trạng thái chọn bằng `$set` kết hợp `arrayFilters`;
- xóa món bằng `$pull`.

Mỗi thao tác trên giỏ là nguyên tử mà không cần transaction nhiều document. Unique index `{ userId: 1 }` bảo đảm mỗi người chỉ có một giỏ.

MongoDB vẫn hỗ trợ transaction nhiều document qua `ClientSession`; deployment phải là replica set hoặc sharded cluster. Repo dùng replica set một node `rs0` để có thể gom các thao tác như sửa giỏ và ghi `activity_logs` vào cùng transaction. Transaction nhiều document tốn thêm tài nguyên và không nên dùng thay cho mô hình nhúng hợp lý.

MongoDB transaction và Oracle transaction **không thể tham gia một ACID transaction chung** trong kiến trúc hiện tại. Checkout xuyên hai DB phải dùng quy trình bù trừ: ghi Oracle trong transaction nhưng chưa commit, cập nhật Mongo, sau đó commit Oracle; nếu commit cuối thất bại thì khôi phục document Mongo. Các bước bù trừ phải idempotent để chạy lại an toàn.

## 2. Môi trường thử nghiệm

| Thành phần | Giá trị |
|---|---|
| Máy | Intel Core i7-1355U, RAM 16GB, SSD NVMe; Docker Desktop/WSL2 |
| Oracle | Oracle AI Database Free 23.26, PDB `FREEPDB1`, schema `BKMART` |
| MongoDB | MongoDB 7.0, replica set một node `rs0` |
| Dữ liệu ứng dụng | Seed tham chiếu: 5.000 đơn, 7.640 chi tiết đơn, 2.000 sản phẩm |
| Dữ liệu kiểm thử | 2 sản phẩm và các đơn mẫu trong bảng tạm thí nghiệm `EXP_TX_*`; script tự tạo rồi tự xóa |
| Phương pháp | Kiểm tra tính đúng, không benchmark. Kịch bản rollback được lặp 5 lần và phải đạt 5/5 |

## 3. Kịch bản gắn với BKMart

| Kịch bản | Thao tác | Kết quả bắt buộc |
|---|---|---|
| K1 — lỗi thanh toán | Trừ 3 sản phẩm, tạo đơn và chi tiết, sau đó mô phỏng payment thất bại | `ROLLBACK TO SAVEPOINT`: kho trở về 5, không còn đơn/chi tiết |
| K2 — checkout thành công | Cùng các thao tác K1 nhưng kết thúc bằng `COMMIT` | Kho từ 5 còn 2; đơn và chi tiết cùng tồn tại |
| K3 — mua vượt tồn | Yêu cầu 99 khi kho chỉ còn 2 bằng `UPDATE ... WHERE stock >= 99` | `SQL%ROWCOUNT = 0`; kho không âm, không tạo đơn |
| K4 — checkout nhiều shop | Shop 1 trừ kho được nhưng shop 2 thiếu hàng | Rollback về mốc đầu checkout; không giữ thay đổi thành công một phần của shop 1 |

K1 được chạy năm lần trên cùng dữ liệu gốc. Mỗi lần đều rollback nên lần sau bắt đầu từ trạng thái giống nhau; đây là kiểm tra lặp lại tính Atomicity, không phải phép đo hiệu năng.

## 4. Thực hiện trên Oracle

Script: [`oracle/01_checkout_atomicity.sql`](oracle/01_checkout_atomicity.sql).

Script dùng bảng riêng có tiền tố `EXP_TX_` để mô phỏng cấu trúc sản phẩm, đơn và chi tiết đơn. Nó không sửa `PRODUCTS`, `ORDERS` hay `ORDER_ITEMS` thật. Kể cả chạy nhiều lần, phần đầu sẽ dọn lần chạy cũ và phần cuối luôn xóa các bảng thí nghiệm sau khi mọi assertion đã pass.

Các điều kiện được script tự kiểm tra bằng `RAISE_APPLICATION_ERROR`; nếu tồn kho hoặc số đơn khác kết quả mong đợi thì runner trả mã lỗi thay vì in một kết quả “đẹp” nhưng sai.

Kết quả mong đợi:

| Kiểm tra | Kết quả |
|---|---|
| K1 rollback | `5/5 PASS`, kho trước/trong/sau = `5/2/5`, số đơn sau rollback = 0 |
| K2 commit | `PASS`, kho = 2, số đơn = 1, số chi tiết = 1 |
| K3 oversell | `PASS`, `rowsAffected = 0`, kho vẫn = 2 |
| K4 rollback toàn checkout | `PASS`, kho shop 1 vẫn = 2, đơn mới = 0 |
| Dọn dẹp | Không còn object `EXP_TX_%` trong schema |

## 5. Áp dụng trên MongoDB và API giỏ hàng

Document giỏ hàng có dạng rút gọn:

```js
{
  userId: 12,
  items: [
    { productId: 101, shopId: 8, quantity: 2, selected: true, addedAt: ISODate() }
  ],
  updatedAt: ISODate()
}
```

Các lệnh cốt lõi của chức năng cart:

```js
// Bảo đảm document tồn tại; unique index userId xử lý race ở service/repository
db.carts.updateOne(
  { userId: 12 },
  { $setOnInsert: { userId: 12, items: [], updatedAt: new Date() } },
  { upsert: true }
);

// Sản phẩm mới (service đã kiểm tra sản phẩm/tồn kho ở Oracle)
// Không upsert ở đây: nếu item đã tồn tại, filter $ne không được tạo document userId thứ hai.
db.carts.updateOne(
  { userId: 12, "items.productId": { $ne: 101 } },
  { $push: { items: { productId: 101, shopId: 8, quantity: 1,
                      selected: true, addedAt: new Date() } },
    $set: { updatedAt: new Date() } }
);

// Đổi số lượng hoặc trạng thái chọn đúng một phần tử mảng
db.carts.updateOne(
  { userId: 12 },
  { $set: { "items.$[item].quantity": 2, updatedAt: new Date() } },
  { arrayFilters: [{ "item.productId": 101 }] }
);

// Xóa khỏi giỏ
db.carts.updateOne(
  { userId: 12 },
  { $pull: { items: { productId: 101 } }, $set: { updatedAt: new Date() } }
);
```

API có thể không cho nhập số lượng lớn hơn tồn kho hiện tại, nhưng đây chỉ là kiểm tra sớm. Giữa lúc xem giỏ và checkout, người khác vẫn có thể mua trước; vì vậy checkout bắt buộc chạy lại câu `UPDATE products ... stock >= :quantity` trong Oracle transaction.

## 6. So sánh

| Tiêu chí | Oracle | MongoDB |
|---|---|---|
| Đơn vị atomic mặc định | Một transaction, có thể gồm nhiều bảng/dòng | Một document, kể cả các trường/mảng nhúng |
| Transaction nhiều bản ghi | Cơ chế cốt lõi, phù hợp dữ liệu quan hệ | Có qua session trên replica set/sharded cluster; chi phí cao hơn single-document write |
| Rollback một phần | `SAVEPOINT`, `ROLLBACK TO SAVEPOINT` | Không có savepoint trong transaction; abort toàn transaction |
| Read consistency | Undo, statement-level snapshot ở `READ COMMITTED` | Snapshot/transaction semantics; ngoài transaction tùy read concern |
| Ràng buộc | PK, FK, UNIQUE, CHECK, kiểu dữ liệu chặt | Validator/index; không có FK giữa collection |
| Phù hợp trong BKMart | Tồn kho, đơn, chi tiết đơn, thanh toán | Giỏ hàng nhúng, mô tả sản phẩm, review, log |
| Transaction xuyên hai DB | Không tự bao phủ MongoDB | Không tự bao phủ Oracle; cần compensation/saga |

## 7. Kết luận cho BKMart

- Giỏ hàng nên ở MongoDB dưới dạng một document/người: `$push`, `$pull`, `$set` và `arrayFilters` đều cập nhật nguyên tử một document, đúng với cách giỏ được đọc/ghi.
- Tồn kho và đơn hàng phải ở Oracle: một transaction nhiều bảng cùng ràng buộc `CHECK stock >= 0` và câu update có điều kiện ngăn oversell.
- Không được tin số tồn kho đã trả về ở `GET /api/cart`; checkout phải kiểm tra và trừ lại kho trong cùng Oracle transaction.
- Việc xóa các món đã mua khỏi Mongo sau khi tạo đơn là bước xuyên DB. Cần thao tác idempotent, retry và compensation; không thể tuyên bố ACID toàn cục chỉ vì mỗi DB riêng lẻ đều có transaction.

## Tài liệu tham khảo

1. Oracle, *Database Concepts 23ai*, chương “Transactions” và “Data Concurrency and Consistency”.
2. Oracle, *SQL Language Reference 23ai*, các lệnh `COMMIT`, `ROLLBACK`, `SAVEPOINT` và `SET TRANSACTION`.
3. MongoDB Manual 7.0, “Atomicity and Transactions”, “Transactions” và “Read/Write Concern”.
4. MongoDB Manual 7.0, các toán tử cập nhật `$push`, `$pull`, `$set` và tùy chọn `arrayFilters`.
