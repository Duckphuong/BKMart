# 3.1 Data storage & management — Oracle vs MongoDB

> Người phụ trách: TV1. Đây là bản nháp mục 3.1 của báo cáo. Mọi con số dưới đây lấy từ `results/`.
> Chạy lại toàn bộ: `npm run topic -- 01-storage`. Dọn dữ liệu thí nghiệm: `npm run topic -- 01-storage --file=99 --cleanup`.

## 1. Lý thuyết

### 1.1 Khái niệm chung

Tầng lưu trữ của một DBMS trả lời 3 câu hỏi: dữ liệu được **tổ chức logic** ra sao (bảng/collection), được **đặt vật lý**
lên đĩa thế nào (file, block/page, cách nén), và **làm sao đảm bảo không mất** khi máy tắt đột ngột (write-ahead log).
Lựa chọn ở tầng này quyết định dung lượng, tốc độ đọc/ghi và mức độ linh hoạt khi schema thay đổi.

### 1.2 Oracle

| Cấp | Thành phần | Ghi chú |
|---|---|---|
| Logic | Tablespace → Segment → Extent → Block | Mỗi bảng/index là 1 *segment*; segment cấp phát theo *extent* (64KB, tăng dần lên 1MB, 8MB...); *block* 8KB là đơn vị I/O nhỏ nhất |
| Vật lý | Datafile (`.dbf`), redo log, control file | Tablespace USERS của BKMart = `users01.dbf` |
| Trong block | Header, row directory, dữ liệu, **PCTFREE** | PCTFREE = % chừa lại cho UPDATE làm dòng dài ra |
| Định danh dòng | ROWID = (data object, file, block, slot) | Index lưu ROWID để nhảy thẳng tới dòng |
| Kiểu bảng | Heap, IOT, **Partitioned**, Cluster | Partition: chia 1 bảng thành nhiều segment theo khoảng giá trị |
| Nén | BASIC (nạp hàng loạt), ADVANCED (cả DML), HCC (chỉ Exadata) | Nén theo **block**: giá trị lặp trong block lưu 1 lần |
| Bán cấu trúc | Kiểu `JSON` (lưu nhị phân OSON từ 21c), LOB | Cho phép thuộc tính linh hoạt trong mô hình quan hệ |

### 1.3 MongoDB

| Cấp | Thành phần | Ghi chú |
|---|---|---|
| Logic | Database → Collection → Document (BSON) | Document tự mô tả, mỗi document có thể khác cấu trúc |
| Engine | **WiredTiger** | Mỗi collection và mỗi index là 1 file `.wt` riêng (B-tree) |
| Bộ nhớ | WiredTiger cache (~50% RAM − 1GB) | Trong cache dữ liệu ở dạng **giải nén** |
| Nén | snappy (mặc định), zlib, zstd, none | Nén theo **page** khi ghi xuống đĩa; index dùng prefix compression |
| Bền vững | Journal (WAL) + checkpoint 60 giây | Tương đương redo log |
| Giới hạn | **16MB / document**, độ sâu lồng 100 cấp | Buộc phải cân nhắc *nhúng* hay *tham chiếu* |
| Ràng buộc | `$jsonSchema` validator (tùy chọn) | Không có validator thì nhận mọi dữ liệu |
| Phân mảnh | Sharding (cần cluster) | Không có partition trên 1 node |

## 2. Môi trường thử nghiệm

| Thành phần | Giá trị |
|---|---|
| Máy | Intel Core i7-1355U, 16GB RAM, SSD NVMe Samsung; Docker Desktop (WSL2) cấp 12 vCPU, 8GB RAM |
| Oracle | Oracle AI Database 26ai Free 23.26 (giới hạn 2 CPU, 2GB RAM, 12GB dữ liệu), block 8KB |
| MongoDB | 7.0.45, replica set 1 node, WiredTiger cache 3,3GB |
| Dữ liệu | 100.000 sản phẩm (TN1), 200.000 mô tả (TN2), 20.000 đơn (TN3), 1.000.000 đơn / 24 tháng (TN4), 70.000 review (TN5) |
| Cách đo | Chạy 1 lần làm nóng cache, sau đó lấy trung bình 5 lần. **Không** tạo index phụ (index là topic 3.2) |

Dữ liệu 2 bên được sinh theo **cùng một công thức** (theo id), nên kết quả truy vấn giống hệt nhau (ví dụ Q1 đều ra 3.333 dòng).

## 3. Kiến trúc lưu trữ thực tế của BKMart (TN0)

Script: [oracle/00_overview.sql](oracle/00_overview.sql), [mongo/00_overview.js](mongo/00_overview.js).

