# 3.5 Query Processing — Oracle vs MongoDB (Bonus)

> Người phụ trách: TV2. Đây là bản nháp mục 3.5 của báo cáo. Mọi con số dưới đây lấy trực tiếp từ `results/`.
> Chạy lại toàn bộ: `npm run topic -- 05-query-processing`. Dọn dữ liệu thí nghiệm: `npm run topic -- 05-query-processing --file=99 --cleanup`.

## 1. Lý thuyết

### 1.1 Khái niệm chung

Bộ xử lý truy vấn (Query Processor) biến một câu truy vấn khai báo (SQL hoặc MQL / Aggregation Pipeline) thành một kế hoạch thực thi vật lý (Execution Plan) hiệu quả nhất để lấy dữ liệu từ tầng lưu trữ.
Hai kiến trúc tối ưu hóa điển hình:
- **Cost-Based Optimizer (CBO) dựa trên thống kê** (Oracle): tính chi phí I/O + CPU ước lượng cho hàng chục phương án dựa trên số liệu thống kê (`DBMS_STATS`: số dòng, số block, số giá trị phân biệt, histogram) rồi chọn phương án có `Cost` thấp nhất.
- **Empirical Multi-Plan Trial** (MongoDB): không duy trì bảng thống kê phân phối cột phức tạp mà cho các kế hoạch ứng viên chạy đua thử trên một số lượng bước làm việc (`works`) thực tế; kế hoạch nào trả về kết quả nhanh nhất và tốn ít bước nhất sẽ đạt điểm (`score`) cao nhất và được lưu vào **Plan Cache**.

### 1.2 Cơ chế trong Oracle

1. **3 giai đoạn xử lý câu lệnh SQL**:
   - **Parse**: kiểm tra cú pháp, quyền hạn, và băm chuỗi SQL để tìm trong Shared Pool (Library Cache). Nếu đã có sẵn kế hoạch thực thi (**Soft Parse**), Oracle nhảy thẳng sang thực thi. Nếu chưa có (**Hard Parse** — thường do nối chuỗi literal thay vì dùng bind variable `:id`), Oracle phải chạy bộ tối ưu hóa từ đầu và giữ chốt bộ nhớ (latch).
   - **Optimize (CBO)**: biến đổi truy vấn (Query Transformation: đẩy vị từ, gộp view, đặt `GROUP BY` sớm `VW_GBC`), ước lượng số dòng (`Cardinality / Rows`) từ thống kê `DBMS_STATS` + Histogram, và chọn thuật toán truy cập / kết nối.
   - **Execute & Fetch**: thực thi cây kế hoạch và trả dòng kết quả.
2. **3 thuật toán kết nối (Join Methods)**:
   - **Nested Loops Join (`USE_NL`)**: duyệt từng dòng của bảng ngoài (driving table) và tra cứu index trên bảng trong. Tối ưu nhất cho truy vấn OLTP lấy ít dòng.
   - **Hash Join (`USE_HASH`)**: băm bảng nhỏ hơn vào bộ nhớ (PGA), sau đó quét bảng lớn một lần để dò bảng băm. Tối ưu nhất cho truy vấn thống kê (OLAP) kết nối tập dữ liệu lớn.
   - **Sort-Merge Join (`USE_MERGE`)**: sắp xếp cả 2 nguồn theo khóa nối rồi trộn; hiệu quả khi dữ liệu đã được sắp xếp sẵn từ index hoặc điều kiện nối không bằng (`<, >`).

### 1.3 Cơ chế trong MongoDB

1. **Query Planner & Plan Cache**:
   - Khi có nhiều index phù hợp, Query Planner dựng các kế hoạch ứng viên và cho chạy thử song song từng chặng (`trial period`). Kế hoạch thắng cuộc (`winningPlan`, không phát sinh bước `SORT` chặn hoặc duyệt ít khóa nhất) được ghi vào **Plan Cache** theo hình dạng truy vấn (`query shape`).
2. **Tối ưu Aggregation Pipeline**:
   - **Predicate Pushdown (`$match` đầu pipeline)**: đặt `$match` trên trường gốc ở ngay đầu pipeline giúp MongoDB đẩy điều kiện xuống tầng `IXSCAN`. Nếu tính toán `$project` / `$addFields` trước rồi mới `$match`, MongoDB phải quét toàn bộ collection (`COLLSCAN`).
   - **Top-K Sort Coalescing (`$sort` + `$limit`)**: khi `$limit` đứng ngay sau `$sort`, MongoDB chỉ giữ một heap $K$ phần tử lớn nhất trong RAM thay vì sắp xếp toàn bộ tập dữ liệu.
