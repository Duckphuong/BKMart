# 3.2 Indexing — Oracle vs MongoDB

> Người phụ trách: TV2. Đây là bản nháp mục 3.2 của báo cáo. Mọi con số dưới đây lấy trực tiếp từ `results/`.
> Chạy lại toàn bộ: `npm run topic -- 02-indexing`. Dọn dữ liệu thí nghiệm: `npm run topic -- 02-indexing --file=99 --cleanup`.
> Migration index đưa vào ứng dụng BKMart: [database/oracle/12_search_indexes.sql](../../database/oracle/12_search_indexes.sql), [database/mongo/02_search_indexes.js](../../database/mongo/02_search_indexes.js).

## 1. Lý thuyết

### 1.1 Khái niệm chung

Index (chỉ mục) là cấu trúc dữ liệu phụ trợ giúp DBMS định vị nhanh các dòng/document thỏa điều kiện tìm kiếm hoặc lấy dữ liệu đã sắp xếp sẵn mà không phải quét tuần tự toàn bộ bảng (`TABLE ACCESS FULL` trong Oracle hay `COLLSCAN` trong MongoDB).
Tuy nhiên, mỗi index làm tốn thêm dung lượng lưu trữ và làm chậm các thao tác ghi (`INSERT`, `UPDATE`, `DELETE`) do DBMS phải cập nhật đồng thời cả dữ liệu gốc lẫn các cây chỉ mục.

Quy tắc **ESR (Equality → Sort → Range)** khi thiết kế chỉ mục ghép (Composite / Compound Index):
1. **E (Equality)**: đặt các cột lọc bằng (`=`) lên đầu để thu hẹp ngay nhánh cây cần duyệt.
2. **S (Sort)**: đặt cột `ORDER BY` tiếp theo để các khóa trong nhánh đã nằm đúng thứ tự cần trả về, giúp bỏ hoàn toàn bước sắp xếp trong bộ nhớ (`SORT ORDER BY` / `SORT` stage) và dừng sớm ngay khi đủ `FETCH FIRST k ROWS` / `limit(k)`.
3. **R (Range)**: đặt các cột lọc khoảng (`BETWEEN`, `>=`, `<=`) ở cuối vì phép lọc khoảng làm đứt thứ tự của các cột đứng sau nó.

### 1.2 Cơ chế trong Oracle

| Loại Index | Cấu trúc & đặc điểm | Khi nào dùng trong BKMart |
|---|---|---|
| **B-Tree (Normal / Unique / Composite)** | Cây cân bằng: nhánh lưu khoảng khóa, lá (`LEAF_BLOCKS`) liên kết đôi và lưu `(key, ROWID)`. Độ cao `BLEVEL` thường chỉ 1–3 | Khóa chính, khóa ngoại, tìm kiếm/lọc/sắp xếp sản phẩm & đơn hàng (`12_search_indexes.sql`) |
| **Function-Based Index** | Lưu giá trị đã tính của hàm/biểu thức (vd `UPPER(name)`, `JSON_VALUE(attrs, '$.brand')`, `CASE WHEN...`) thành cột ẩn `SYS_NC...$` | Tìm tên sản phẩm không phân biệt hoa thường (`ix_products_upper_name`), lọc trạng thái có điều kiện |
| **Bitmap Index** | Mỗi giá trị riêng biệt có 1 chuỗi bit (1 bit/dòng). Kết hợp nhiều điều kiện bằng phép `BITMAP AND`/`OR` cực nhanh và rất nhỏ gọn | Báo cáo/kho dữ liệu trên cột ít giá trị (`status`, `region`). **Tránh dùng cho bảng OLTP ghi đồng thời** vì 1 bitmap page khóa hàng nghìn dòng |
| **Index-Only / Covering Scan** | Khi mọi cột trong `SELECT` và `WHERE` đều nằm trong index, Oracle chỉ đọc index (`INDEX RANGE SCAN` / `INDEX FAST FULL SCAN`), bỏ bước `TABLE ACCESS BY INDEX ROWID` | Đếm/lọc nhanh danh sách sản phẩm theo danh mục và giá |
| **Invisible Index** | `ALTER INDEX ... INVISIBLE`: index vẫn được duy trì khi ghi nhưng CBO bỏ qua (trừ khi bật biến phiên) | Thử nghiệm thêm/xóa index an toàn trên môi trường thật trước khi `DROP` |