- Oracle: schema `BKMART` nằm trong tablespace `USERS` (file `/opt/oracle/oradata/FREE/FREEPDB1/users01.dbf`, 611MB, tự mở rộng).
  Bảng `ORDERS` (5.000 dòng) chiếm 14 extent × 64KB = 112 block, trung bình **48,5 dòng/block**, `avg_row_len` = 138 byte.
  ROWID `AAAR5jAAYAAAAF4AAA` của đơn số 1 giải mã thành object 73315, file 24, block 376, slot 0. Đơn 2 và 3 nằm cùng block 376.
- MongoDB: 4 collection của ứng dụng có tổng **2,89MB BSON, chỉ chiếm 1,80MB trên đĩa** (snappy). Riêng `product_details`
  có document trung bình 933 byte, 1,78MB dữ liệu, 0,83MB trên đĩa. Mỗi collection là 1 file riêng, ví dụ `collection-47-…wt`.

## 4. Các thí nghiệm

### TN1. Thuộc tính khác nhau theo ngành hàng (vấn đề cốt lõi của sàn TMĐT)

Laptop có `cpu, ram, ssd, weightKg`; áo có `size, color, material`; điện thoại có `ram, storage, screen, batteryMah`;
sách có `author, pages, cover, year`. Oracle thử 3 thiết kế, MongoDB dùng 1 document có trường `attributes`.

Script: [oracle/01_flexible_attributes.sql](oracle/01_flexible_attributes.sql), [mongo/01_flexible_attributes.js](mongo/01_flexible_attributes.js).

| Tiêu chí (100.000 sản phẩm) | A. Oracle EAV | B. Oracle cột JSON | C. Oracle mỗi ngành 1 bảng | MongoDB document |
|---|---|---|---|---|
| Số bảng / collection | 2 | 2 | 5 (thêm ngành = thêm bảng) | **1** |
| Dung lượng (gồm bảng chung 7MB) | 30MB (375.000 dòng EAV) | 24,3MB | **14,9MB** | 8,75MB (6,0MB dữ liệu + 2,75MB `_id`) |
| Nạp thuộc tính | 1.418 ms | 549 ms | 277 ms | 1.247 ms (nạp cả sản phẩm qua mạng) |
| Q1: laptop RAM 16GB + CPU AMD | 13,4 ms | 30,6 ms | **0,5 ms** | 35,0 ms |
| Q2: sách 300–400 trang (so sánh số) | 5,0 ms (`TO_NUMBER` trên chuỗi) | 28,9 ms | **0,4 ms** | 29,4 ms |
| Q3: lấy đủ thuộc tính 1 sản phẩm | Phải gộp nhiều dòng (`JSON_OBJECTAGG`), **mất kiểu số** (`"weightKg":"2.1"`) | Đọc 1 cột | Phải biết trước bảng nào | Đọc 1 document |
| Q4: thêm thuộc tính `warrantyMonths` cho 25.000 laptop | INSERT 380 ms | `JSON_TRANSFORM` 1.190 ms | **`ALTER TABLE`** + UPDATE 90 ms | `updateMany $set` 242 ms |
| Ghi `pages = "ba trăm"` | **Nhận** (dữ liệu bẩn) | Nhận, trừ khi tự thêm CHECK | Chặn (ORA-01722) | **Nhận**, trừ khi có `$jsonSchema` (lỗi 121) |

Nhận xét:

- Thiết kế C nhanh và gọn nhất vì mỗi bảng nhỏ và có kiểu dữ liệu chặt. Đổi lại, mỗi ngành hàng mới phải tạo bảng mới,
  mỗi thuộc tính mới phải `ALTER TABLE` (DDL, tự động COMMIT, khóa bảng). Với sàn có hàng trăm ngành hàng thì không khả thi.
- EAV linh hoạt nhưng tốn chỗ nhất (13MB chỉ riêng index PK), mất kiểu dữ liệu, và mọi truy vấn đều phải nhiều lần `EXISTS`/JOIN.
  EAV lọc nhanh hơn JSON ở đây chỉ vì có sẵn index PK `(product_id, attr_name)`.
- Cột JSON của Oracle và document MongoDB cho tốc độ lọc tương đương (~30 ms, đều phải duyệt toàn bộ khi không có index).
  Cả 2 đều giữ được kiểu số và thêm thuộc tính không cần đổi schema. MongoDB nhỏ hơn đáng kể trên đĩa nhờ snappy.
- Cả 2 đều *mặc định không kiểm tra kiểu*. Muốn chặn dữ liệu bẩn phải tự thêm ràng buộc (CHECK của Oracle, `$jsonSchema` của Mongo).
  BKMart đã bật `$jsonSchema` cho mọi collection ([database/mongo/01_collections.js](../../database/mongo/01_collections.js)).

### TN2. Nén dữ liệu