3. **Kết nối dữ liệu (`$lookup` vs Embedded Document)**:
   - `$lookup` thực hiện kết nối kiểu **Indexed Nested Loop** (hoặc Collection Scan nếu quên đánh index trên `foreignField`); MongoDB (Classic Engine) không dùng Hash Join cho `$lookup` giữa các collection lớn, nên thiết kế nhúng (**Embedded**) hoặc đánh index khóa ngoại là yếu tố sống còn.

## 2. Môi trường thử nghiệm

| Thành phần | Giá trị |
|---|---|
| Máy & Docker | macOS / Docker Desktop, container `bkmart-oracle` và `bkmart-mongo` |
| Oracle | Oracle AI Database 26ai Free (23.26), PDB `FREEPDB1` |
| MongoDB | MongoDB 7.0 (replica set `rs0`) |
| Dữ liệu thí nghiệm | TN1: `EXP_QP_STATS` / `exp_qp_stats` (**50.000 đơn hàng**, phân phối lệch: 95% `DELIVERED`, 4% `CANCELLED`, 1% `PENDING`); TN2: **500 shop + 50.000 đơn hàng + 100.000 dòng chi tiết đơn** |
| Cách đo | Chạy 1 lần làm nóng cache, sau đó chạy 5 lần lấy trung bình (ms) |

## 3. Các thí nghiệm thực tế

### TN1 (Oracle): Hard Parse vs Soft Parse (Bind Variable) & Thống kê Histogram trên dữ liệu lệch

Script: [oracle/01_parse_and_stats.sql](oracle/01_parse_and_stats.sql) ([kết quả](results/oracle-01_parse_and_stats.txt)).

#### 1) Hard Parse (nối chuỗi) vs Soft Parse (Bind Variable `:id`) cho 1.000 lần truy vấn đơn hàng

| Cách viết câu lệnh SQL (1.000 lần liên tiếp) | Tổng thời gian | Tỉ lệ |
|---|---|---|
| Nối chuỗi `'... WHERE order_id = ' \|\| i` (**1.000 lần Hard Parse**) | **897,22 ms** | 1,0× |
| Dùng Bind Variable `'... WHERE order_id = :id'` (**1 Hard Parse + 999 Soft Parse**) | **10,90 ms** | **Nhanh gấp 82,3×** |

Giải thích: Mỗi lần nối chuỗi tạo ra một câu SQL có mã băm khác nhau, buộc Oracle phải phân tích cú pháp và chạy CBO tối ưu lại từ đầu 1.000 lần (tốn ~0,89 ms/câu chỉ riêng tiền xử lý). Dùng bind variable `:id` giúp tái sử dụng ngay kế hoạch trong Library Cache, giảm thời gian 1.000 câu xuống chỉ **10,90 ms** (đồng thời chống triệt để SQL Injection). Đây là lý do quy ước của nhóm bắt buộc 100% câu SQL trong `backend/` phải dùng `:bind`.

#### 2) Ảnh hưởng của `DBMS_STATS` & Histogram trên cột lệch (`status`: 1% `PENDING`, 95% `DELIVERED`)

| Trạng thái thống kê & Truy vấn | Số dòng thực tế | Ước lượng của CBO (`Rows`) | Kế hoạch CBO chọn | Thời gian trung bình |
|---|---|---|---|---|
| **Chưa có Histogram (`SIZE 1`)** — `WHERE status = 'PENDING'` | 500 (1%) | **16.667** (tưởng 33,3%) | Chọn nhầm `TABLE ACCESS FULL` (Cost 256) | 0,78 ms |
| **Có Frequency Histogram** — `WHERE status = 'PENDING'` | 500 (1%) | **500** (chính xác) | Chọn đúng `INDEX RANGE SCAN IX_EXP_QP_STATUS` (Cost 26) | **0,03 ms** (nhanh gấp **26×**) |
| **Có Frequency Histogram** — `WHERE status = 'DELIVERED'` | 47.500 (95%) | **47.500** (chính xác) | Chọn đúng `TABLE ACCESS FULL` (Cost 256) | **0,84 ms** |
| Ép Hint `/*+ INDEX */` sai cho `status = 'DELIVERED'` (95%) | 47.500 (95%) | 47.500 | `INDEX RANGE SCAN` + đọc ngẫu nhiên từng block | 1,06 ms (chậm hơn Full Scan) |

### TN1 (MongoDB): Query Planner Multi-Plan Trial, Plan Cache & Tối ưu Aggregation Pipeline

Script: [mongo/01_planner_and_pipeline.js](mongo/01_planner_and_pipeline.js) ([kết quả](results/mongo-01_planner_and_pipeline.txt)).