Lưu ý đặc biệt của Oracle: **B-Tree không lưu các dòng mà toàn bộ cột trong khóa đều là `NULL`**. Lợi dụng tính chất này, biểu thức `CASE WHEN status = 'PENDING' THEN item_id END` tạo ra một chỉ mục chỉ chứa các dòng `PENDING` (tương đương Partial Index).

### 1.3 Cơ chế trong MongoDB

| Loại Index | Cấu trúc & đặc điểm | Khi nào dùng trong BKMart |
|---|---|---|
| **Single-field & Compound B-Tree** | WiredTiger lưu mỗi index thành 1 file `.wt` riêng, nén tiền tố (prefix compression), lá trỏ tới `RecordId` nội bộ | `_id`, `uq_productId`, `ix_reviews_prod_rating_date` (`{productId: 1, rating: 1, createdAt: -1}`) |
| **Multikey Index** | Khi trường là mảng (`tags: ["gaming", "rgb"]`), MongoDB tạo 1 mục index cho từng phần tử trong mảng | Lọc sản phẩm theo nhãn `tags` (`ix_details_tags`) |
| **Text Index** | Chỉ mục nghịch đảo (inverted index) tách từ, hỗ trợ trọng số (`weights`) và điểm liên quan (`textScore`). Mỗi collection tối đa 1 text index | Tìm kiếm từ khóa trên `tags` (weight 10), `attributes.brand` (weight 5), `description` (weight 1) ở F3 |
| **Wildcard Index (`attributes.$**`)** | Tự động lập chỉ mục cho mọi trường con bên trong object động mà không cần biết trước tên thuộc tính | Lọc theo thông số kỹ thuật tùy biến của từng ngành hàng (`cpu`, `ram`, `size`, `material`) |
| **Partial Index** | Chỉ lập chỉ mục cho các document thỏa `partialFilterExpression` (vd `{ status: "PENDING" }`) | Giảm 90–95% dung lượng index khi chỉ cần truy vấn tập con đang hoạt động |
| **TTL Index** | Chỉ mục 1 trường kiểu `Date` kèm `expireAfterSeconds`; luồng nền tự xóa document quá hạn mỗi 60 giây | Tự dọn giỏ hàng bỏ quên (`carts`) hoặc nhật ký hoạt động cũ (`activity_logs`) |
| **Covered Query** | Mọi trường trong filter và projection đều nằm trong index **và** projection ẩn `_id: 0` → `PROJECTION_COVERED` (`totalDocsExamined = 0`) | Truy vấn danh sách/thống kê tốc độ cao không chạm vào collection file |

## 2. Môi trường thử nghiệm

| Thành phần | Giá trị |
|---|---|
| Máy & Docker | macOS / Docker Desktop, container `bkmart-oracle` và `bkmart-mongo` |
| Oracle | Oracle AI Database 26ai Free (23.26), PDB `FREEPDB1`, block 8KB, thu thập thống kê bằng `DBMS_STATS` |
| MongoDB | MongoDB 7.0 (replica set `rs0`), engine WiredTiger (nén snappy, prefix compression cho index) |
| Dữ liệu thí nghiệm | `EXP_IDX_PRODUCTS` / `exp_idx_products`: **100.000 sản phẩm**; `EXP_IDX_SPECIAL` / `exp_idx_special`: **100.000 dòng/docs**; `EXP_IDX_WRITE` / `exp_idx_write`: **100.000 dòng/docs** |
| Cách đo | Cùng công thức sinh dữ liệu giữa 2 DBMS (số dòng khớp giống hệt nhau). Chạy 1 lần làm nóng cache, sau đó chạy 5 lần lấy trung bình (ms) |

## 3. Hiện trạng Index của ứng dụng BKMart (TN0)

Script: [oracle/00_overview.sql](oracle/00_overview.sql) ([kết quả](results/oracle-00_overview.txt)), [mongo/00_overview.js](mongo/00_overview.js) ([kết quả](results/mongo-00_overview.txt)).

