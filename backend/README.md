# BKMart API (backend)

Node.js + Express 5, kiến trúc MVC nhiều tầng, kết nối đồng thời Oracle (`oracledb`, Thin mode, không cần
cài Oracle Client) và MongoDB (`mongodb` driver gốc, không dùng Mongoose để thấy rõ câu lệnh thật).

## Chạy

```bash
docker compose up -d        # ở thư mục gốc, đợi 2 container healthy
npm run dev:backend         # http://localhost:4000/api, tự restart khi sửa code
npm run smoke               # (terminal khác) chạy bộ test nhanh, phải pass hết
```

Muốn xem mọi câu SQL backend gửi đi: đặt `LOG_SQL=1` trong `.env`.

## Cấu trúc

```
src/
├─ server.js               khởi động: mở pool Oracle + Mongo, rồi mới nhận request
├─ app.js                  gắn middleware + route của từng module   <- đăng ký module mới ở đây
├─ config/env.js           đọc .env ở thư mục gốc
├─ db/
│  ├─ oracle.js            query / queryOne / exec / withTransaction
│  └─ mongo.js             col / withMongoTransaction
├─ middlewares/
│  ├─ auth.js              requireAuth / optionalAuth / requireRole
│  ├─ validate.js          kiểm tra dữ liệu vào bằng zod -> req.valid
│  └─ error-handler.js     đổi lỗi (kể cả ORA-xxxxx, Mongo 11000) thành JSON thống nhất
├─ utils/                  HttpError, phân trang
└─ modules/
   ├─ health/              GET /api/health
   ├─ auth/                đăng ký, đăng nhập, /me
   ├─ categories/          MODULE MẪU: cây danh mục (Oracle CONNECT BY)
   └─ activity/            ghi log vào Mongo.activity_logs
```

Mỗi module có 5 file, mỗi tầng chỉ làm một việc:

| File | Làm gì | Không được làm |
|---|---|---|
| `x.routes.js` | Khai báo URL, gắn middleware (auth, validate) | Viết logic |
| `x.schema.js` | Định nghĩa dữ liệu hợp lệ bằng zod | |
| `x.controller.js` | Đọc `req.valid` / `req.user`, gọi service, trả JSON | Gọi DB trực tiếp |
| `x.service.js` | Logic nghiệp vụ, quyết định transaction, ném `HttpError` | Đụng `req`/`res` |
| `x.repository.js` | Câu SQL / lệnh Mongo | Logic nghiệp vụ |

## Thêm một module mới (ví dụ TV3 làm `cart`)

1. Tạo `src/modules/cart/` gồm 5 file như trên. Có thể chép từ `categories/` rồi sửa lại.
2. Đăng ký route trong `src/app.js`: `app.use("/api/cart", cartRoutes);`
3. Thêm test vào cuối `scripts/smoke-test.js`.
4. Ghi API mới vào bảng "Danh sách API" bên dưới và vào Postman collection (`docs/api/`).

## Truy cập Oracle

```js
import { query, queryOne, exec, withTransaction, oracledb } from "../../db/oracle.js";

// Câu lệnh đơn: tự lấy connection, tự COMMIT. Tên cột tự đổi sang camelCase (SOLD_COUNT -> soldCount).
const rows = await query(
  `SELECT product_id, name, price FROM products WHERE shop_id = :shopId AND price <= :max`,
  { shopId, max }
);

// Lấy ID vừa sinh bởi IDENTITY
const r = await query(
  `INSERT INTO categories (name, slug) VALUES (:name, :slug) RETURNING category_id INTO :id`,
  { name, slug, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
  { raw: true }
);
const newId = r.outBinds.id[0];

// Transaction: mọi lệnh trên CÙNG 1 conn. Có lỗi ở bất kỳ đâu -> ROLLBACK toàn bộ.
await withTransaction(async (conn) => {
  await exec(conn, `INSERT INTO orders (...) VALUES (...)`, binds);
  const u = await exec(conn, `UPDATE products SET stock = stock - :q WHERE product_id = :id AND stock >= :q`, { q, id });
  if (u.rowsAffected === 0) throw HttpError.conflict("Sản phẩm đã hết hàng"); // -> ROLLBACK
});
```

