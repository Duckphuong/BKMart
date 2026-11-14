# 3.4 Concurrency Control — Oracle vs MongoDB

> Người phụ trách: TV4. Đây là bản nháp mục 3.4 của báo cáo. Mọi con số dưới đây lấy trực tiếp từ `results/`.
> Chạy lại toàn bộ: `npm run topic -- 04-concurrency`, rồi `node topics/04-concurrency/load/oversell-bench.mjs` và `node topics/04-concurrency/load/flash-sale.mjs` (cần backend đang chạy).
> Dọn dữ liệu thí nghiệm: `npm run topic -- 04-concurrency --file=99 --cleanup`.
> Đưa vào ứng dụng BKMart: [backend/src/modules/flash-sales/](../../backend/src/modules/flash-sales/) (F8 · Flash sale).

## 1. Lý thuyết

### 1.1 Khái niệm chung

Kiểm soát đồng thời (concurrency control) bảo đảm nhiều transaction chạy cùng lúc vẫn cho kết quả như khi chạy lần lượt. Nếu không kiểm soát, sẽ xảy ra các hiện tượng:

| Hiện tượng | Mô tả | Ví dụ trong BKMart |
|---|---|---|
| **Lost update** | 2 transaction cùng đọc 1 giá trị rồi cùng ghi, ghi sau đè ghi trước | 2 người mua cùng đọc `stock = 10`, cùng ghi `9`: bán 2 nhưng kho chỉ giảm 1 |
| **Dirty read** | Đọc dữ liệu transaction khác chưa commit | Thấy đơn hàng sẽ bị rollback |
| **Non-repeatable read** | Đọc 2 lần cùng 1 dòng ra 2 giá trị khác nhau | Báo cáo tồn kho lệch giữa 2 lần đọc |
| **Phantom** | Đọc 2 lần cùng điều kiện ra số dòng khác nhau | Đếm đơn PENDING 2 lần ra 2 số |
| **Oversell** | Hệ quả nghiệp vụ của lost update | Bán 200 suất flash sale khi chỉ có 10 |

Hai trường phái: **bi quan** (pessimistic — khóa trước khi sửa, người đến sau chờ) và **lạc quan** (optimistic — cứ làm, khi ghi mới kiểm tra xung đột và thử lại).

### 1.2 Cơ chế trong Oracle

| Cơ chế | Đặc điểm |
|---|---|
| **MVCC dựa trên undo** | Mỗi câu lệnh đọc một ảnh nhất quán theo SCN; bản cũ được dựng lại từ undo. Người đọc không chặn người ghi và ngược lại |
| **Khóa cấp dòng (TX lock)** | `UPDATE`/`DELETE`/`SELECT … FOR UPDATE` khóa đúng dòng bị sửa, không leo thang lên khóa bảng. Người ghi sau xếp hàng chờ |
| **Write consistency (statement restart)** | Khi `UPDATE … WHERE` phải chờ khóa, Oracle đánh giá lại điều kiện trên bản mới nhất sau khi được khóa — nền tảng của "UPDATE có điều kiện" |
| **Isolation level** | `READ COMMITTED` (mặc định, ảnh nhất quán theo câu lệnh), `SERIALIZABLE` (ảnh nhất quán theo transaction, ghi đè dòng đã bị sửa → **ORA-08177**), `READ ONLY` |
| **FOR UPDATE NOWAIT / WAIT n / SKIP LOCKED** | Không chờ (**ORA-00054**), chờ có hạn, hoặc bỏ qua dòng đang bị khóa (chia việc cho nhiều worker) |
| **Phát hiện deadlock** | Tự phát hiện chu trình chờ, hủy câu lệnh của 1 session với **ORA-00060** |

### 1.3 Cơ chế trong MongoDB