- **Đua kế hoạch ứng viên (`allPlansExecution`)**: Với truy vấn `find({ shopId: 10, status: "DELIVERED" }).sort({ total: -1 })` khi có 3 index (`{status:1}`, `{shopId:1}`, `{shopId:1, status:1, total:-1}`):
  - **Ứng viên #1 (`ix_shop_status_total`)**: đạt `score = 2.9903` (`keysExamined = 100, docsExamined = 100`, trả về kết quả ngay mà không cần stage `SORT`) → trở thành **Winning Plan** và được lưu vào **Plan Cache**.
  - **Ứng viên #2 & #3 (`ix_shop_only`, `ix_status_only`)**: bị loại (`rejectedPlans = 2`, `score = 1.0001`) vì phải qua bước `SORT` chặn trong bộ nhớ.
- **Tối ưu Aggregation Pipeline (50.000 đơn hàng)**:

| Kịch bản Aggregation Pipeline | Thời gian trung bình | Giải thích |
|---|---|---|
| Pipeline A: Tính toán `$project` trước rồi mới `$match` | 86,20 ms | Phải quét toàn bộ 50.000 docs (`COLLSCAN`) rồi tính chuỗi cho từng doc |
| Pipeline B: **Đẩy `$match` trên trường gốc lên đầu** | **3,40 ms** (nhanh gấp **25,4×**) | Đẩy điều kiện lọc xuống `IXSCAN ix_shop_status_total`, chỉ đọc đúng 100 docs |
| Pipeline C: `$sort` toàn bộ 50.000 docs rồi cắt 10 phần tử ở client | 338,80 ms | Sắp xếp toàn bộ 50.000 document trong bộ nhớ |
| Pipeline D: **Gộp `$sort` + `$limit: 10` ngay trong pipeline** | **15,80 ms** (nhanh gấp **21,4×**) | Tối ưu Top-K heap sort, chỉ giữ 10 phần tử lớn nhất khi duyệt |

### TN2: So sánh 3 thuật toán Join (Oracle) và 3 cách kết nối "Đơn hàng + Sản phẩm + Shop" (Oracle vs MongoDB)

Script: [oracle/02_join_algorithms.sql](oracle/02_join_algorithms.sql) ([kết quả](results/oracle-02_join_algorithms.txt)), [mongo/02_lookup_vs_embedding.js](mongo/02_lookup_vs_embedding.js) ([kết quả](results/mongo-02_lookup_vs_embedding.txt)).
Cùng bộ dữ liệu: **500 shop + 50.000 đơn hàng + 100.000 dòng chi tiết đơn**.

#### Bảng 1: So sánh Nested Loops vs Hash Join vs Sort-Merge Join trong Oracle

| Kịch bản truy vấn trên Oracle | CBO tự chọn | `USE_NL` (Nested Loops) | `USE_HASH` (Hash Join) | `USE_MERGE` (Sort-Merge) | Nhận xét |
|---|---|---|---|---|---|
| **Kịch bản A (OLTP — tập nhỏ)**: lấy 20 đơn + 40 món + shop của `buyer_id = 42` | **0,06 ms** (`NESTED LOOPS`) | **0,08 ms** | 8,58 ms (chậm hơn 143×) | 24,45 ms (chậm hơn 407×) | Tập ngoài nhỏ (20 đơn) + có index PK bảng trong → **Nested Loops** nhanh tức thì; Hash Join tốn công dựng bảng băm cho cả bảng lớn |
| **Kịch bản B (OLAP — tập lớn)**: tổng hợp doanh thu theo thành phố trên toàn bộ 50.000 đơn + 100.000 món | **24,25 ms** (`HASH JOIN` + `VW_GBC`) | 70,54 ms (chậm hơn 3,4×) | **20,75 ms** | 59,06 ms (chậm hơn 2,8×) | Kết nối toàn bảng lớn → **Hash Join** đọc tuần tự 1 lần nhanh gấp **3,4 lần** Nested Loops |

#### Bảng 2: Đối chiếu 3 cách làm "Đơn hàng kèm sản phẩm kèm shop" (Oracle JOIN vs Mongo `$lookup` vs Mongo Embedded)