- **Oracle (`BKMART`)**: có **30 index** (3.712 KB trên 464 block) cho **9 bảng** (2.496 KB trên 312 block), gồm:
  - 10 index PK/UNIQUE tự động (`SYS_C...`, `UQ_...`, `PK_...`),
  - 12 index khóa ngoại (`02_base_indexes.sql`) để tránh khóa toàn bảng con khi sửa/xóa bảng cha,
  - 5 index tìm kiếm mới do TV2 thiết kế (`12_search_indexes.sql`): `IX_PRODUCTS_CAT_STATUS_SOLD` (`CATEGORY_ID, STATUS, SOLD_COUNT DESC, PRICE`), `IX_PRODUCTS_STATUS_PRICE`, `IX_PRODUCTS_STATUS_CREATED`, `IX_PRODUCTS_UPPER_NAME` (`UPPER("NAME")`), và `IX_ORDERS_BUYER_STATUS` (`BUYER_ID, STATUS, ORDER_ID`).
- **MongoDB (`bkmart`)**: 4 collection chính có 11 index (tổng 64 KB trên dữ liệu mẫu):
  - `product_details`: `_id_`, `uq_productId` (UNIQUE), `ix_details_text` (TEXT có trọng số `tags:10, brand:5, description:1`), `ix_details_tags` (Multikey).
  - `reviews`: `_id_`, `uq_order_product` (UNIQUE), `ix_reviews_prod_rating_date` (`{productId:1, rating:1, createdAt:-1}`), `ix_reviews_prod_date`, `ix_reviews_user_prod_order`.

## 4. Kịch bản & Thực hiện trên 2 DBMS (6 truy vấn thực tế + thí nghiệm ghi)

### TN1 (Q1 – Q3): B-Tree, Function-Based, Quy tắc ESR & Covering Query (100.000 sản phẩm)

Script: [oracle/01_btree_and_esr.sql](oracle/01_btree_and_esr.sql) ([kết quả](results/oracle-01_btree_and_esr.txt)), [mongo/01_btree_and_esr.js](mongo/01_btree_and_esr.js) ([kết quả](results/mongo-01_btree_and_esr.txt)).

| Truy vấn & trạng thái Index | Số dòng trả về | Oracle: Thời gian (ms) | Oracle: Execution Plan (Cost) | MongoDB: Thời gian (ms) | MongoDB: Plan & Keys/Docs Examined |
|---|---|---|---|---|---|
| **Q1. Tìm theo tiền tố tên** (`Laptop Gaming Asus ROG 88%`, 141 sp) | | | | | |
| — Chưa có index | 141 | 17,90 ms | `TABLE ACCESS FULL` (Cost 296) | 36,60 ms | `COLLSCAN` (`keys=0, docs=100.000`) |
| — B-Tree thường trên `name` (Oracle bọc `UPPER(name)`) | 141 | 18,85 ms | `TABLE ACCESS FULL` (bất lực vì hàm `UPPER`) | 9,40 ms | `IXSCAN -> FETCH` (`keys=142, docs=141`) |
| — **Function-Based `UPPER(name)`** (Oracle) / Prefix Regex (Mongo) | 141 | **0,04 ms** (nhanh gấp 447×) | `INDEX RANGE SCAN IX_EXP_UPPER_NAME` (Cost 41) | **9,40 ms** (plan 0 ms) | `IXSCAN -> FETCH` (`keys=142, docs=141`) |
| **Q2. Lọc `category=5, status='ACTIVE', price 500k..3M` + `ORDER BY sold DESC LIMIT 20`** | | | | | |
| — 0. Chưa có index | 20 | 1,86 ms | `SORT ORDER BY STOPKEY <- TABLE ACCESS FULL` (Cost 297) | 34,00 ms | `SORT <- COLLSCAN` (`keys=0, docs=100.000`) |
| — 1. Sai thứ tự E-R-S `(cat, status, price, sold DESC)` | 20 | 0,05 ms | `SORT ORDER BY STOPKEY <- INDEX RANGE SCAN` (Cost 173) | 1,20 ms | `FETCH <- SORT <- IXSCAN` (`keys=500, docs=20`) |
| — 2. **Đúng quy tắc ESR `(cat, status, sold DESC, price)`** | 20 | **0,03 ms** | `COUNT STOPKEY <- INDEX RANGE SCAN` (**bỏ hẳn SORT**, Cost **25**) | **1,00 ms** | `LIMIT <- FETCH <- IXSCAN` (**bỏ hẳn SORT**, `keys=33, docs=20`) |
| **Q3. Covering Query (chỉ lấy `categoryId, soldCount, price` cho 500 sp)** | | | | | |
| — Lấy thêm `name, stock` (phải đọc bảng/document) | 500 | 0,15 ms | `TABLE ACCESS BY INDEX ROWID <- INDEX RANGE SCAN` (Cost 25) | 4,20 ms | `PROJECTION_SIMPLE <- FETCH <- IXSCAN` (`docs=500`) |
| — **Covering / Index-Only Scan** | 500 | **0,15 ms** | Chỉ còn `INDEX RANGE SCAN IX_EXP_ESR` (**Cost 8**) | **2,60 ms** | `PROJECTION_COVERED <- IXSCAN` (**`docs=0`**) |