| Cơ chế | Đặc điểm |
|---|---|
| **Nguyên tử cấp document** | Mọi thao tác ghi trên 1 document (kể cả nhiều trường, mảng lồng nhau) là nguyên tử; `findOneAndUpdate` có điều kiện = kiểm tra + ghi trong 1 bước |
| **WiredTiger: kiểm soát lạc quan** | Không có khóa dòng chờ được; 2 thao tác cùng sửa 1 document thì 1 bên gặp xung đột và được thử lại nội bộ (ngoài transaction) |
| **Multi-document transaction** | Snapshot isolation (`readConcern: "snapshot"`), yêu cầu replica set. Ghi đụng document mà transaction khác đang sửa → **WriteConflict (code 112)**, nhãn `TransientTransactionError`, ứng dụng phải retry (`session.withTransaction` tự làm) |
| **Optimistic locking ở tầng ứng dụng** | Thêm trường `version`, ghi kèm điều kiện `version` đã đọc; `modifiedCount = 0` nghĩa là có người ghi trước → đọc lại và thử lại |
| **Không có `SELECT … FOR UPDATE`** | Không có khóa bi quan tường minh cho người dùng |

## 2. Môi trường thử nghiệm

| Thành phần | Giá trị |
|---|---|
| Máy & Docker | Windows 11 / Docker Desktop, container `bkmart-oracle` và `bkmart-mongo` |
| Oracle | Oracle Database Free 23ai (`gvenzl/oracle-free:23`), PDB `FREEPDB1` (giới hạn 2 CPU / 2GB RAM) |
| MongoDB | MongoDB 7.0, replica set 1 node `rs0`, engine WiredTiger |
| Dữ liệu thí nghiệm | `EXP_FLASH_STOCK` / `exp_flash_stock`: 1 sản phẩm flash sale **10 suất**; `EXP_FLASH_ORDERS` / `exp_flash_orders`: đơn bán được |
| Tải | **200 request đồng thời** (`Promise.all` trong Node), Oracle pool **50** connection (`--pool=50`), Mongo `maxPoolSize = 50` |
| Cách đo | 1 lần làm nóng + **5 lần đo**, lấy trung bình; mỗi lần đặt lại kho = 10 |

> Pool nhỏ (mặc định của `oracledb` là 4) làm request xếp hàng chờ connection, mức tranh chấp thật thấp hơn nhiều. Vì vậy khi chạy load test qua API đặt `ORACLE_POOL_MAX=50` trong `.env`.

## 3. Kịch bản (gắn với nghiệp vụ BKMart)

**Flash sale 0 giờ:** một sản phẩm còn 10 suất, 200 người cùng bấm "Mua ngay" trong cùng một giây. Yêu cầu: bán đúng 10 đơn, không bán quá, không mất cập nhật tồn kho, mỗi người chỉ mua 1 suất. Ngoài ra checkout giỏ hàng có nhiều sản phẩm có thể khóa sản phẩm theo thứ tự khác nhau (deadlock).

## 4. Thực hiện trên Oracle

### TN1 — Hai session thật chạy xen kẽ ([oracle/01_two_sessions.sh](oracle/01_two_sessions.sh), kết quả [results/oracle-01_two_sessions.txt](results/oracle-01_two_sessions.txt))

Script mở 2 tiến trình `sqlplus` song song (S1, S2) bên trong container, thứ tự xen kẽ điều khiển bằng `DBMS_SESSION.SLEEP`, mỗi dòng log có mốc thời gian.

| # | Kịch bản | Kết quả quan sát |
|---|---|---|
| 1 | Đọc `stock` rồi mới ghi `stock = v - 1` (READ COMMITTED) | S1, S2 cùng đọc 10; S2 chờ S1 nhả khóa rồi ghi 9. **Bán 2 đơn, kho 10 → 9: lost update** |
| 2 | `UPDATE … SET stock = stock - 1 WHERE stock > 0` | S2 chờ S1 commit, Oracle đánh giá lại điều kiện trên bản mới. **Kho 10 → 8, đúng 2 đơn** |
| 3a | READ COMMITTED, đọc 2 lần trong khi S2 bán 3 suất | Lần 1 = 10, lần 2 = 7: **non-repeatable read** |
| 3b | SERIALIZABLE, cùng kịch bản rồi S1 sửa dòng đó | 2 lần đọc đều = 10 (ảnh lúc bắt đầu transaction); `UPDATE` → **ORA-08177: can't serialize access** |
| 4 | S1 `UPDATE stock = 0` chưa commit, S2 `SELECT` | S2 đọc ngay `stock = 10` từ undo, **không phải chờ** |
| 5 | S1 khóa SP1 rồi xin SP2, S2 khóa SP2 rồi xin SP1 | Sau ~3,5 giây S1 nhận **ORA-00060: deadlock detected**, S2 đi tiếp và commit |
| 6 | S1 giữ slot 1–3 bằng `FOR UPDATE`; S2 dùng NOWAIT rồi SKIP LOCKED | NOWAIT → **ORA-00054**; SKIP LOCKED lấy ngay slot 4–6 |