- **Luôn dùng bind variable** (`:id`). Không bao giờ nối chuỗi kiểu `"... WHERE id = " + id`, vừa bị SQL injection vừa làm Oracle phải parse lại câu lệnh mỗi lần.
- Trong `withTransaction` phải dùng `exec(conn, ...)`. Gọi `query(...)` sẽ lấy một connection **khác**, nằm ngoài transaction.
- Phân trang: `OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`, dùng `toOffset()` trong `utils/pagination.js`.

## Truy cập MongoDB

```js
import { col, withMongoTransaction } from "../../db/mongo.js";

const details = await col("product_details").findOne({ productId }, { projection: { _id: 0 } });

await withMongoTransaction(async (session) => {
  await col("carts").updateOne({ userId }, { $pull: { items: { productId } } }, { session });
  await col("activity_logs").insertOne({ userId, action: "REMOVE_FROM_CART", at: new Date() }, { session });
});
```

Không đưa thẳng `req.body` / `req.query` vào filter. Hãy lấy từng trường đã qua validate, để tránh NoSQL injection như `{ "email": { "$ne": null } }`.

## Quy ước API

- Prefix `/api`. Tên tài nguyên dùng số nhiều: `/api/products`, `/api/orders/:id`.
- Thành công: trả object hoặc mảng. Danh sách có phân trang thì trả `{ items, total, page, pageSize, totalPages }` (dùng `paged()`).
- Lỗi luôn có dạng:
  ```json
  { "error": { "code": "CHECK_VIOLATION", "message": "Dữ liệu vi phạm ràng buộc nghiệp vụ",
               "details": [ { "field": "price", "message": "..." } ],
               "dbError": "ORA-02290: check constraint (BKMART.CK_PRODUCTS_STOCK) violated" } }
  ```
  Trường `dbError` giữ nguyên lỗi gốc của DBMS, dùng tiện khi demo topic.
- Status: 200 đọc/sửa, 201 tạo mới, 204 xóa, 400 dữ liệu sai, 401 chưa đăng nhập, 403 không đủ quyền, 404 không tìm thấy, 409 xung đột (trùng, hết hàng, deadlock...).
- Phân quyền: `router.post("/", requireAuth, requireRole("SELLER"), ...)`. Trong JWT có sẵn `req.user.shopId` của seller.

## Danh sách API

| Method | URL | Quyền | Mô tả | Người làm |
|---|---|---|---|---|
| GET | `/api/health` | public | Trạng thái 2 DB, pool Oracle | nền |
| POST | `/api/auth/register` | public | Đăng ký (role BUYER) | nền |
| POST | `/api/auth/login` | public | Đăng nhập, trả JWT (hạn 7 ngày) | nền |
| GET | `/api/auth/me` | đăng nhập | Thông tin tài khoản + shop | nền |
| GET | `/api/categories` | public | Cây danh mục kèm số sản phẩm | nền |
| GET | `/api/categories/:slug` | public | 1 danh mục + breadcrumb | nền |
| POST | `/api/categories` | ADMIN | Thêm danh mục `{ name, slug?, parentId? }` (tối đa 2 cấp, slug tự sinh) | TV1 · F2 |
| PUT | `/api/categories/:id` | ADMIN | Sửa danh mục | TV1 · F2 |
| DELETE | `/api/categories/:id` | ADMIN | Xóa; 409 nếu còn danh mục con/sản phẩm | TV1 · F2 |
| POST | `/api/shops` | BUYER | Mở shop `{ name, description?, address? }`: tạo SHOPS + đổi role SELLER (1 transaction), trả `{ token, user }` mới | TV1 · F2 |
| GET | `/api/admin/shops` | ADMIN | `?status=&q=&sort=newest\|revenue\|orders\|products\|name&page=` kèm số SP, số đơn, doanh thu | TV1 · F2 |
| PATCH | `/api/admin/shops/:id/status` | ADMIN | `{ status: ACTIVE\|LOCKED }`; shop bị khóa không thêm/sửa sản phẩm được | TV1 · F2 |
| GET | `/api/seller/products` | SELLER | `?status=&categoryId=&q=&lowStock=1&sort=&page=` + `summary` đếm theo trạng thái | TV1 · F1 |
| GET | `/api/seller/products/:id` | SELLER | Sản phẩm (Oracle) + `details` (Mongo) | TV1 · F1 |
| POST | `/api/seller/products` | SELLER | Thêm: ghi Oracle + Mongo, có bù trừ khi lỗi | TV1 · F1 |
| PUT | `/api/seller/products/:id` | SELLER | Sửa toàn bộ (cùng body với POST) | TV1 · F1 |
| PATCH | `/api/seller/products/:id/status` | SELLER | `{ status: ACTIVE\|HIDDEN }`, không mở lại được sản phẩm BANNED | TV1 · F1 |
| DELETE | `/api/seller/products/:id` | SELLER | Xóa; 409 nếu đã có đơn hàng/flash sale (chỉ ẩn được) | TV1 · F1 |
| GET | `/api/seller/products/attribute-suggestions` | SELLER | `?categoryId=` gợi ý thuộc tính/phân loại bằng aggregate trên Mongo | TV1 · F1 |
| GET | `/api/cart` | đăng nhập | Giỏ hàng hiện tại, gom theo shop, kèm giá/tồn kho mới nhất từ Oracle và `summary` | TV3 · F5 |
| POST | `/api/cart/items` | đăng nhập | Thêm/tăng món `{ productId, quantity? }`; chặn vượt tồn kho | TV3 · F5 |
| PATCH | `/api/cart/items/:productId` | đăng nhập | Sửa `{ quantity?, selected? }` bằng `$set` + `arrayFilters` | TV3 · F5 |
| DELETE | `/api/cart/items/:productId` | đăng nhập | Bỏ món khỏi document giỏ bằng `$pull` | TV3 · F5 |