Nhận xét từ TN1:
- Trong Oracle, nếu câu truy vấn dùng `WHERE UPPER(name) LIKE ...`, một B-Tree index thông thường trên cột `name` bị vô hiệu hóa hoàn toàn (vẫn `TABLE ACCESS FULL`). Phải tạo **Function-Based Index** `ON products(UPPER(name))` để giảm thời gian từ **17,90 ms xuống 0,04 ms**.
- Trong cả 2 DBMS, đặt cột khoảng giá (`price`) trước cột sắp xếp (`sold_count`) vi phạm quy tắc ESR khiến DBMS phải quét toàn bộ 500 khóa thỏa khoảng giá rồi chạy bước `SORT` trong bộ nhớ. Đổi sang đúng thứ tự **ESR `(category_id, status, sold_count DESC, price)`** giúp loại bỏ hoàn toàn bước `SORT`: MongoDB chỉ duyệt đúng **33 khóa** để lấy đủ 20 sản phẩm đầu tiên, còn Cost của Oracle giảm từ **173 xuống 25**.
- Khi dùng `ALTER INDEX ix_exp_esr INVISIBLE`, CBO lập tức quay về `TABLE ACCESS FULL` (Cost 296) mà không cần xóa index; `ALTER INDEX ... VISIBLE` khôi phục lại ngay tức thì.

### TN2 (Q4 – Q6): Bitmap, Partial/Filtered, JSON/Wildcard, Multikey & Text Index (100.000 dòng/docs)

Script: [oracle/02_specialized_indexes.sql](oracle/02_specialized_indexes.sql) ([kết quả](results/oracle-02_specialized_indexes.txt)), [mongo/02_specialized_indexes.js](mongo/02_specialized_indexes.js) ([kết quả](results/mongo-02_specialized_indexes.txt)).

| Kịch bản (100.000 dòng/document) | Số dòng khớp | Oracle (Thời gian / Plan / Dung lượng) | MongoDB (Thời gian / Plan / Dung lượng) |
|---|---|---|---|
| **Q4a. Kết hợp 3 cột ít giá trị** (`status='DELIVERED' AND pay='EWALLET' AND region='HCM'`) | 6.666 | Không index: 4,34 ms (`FULL SCAN`)<br>3 B-Tree lẻ: 7,18 ms (**7.168 KB**)<br>**3 Bitmap Index**: **0,21 ms** (`BITMAP CONVERSION`, chỉ **384 KB** — nhỏ hơn 18,6×) | MongoDB không có Bitmap Index (dùng Compound hoặc Wildcard Index) |
| **Q4b. Chỉ đánh index 5% đơn `PENDING` (Partial / Filtered Index)** | 5.000 | Full index `(status, item_id)`: **3.072 KB**<br>Filtered `CASE WHEN status='PENDING'`: **128 KB** (giảm **95,8%**), truy vấn **0,09 ms** | Full index `{status:1, itemId:1}`: **892 KB**<br>`partialFilterExpression: {status:'PENDING'}`: **64 KB** (giảm **92,8%**), Covered (`docs=0`) |
| **Q5. Lọc thuộc tính động** (`brand='Asus' AND ram='16GB'`) | 5.000 | Chưa có index: 16,18 ms<br>**Function-Based JSON Index**: **0,19 ms** (3.072 KB, phải khai báo trước đường dẫn `$.brand, $.ram`) | Chưa có index: 43,40 ms (`COLLSCAN 100k docs`)<br>**Wildcard Index `attributes.$**`**: **19,00 ms** (`IXSCAN`, **1.512 KB**, **không cần biết trước tên thuộc tính**) |
| **Q6a. Lọc theo nhãn `tags = 'waterproof'`** | 4.000 | Qua `JSON_VALUE(attrs, '$.tag')` index: **0,19 ms** (3.072 KB) | Chưa có index: 44,80 ms (`COLLSCAN`)<br>**Multikey Index `{tags: 1}`**: **1,80 ms** (`IXSCAN 4.000 keys`, **956 KB**) |
| **Q6b. Tìm cụm từ `'chong nuoc'` giữa chuỗi mô tả** | 4.000 | `LIKE '%chong nuoc%'`: **27,17 ms** (`TABLE ACCESS FULL` vì `%` ở đầu làm mất tác dụng B-Tree) | Regex `/chong nuoc/`: 46,00 ms (`COLLSCAN`)<br>**Text Index `$text`**: **13,00 ms** (`TEXT_MATCH <- IXSCAN`, 11.084 KB) |