### TN2 — 200 request đồng thời ([load/oversell-bench.mjs](load/oversell-bench.mjs))

4 cách giữ suất trên cùng bảng `EXP_FLASH_STOCK`:
1. **Không kiểm soát**: `SELECT stock` → `UPDATE SET stock = :v - 1`.
2. **UPDATE có điều kiện**: `UPDATE … SET stock = stock - 1 WHERE stock > 0`, `rowsAffected = 0` là hết suất.
3. **Khóa bi quan**: `SELECT … FOR UPDATE` → kiểm tra → `UPDATE`.
4. **SERIALIZABLE + retry**: gặp ORA-08177 thì rollback và thử lại (tối đa 50 lần).

## 5. Thực hiện trên MongoDB

### TN1 — Oversell, update nguyên tử, version ([mongo/01_oversell_and_atomic.js](mongo/01_oversell_and_atomic.js))

`mongosh` chạy 1 luồng nên mô phỏng 20 người mua xen kẽ: tất cả đọc trước rồi lần lượt ghi.

| Cách | qty cuối | Số đơn | Ghi chú |
|---|---|---|---|
| Đọc rồi `$set qty = đã đọc - 1` | 9 | **20** | Oversell gấp đôi + lost update |
| `findOneAndUpdate({ qty: { $gt: 0 } }, { $inc: { qty: -1 } })` | 0 | 10 | Đúng, không cần transaction |
| Optimistic `version` + retry | 0 | 10 | 19 lần phải thử lại |

### TN2 — Snapshot isolation và WriteConflict ([mongo/02_write_conflict.js](mongo/02_write_conflict.js))

- T1 `$inc` chưa commit, T2 đọc vẫn thấy `qty = 10` (không dirty read).
- T2 ghi cùng document → **`WriteConflict` (code 112), `errorLabels = ["TransientTransactionError"]`**, không chờ như Oracle.
- Retry theo nhãn lỗi: lần 1 commit thành công, `qty = 8`.
- Đọc ngoài transaction trả về bản đã commit sau 3 ms, không bị chặn.

### TN3 — 200 request đồng thời ([load/oversell-bench.mjs](load/oversell-bench.mjs))

1. **Không kiểm soát**: `findOne` → `updateOne $set`.
2. **Update có điều kiện**: `findOneAndUpdate({ qty: { $gt: 0 } }, { $inc: { qty: -1 } })`.
3. **Optimistic version**: thay cho khóa bi quan (MongoDB không có `FOR UPDATE`).
4. **Transaction + retry**: `session.withTransaction` (đọc → `$inc` → ghi đơn).

## 6. So sánh

### 6.1 200 request đồng thời tranh 10 suất ([results/oversell-bench.csv](results/oversell-bench.csv))

| DBMS | Cách | Đơn thành công (TB) | Lần đo sai* | Thời gian TB (ms) | Throughput (req/s) | Retry TB |
|---|---|---|---|---|---|---|
| Oracle | Không kiểm soát | **200** | 5/5 | 678,1 | 295 | 0 |
| Oracle | **UPDATE có điều kiện** | 10 | 0/5 | **110,1** | **1.816** | 0 |
| Oracle | `SELECT … FOR UPDATE` | 10 | 0/5 | 406,6 | 492 | 0 |
| Oracle | SERIALIZABLE + retry | 10 | 0/5 | 652,7 | 306 | 459,6 |
| MongoDB | Không kiểm soát | **200** | 5/5 | 402,8 | 497 | 0 |
| MongoDB | **`$inc` có điều kiện** | 10 | 0/5 | **103,1** | **1.941** | 0 |
| MongoDB | Optimistic `version` | 10 | 0/5 | 1.291,9 | 155 | 1.317,4 |
| MongoDB | Transaction + retry | 10 | 0/5 | 3.447,2 | 58 | 1.945,0 |

\* Lần đo có oversell hoặc (số đơn + tồn kho cuối) ≠ 10.

### 6.2 Qua API thật của ứng dụng ([results/flash-sale-api.csv](results/flash-sale-api.csv))