| GET | `/api/admin/storage` | ADMIN | Dung lượng thật từng bảng Oracle (segment bảng/index/LOB) và collection Mongo ($collStats) | TV1 · topic 01 |
| GET | `/api/admin/storage/backups` | ADMIN | Lịch sử sao lưu (Mongo `backup_logs`) | TV1 · topic 06 |
| POST | `/api/admin/storage/backups` | ADMIN | `{ type: oracle-datapump\|mongodump }`, trả 202, chạy nền bằng `docker exec`; 409 nếu đang chạy | TV1 · topic 06 |
| GET | `/api/admin/storage/flashback` | ADMIN | `?table=ORDERS&minutesAgo=10`, đếm dòng hiện tại và `AS OF TIMESTAMP` | TV1 · topic 06 |
| GET | `/api/products` | public | `?q=&categoryId=&minPrice=&maxPrice=&minRating=&inStock=1&sort=&page=` tìm kiếm & lọc sản phẩm (Oracle + Mongo Text Index) | TV2 · F3 |
| GET | `/api/products/:id` | public | Chi tiết sản phẩm (Oracle `PRODUCTS` + `SHOPS`) + `details` (Mongo `product_details`) + `reviewSummary` + `reviewEligibility` | TV2 · F4 |
| GET | `/api/products/:id/reviews` | public | `?rating=&page=` danh sách review + phân bố 1..5 sao bằng `$group` | TV2 · F4 |
| POST | `/api/products/:id/reviews` | BUYER | `{ rating, comment, images?, orderId? }`, chỉ người có đơn `DELIVERED` chứa SP; cập nhật `rating_avg`/`rating_count` | TV2 · F4 |

Body của POST/PUT `/api/seller/products`:

```json
{ "name": "Laptop ASUS Vivobook 14", "categoryId": 17, "price": 15990000, "stock": 25,
  "thumbnailUrl": "https://...", "description": "...", "images": ["https://..."], "tags": ["laptop"],
  "attributes": { "cpu": "Intel Core i5-1335U", "ram": "16GB", "weightKg": 1.4 },
  "variants": [ { "options": { "color": "Bạc" }, "priceDelta": 0 }, { "options": { "color": "Xám" }, "priceDelta": 200000 } ] }
```

### Ghi dữ liệu xuống cả 2 DB cùng lúc (mẫu trong `seller-products.service.js`)

Oracle và MongoDB không chung một transaction được. Thứ tự an toàn:

1. Mở transaction Oracle và ghi, **chưa COMMIT**.
2. Ghi MongoDB.
3. COMMIT Oracle.

Nếu bước 1 hoặc 2 lỗi thì Oracle ROLLBACK, không có gì bị lệch. Nếu bước 3 lỗi thì xóa hoặc khôi phục lại document Mongo (*compensation*).
TV3 (checkout: đơn ở Oracle, giỏ hàng ở Mongo) nên làm theo đúng mẫu này. Đây cũng là ý quan trọng cho phần kết luận polyglot trong báo cáo.

Gọi API cần đăng nhập: lấy `token` từ `/auth/login` rồi gửi header `Authorization: Bearer <token>`.