| Phương pháp | Kịch bản A: Lấy 20 đơn hàng kèm món & shop của 1 người mua (OLTP) | Kịch bản B: Thống kê doanh thu theo thành phố trên 50.000 đơn + 100.000 món (OLAP) | Dung lượng đĩa + Index | Nhận xét thực tế |
|---|---|---|---|---|
| **1. Oracle `JOIN` (3 bảng chuẩn hóa)** | **0,06 ms** (`NESTED LOOPS` qua index) | **20,75 ms** (`HASH JOIN` + `HASH GROUP BY`) | Chuẩn hóa, không lặp tên shop/sản phẩm | **Nhanh và linh hoạt nhất** cho cả OLTP (Nested Loops) lẫn OLAP báo cáo lớn (Hash Join) |
| **2a. MongoDB `$lookup` (chưa có index `orderId` trên `items`)** | **822,00 ms** (quét 20 × 100.000 docs!) | Rất chậm (treo nếu dữ liệu lớn) | Disk: 5.904 KB + Index: 2.000 KB | Bẫy kinh điển: quên đánh index trên `foreignField` của `$lookup` làm hiệu năng sụp đổ |
| **2b. MongoDB `$lookup` (đã có index `orderId` trên `items`)** | **3,80 ms** (nhanh gấp **216×** so với chưa có index) | **2.495,00 ms** (chậm hơn Oracle Hash Join **120×**) | Disk: 5.904 KB + Index: 5.340 KB | Đủ tốt cho truy vấn OLTP 1 người dùng (3,8 ms), nhưng rất kém khi thống kê toàn sàn vì phải tra index 50.000 lần |
| **3. MongoDB Embedded (nhúng sẵn `shop` và mảng `items[]` vào đơn hàng)** | **2,20 ms** (đọc 1 lần duy nhất, không cần join) | **88,40 ms** (`$match` + `$unwind` + `$group`, nhanh gấp **28,2×** so với `$lookup`) | Disk: **4.332 KB** + Index: **1.688 KB** (gọn hơn nhờ nén chung 1 collection) | Rất tốt khi dữ liệu con gắn chặt với cha và ít thay đổi, nhưng khó kiểm tra ràng buộc khóa ngoại sang bảng `PRODUCTS`/`VOUCHERS` |

## 4. Tổng hợp so sánh Oracle vs MongoDB về Query Processing

| Tiêu chí | Oracle 23ai | MongoDB 7.0 | Phù hợp hơn với BKMart |
|---|---|---|---|
| **Bộ tối ưu hóa (Optimizer)** | **CBO dựa trên thống kê (`DBMS_STATS`) + Histogram**, biết biến đổi truy vấn sâu (Group-By Placement, Join Reordering) | **Empirical Multi-Plan Trial** (chạy thử các index ứng viên và lưu Plan Cache) | **Oracle** cho truy vấn phức tạp; **MongoDB** đơn giản, ít cần DBA tinh chỉnh thống kê |
| **Thuật toán kết nối (Join)** | Có đủ **Nested Loops, Hash Join, Sort-Merge Join** | `$lookup` chủ yếu chạy kiểu Nested Loop; khuyến khích nhúng (Embedding) để tránh join | **Oracle** vượt trội tuyệt đối khi cần JOIN nhiều bảng và báo cáo OLAP (nhanh gấp 120× `$lookup`) |
| **Xử lý Pipeline / Thống kê theo tài liệu** | SQL `GROUP BY`, Window Functions (`COUNT(*) OVER ()`), Subquery | **Aggregation Pipeline (`$match`, `$unwind`, `$group`, `$objectToArray`)** rất tự nhiên trên mảng/JSON lồng nhau | **Oracle** cho thống kê doanh thu (F9); **MongoDB** cho phân bố sao review (F4) và gợi ý thuộc tính động (F1) |

## 5. Kết luận cho BKMart

1. **Đơn hàng (`ORDERS`), Chi tiết đơn (`ORDER_ITEMS`), Thanh toán (`PAYMENTS`) và Thống kê doanh thu (F6, F7, F9)** đặt ở **Oracle** là hoàn toàn chính xác:
   - Khi khách hàng xem lịch sử đơn của mình (F7 — tập nhỏ), CBO của Oracle tự động chọn **Nested Loops Join** với thời gian chỉ **0,06 ms**.
   - Khi Admin/Seller xem Dashboard thống kê doanh thu toàn sàn (F9 — tập lớn), CBO tự động chuyển sang **Hash Join** chỉ mất **~21 ms** (nhanh gấp **120 lần** so với dùng `$lookup` trên các collection tách rời của MongoDB).
2. **Giỏ hàng (`carts`), Chi tiết sản phẩm (`product_details`) và Đánh giá (`reviews`)** đặt ở **MongoDB**:
   - Giỏ hàng nhúng sẵn mảng `items[]` giúp mỗi lần xem/sửa giỏ chỉ đọc đúng 1 document mà không cần join.
   - Thống kê phân bố 1–5 sao ở trang Chi tiết sản phẩm (F4) dùng Aggregation Pipeline `[$match: {productId}, $group: {_id: "$rating", count: {$sum: 1}}]` đẩy `$match` lên đầu tận dụng thẳng index `ix_reviews_prod_rating_date`.

## Tài liệu tham khảo

1. Oracle, *SQL Tuning Guide 23ai*, ch. "Query Optimizer Concepts", "Optimizer Statistics", "Understanding Joins" (Nested Loops, Hash, Sort-Merge).
2. MongoDB, *Manual 7.0*, "Query Plans", "Plan Cache", "Aggregation Pipeline Optimization".