200 tài khoản mua cùng lúc 1 đợt 10 suất qua `POST /api/flash-sales/:id/buy` (backend `ORACLE_POOL_MAX=50`):

| Thành công (201) | Hết suất (409) | Lỗi khác | `sold` trong DB | Tổng thời gian | p50 / p95 | 1 người bấm 5 lần |
|---|---|---|---|---|---|---|
| **10** | 190 | 0 | **10/10** | 1.964 ms | 768 / 1.403 ms | **1 thành công**, sold = 1 |

### 6.3 Tổng hợp

| Tiêu chí | Oracle | MongoDB |
|---|---|---|
| Đơn vị khóa / xung đột | Dòng (TX lock), người ghi sau **chờ** | Document, người ghi sau **gặp WriteConflict** |
| Người đọc bị người ghi chặn? | Không (MVCC/undo) | Không (snapshot) |
| Khóa bi quan tường minh | Có (`FOR UPDATE`, NOWAIT, SKIP LOCKED) | Không |
| Mức cô lập cao nhất | SERIALIZABLE (ORA-08177 khi xung đột) | Snapshot trong transaction |
| Deadlock | Có thể xảy ra, tự phát hiện (ORA-00060) | Không chờ khóa nên không có deadlock kiểu này, đổi lại là retry |
| Cách nhanh nhất cho flash sale | UPDATE có điều kiện: 110 ms, 1.816 req/s | `$inc` có điều kiện: 103 ms, 1.941 req/s |
| Khi cần nhiều bước trong 1 giao dịch | Khóa dòng + chờ: ổn định, không retry | Transaction tranh chấp cao: retry rất nhiều (1.945 lần), chậm nhất (58 req/s) |

## 7. Kết luận cho BKMart

- **Không kiểm soát đồng thời thì cả 2 DBMS đều oversell** (200 đơn cho 10 suất trong 5/5 lần đo). Đây không phải lỗi của DBMS mà là lỗi "đọc rồi mới ghi" ở tầng ứng dụng.
- **Cách tốt nhất trên cả 2 hệ là gộp kiểm tra và ghi thành 1 thao tác nguyên tử** (UPDATE / `$inc` có điều kiện): đúng 100%, nhanh nhất, không retry. Hai hệ cho hiệu năng tương đương ở thao tác đơn lẻ này.
- **Khác biệt nằm ở giao dịch nhiều bước.** Mua flash sale ở BKMart phải giữ suất, trừ kho, tạo đơn, ghi thanh toán và ghi nhận "mỗi người 1 suất" cùng lúc. Oracle xử lý bằng khóa dòng + chờ nên không phải retry; MongoDB transaction dưới tranh chấp cao liên tục WriteConflict và chậm hơn ~30 lần so với cách nguyên tử.
- **Quyết định:** tồn kho và suất flash sale đặt ở **Oracle** (bảng `FLASH_SALES`, `PRODUCTS`), kiểm soát bằng `UPDATE … WHERE sold < quantity` trong 1 transaction, thêm `CHECK (sold BETWEEN 0 AND quantity)` làm lớp bảo vệ cuối và PK `(flash_sale_id, user_id)` để chặn mua 2 lần. Load test qua API thật xác nhận đúng 10/10 suất, 1 người bấm 5 lần chỉ mua được 1.
- MongoDB vẫn phù hợp cho dữ liệu chỉ cần nguyên tử trên 1 document như giỏ hàng (`carts`): dùng `$inc` / `$push` có điều kiện, tránh multi-document transaction.
- Chống deadlock khi checkout nhiều sản phẩm: luôn khóa sản phẩm theo `product_id` tăng dần.

## Tài liệu tham khảo

1. Oracle, *Database Concepts 23ai*, ch. "Data Concurrency and Consistency" (MVCC, isolation levels, row locks, deadlocks).
2. Oracle, *SQL Language Reference 23ai*, "SELECT … FOR UPDATE", "SET TRANSACTION".
3. MongoDB, *Manual 7.0*, "Transactions" và "Production Considerations" (WriteConflict, TransientTransactionError).
4. MongoDB, *Manual 7.0*, "FAQ: Concurrency" (WiredTiger document-level concurrency).
5. T. Kyte, *Expert Oracle Database Architecture*, ch. "Locking and Latching", "Concurrency and Multiversioning".