200.000 mô tả sản phẩm sinh từ 60 đoạn mẫu (giống thực tế: các shop dùng chung mô tả mẫu), kèm 1 mã lô ngẫu nhiên.
Script: [oracle/02_compression.sql](oracle/02_compression.sql), [mongo/02_compression.js](mongo/02_compression.js).

| Oracle | Dung lượng | % | Full scan + LIKE |
|---|---|---|---|
| NOCOMPRESS | 64MB | 100% | 143,5 ms |
| BASIC, nạp theo thứ tự id | 57MB | 89,1% | 136,6 ms |
| ADVANCED, nạp theo thứ tự id | 64MB | 100% | — |
| BASIC, nạp có `ORDER BY description` | **10MB** | **15,6%** | **4,8 ms** |
| ADVANCED, nạp có `ORDER BY description` | 11MB | 17,2% | 5,1 ms |
| HCC (nén theo cột) | ORA-64307: chỉ chạy trên Exadata | | |

| MongoDB (WiredTiger) | Trên đĩa | % | Full scan + regex |
|---|---|---|---|
| none | 67,7MB | 100% | 130,8 ms |
| snappy (mặc định) | 14,0MB | 20,7% | 127,8 ms |
| zlib | 7,0MB | 10,4% | 124,6 ms |
| zstd | 7,0MB | 10,4% | 127,0 ms |
| zstd, nạp đã sắp xếp | **4,7MB** | **6,9%** | 135,6 ms |

Nhận xét:

- **Oracle nén theo giá trị lặp lại trong cùng 1 block** (symbol table). Khi nạp theo thứ tự id, 25 dòng liền nhau trong 1 block
  có 25 mô tả khác nhau, nên gần như không nén được. Chỉ cần `ORDER BY` lúc nạp, dung lượng giảm còn 1/6.
  Truy vấn còn nhanh hơn khoảng 30 lần, vì Oracle chỉ so khớp `LIKE` **1 lần cho mỗi giá trị** trong symbol table, không phải mỗi dòng.
- **WiredTiger nén cả page bằng thuật toán nén chung** (snappy/zlib/zstd), không phụ thuộc thứ tự dòng, nên luôn nén được 80–90%.
  Đổi lại, dữ liệu trong cache luôn ở dạng giải nén, nên thời gian quét gần như không đổi giữa các chế độ.
- BASIC chỉ nén khi nạp hàng loạt (CTAS, `INSERT /*+ APPEND */`). UPDATE 100.000 dòng trên bảng BASIC mất 0,65 s so với 0,58 s của ADVANCED.
  Với bảng OLTP (đơn hàng, sản phẩm) thì phải dùng ADVANCED, trên bản thương mại đây là tùy chọn trả phí (Advanced Compression).

### TN3. PCTFREE và row migration (Oracle)

Đơn hàng mới có ghi chú ~400 byte, sau đó được cập nhật dài thêm 80 byte. Script: [oracle/03_row_migration.sql](oracle/03_row_migration.sql).

| PCTFREE | Block | Dòng/block | Dòng bị migrate | Đọc 2.000 dòng theo PK |
|---|---|---|---|---|
| 0 | 1.126 | 17,8 | **3.158 (15,8%)** | 13,5 ms |
| 10 (mặc định) | 1.252 | 16,0 | 1.176 (5,9%) | 11,8 ms |
| 25 | 1.504 | 13,3 | **0** | 11,8 ms |

PCTFREE càng lớn thì tốn thêm block, nhưng chừa đủ chỗ cho dòng dài ra. Dòng bị migrate phải đọc 2 block mỗi lần truy cập
(chậm hơn khoảng 15%). `ALTER TABLE … MOVE ONLINE` sắp xếp lại và đưa số dòng migrate về 0.
MongoDB không có khái niệm này: WiredTiger không sửa tại chỗ mà ghi lại cả document/page mới (copy-on-write).
Bù lại, document càng lớn thì mỗi lần sửa càng tốn (xem TN5).

### TN4. Partitioning bảng đơn hàng theo tháng (Oracle)

1.000.000 đơn trong 24 tháng, `PARTITION BY RANGE (created_at) INTERVAL (1 MONTH)`: Oracle tự tạo 26 partition.
Script: [oracle/04_partitioning.sql](oracle/04_partitioning.sql).

| Thao tác | Bảng thường | Bảng partition |
|---|---|---|
| Kế hoạch "doanh thu tháng trước" | `TABLE ACCESS FULL`, cost 1.518 | `PARTITION RANGE ITERATOR` (Pstart/Pstop = KEY), cost **68** |
| Truy vấn 1 tháng (41.097 đơn) | 23,8 ms | **1,4 ms** (17 lần) |
| Quét cả 24 tháng | 11,3 ms | 12,3 ms (không lợi) |
| Bỏ 6 tháng cũ (224.655 đơn) | `DELETE` 270 ms, sinh undo/redo cho từng dòng | `DROP PARTITION` × 6: **62 ms**, chỉ sửa metadata |