### TN3: Chi phí ghi (Write Overhead) khi tăng số lượng Index (100.000 dòng/docs)

Script: [oracle/03_write_overhead.sql](oracle/03_write_overhead.sql) ([kết quả](results/oracle-03_write_overhead.txt)), [mongo/03_write_overhead.js](mongo/03_write_overhead.js) ([kết quả](results/mongo-03_write_overhead.txt)).

| Cấu hình Index trên bảng/collection 100.000 dòng | Oracle: INSERT 100k | Oracle: UPDATE 20k | Oracle: Dung lượng Index | MongoDB: INSERT 100k | MongoDB: UPDATE 20k | MongoDB: Dung lượng Index |
|---|---|---|---|---|---|---|
| **0 index phụ** (chỉ PK / `_id`) | **380 ms** (1,0×) | **139 ms** (1,0×) | 2.048 KB (Bảng: 10.240 KB) | **1.098 ms** (1,0×) | **322 ms** (1,0×) | 2.708 KB (Disk: 5.624 KB) |
| **3 index phụ** (shop + ESR + tên) | **1.852 ms** (4,9×) | **307 ms** (2,2×) | 21.504 KB (gấp 2,1× bảng) | **1.757 ms** (1,6×) | **491 ms** (1,5×) | 12.304 KB (gấp 2,2× disk) |
| **6 index phụ** (+ PK = 7 index) | **3.620 ms** (9,5×) | **1.278 ms** (9,2×) | **37.888 KB** (gấp **3,7×** bảng) | **2.912 ms** (2,7×) | **793 ms** (2,5×) | **23.104 KB** (gấp **4,1×** disk) |

Nhận xét từ TN3:
- Khi tăng từ 0 lên 6 index phụ, thời gian `INSERT` và `UPDATE` trên Oracle chậm đi **~9,5 lần**, và tổng dung lượng các index (37,9 MB) lớn gấp **3,7 lần** dung lượng bảng dữ liệu gốc (10,2 MB).
- Trên MongoDB, thời gian `INSERT` chậm đi **2,7 lần**, `UPDATE` chậm đi **2,5 lần**, và dung lượng index (23,1 MB) lớn gấp **4,1 lần** dung lượng collection đã nén trên đĩa (5,86 MB).
- Bài học thực tế cho BKMart: chỉ tạo các index thực sự phục vụ truy vấn thường xuyên (như bộ 5 index trong `12_search_indexes.sql`), tuyệt đối không đánh index tràn lan trên mọi cột.

## 5. Tổng hợp so sánh Oracle vs MongoDB về Indexing

| Tiêu chí | Oracle 23ai | MongoDB 7.0 | Phù hợp hơn với BKMart |
|---|---|---|---|
| **Index ghép cho lọc + sắp xếp + khoảng giá (ESR)** | Rất mạnh: hỗ trợ `DESC`, Function-Based, CBO chọn plan chuẩn kèm `COUNT STOPKEY` | Rất mạnh: Compound ESR loại bỏ `SORT` stage, hỗ trợ `hint()` và Covered Query | **Ngang nhau** (Oracle nhỉnh hơn khi kết hợp JOIN `SHOPS`/`CATEGORIES`) |
| **Tìm kiếm trên biểu thức / không phân biệt hoa thường** | **Function-Based Index** (`UPPER(name)`) cực nhanh (0,04 ms) | Dùng Collation Index hoặc Text Index; regex không neo đầu `/.../` phải duyệt toàn bộ khóa | **Oracle** |
| **Mảng nhãn (`tags`) & thuộc tính động theo ngành hàng** | Cần JSON Function-Based Index (phải biết trước tên trường) hoặc JSON Search Index | **Multikey Index** (`tags`) và **Wildcard Index** (`attributes.$**`) tự nhiên, không cần biết trước schema | **MongoDB** |
| **Tìm kiếm toàn văn (Full-Text Search)** | Oracle Text (`CTXSYS.CONTEXT`), cấu hình phức tạp hơn | **Text Index** tích hợp sẵn, hỗ trợ đánh trọng số (`weights`) theo từng trường | **MongoDB** |
| **Index có điều kiện & tự hết hạn dữ liệu** | Giả lập Partial Index qua `CASE WHEN`; không có TTL Index tự động | **Partial Index** (`partialFilterExpression`) và **TTL Index** (`expireAfterSeconds`) có sẵn | **MongoDB** |
| **Báo cáo đa chiều trên cột ít giá trị** | **Bitmap Index** siêu nhỏ (nhỏ hơn 18×) và gộp nhiều điều kiện cực nhanh | Không có Bitmap Index | **Oracle** (chỉ cho bảng ít ghi/OLAP) |
| **Chi phí dung lượng Index** | Không nén mặc định (trừ khi bật `COMPRESS ADVANCED LOW`), tốn nhiều KB hơn | WiredTiger bật sẵn prefix compression cho mọi B-Tree index | **MongoDB** |

## 6. Kết luận & Đưa vào ứng dụng BKMart (F3, F4)

Từ kết quả thực nghiệm, nhóm áp dụng kiến trúc **kết hợp Index của cả 2 DBMS** vào chức năng **F3 (Tìm kiếm & lọc sản phẩm)** và **F4 (Chi tiết sản phẩm & đánh giá)** trong `backend/src/modules/products/`:

1. **Tìm kiếm từ khóa kết hợp (`GET /api/products?q=...`)**:
   - Bước 1 (MongoDB): truy vấn `product_details` bằng **Text Index `ix_details_text`** (`tags` trọng số 10, `attributes.brand` trọng số 5, `description` trọng số 1) để lấy danh sách `productId` khớp nhãn/mô tả/thương hiệu.
   - Bước 2 (Oracle): kết hợp danh sách `productId` từ Mongo với **Function-Based Index `ix_products_upper_name`** (`UPPER(p.name) LIKE ...`) và các bộ lọc danh mục, khoảng giá, số sao, tồn kho.
2. **Lọc danh mục, khoảng giá và sắp xếp (`GET /api/products?categoryId=&minPrice=&maxPrice=&sort=`)**:
   - Dùng **Composite ESR Index `ix_products_cat_status_sold (category_id, status, sold_count DESC, price)`**, `ix_products_status_price (status, price, product_id)` và `ix_products_status_created (status, created_at DESC, product_id DESC)`.
3. **Xem đánh giá, thống kê sao và kiểm tra quyền đánh giá (`GET/POST /api/products/:id/reviews`)**:
   - Bên MongoDB: dùng **Compound ESR Index `ix_reviews_prod_rating_date ({productId: 1, rating: 1, createdAt: -1})`** phục vụ cả phân trang danh sách review theo số sao lẫn pipeline `$match + $group` tính phân bố 1–5 sao; dùng `ix_reviews_user_prod_order` để kiểm tra nhanh đơn hàng nào đã được đánh giá.
   - Bên Oracle: dùng **`ix_orders_buyer_status (buyer_id, status, order_id)`** kết hợp `ix_order_items_prod` để xác thực người mua có đơn hàng `DELIVERED` chứa sản phẩm trước khi cho phép gửi đánh giá.

## Tài liệu tham khảo

1. Oracle, *Database Concepts 23ai*, ch. "Indexes and Index-Organized Tables" (B-Tree, Bitmap, Function-Based, Invisible Indexes).
2. Oracle, *SQL Tuning Guide 23ai*, "Using Indexes in Application Design".
3. MongoDB, *Manual 7.0*, "Indexes" (Single Field, Compound, Multikey, Text, Wildcard, Partial, TTL Indexes).
4. MongoDB, *The ESR (Equality, Sort, Range) Rule*, MongoDB Performance Best Practices.