*Partition pruning* chỉ đọc đúng partition của tháng cần tìm, kể cả khi không có index. Đây là cách các sàn TMĐT lưu đơn
hàng nhiều năm và lưu trữ (archive) dữ liệu cũ. MongoDB trên 1 node không có cơ chế tương đương. Gần nhất là *sharding*
(chia collection ra nhiều server theo shard key, cần cluster nhiều node) hoặc tự tách collection theo tháng ở tầng ứng dụng.

### TN5. Nhúng hay tham chiếu (MongoDB)

Review có nên nằm trong document sản phẩm không? Script: [mongo/03_embedding_vs_referencing.js](mongo/03_embedding_vs_referencing.js).

| Tiêu chí | E. Nhúng review trong sản phẩm | R. Collection `reviews` riêng |
|---|---|---|
| Giới hạn | Lỗi 10334 *BSONObj size … is invalid* ở review thứ **70.001** (document 16MB) | Không giới hạn |
| Thêm 1 review | 114 ms (`$push` + `$pop` trên document 16MB; ghi lại cả document) | **4,9 ms** |
| `$push` 1.000 review | 18 ms khi document nhỏ, 41 ms khi gần 16MB | — |
| Đọc sản phẩm + 10 review mới nhất | 13,9 ms (`$slice`), 139,6 ms nếu quên projection | **1,9 ms** (index `{productId, createdAt}`) |

Kết luận thiết kế: review là quan hệ **1-nhiều không giới hạn**, nên phải tách collection (BKMart đã làm vậy).
Ngược lại, giỏ hàng chỉ có vài món và luôn đọc/ghi cùng lúc (450 byte cho 5 món), nên nhúng `items` là đúng:
chỉ 1 lần đọc và cập nhật nguyên tử. Trong Oracle không có câu hỏi này: review luôn là bảng riêng có khóa ngoại.

## 5. Tổng hợp so sánh

| Tiêu chí | Oracle | MongoDB | Phù hợp hơn với BKMart |
|---|---|---|---|
| Thuộc tính linh hoạt theo ngành hàng | Được (JSON/EAV) nhưng phải chọn thiết kế, EAV/bảng riêng có nhược điểm lớn | Tự nhiên, 1 document | **MongoDB** |
| Dữ liệu cấu trúc cố định, cần kiểu chặt | Rất tốt (bảng riêng nhanh nhất, ràng buộc chặt) | Phải tự khai báo validator | **Oracle** |
| Dung lượng | Nén mạnh khi dữ liệu được sắp xếp, nén OLTP tốn phí | Mặc định đã nén 80–90% | MongoDB |
| Dữ liệu lịch sử lớn theo thời gian (đơn hàng) | Partition + `DROP PARTITION` | Cần sharding (cluster) | **Oracle** |
| Cập nhật làm bản ghi lớn lên | PCTFREE + row migration, cần tinh chỉnh | Ghi lại cả document, document lớn thì chậm | Ngang nhau |
| Quan hệ 1-nhiều lớn | Bảng riêng + FK, tự nhiên | Phải tự chọn nhúng/tham chiếu, giới hạn 16MB | Oracle |

## 6. Kết luận cho BKMart

- **MongoDB** cho thông tin mô tả, thuộc tính và biến thể sản phẩm (`product_details`). Chức năng F1 dùng đúng điểm mạnh này:
  form sản phẩm gợi ý thuộc tính bằng aggregation `$objectToArray` trên các sản phẩm cùng danh mục, không cần đổi schema khi thêm ngành hàng mới.
- **MongoDB** cho giỏ hàng (nhúng `items`), review (tách collection), log (ghi nhiều, nén tốt).
- **Oracle** cho dữ liệu có cấu trúc cố định và tăng mạnh theo thời gian: đơn hàng, chi tiết đơn, thanh toán.
  Khi dữ liệu lớn nên partition `ORDERS` theo tháng (TN4) và đặt PCTFREE phù hợp cho bảng hay bị cập nhật.
- Phần cốt lõi của sản phẩm (giá, tồn kho) vẫn để ở Oracle vì nó tham gia transaction đặt hàng (xem mục 3.3, 3.4).

## Tài liệu tham khảo

1. Oracle, *Database Concepts 23ai*, ch. "Logical Storage Structures", "Tables and Table Clusters" (Table Compression), "Partitions".
2. Oracle, *JSON Developer's Guide 23ai*, "OSON format and the JSON data type".
3. MongoDB, *Manual 7.0*, "WiredTiger Storage Engine", "Compression", "Data Modeling: Embedded vs References", "BSON Document Size Limit".
4. MongoDB, *Building with Patterns: The Attribute Pattern*, MongoDB Blog.
